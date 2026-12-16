"use client";

import { useState } from "react";
import type { LeaveRoomView } from "../server-api";
import { roomErrorMessage } from "./messages";

type LeaveResponse = Partial<LeaveRoomView> & { error?: { code?: string } };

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
  label = "Leave room",
}: {
  roomId: string;
  /** An active match: leaving ends it by forfeit (the opponent wins). */
  forfeit: boolean;
  /**
   * The match on this screen, or null for a room without one. If another match is running by now, the server changes
   * nothing and answers with that match (onLeft then shows it).
   */
  expectedMatchId: string | null;
  onLeft: (result: LeaveRoomView) => void;
  /** Text of the first button; the confirmation always says what leaving does. */
  label?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function leave() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/online/rooms/${roomId}/leave`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedMatchId }),
      });
      const payload = (await response.json().catch(() => ({}))) as LeaveResponse;
      if (response.ok && payload.room) {
        onLeft({ room: payload.room, match: payload.match ?? null, accepted: payload.accepted });
        return;
      }
      setError(roomErrorMessage(payload.error?.code));
    } catch {
      setError("Connection problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button
        type="button"
        className="online-action online-action--danger"
        onClick={() => setConfirming(true)}
        data-testid="leave-room"
      >
        {label}
      </button>
    );
  }

  return (
    <div role="group" aria-label="Leave room" className="online-leave" data-testid="leave-room-confirm">
      <p className="online-leave__question">
        {forfeit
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
      {error ? (
        <p role="alert" className="online-error" data-testid="leave-room-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
