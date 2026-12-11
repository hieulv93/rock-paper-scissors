"use client";

import { useEffect, useState } from "react";
import { MATCH_FORMAT_LABEL } from "../match-result";
import type { MatchStateView, RoomStateView } from "../server-api";
import { roomErrorMessage } from "./messages";
import { OnlineMatch } from "./online-match";

const POLL_MS = 3000;
const START_RETRY_MS = 3000;

type MatchResponse = { match?: MatchStateView | null; error?: { code?: string } };

/**
 * WS-02 room view, extended by WS-03D. Shows the persisted, server-authoritative room state and re-reads it
 * periodically until the match exists, so both members converge on the same stateVersion. Access loss (401/404) stops
 * polling and hides the room.
 *
 * When the room is full, the room's existing match (active or completed) is recovered first; only when the room has
 * none is the idempotent start called. Both players therefore land on the same match, and reopening the room after
 * the result never starts another one.
 */
export function RoomView({
  initialRoom,
  initialMatch = null,
}: {
  initialRoom: RoomStateView;
  initialMatch?: MatchStateView | null;
}) {
  const [room, setRoom] = useState(initialRoom);
  const [match, setMatch] = useState<MatchStateView | null>(initialMatch);
  const [lost, setLost] = useState<string | null>(null);
  const roomId = initialRoom.roomId;
  const full = room.status === "full";

  useEffect(() => {
    if (lost || match) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/online/rooms/${roomId}`, { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          room?: RoomStateView;
          error?: { code?: string };
        };
        if (cancelled) return;
        if (response.ok && payload.room) {
          const next = payload.room;
          // Ignore stale or duplicate reads: only a newer authoritative version replaces the view.
          setRoom((current) => (next.stateVersion >= current.stateVersion ? next : current));
        } else if (response.status === 401 || response.status === 404) {
          setLost(roomErrorMessage(payload.error?.code));
        }
      } catch {
        // Transient network failure: keep the last persisted state and retry on the next tick.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [roomId, lost, match]);

  // Full room without a known match: recover the room's match, or start it (idempotent) if there is none yet.
  useEffect(() => {
    if (!full || match || lost) return;
    let cancelled = false;
    let retry: number | undefined;

    async function ensureMatch() {
      try {
        const existing = await fetch(`/api/online/rooms/${roomId}/match`, { cache: "no-store" });
        const found = (await existing.json().catch(() => ({}))) as MatchResponse;
        if (cancelled) return;
        if (existing.ok && found.match) {
          setMatch(found.match);
          return;
        }
        if (existing.status === 401 || existing.status === 404) {
          setLost(roomErrorMessage(found.error?.code));
          return;
        }
        if (existing.ok) {
          const started = await fetch(`/api/online/rooms/${roomId}/match`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          const payload = (await started.json().catch(() => ({}))) as MatchResponse;
          if (cancelled) return;
          if (started.ok && payload.match) {
            setMatch(payload.match);
            return;
          }
          if (started.status === 401 || started.status === 404) {
            setLost(roomErrorMessage(payload.error?.code));
            return;
          }
        }
      } catch {
        // Transient failure: try again shortly.
      }
      if (!cancelled) retry = window.setTimeout(ensureMatch, START_RETRY_MS);
    }

    void ensureMatch();
    return () => {
      cancelled = true;
      if (retry !== undefined) window.clearTimeout(retry);
    };
  }, [full, match, lost, roomId]);

  if (lost) {
    return (
      <p role="alert" className="online-error">
        {lost}
      </p>
    );
  }

  // The page background (Computer Mode's artwork) is rendered by RoomScreen for the Private Room and the match.
  // WS-05: an accepted rematch opens its new match (same room) in place of the completed one.
  if (match) return <OnlineMatch key={match.matchId} initialMatch={match} onOpenMatch={setMatch} />;

  return (
    <section aria-label="Room state" className="online-card" data-testid="room-state">
      <h2 className="online-subheading">Private room</h2>
      <dl className="online-facts">
        <dt>Room code</dt>
        <dd>
          <code data-testid="room-code">{room.joinCode}</code>
        </dd>
        <dt>Format</dt>
        <dd data-testid="room-format">{MATCH_FORMAT_LABEL[room.matchFormat ?? "single"]}</dd>
        <dt>Status</dt>
        <dd data-testid="room-status">{full ? "Ready: 2 of 2 players" : "Waiting for opponent (1 of 2)"}</dd>
        <dt>Your seat</dt>
        <dd data-testid="room-seat">Player {room.viewerSeat}</dd>
        <dt>State version</dt>
        <dd data-testid="room-version">{room.stateVersion}</dd>
      </dl>
      <ul className="flex flex-col gap-1" data-testid="room-members">
        {room.members.map((member) => (
          <li key={member.seat}>
            Player {member.seat}
            {member.isViewer ? " (you)" : " (opponent)"}
          </li>
        ))}
      </ul>
      <p className="online-note" role="status" data-testid="room-match-status">
        {full ? "Starting match…" : "Share the room code with your opponent."}
      </p>
    </section>
  );
}
