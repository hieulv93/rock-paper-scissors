"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { timeLeft } from "../match-clock";
import { MATCH_FORMAT_LABEL, SEAT_ROLE_LABEL } from "../match-result";
import type { MatchStateView, RoomStateView, RoomSyncView } from "../server-api";
import { BackToLobby } from "./back-to-lobby";
import { LeaveRoom, useLeaveToLobby } from "./leave-room";
import { roomErrorMessage } from "./messages";
import { OnlineErrorScreen } from "./online-error-screen";
import { OnlineMatch } from "./online-match";
import { usePresenceActivity, usePresencePlace } from "./presence-provider";
import { useServerTime } from "./use-server-time";

// The match starts with a 3-second countdown, so the waiting player must learn of the opponent quickly. Like the approved
// life of a waiting room, the fast interval lasts 3 minutes; afterwards every third tick asks, as before.
const POLL_MS = 1000;
const FAST_POLLS = 180;
const START_RETRY_MS = 3000;
/** Room sync (Phase 2) while the player waits alone; with two players it is POLL_MS. */
const SYNC_ALONE_MS = 2000;
/** How long "Room closed" stays when nobody joined in time, before the Lobby opens by itself. */
const EXPIRED_NOTICE_MS = 2000;

type MatchResponse = { match?: MatchStateView | null; error?: { code?: string } };
type RoomResponse = { room?: RoomStateView; error?: { code?: string } };
type SyncResponse = Partial<RoomSyncView> & { error?: { code?: string } };

