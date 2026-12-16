import { getRoundResult } from "@/features/game/engine/rules";
import type { Move } from "@/features/game/types/domain";
import type { MatchFormat } from "./room-code";
import type { MatchStage, MatchStateView } from "./server-api";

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
 * PD-01 Online formats. Single Round: one round decides (a Draw round is a Match Draw). Best of 3: at most 3 Main
 * Rounds, first to 2 round wins. Best of 5: at most 5 Main Rounds, first to 3. Mirrors rps_format_target_wins /
 * _max_rounds. Best of 3 / Best of 5 continue with a Tie-break when the Main Rounds end without a winner.
 */
export function getOnlineFormatRules(format: MatchFormat): OnlineFormatRules {
  if (format === "best_of_3") return { targetWins: 2, maxRounds: 3 };
  if (format === "best_of_5") return { targetWins: 3, maxRounds: 5 };
  return { targetWins: 1, maxRounds: 1 };
}

export type OnlineMatchScore = {
  /** Main Round wins and Draws. A Tie-break round never changes them. */
  seat1Wins: number;
  seat2Wins: number;
  draws: number;
  /** Every resolved round, Main Rounds and Tie-break rounds. */
  roundsPlayed: number;
  mainRoundsPlayed: number;
  /** "tiebreak" once all Main Rounds are consumed without the target (Best of 3 / Best of 5 only). */
  phase: MatchStage;
  tiebreakRounds: number;
  tiebreakDraws: number;
  completed: boolean;
  /** The match winner. A completed match without one is a Single Round Match Draw (never Best of 3 / Best of 5). */
  winnerSeat: Seat | null;
};

/**
 * Reference Online match scoring for a sequence of round winners (null = Draw round), mirroring
 * rps_resolve_match_locked. Main Rounds: a Draw consumes a Main Round without a win; reaching the target ends the
 * match immediately. After the last Main Round without a winner, Single Round is a Match Draw and Best of 3 / Best of
 * 5 enter Tie-break: no round limit, a Tie-break Draw is followed by another Tie-break round, and the first Tie-break
 * round win decides the match. Rounds after completion are rejected.
 */
export function scoreOnlineMatch(format: MatchFormat, roundWinners: ReadonlyArray<Seat | null>): OnlineMatchScore {
  const { targetWins, maxRounds } = getOnlineFormatRules(format);
  const score: OnlineMatchScore = {
    seat1Wins: 0,
    seat2Wins: 0,
    draws: 0,
    roundsPlayed: 0,
    mainRoundsPlayed: 0,
    phase: "main",
    tiebreakRounds: 0,
    tiebreakDraws: 0,
    completed: false,
    winnerSeat: null,
  };
  for (const winner of roundWinners) {
    if (score.completed) throw new Error("MATCH_NOT_ACTIVE");
    score.roundsPlayed += 1;

    if (score.phase === "tiebreak") {
      score.tiebreakRounds += 1;
      if (winner === null) score.tiebreakDraws += 1;
      else {
        score.winnerSeat = winner;
        score.completed = true;
      }
      continue;
    }

    score.mainRoundsPlayed += 1;
    if (winner === 1) score.seat1Wins += 1;
    else if (winner === 2) score.seat2Wins += 1;
    else score.draws += 1;
    if (score.seat1Wins >= targetWins) score.winnerSeat = 1;
    else if (score.seat2Wins >= targetWins) score.winnerSeat = 2;

    if (score.winnerSeat !== null) score.completed = true;
    else if (score.mainRoundsPlayed >= maxRounds) {
      if (format === "single") score.completed = true;
      else score.phase = "tiebreak";
    }
  }
  return score;
}

/**
 * cancelled: nobody played twice in a row (Phase 1). unsupported: a status this page does not know (a newer release);
 * it must never be taken for "choose a move".
 */
export type MatchPhase = "choose" | "waiting" | "completed" | "cancelled" | "unsupported";

