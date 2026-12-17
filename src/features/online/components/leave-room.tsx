"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { LeaveRoomView } from "../server-api";
import { roomErrorMessage } from "./messages";

type LeaveResponse = Partial<LeaveRoomView> & { error?: { code?: string } };

/**
 * After leaving with "Back to Lobby": straight to the Online Lobby, without the closed room or the forfeit result in between.
 * Only when the server says that the room is closed. If a match ended another way just before (the opponent left, the time
 * was up) or another match is running, `show` puts the server's answer on this screen, as for everybody else.
 *
 * `leaving` is true from the request until this route is hidden: the screen asks for nothing and ignores late answers
 * (`leavingRef`), so no poll can show the closed room before the Lobby opens. Next.js keeps the route mounted but hidden
 * (Cache Components), so `show` runs then: coming back shows the closed room.
 */
export function useLeaveToLobby() {
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const visible = useRef(false);
  const showWhenHidden = useRef<(() => void) | null>(null);

  const onLeavingChange = useCallback((next: boolean) => {
    leavingRef.current = next;
    setLeaving(next);
  }, []);

  useLayoutEffect(() => {
    visible.current = true;
    return () => {
      visible.current = false;
      const show = showWhenHidden.current;
      if (!show) return;
      showWhenHidden.current = null;
      onLeavingChange(false);
      show();
    };
  }, [onLeavingChange]);

  const finishLeaving = useCallback(
    ({ room, match }: LeaveRoomView, show: () => void) => {
      const left = room
        ? room.status === "closed" && (room.closedBySeat === room.viewerSeat || !match)
        : match !== null && match.forfeitedSeat === match.viewerSeat; // Quick Match
      // A player who is already on another page stays there.
      if (left && visible.current) {
        showWhenHidden.current = show;
        router.push("/online");
        return;
      }
      onLeavingChange(false);
      show();
    },
    [onLeavingChange, router],
  );

  return { leaving, leavingRef, onLeavingChange, finishLeaving };
}

/**
 * WS-06 voluntary departure from a waiting room or an active match: an explicit button plus a confirmation, never
 * on refresh, navigation, closing the tab or a lost connection (those keep the room and match recoverable). During an
 * active match the confirmation states that leaving forfeits the match. After a normal result, Back to Lobby
 * leaves the room instead (RematchPanel). The server decides and records the result
 * once; a retry after a network failure is safe and returns the same state.
 */
export function LeaveRoom({
  roomId,
  forfeit,
  expectedMatchId,
  onLeft,
  leaving = false,
  onLeavingChange,
  otherAction,
  label = "Leave room",
  backToLobbyTestId,
}: {
  /** Null for a Quick Match: then `expectedMatchId` is the match to leave. */
  roomId: string | null;
  /** An active match: leaving ends it by forfeit (the opponent wins). */
  forfeit: boolean;
  /**
   * The match on this screen, or null for a room without one. If another match is running by now, the server changes
   * nothing and answers with that match (onLeft then shows it).
   */
  expectedMatchId: string | null;
  onLeft: (result: LeaveRoomView) => void;
  /** See useLeaveToLobby: the request is running, or was accepted and the Lobby is opening. */
  leaving?: boolean;
  onLeavingChange?: (leaving: boolean) => void;
  /** The button beside Leave room. The confirmation replaces both, so it offers two choices only: leave or stay. */
  otherAction?: ReactNode;
  /** Text of the first button; the confirmation always says what leaving does. */
  label?: string;
  /**
   * In a room or match: one "Back to Lobby" button, which leaves completely. Without a match it leaves at once; a match
   * would be lost, so that is confirmed first.
   */
  backToLobbyTestId?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const busy = sending || leaving;
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    if (busy) return;
    setSending(true);
    onLeavingChange?.(true);
    setError(null);
    try {
      const response = await fetch(roomId ? `/api/online/rooms/${roomId}/leave` : `/api/online/matches/${expectedMatchId}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedMatchId }),
      });
      const payload = (await response.json().catch(() => ({}))) as LeaveResponse;
      if (response.ok && (payload.room || (!roomId && payload.match))) {
        onLeft({ room: payload.room ?? null, match: payload.match ?? null, accepted: payload.accepted });
        return;
      }
      onLeavingChange?.(false);
      setError(roomErrorMessage(payload.error?.code));
    } catch {
      onLeavingChange?.(false);
      setError("Connection problem. Please try again.");
    } finally {
      setSending(false);
    }
  }

  const errorMessage = error ? (
    <p role="alert" className="online-error" data-testid="leave-room-error">
      {error}
    </p>
  ) : null;

  if (backToLobbyTestId && !confirming) {
    return (
      <div className="online-leave">
        <button
          type="button"
          className="online-action online-action--nav"
          disabled={busy}
          onClick={() => (forfeit ? setConfirming(true) : void leave())}
          data-testid={backToLobbyTestId}
        >
          {busy ? "Leaving…" : "Back to Lobby"}
        </button>
        {errorMessage}
      </div>
    );
  }

  if (!confirming) {
    return (
      <>
        {otherAction}
        <button
          type="button"
          className="online-action online-action--danger"
          onClick={() => setConfirming(true)}
          data-testid="leave-room"
        >
          {label}
        </button>
      </>
    );
  }

  return (
    <div role="group" aria-label={roomId ? "Leave room" : "Leave match"} className="online-leave" data-testid="leave-room-confirm">
      <p className="online-leave__question">
        {!roomId
          ? "Leave the match? It ends now and you lose by forfeit."
          : forfeit
          ? "Leave the room? The match ends now and you lose by forfeit."
          : "Leave the room? The room will be closed."}
      </p>
      <div className="online-leave__actions">
        <button
          type="button"
          className="online-action online-action--danger"
          disabled={busy}
          onClick={() => void leave()}
          data-testid="leave-room-confirm-button"
        >
          {busy ? "Leaving…" : forfeit ? "Leave and forfeit" : "Leave room"}
        </button>
        <button
          type="button"
          className="online-action online-action--secondary"
          disabled={busy}
          onClick={() => {
            setConfirming(false);
            setError(null);
          }}
          data-testid="leave-room-stay"
        >
          Stay
        </button>
      </div>
      {errorMessage}
    </div>
  );
}
