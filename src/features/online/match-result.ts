import { getRoundResult } from "@/features/game/engine/rules";
import type { Move } from "@/features/game/types/domain";
import type { MatchFormat } from "./room-code";
import type { MatchStateView } from "./server-api";

/**
 * Online adapter over the existing pure RPS rules (read-only reuse; Computer Mode is unchanged). Shared by client and
 * server code. The database decides every result (rps_round_winner_seat, rps_resolve_match_locked); the functions
 * here are the reference the database rules are checked against, seat 1 taking the engine's "player" side and seat 2
 * the "computer" side. The UI only ever displays the server's round and match winners.
 *
 * Online formats are a separate, versioned Online ruleset (PD-01, DOM-OPEN-01/03), not Computer Mode's Best of N.
 */
export type Seat = 1 | 2;
export type ViewerOutcome = "win" | "lose" | "draw";

/** Winner seat for (seat 1 move, seat 2 move) using getRoundResult(); null means draw. */
export function getWinnerSeat(seat1Move: Move, seat2Move: Move): Seat | null {
  const result = getRoundResult(seat1Move, seat2Move);
  if (!result.ok) throw new Error(result.error.code);
  if (result.value === "draw") return null;
  return result.value === "win" ? 1 : 2;
}

export type OnlineFormatRules = { targetWins: number; maxRounds: number };

/**
 * PD-01 Online formats. Single Round: one round decides (a Draw round is a Match Draw). Best of 3: at most 3 rounds,
 * first to 2 round wins. Best of 5: at most 5 rounds, first to 3. Mirrors rps_format_target_wins / _max_rounds.
 */
export function getOnlineFormatRules(format: MatchFormat): OnlineFormatRules {
  if (format === "best_of_3") return { targetWins: 2, maxRounds: 3 };
  if (format === "best_of_5") return { targetWins: 3, maxRounds: 5 };
  return { targetWins: 1, maxRounds: 1 };
}

export type OnlineMatchScore = {
  seat1Wins: number;
  seat2Wins: number;
  draws: number;
  roundsPlayed: number;
  completed: boolean;
  /** Set only when someone reached the target; a completed match without it is a Match Draw. */
  winnerSeat: Seat | null;
};

/**
 * Reference Online match scoring for a sequence of round winners (null = Draw round). A Draw round uses up a round
 * but awards no win. The match ends immediately when a seat reaches the target, or after the last allowed round (then
 * a Match Draw unless someone reached the target). Rounds after completion are rejected.
 */
export function scoreOnlineMatch(format: MatchFormat, roundWinners: ReadonlyArray<Seat | null>): OnlineMatchScore {
  const { targetWins, maxRounds } = getOnlineFormatRules(format);
  const score: OnlineMatchScore = { seat1Wins: 0, seat2Wins: 0, draws: 0, roundsPlayed: 0, completed: false, winnerSeat: null };
  for (const winner of roundWinners) {
    if (score.completed) throw new Error("MATCH_NOT_ACTIVE");
    if (winner === 1) score.seat1Wins += 1;
    else if (winner === 2) score.seat2Wins += 1;
    else score.draws += 1;
    score.roundsPlayed += 1;
    if (score.seat1Wins >= targetWins) score.winnerSeat = 1;
    else if (score.seat2Wins >= targetWins) score.winnerSeat = 2;
    score.completed = score.winnerSeat !== null || score.roundsPlayed >= maxRounds;
  }
  return score;
}

export type MatchPhase = "choose" | "waiting" | "completed";

/** A resolved round from the viewer's side. */
export type RoundViewModel = {
  round: number;
  outcome: ViewerOutcome;
  viewerMove: Move | null;
  opponentMove: Move | null;
};

export type MatchViewModel = {
  phase: MatchPhase;
  viewerSeat: Seat;
  opponentSeat: Seat;
  /** The viewer's own move for the current round: from the server, or the move this tab just submitted. */
  viewerMove: Move | null;
  /** The opponent's move for the current round: revealed only when the server reports the match completed. */
  opponentMove: Move | null;
  opponentSubmitted: boolean;
  /** Match outcome, from the server's winnerSeat only, never computed on the client. */
  outcome: ViewerOutcome | null;
  /** WS-04: format and round progress (a match without these fields is Single Round). */
  format: MatchFormat;
  multiRound: boolean;
  currentRound: number;
  maxRounds: number;
  targetWins: number;
  viewerWins: number;
  opponentWins: number;
  draws: number;
  /** Resolved rounds, oldest first, with both (now public) moves. */
  rounds: RoundViewModel[];
  lastRound: RoundViewModel | null;
};

const relative = (winnerSeat: Seat | null, viewerSeat: Seat): ViewerOutcome =>
  winnerSeat === null ? "draw" : winnerSeat === viewerSeat ? "win" : "lose";

export function toMatchViewModel(match: MatchStateView, localMove: Move | null = null): MatchViewModel {
  const viewerSeat = match.viewerSeat;
  const opponentSeat: Seat = viewerSeat === 1 ? 2 : 1;
  const completed = match.status === "completed";
  const revealed = completed ? match.moves ?? [] : [];
  const moveOf = (seat: Seat) => revealed.find((entry) => entry.seat === seat)?.move ?? null;

  const format: MatchFormat = match.matchFormat ?? "single";
  const rules = getOnlineFormatRules(format);
  const rounds: RoundViewModel[] = (match.rounds ?? []).map((round) => ({
    round: round.round,
    outcome: relative(round.winnerSeat, viewerSeat),
    viewerMove: round.moves.find((entry) => entry.seat === viewerSeat)?.move ?? null,
    opponentMove: round.moves.find((entry) => entry.seat === opponentSeat)?.move ?? null,
  }));
  const seatWins = (seat: Seat) => (seat === 1 ? match.seat1Wins : match.seat2Wins) ?? 0;

  return {
    phase: completed ? "completed" : match.viewerMoveSubmitted ? "waiting" : "choose",
    viewerSeat,
    opponentSeat,
    viewerMove: moveOf(viewerSeat) ?? match.viewerMove ?? (match.viewerMoveSubmitted ? localMove : null),
    opponentMove: completed ? moveOf(opponentSeat) : null,
    opponentSubmitted: completed || match.opponentMoveSubmitted,
    outcome: completed ? relative(match.winnerSeat, viewerSeat) : null,
    format,
    multiRound: format !== "single",
    currentRound: match.currentRound ?? 1,
    maxRounds: match.maxRounds ?? rules.maxRounds,
    targetWins: match.targetWins ?? rules.targetWins,
    viewerWins: seatWins(viewerSeat),
    opponentWins: seatWins(opponentSeat),
    draws: match.draws ?? 0,
    rounds,
    lastRound: rounds.at(-1) ?? null,
  };
}

export const MATCH_FORMAT_LABEL: Record<MatchFormat, string> = {
  single: "Single Round",
  best_of_3: "Best of 3",
  best_of_5: "Best of 5",
};
