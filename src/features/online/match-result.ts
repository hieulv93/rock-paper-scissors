import { getRoundResult } from "@/features/game/engine/rules";
import type { Move } from "@/features/game/types/domain";
import type { MatchStateView } from "./server-api";

/**
 * Online adapter over the existing pure RPS rules (read-only reuse; Computer Mode is unchanged). Shared by client and
 * server code. The database decides the result (rps_round_winner_seat, WS-03C); getWinnerSeat is the reference that
 * the database rule is checked against, seat 1 taking the engine's "player" side and seat 2 the "computer" side.
 * The UI only ever displays the server's winnerSeat.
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

export type MatchPhase = "choose" | "waiting" | "completed";

export type MatchViewModel = {
  phase: MatchPhase;
  viewerSeat: Seat;
  opponentSeat: Seat;
  /** The viewer's own move: from the server, or the move this tab just submitted. */
  viewerMove: Move | null;
  /** Revealed only when the server reports the match completed. */
  opponentMove: Move | null;
  opponentSubmitted: boolean;
  /** From the server's winnerSeat only, never computed on the client. */
  outcome: ViewerOutcome | null;
};

export function toMatchViewModel(match: MatchStateView, localMove: Move | null = null): MatchViewModel {
  const viewerSeat = match.viewerSeat;
  const opponentSeat: Seat = viewerSeat === 1 ? 2 : 1;
  const completed = match.status === "completed";
  const revealed = completed ? match.moves ?? [] : [];
  const moveOf = (seat: Seat) => revealed.find((entry) => entry.seat === seat)?.move ?? null;

  let outcome: ViewerOutcome | null = null;
  if (completed) outcome = match.winnerSeat === null ? "draw" : match.winnerSeat === viewerSeat ? "win" : "lose";

  return {
    phase: completed ? "completed" : match.viewerMoveSubmitted ? "waiting" : "choose",
    viewerSeat,
    opponentSeat,
    viewerMove: moveOf(viewerSeat) ?? match.viewerMove ?? (match.viewerMoveSubmitted ? localMove : null),
    opponentMove: completed ? moveOf(opponentSeat) : null,
    opponentSubmitted: completed || match.opponentMoveSubmitted,
    outcome,
  };
}
