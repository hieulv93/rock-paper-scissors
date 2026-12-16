"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { timeLeft } from "../match-clock";
import { CLIENT_VERSION, CLIENT_VERSION_HEADER, type RematchAction } from "../room-code";
import { SEAT_ROLE_LABEL, type Seat } from "../match-result";
import type { LeaveRoomView, MatchStateView, RematchStateView } from "../server-api";
import { rematchErrorMessage } from "./messages";
import { useServerTime } from "./use-server-time";

const POLL_MS = 2500;
// With a request pending the rematch can start at any moment, with a 3-second countdown: ask more often.
const PENDING_POLL_MS = 1000;
/** Phase 2: shows the server that this result page is open; without it for 5 seconds the player counts as away. */
const CONTACT_MS = 2000;

type RematchResponse = { rematch?: RematchStateView; error?: { code?: string } };
type MatchResponse = { match?: MatchStateView; error?: { code?: string } };

// Errors that mean the request moved on elsewhere (the other player, another tab): re-read the state.
const STALE = new Set(["REMATCH_CANCELLED", "REMATCH_DECLINED", "REMATCH_ALREADY_CREATED", "REMATCH_NOT_FOUND", "REMATCH_NOT_ALLOWED", "ROOM_CLOSED"]);

/** The room's time after the match is over and no rematch was accepted in time. */
const isExpired = (state: RematchStateView) => state.roomExpired === true && state.status !== "accepted";

/**
 * WS-05 Rematch on the completed result screen. Shows the server's rematch state for this viewer and polls it (the
 * existing Online polling approach), so both players converge: REMATCH → requester "Waiting for opponent…" / CANCEL,
 * other player "Opponent wants a rematch" / ACCEPT / DECLINE → "Starting rematch…" → both open the same new match.
 * Reading never creates anything; every transition is decided by the database.
 *
 * Back to Lobby is the only way out of the result: it leaves the room (WS-06: the room closes, a pending rematch
 * is cancelled, the result is kept), then opens the Lobby. See `leaveRoom`.
 *
 * Online MVP Phase 2 (`syncRequired` in the state): the page also sends the match sync, so the server knows the player is
 * here. A request can be accepted only while its sender is. The room closes 30 seconds after the match; once the server has
 * closed it, the Lobby opens by itself.
 */
