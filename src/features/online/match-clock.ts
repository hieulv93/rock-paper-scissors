import type { MatchStateView } from "./server-api";

/**
 * Online MVP Phase 1: the display side of the shared match clock. The database decides every opening, deadline and
 * timeout; this module only turns its timestamps into what the player sees. Pure functions, no timers.
 */

/** The move countdown reaches zero this much early, so a tap on the last second still has time to travel. */
export const MOVE_SAFETY_MS = 300;

export type MatchClock = {
  /**
   * get-ready: before round 1 of the match. break: a result, or the notice that nobody played, is shown.
   * open: moves count. checking: the time is up; the server settles the round.
   */
  phase: "get-ready" | "break" | "open" | "checking";
  /** Whole seconds to show: until the round opens, or until its deadline. */
  secondsLeft: number;
  /** The round is being replayed because nobody played the first time. */
  replay: boolean;
  viewerReady: boolean;
  bothReady: boolean;
  opensAt: number;
};

/** The clock of a timed match at server time `now`; null when the server sent none (no clock, switched off, or over). */
export function toMatchClock(match: MatchStateView, now: number | null): MatchClock | null {
  if (match.status !== "in_progress" || !match.roundOpensAt || !match.roundDeadlineAt || now === null) return null;
  const opensAt = Date.parse(match.roundOpensAt);
  const closesAt = Date.parse(match.roundDeadlineAt) - MOVE_SAFETY_MS;
  if (Number.isNaN(opensAt) || Number.isNaN(closesAt)) return null;
  const replay = (match.roundAttempt ?? 1) > 1;
  const viewerReady = match.viewerReady === true;
  const waiting = now < opensAt;
  return {
    phase: waiting
      ? (match.currentRound ?? 1) === 1 && !replay
        ? "get-ready"
        : "break"
      : now < closesAt
        ? "open"
        : "checking",
    secondsLeft: Math.max(0, Math.ceil(((waiting ? opensAt : closesAt) - now) / 1000)),
    replay,
    viewerReady,
    bothReady: viewerReady && match.opponentReady === true,
    opensAt,
  };
}

/** "2:05" until `deadline`; "0:00" once it has passed; null without a deadline or server time. */
export function timeLeft(deadline: string | null | undefined, now: number | null): string | null {
  if (!deadline || now === null) return null;
  const seconds = Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000));
  return Number.isNaN(seconds) ? null : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** "00:24" since `from`, at most until `end`; null without server time. */
export function elapsedTime(from: string, end: string, now: number | null): string | null {
  if (now === null) return null;
  const seconds = Math.max(0, Math.floor((Math.min(now, Date.parse(end)) - Date.parse(from)) / 1000));
  if (Number.isNaN(seconds)) return null;
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** How far the server clock is ahead of this device's clock. `measured`: from a timed request, not only a guess. */
export type ClockOffset = { ms: number; measured: boolean };

/**
 * Updates the estimated offset from one response. The server read its clock somewhere between sending the request and
 * receiving the answer, so the true offset lies between the two bounds. An estimate inside them is kept (the countdown
 * does not jitter); otherwise the middle is taken, which corrects for half of the request time. Without `sentAt` (state
 * that came with the page) the estimate is late rather than early, and the first timed request replaces it.
 */
export function nextClockOffset(
  current: ClockOffset | null,
  serverNow: string,
  sentAt: number | null,
  receivedAt: number,
): ClockOffset | null {
  const server = Date.parse(serverNow);
  if (Number.isNaN(server)) return current;
  const low = server - receivedAt;
  if (sentAt === null) return current ?? { ms: low, measured: false };
  const high = server - sentAt;
  if (current?.measured && current.ms >= low && current.ms <= high) return current;
  return { ms: (low + high) / 2, measured: true };
}

/** How often the visible match page asks the server (Technical Design 9.4). */
export function matchPollMs(clock: MatchClock | null, viewerMoveSubmitted: boolean): number {
  if (!clock) return 2500;
  return clock.phase === "open" && !viewerMoveSubmitted ? 2000 : 1000;
}