/** A resolved round from the viewer's side. */
export type RoundViewModel = {
  /** Sequence number across the match (Main Rounds, then Tie-break rounds). */
  round: number;
  /** Main Round or Tie-break round, and its number within that type (Round 2, Tie-break 1, …). */
  type: MatchStage;
  typeRound: number;
  outcome: ViewerOutcome;
  viewerMove: Move | null;
  opponentMove: Move | null;
  /** Phase 1: who did not play in time (and lost the round); null when both played. */
  timedOut: "viewer" | "opponent" | null;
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
  /** Main Rounds or Tie-break (stays "tiebreak" when the match was decided there). */
  stage: MatchStage;
  /** Resolved Main Rounds. */
  mainRoundsPlayed: number;
  /** The Tie-break round being played (the deciding one once completed); null during the Main Rounds. */
  tiebreakRound: number | null;
  tiebreakDraws: number;
  /** Main Round wins and Draws, viewer-relative. */
  viewerWins: number;
  opponentWins: number;
  draws: number;
  /** Resolved rounds, oldest first, with both (now public) moves. */
  rounds: RoundViewModel[];
  lastRound: RoundViewModel | null;
  /** WS-06: set when the match ended because a player left the room (the other player won by forfeit). */
  forfeit: { leaverSeat: Seat; byViewer: boolean } | null;
  /** Phase 1: set when the match ended because one player missed two rounds in a row. */
  lostByTimeouts: "viewer" | "opponent" | null;
};

/**
 * WS-06: how a seat is named to players. Seat 1 is always the room creator (Host), seat 2 the player who joined
 * (Guest), also in a rematch; no account data is involved.
 */
export const SEAT_ROLE_LABEL: Record<Seat, string> = { 1: "Host (P1)", 2: "Guest (P2)" };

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
  const maxRounds = match.maxRounds ?? rules.maxRounds;
  const currentRound = match.currentRound ?? 1;
  // Rounds beyond the Main Rounds can only be Tie-break rounds (fallback for a payload without the type fields).
  const typeOf = (round: number): MatchStage => (format !== "single" && round > maxRounds ? "tiebreak" : "main");
  const rounds: RoundViewModel[] = (match.rounds ?? []).map((round) => {
    const type = round.roundType ?? typeOf(round.round);
    return {
      round: round.round,
      type,
      typeRound: round.typeRound ?? (type === "tiebreak" ? round.round - maxRounds : round.round),
      outcome: relative(round.winnerSeat, viewerSeat),
      viewerMove: round.moves.find((entry) => entry.seat === viewerSeat)?.move ?? null,
      opponentMove: round.moves.find((entry) => entry.seat === opponentSeat)?.move ?? null,
      timedOut: round.timedOutSeat ? (round.timedOutSeat === viewerSeat ? "viewer" : "opponent") : null,
    };
  });
  const stage = match.phase ?? typeOf(currentRound);
  const seatWins = (seat: Seat) => (seat === 1 ? match.seat1Wins : match.seat2Wins) ?? 0;

  const playing = match.status === "ready" || match.status === "in_progress";

  return {
    phase: completed
      ? "completed"
      : match.status === "cancelled"
        ? "cancelled"
        : !playing
          ? "unsupported"
          : match.viewerMoveSubmitted
            ? "waiting"
            : "choose",
    viewerSeat,
    opponentSeat,
    viewerMove: moveOf(viewerSeat) ?? match.viewerMove ?? (match.viewerMoveSubmitted ? localMove : null),
    opponentMove: completed ? moveOf(opponentSeat) : null,
    opponentSubmitted: completed || match.opponentMoveSubmitted,
    outcome: completed ? relative(match.winnerSeat, viewerSeat) : null,
    format,
    multiRound: format !== "single",
    currentRound,
    maxRounds,
    targetWins: match.targetWins ?? rules.targetWins,
    stage,
    mainRoundsPlayed: match.mainRoundsPlayed ?? rounds.filter((round) => round.type === "main").length,
    tiebreakRound: stage === "tiebreak" ? (match.tiebreakRound ?? currentRound - maxRounds) : null,
    tiebreakDraws: match.tiebreakDraws ?? 0,
    viewerWins: seatWins(viewerSeat),
    opponentWins: seatWins(opponentSeat),
    draws: match.draws ?? 0,
    rounds,
    lastRound: rounds.at(-1) ?? null,
    forfeit:
      completed && match.endReason === "forfeit" && match.forfeitedSeat
        ? { leaverSeat: match.forfeitedSeat, byViewer: match.forfeitedSeat === viewerSeat }
        : null,
    lostByTimeouts:
      completed && match.endReason === "timeout" ? (match.winnerSeat === viewerSeat ? "opponent" : "viewer") : null,
  };
}

export const MATCH_FORMAT_LABEL: Record<MatchFormat, string> = {
  single: "Single Round",
  best_of_3: "Best of 3",
  best_of_5: "Best of 5",
};