export function RematchPanel({
  matchId,
  roomId,
  opponentSeat,
  onOpenMatch,
}: {
  matchId: string;
  /** WS-06: the room, left by Back to Lobby (closes the room; the result stays). */
  roomId?: string | null;
  /** WS-06: names the opponent if they leave the room. */
  opponentSeat?: Seat;
  onOpenMatch?: (match: MatchStateView) => void;
}) {
  const [rematch, setRematch] = useState<RematchStateView | null>(null);
  const [busy, setBusy] = useState<RematchAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const router = useRouter();
  const [expired, setExpired] = useState(false);
  const expiring = useRef(false);
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  // A first failed departure is reported; a second one no longer keeps the player here.
  const leaveFailed = useRef(false);
  const opening = useRef(false);
  // Read by the poll itself, so polling stops at once (not only after the effect re-runs).
  const stoppedRef = useRef(false);
  const timed = rematch?.syncRequired === true && !stopped;
  const { now, observe } = useServerTime(undefined, timed);
  const stop = useCallback(() => {
    stoppedRef.current = true;
    setStopped(true);
  }, []);

  const open = useCallback(
    async (newMatchId: string) => {
      if (opening.current) return;
      opening.current = true;
      try {
        const response = await fetch(`/api/online/matches/${newMatchId}`, {
          cache: "no-store",
          headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION },
        });
        const payload = (await response.json().catch(() => ({}))) as MatchResponse;
        if (response.ok && payload.match) {
          stop();
          if (onOpenMatch) onOpenMatch(payload.match);
          else window.location.reload();
          return;
        }
      } catch {
        // Transient failure: the next poll tries again.
      }
      opening.current = false;
    },
    [onOpenMatch, stop],
  );

  const apply = useCallback(
    (next: RematchStateView) => {
      if (isExpired(next)) return; // the poll has the room closed, see refresh
      setRematch(next);
      if (next.status === "accepted" && next.newMatchId) void open(next.newMatchId);
      // WS-06: a closed room is final; nothing more can change.
      else if (next.roomClosed) stop();
    },
    [open, stop],
  );

  const read = useCallback(async () => {
    const sentAt = Date.now();
    const response = await fetch(`/api/online/matches/${matchId}/rematch`, { cache: "no-store" });
    const payload = (await response.json().catch(() => ({}))) as RematchResponse;
    if (response.ok && payload.rematch) {
      observe(payload.rematch.serverNow, sentAt);
      return payload.rematch;
    }
    if (response.status === 401 || response.status === 404) stop();
    return null;
  }, [matchId, observe, stop]);

  const refresh = useCallback(async () => {
    let next = await read();
    if (!next) return;
    if (isExpired(next)) {
      // Reading only says that the time is over. The match sync closes the room on the server, after any acceptance that was
      // still being saved; the second read then tells whether it was closed or the rematch won. A failure: next poll.
      if (expiring.current || leavingRef.current) return;
      expiring.current = true;
      try {
        const closing = await fetch(`/api/online/matches/${matchId}/sync`, { method: "POST", cache: "no-store" });
        next = closing.ok ? await read() : null;
      } finally {
        expiring.current = false;
      }
      if (!next || leavingRef.current) return;
      if (isExpired(next)) {
        stop();
        setExpired(true);
        return;
      }
    }
    apply(next);
  }, [apply, matchId, read, stop]);

  // Straight to the Lobby, for both players. Replaced in the history, so Back does not lead to the expired room again.
  useEffect(() => {
    if (expired) router.replace("/online");
  }, [expired, router]);

  useEffect(() => {
    if (!timed) return;
    // The answer is not needed: the rematch poll above shows what changed.
    const contact = () => void fetch(`/api/online/matches/${matchId}/sync`, { method: "POST", cache: "no-store" }).catch(() => undefined);
    const contactIfVisible = () => {
      if (document.visibilityState === "visible") contact();
    };
    contact();
    const timer = window.setInterval(contact, CONTACT_MS);
    document.addEventListener("visibilitychange", contactIfVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", contactIfVisible);
    };
  }, [matchId, timed]);

  // Also ask at once, and more often, when the countdown has ended.
  const timeOver = timed && timeLeft(rematch?.roomExpiresAt, now) === "0:00";
  const pollMs = rematch?.status === "pending" || timeOver ? PENDING_POLL_MS : POLL_MS;
  useEffect(() => {
    if (stopped || stoppedRef.current) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled && !stoppedRef.current) refresh().catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, pollMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollMs, refresh, stopped]);

  async function act(action: RematchAction) {
    if (busy || leavingRef.current) return;
    setBusy(action);
    setError(null);
    try {
      const response = await fetch(`/api/online/matches/${matchId}/rematch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "request" ? { action } : { action, requestId: rematch?.requestId }),
      });
      const payload = (await response.json().catch(() => ({}))) as RematchResponse;
      if (response.ok && payload.rematch) apply(payload.rematch);
      else {
        const code = payload.error?.code;
        setError(rematchErrorMessage(code));
        if (code && STALE.has(code)) await refresh().catch(() => undefined);
      }
    } catch {
      // The action may or may not have reached the server; every action is safe to retry.
      setError("Connection problem. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  /**
   * Leaves the room. Leaving a room with an active match forfeits it, so a rematch the opponent accepts at this very
   * moment must never be left by accident: the state is read again first, and the viewer's own pending request is
   * cancelled (the database accepts or cancels it, never both). After that no new match can start without the viewer.
   */
  async function leaveRoom(room: string): Promise<"left" | "rematch" | "failed"> {
    const url = `/api/online/matches/${matchId}/rematch`;
    const read = async () => {
      const response = await fetch(url, { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as RematchResponse;
      // No access any more: there is no room left to close.
      const gone = response.status === 401 || response.status === 404;
      return { gone, state: response.ok ? payload.rematch : undefined };
    };

    let { gone, state } = await read();
    if (state?.status === "pending" && state.requestedByViewer) {
      await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", requestId: state.requestId }),
      });
      ({ gone, state } = await read());
      if (state?.status === "pending" && state.requestedByViewer) return "failed";
    }
    if (gone) return "left";
    if (!state) return "failed";
    if (state.status === "accepted") {
      apply(state);
      return "rematch";
    }
    if (!state.roomClosed) {
      const response = await fetch(`/api/online/rooms/${room}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The match on this screen: if a rematch started in another tab, the server leaves it alone and returns it.
        body: JSON.stringify({ expectedMatchId: matchId }),
      });
      if (!response.ok && response.status !== 401 && response.status !== 404) return "failed";
      const left = (await response.json().catch(() => ({}))) as Partial<LeaveRoomView>;
      if (left.accepted === false) {
        if (left.match && left.match.matchId !== matchId) void open(left.match.matchId);
        return "rematch";
      }
      apply({
        ...state,
        status: state.status === "pending" ? "cancelled" : state.status,
        roomClosed: true,
        closedByViewer: true,
      });
    }
    return "left";
  }

  async function backToLobby(room: string) {
    if (leavingRef.current || busy) return;
    leavingRef.current = true;
    setLeaving(true);
    setError(null);
    const result = await leaveRoom(room).catch(() => "failed" as const);
    leavingRef.current = false;
    setLeaving(false);
    if (result === "rematch") return;
    if (result === "failed" && !leaveFailed.current) {
      leaveFailed.current = true;
      setError("Connection problem. Please try again.");
      return;
    }
    router.push("/online");
  }

  const status = rematch?.status ?? "none";
  const mine = rematch?.requestedByViewer === true;
  const starting = status === "accepted" || busy === "accept";

  let message: string | null = null;
  let actions: ReactNode = null;
  const rematchButton = (
    <button
      type="button"
      className="online-match__rematch-btn"
      disabled={rematch === null || busy !== null || leaving || expired}
      onClick={() => void act("request")}
      data-testid="rematch-request"
    >
      {busy === "request" ? "Sending…" : "Rematch"}
    </button>
  );

  const closed = rematch?.roomClosed === true && status !== "accepted";
  const away = timed && rematch?.requesterAway === true;
  const closesIn = timed && !starting ? timeLeft(rematch?.roomExpiresAt, now) : null;
  // Only then does going back close the room. A closed room needs no departure, and a starting rematch stays resumable.
  const closesRoom = Boolean(roomId) && !closed && !starting;
  if (closed) {
    // WS-06: a player left the room after the result; no rematch is possible.
    message = rematch?.closedByViewer
      ? "You left the room."
      : `${opponentSeat ? SEAT_ROLE_LABEL[opponentSeat] : "Your opponent"} left the room. No rematch.`;
  } else if (starting) {
    message = "Starting rematch…";
  } else if (status === "pending" && mine) {
    message = "Waiting for opponent…";
    actions = (
      <button
        type="button"
        className="online-action online-action--secondary"
        disabled={busy !== null || leaving}
        onClick={() => void act("cancel")}
        data-testid="rematch-cancel"
      >
        Cancel
      </button>
    );
  } else if (status === "pending") {
    message = away ? "Opponent wants a rematch, but is reconnecting…" : "Opponent wants a rematch";
    actions = (
      <>
        <button
          type="button"
          className="online-match__rematch-btn"
          disabled={busy !== null || leaving || away}
          onClick={() => void act("accept")}
          data-testid="rematch-accept"
        >
          Accept
        </button>
        <button
          type="button"
          className="online-action online-action--secondary"
          disabled={busy !== null || leaving}
          onClick={() => void act("decline")}
          data-testid="rematch-decline"
        >
          Decline
        </button>
      </>
    );
  } else {
    if (status === "declined" && mine) message = "Rematch declined";
    actions = rematchButton;
  }

  return (
    <div className="online-match__actions" data-testid="rematch" data-status={closed ? "closed" : starting ? "starting" : status}>
      {message ? (
        <p role="status" className="online-match__rematch-message" data-testid="rematch-message">
          {message}
        </p>
      ) : null}
      <div className="online-match__action-row">
        {actions}
        <Link
          href="/online"
          prefetch={false}
          className="online-action online-action--nav online-match__close-room"
          aria-busy={leaving}
          onNavigate={(event) => {
            if (!roomId || !closesRoom) return; // plain navigation
            event.preventDefault();
            void backToLobby(roomId);
          }}
          data-testid="match-back-to-lobby"
        >
          {leaving ? "Leaving…" : closesRoom ? "Close Room & Back to Lobby" : "Back to Lobby"}
        </Link>
      </div>
      {closesIn ? (
        <p className="online-room__hint online-match__expiry" role="timer" aria-live="off" data-testid="rematch-expiry">
          Room closes in {closesIn}
        </p>
      ) : null}
      {error && !closed ? (
        <p role="alert" className="online-error" data-testid="rematch-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
