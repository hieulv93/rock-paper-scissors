"use client";

import { useEffect, useState } from "react";
import { MATCH_FORMAT_LABEL, SEAT_ROLE_LABEL } from "../match-result";
import type { MatchStateView, RoomStateView } from "../server-api";
import { BackToLobby } from "./back-to-lobby";
import { LeaveRoom } from "./leave-room";
import { roomErrorMessage } from "./messages";
import { NoFooterPageStyle } from "./no-footer-page-style";
import { OnlineErrorScreen } from "./online-error-screen";
import { OnlineMatch } from "./online-match";
import { usePresenceActivity, usePresencePlace } from "./presence-provider";

// The match starts with a 3-second countdown, so the waiting player must learn of the opponent quickly. Like the approved
// life of a waiting room, the fast interval lasts 3 minutes; afterwards every third tick asks, as before.
const POLL_MS = 1000;
const FAST_POLLS = 180;
const START_RETRY_MS = 3000;

type MatchResponse = { match?: MatchStateView | null; error?: { code?: string } };
type RoomResponse = { room?: RoomStateView; error?: { code?: string } };

/**
 * WS-02 room view, extended by WS-03D. Shows the persisted, server-authoritative room state and re-reads it
 * periodically until the match exists, so both members converge on the same stateVersion. Access loss (401/404) stops
 * polling and hides the room.
 *
 * When the room is full, the room's existing match (active or completed) is recovered first; only when the room has
 * none is the idempotent start called. Both players therefore land on the same match, and reopening the room after
 * the result never starts another one.
 *
 * WS-06: a member can leave the room explicitly ("Leave room"); the room is then closed for good. A closed room never
 * starts a match: re-entry shows its last match (e.g. the forfeit result) or, without one, that the room is closed.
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
  const closed = room.status === "closed";
  usePresencePlace(match ? null : "room"); // with a match, OnlineMatch knows whether it is still being played
  usePresenceActivity(`${roomId}:${room.status}`);

  useEffect(() => {
    if (lost || match || closed) return;
    let cancelled = false;
    let ticks = 0;
    const timer = window.setInterval(async () => {
      ticks += 1;
      if (ticks > FAST_POLLS && ticks % 3 !== 0) return;
      try {
        const response = await fetch(`/api/online/rooms/${roomId}`, { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as RoomResponse;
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
  }, [roomId, lost, match, closed]);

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
          if (payload.error?.code === "ROOM_CLOSED") {
            // WS-06: the other player left before the match started; show the closed room.
            const reread = await fetch(`/api/online/rooms/${roomId}`, { cache: "no-store" });
            const latest = (await reread.json().catch(() => ({}))) as RoomResponse;
            if (!cancelled && reread.ok && latest.room) {
              const next = latest.room;
              setRoom((current) => (next.stateVersion >= current.stateVersion ? next : current));
              return;
            }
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

  // WS-06: a closed room never starts a match; read its last match once (e.g. the forfeit result), if it has one.
  useEffect(() => {
    if (!closed || match || lost) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(`/api/online/rooms/${roomId}/match`, { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as MatchResponse;
        if (!cancelled && response.ok && payload.match) setMatch(payload.match);
      } catch {
        // The closed-room notice stays; nothing else depends on this read.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [closed, match, lost, roomId]);

  if (lost) {
    return <OnlineErrorScreen message={lost} />;
  }

  // The page background (Computer Mode's artwork) is rendered by RoomScreen for the Private Room and the match.
  // WS-05: an accepted rematch opens its new match (same room) in place of the completed one.
  if (match) return <OnlineMatch key={match.matchId} initialMatch={match} onOpenMatch={setMatch} />;

  if (closed) {
    return (
      <section aria-label="Room closed" className="online-card online-card--room" data-testid="room-closed">
        <h2 className="online-subheading">Room closed</h2>
        <NoFooterPageStyle />
        <p className="online-note" role="status" data-testid="room-closed-reason">
          {room.closeReason === "match_cancelled"
            ? "The match was cancelled because nobody played."
            : room.closedBySeat === room.viewerSeat
            ? "You left this room."
            : `${room.closedBySeat ? SEAT_ROLE_LABEL[room.closedBySeat] : "A player"} left this room.`}{" "}
          It is closed and cannot be played again.
        </p>
        <BackToLobby testId="room-back-to-lobby" />
      </section>
    );
  }

  return (
    <section aria-label="Room state" className="online-card online-card--room" data-testid="room-state">
      <h2 className="online-subheading">Private room</h2>
      <NoFooterPageStyle />
      <dl className="online-facts">
        <dt>Room code</dt>
        <dd>
          <code data-testid="room-code">{room.joinCode}</code>
        </dd>
        <dt>Format</dt>
        <dd data-testid="room-format">{MATCH_FORMAT_LABEL[room.matchFormat ?? "single"]}</dd>
        <dt>Status</dt>
        <dd data-testid="room-status">{full ? "Ready: 2 of 2 players" : "Waiting for opponent (1\u00a0of\u00a02)"}</dd>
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
      <div className="online-room__guide">
        <p role="status" data-testid="room-match-status">
          {full ? "Starting match…" : "Share the room code with your opponent."}
        </p>
        {full ? null : (
          <p className="online-room__hint" data-testid="room-rejoin-hint">
            You can return to the Lobby and rejoin this room using its Room Code.
          </p>
        )}
      </div>
      <div className="online-match__exits">
        {/* Keeps the room: a member comes back with the room code (joining again returns the same room). */}
        <BackToLobby testId="room-back-to-lobby" />
        <LeaveRoom
          roomId={roomId}
          forfeit={false}
          expectedMatchId={null}
          onLeft={(result) => {
            setRoom(result.room);
            if (result.match) setMatch(result.match);
          }}
        />
      </div>
    </section>
  );
}
