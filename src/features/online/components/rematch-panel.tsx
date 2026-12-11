"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { RematchAction } from "../room-code";
import { SEAT_ROLE_LABEL, type Seat } from "../match-result";
import type { MatchStateView, RematchStateView } from "../server-api";
import { LeaveRoom } from "./leave-room";
import { rematchErrorMessage } from "./messages";

const POLL_MS = 2500;

type RematchResponse = { rematch?: RematchStateView; error?: { code?: string } };
type MatchResponse = { match?: MatchStateView; error?: { code?: string } };

// Errors that mean the request moved on elsewhere (the other player, another tab): re-read the state.
const STALE = new Set(["REMATCH_CANCELLED", "REMATCH_DECLINED", "REMATCH_ALREADY_CREATED", "REMATCH_NOT_FOUND", "REMATCH_NOT_ALLOWED"]);

/**
 * WS-05 Rematch on the completed result screen. Shows the server's rematch state for this viewer and polls it (the
 * existing Online polling approach), so both players converge: REMATCH → requester "Waiting for opponent…" / CANCEL,
 * other player "Opponent wants a rematch" / ACCEPT / DECLINE → "Starting rematch…" → both open the same new match.
 * Reading never creates anything; every transition is decided by the database. `children` (Back to Online Lobby) is
 * rendered in the same action row.
 */
export function RematchPanel({
  matchId,
  roomId,
  opponentSeat,
  onOpenMatch,
  children,
}: {
  matchId: string;
  /** WS-06: the room, for the explicit "Leave room" action after the result (closes the room; the result stays). */
  roomId?: string | null;
  /** WS-06: names the opponent if they leave the room. */
  opponentSeat?: Seat;
  onOpenMatch?: (match: MatchStateView) => void;
  children?: ReactNode;
}) {
  const [rematch, setRematch] = useState<RematchStateView | null>(null);
  const [busy, setBusy] = useState<RematchAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const opening = useRef(false);
  // Read by the poll itself, so polling stops at once (not only after the effect re-runs).
  const stoppedRef = useRef(false);
  const stop = useCallback(() => {
    stoppedRef.current = true;
    setStopped(true);
  }, []);

  const open = useCallback(
    async (newMatchId: string) => {
      if (opening.current) return;
      opening.current = true;
      try {
        const response = await fetch(`/api/online/matches/${newMatchId}`, { cache: "no-store" });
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
      setRematch(next);
      if (next.status === "accepted" && next.newMatchId) void open(next.newMatchId);
      // WS-06: a closed room is final; nothing more can change.
      else if (next.roomClosed) stop();
    },
    [open, stop],
  );

  const refresh = useCallback(async () => {
    const response = await fetch(`/api/online/matches/${matchId}/rematch`, { cache: "no-store" });
    const payload = (await response.json().catch(() => ({}))) as RematchResponse;
    if (response.ok && payload.rematch) apply(payload.rematch);
    else if (response.status === 401 || response.status === 404) stop();
  }, [apply, matchId, stop]);

  useEffect(() => {
    if (stopped || stoppedRef.current) return;
    let cancelled = false;
    const tick = () => {
      if (!cancelled && !stoppedRef.current) refresh().catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refresh, stopped]);

  async function act(action: RematchAction) {
    if (busy) return;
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

  const status = rematch?.status ?? "none";
  const mine = rematch?.requestedByViewer === true;
  const starting = status === "accepted" || busy === "accept";

  let message: string | null = null;
  let actions: ReactNode = null;
  const rematchButton = (
    <button
      type="button"
      className="online-match__rematch-btn"
      disabled={rematch === null || busy !== null}
      onClick={() => void act("request")}
      data-testid="rematch-request"
    >
      {busy === "request" ? "Sending…" : "Rematch"}
    </button>
  );

  const closed = rematch?.roomClosed === true && status !== "accepted";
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
        className="online-match__rematch-btn online-match__rematch-btn--secondary"
        disabled={busy !== null}
        onClick={() => void act("cancel")}
        data-testid="rematch-cancel"
      >
        Cancel
      </button>
    );
  } else if (status === "pending") {
    message = "Opponent wants a rematch";
    actions = (
      <>
        <button
          type="button"
          className="online-match__rematch-btn"
          disabled={busy !== null}
          onClick={() => void act("accept")}
          data-testid="rematch-accept"
        >
          Accept
        </button>
        <button
          type="button"
          className="online-match__rematch-btn online-match__rematch-btn--secondary"
          disabled={busy !== null}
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
        {children}
      </div>
      {roomId && rematch !== null && !closed && !starting ? (
        // WS-06: explicit departure after a normal result (with confirmation). The result is kept; the room closes and
        // a pending rematch is cancelled by the server. "Back to Online Lobby" stays navigation only.
        <LeaveRoom
          roomId={roomId}
          forfeit={false}
          onLeft={() => {
            setError(null);
            const current = rematch;
            apply({
              ...current,
              status: current.status === "pending" ? "cancelled" : current.status,
              roomClosed: true,
              closedByViewer: true,
            });
            // The authoritative state (a stop() above ends polling; this single read confirms it).
            void refresh().catch(() => undefined);
          }}
        />
      ) : null}
      {error ? (
        <p role="alert" className="online-error" data-testid="rematch-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
