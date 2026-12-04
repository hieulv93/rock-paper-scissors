import type { GameMode, Match, MatchScore, MatchWinner, Move, RoundResult } from "../types/domain";
import { failure, success, type DomainResult } from "./errors";

const validMoves: readonly Move[] = ["rock", "paper", "scissors"];

export function isMove(value: unknown): value is Move {
  return typeof value === "string" && validMoves.includes(value as Move);
}

export function isRoundResult(value: unknown): value is RoundResult {
  return value === "win" || value === "lose" || value === "draw";
}

export function getRoundResult(playerMove: unknown, computerMove: unknown): DomainResult<RoundResult> {
  if (!isMove(playerMove) || !isMove(computerMove)) {
    return failure("INVALID_MOVE", "Both moves must be rock, paper, or scissors.");
  }
  if (playerMove === computerMove) return success("draw");
  const playerWins =
    (playerMove === "rock" && computerMove === "scissors") ||
    (playerMove === "scissors" && computerMove === "paper") ||
    (playerMove === "paper" && computerMove === "rock");
  return success(playerWins ? "win" : "lose");
}

export function updateScore(score: MatchScore, result: RoundResult): MatchScore {
  if (result === "win") return { ...score, playerWins: score.playerWins + 1 };
  if (result === "lose") return { ...score, computerWins: score.computerWins + 1 };
  return { ...score, draws: score.draws + 1 };
}

export function getTargetWins(mode: GameMode): number | null {
  if (mode === "single") return 1;
  if (mode === "best_of_3") return 2;
  if (mode === "best_of_5") return 3;
  return null;
}

export function isFiniteModeFinished(match: Pick<Match, "mode" | "score">): boolean {
  if (match.mode === "single") return match.score.playerWins + match.score.computerWins + match.score.draws >= 1;
  const target = getTargetWins(match.mode);
  return target !== null && (match.score.playerWins >= target || match.score.computerWins >= target);
}

export function getMatchWinner(match: Pick<Match, "mode" | "status" | "score">): MatchWinner {
  if (match.status !== "completed") return null;
  if (match.score.playerWins > match.score.computerWins) return "player";
  if (match.score.computerWins > match.score.playerWins) return "computer";
  return null;
}