/**
 * WS-02 room view, extended by WS-03D. Shows the persisted, server-authoritative room state and re-reads it
 * periodically until the match exists, so both members converge on the same stateVersion. Access loss (401/404) stops
 * polling and hides the room.
 *
 * When the room is full, the room's existing match (active or completed) is recovered first; only when the room has
 * none is the idempotent start called. Both players therefore land on the same match, and reopening the room after
 * the result never starts another one.
 *
 * WS-06: a member can leave the room explicitly ("Leave room"); the room is then closed for good and the player who left
 * goes straight to the Lobby (useLeaveToLobby). A closed room never starts a match: re-entry shows its last match (e.g.
 * the forfeit result) or, without one, that the room is closed.
 *
 * Online MVP Phase 2: a room with a lifecycle (`syncRequired`) is asked through the sync route instead of the two reads
 * and the start above. That request is the player's proof of being connected, and the server starts the match with it. The
 * page shows when the room closes and whether the opponent is reconnecting. A player who was away too long has lost the
 * seat: the page says so, and only the Rejoin button (a normal join) brings them back, never a repeated sync.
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
  // Phase 2: the server runs the lifecycle for this room now.
  const timed = room.syncRequired === true;
  const [removed, setRemoved] = useState(false);
  const [rejoining, setRejoining] = useState(false);
  const [rejoinError, setRejoinError] = useState<string | null>(null);
  const { now, observe } = useServerTime(initialRoom.serverNow, timed && !match && !closed && !removed && !lost);
  // The opponent lost the seat while this player was watching; said until somebody joins.
  const [opponentDropped, setOpponentDropped] = useState(false);
  const { leaving, onLeavingChange, finishLeaving } = useLeaveToLobby();
  const [wasFull, setWasFull] = useState(full);
  if (wasFull !== full) {
    setWasFull(full);
    setOpponentDropped(!full && !closed);
  }
  usePresencePlace(match ? null : "room"); // with a match, OnlineMatch knows whether it is still being played
  usePresenceActivity(`${roomId}:${room.status}`);

  useEffect(() => {
    if (lost || match || closed || timed || leaving) return;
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
  }, [roomId, lost, match, closed, timed, leaving]);

  const sync = useCallback(
    async (isCurrent: () => boolean) => {
      const sentAt = Date.now();
      const response = await fetch(`/api/online/rooms/${roomId}/sync`, { method: "POST", cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as SyncResponse;
      if (!isCurrent()) return;
      if (response.ok && payload.removed) setRemoved(true);
      else if (response.ok && payload.room) {
        const next = payload.room;
        observe(next.serverNow, sentAt);
        setRoom((current) => (next.stateVersion >= current.stateVersion ? next : current));
        if (payload.match) setMatch(payload.match);
      }
      // This page showed the room to a member, so "not found" means that the seat is gone.
      else if (response.status === 404) setRemoved(true);
      else if (response.status === 401) setLost(roomErrorMessage(payload.error?.code));
    },
    [observe, roomId],
  );

  // Phase 2: at once when the page opens, becomes visible or is online again, then at short intervals.
  useEffect(() => {
    if (!timed || lost || match || closed || removed || leaving) return;
    let cancelled = false;
    const ask = () => {
      // Transient network failure: keep the last state; the next request tries again.
      sync(() => !cancelled).catch(() => undefined);
    };
    const askIfVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    const timer = window.setInterval(ask, full ? POLL_MS : SYNC_ALONE_MS);
    document.addEventListener("visibilitychange", askIfVisible);
    window.addEventListener("online", ask);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", askIfVisible);
      window.removeEventListener("online", ask);
    };
  }, [timed, lost, match, closed, removed, leaving, full, sync]);

  /** Phase 2: back into the room after losing the seat: a normal join with the code this page already knows. */
  async function rejoin() {
    if (rejoining) return;
    setRejoining(true);
    setRejoinError(null);
    try {
      const response = await fetch("/api/online/rooms/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: room.joinCode }),
      });
      const payload = (await response.json().catch(() => ({}))) as RoomResponse;
      if (response.ok && payload.room) {
        setRoom(payload.room);
        setRemoved(false);
      } else setRejoinError(roomErrorMessage(payload.error?.code));
    } catch {
      setRejoinError("Connection problem. Please try again.");
    } finally {
      setRejoining(false);
    }
  }

  // Full room without a known match: recover the room's match, or start it (idempotent) if there is none yet.
  useEffect(() => {
    if (!full || match || lost || timed || leaving) return;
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
  }, [full, match, lost, roomId, timed, leaving]);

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

  // Nobody joined in time (the server closed the room): back to the Lobby after a short notice. Leaving the page stops it;
  // the room is replaced in the history, so Back does not lead to it again.
  const router = useRouter();
  const waitingExpired = closed && room.closeReason === "waiting_expired" && !match && !lost && !removed;
  useEffect(() => {
    if (!waitingExpired) return;
    const timer = window.setTimeout(() => router.replace("/online"), EXPIRED_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [waitingExpired, router]);

  if (lost) {
    return <OnlineErrorScreen message={lost} />;
  }

  // The page background (Computer Mode's artwork) is rendered by RoomScreen for the Private Room and the match.
  // WS-05: an accepted rematch opens its new match (same room) in place of the completed one.
  if (match) return <OnlineMatch key={match.matchId} initialMatch={match} onOpenMatch={setMatch} />;

  if (removed) {
    return (
      <section aria-label="Disconnected from room" className="online-card online-card--room" data-testid="room-removed">
        <h2 className="online-subheading">Disconnected</h2>
        <p className="online-note" role="status">
          You were away for too long and lost your seat in this room. You can rejoin while the room is open and has a free seat.
        </p>
        <button type="button" className="online-button" disabled={rejoining} onClick={() => void rejoin()} data-testid="room-rejoin">
          {rejoining ? "Rejoining…" : "Rejoin room"}
        </button>
        {rejoinError ? (
          <p role="alert" className="online-error" data-testid="room-rejoin-error">
            {rejoinError}
          </p>
        ) : null}
        <BackToLobby testId="room-back-to-lobby" />
      </section>
    );
  }

  if (closed) {
    const expired = room.closeReason === "retention_expired";
    return (
      <section aria-label="Room closed" className="online-card online-card--room" data-testid="room-closed">
        <h2 className="online-subheading">Room closed</h2>
        <p className="online-note" role="status" data-testid="room-closed-reason">
          {waitingExpired
            ? "Nobody joined in time."
            : room.closeReason === "match_cancelled"
            ? "The match was cancelled because nobody played."
            : expired
            ? "The room's 3 minutes are over."
            : room.closedBySeat === room.viewerSeat
            ? "You left this room."
            : `${room.closedBySeat ? SEAT_ROLE_LABEL[room.closedBySeat] : "A player"} left this room.`}{" "}
          {waitingExpired
            ? "Returning to the Lobby…"
            : expired
            ? "Create a new room in the Lobby to get a new room code."
            : "It is closed and cannot be played again."}
        </p>
        {waitingExpired ? null : <BackToLobby testId="room-back-to-lobby" />}
      </section>
    );
  }

  // The second player stops the waiting time.
  const closesIn = timed && !full ? timeLeft(room.expiresAt, now) : null;
  const opponentAway = full && room.opponentConnection === "reconnecting";

  return (
    <section aria-label="Room state" className="online-card online-card--room" data-testid="room-state">
      <h2 className="online-subheading">Private room</h2>
      <dl className="online-facts">
        <dt>Room code</dt>
        <dd>
          <code data-testid="room-code">{room.joinCode}</code>
        </dd>
        <dt>Format</dt>
        <dd data-testid="room-format">{MATCH_FORMAT_LABEL[room.matchFormat ?? "single"]}</dd>
        <dt>Status</dt>
        <dd>
          <span className="online-state-badge" data-testid="room-status">
            {full ? "Ready: 2 of 2 players" : "Waiting (1\u00a0of\u00a02)"}
          </span>
        </dd>
        {closesIn ? (
          <>
            <dt>Room closes in</dt>
            <dd role="timer" aria-live="off" className="online-room__countdown" data-testid="room-expiry">
              {closesIn}
            </dd>
          </>
        ) : null}
        <dt>Your seat</dt>
        <dd data-testid="room-seat">Player {room.viewerSeat}</dd>
      </dl>
      {/* Alone, "Your seat" already says it. */}
      {full ? (
        <ul className="flex flex-col gap-1" data-testid="room-members">
          {room.members.map((member) => (
            <li key={member.seat}>
              Player {member.seat}
              {member.isViewer ? " (you)" : " (opponent)"}
            </li>
          ))}
        </ul>
      ) : null}
      {opponentDropped ? (
        <div className="online-room__host" role="status" data-testid="room-opponent-dropped">
          <svg viewBox="0 0 32 26" aria-hidden="true" className="online-room__crown">
            <path d="M3 7l7 6 6-11 6 11 7-6-3 13H6z" />
            <path d="M6 24h20" />
          </svg>
          <div>
            <p className="online-room__host-title">You are the Host</p>
            <p>Opponent disconnected. Share room code to invite them back.</p>
          </div>
        </div>
      ) : (
        <div className="online-room__guide">
          <p role="status" data-testid="room-match-status">
            {opponentAway
              ? "Your opponent is reconnecting…"
              : full
                ? "Starting match…"
                : "Share the room code with your opponent."}
          </p>
          {opponentAway ? (
            <p className="online-room__hint" data-testid="room-opponent-away">
              The match starts as soon as they are back. They lose the seat in {timeLeft(room.opponentReconnectBy, now) ?? "15 seconds"}.
            </p>
          ) : null}
          {full ? null : (
            <p className="online-room__hint" data-testid="room-rejoin-hint">
              {timed
                ? "You can return to this room from the Lobby until it closes."
                : "You can return to the Lobby and rejoin this room using its Room Code."}
            </p>
          )}
        </div>
      )}
      <div className="online-match__exits">
        <LeaveRoom
          roomId={roomId}
          forfeit={false}
          expectedMatchId={null}
          // Keeps the room: a member comes back with the room code (joining again returns the same room).
          otherAction={<BackToLobby testId="room-back-to-lobby" />}
          leaving={leaving}
          onLeavingChange={onLeavingChange}
          onLeft={(result) =>
            finishLeaving(result, () => {
              setRoom(result.room);
              if (result.match) setMatch(result.match);
            })
          }
        />
      </div>
    </section>
  );
}
