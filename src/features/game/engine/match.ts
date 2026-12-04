import type { CreateMatchInput, Match, PlayRoundInput, Round } from "../types/domain";
import { failure, isFailure, success, type DomainResult } from "./errors";
import { getMatchWinner, getRoundResult, isFiniteModeFinished, updateScore } from "./rules";
import { validateCompletionTimestamp, validateCreateMatchInput, validateMatch, validateRoundTimestamp } from "./validation";

function cloneMatchNestedState(match: Match): Pick<Match, "score" | "rounds"> {
  return {
    score: { ...match.score },
    rounds: match.rounds.map((round) => ({ ...round })),
  };
}

export function createMatch(input: CreateMatchInput): DomainResult<Match> {
  const validated = validateCreateMatchInput(input);
  if (isFailure(validated)) return validated;
  const value = validated.value;
  return success({
    id: value.id,
    mode: value.mode,
    difficulty: value.difficulty,
    opponentType: value.opponentType,
    targetWins: value.targetWins,
    status: "ready",
    score: { playerWins: 0, computerWins: 0, draws: 0 },
    rounds: [],
    winner: null,
    createdAt: value.createdAt,
    startedAt: null,
    completedAt: null,
  });
}

export function startMatch(match: Match, startedAt: number): DomainResult<Match> {
  const validationError = validateMatch(match);
  if (validationError) return { ok: false, error: validationError };
  if (match.status === "in_progress") return failure("INVALID_STATE_TRANSITION", "Match is already in progress.");
  if (match.status === "completed" || match.status === "abandoned") return failure("MATCH_ALREADY_FINISHED", "A terminal match cannot be started.");
  if (!Number.isFinite(startedAt) || startedAt < match.createdAt) return failure("INVALID_STATE_TRANSITION", "startedAt must be finite and no earlier than createdAt.");
  return success({ ...match, ...cloneMatchNestedState(match), status: "in_progress", startedAt });
}

export function playRound(match: Match, input: PlayRoundInput): DomainResult<Match> {
  const validationError = validateMatch(match);
  if (validationError) return { ok: false, error: validationError };
  if (match.status === "ready") return failure("MATCH_NOT_STARTED", "A match must be started before playing a round.");
  if (match.status === "completed" || match.status === "abandoned") return failure("MATCH_ALREADY_FINISHED", "A terminal match cannot accept a round.");
  if (!input || typeof input !== "object") {
    return failure("INVALID_STATE_TRANSITION", "Round input must be an object.");
  }
  if (typeof input.roundId !== "string" || input.roundId.trim().length === 0) {
    return failure("INVALID_STATE_TRANSITION", "Round ID must be non-empty after trimming.");
  }
  if (match.rounds.some((round) => round.id === input.roundId)) {
    return failure("INVALID_MATCH_STATE", "Round ID must be unique.");
  }
  const timestampError = validateRoundTimestamp(match, input.playedAt);
  if (timestampError) return { ok: false, error: timestampError };
  const roundResult = getRoundResult(input.playerMove, input.computerMove);
  if (isFailure(roundResult)) return roundResult;

  const round: Round = {
    id: input.roundId,
    roundNumber: match.rounds.length + 1,
    playerMove: input.playerMove as Round["playerMove"],
    computerMove: input.computerMove as Round["computerMove"],
    result: roundResult.value,
    playedAt: input.playedAt,
  };
  const score = updateScore(match.score, round.result);
  const completed = match.mode === "single" || isFiniteModeFinished({ mode: match.mode, score });
  const cloned = cloneMatchNestedState(match);
  const next: Match = {
    ...match,
    ...cloned,
    score,
    rounds: [...cloned.rounds, round],
    status: completed ? "completed" : "in_progress",
    winner: completed ? getMatchWinner({ ...match, score, status: "completed" }) : null,
    completedAt: completed ? input.playedAt : null,
  };
  const nextError = validateMatch(next);
  if (nextError) return { ok: false, error: nextError };
  return success(next);
}

export function isMatchFinished(match: Match): boolean {
  return match.status === "completed" || match.status === "abandoned";
}

export function completeMatch(match: Match, completedAt: number): DomainResult<Match> {
  const validationError = validateMatch(match);
  if (validationError) return { ok: false, error: validationError };
  if (match.status === "ready") return failure("MATCH_NOT_STARTED", "A match must be started before completion.");
  if (match.status === "completed" || match.status === "abandoned") return failure("MATCH_ALREADY_FINISHED", "A terminal match cannot be completed again.");
  if (match.mode !== "endless") return failure("INVALID_STATE_TRANSITION", "Only Endless matches may be manually completed.");
  const timestampError = validateCompletionTimestamp(match, completedAt);
  if (timestampError) return { ok: false, error: timestampError };
  const next: Match = { ...match, ...cloneMatchNestedState(match), status: "completed", winner: getMatchWinner({ ...match, status: "completed" }), completedAt };
  const nextError = validateMatch(next);
  if (nextError) return { ok: false, error: nextError };
  return success(next);
}

export function abandonMatch(match: Match, completedAt: number): DomainResult<Match> {
  const validationError = validateMatch(match);
  if (validationError) return { ok: false, error: validationError };
  if (match.status === "ready") return failure("MATCH_NOT_STARTED", "A match must be started before abandonment.");
  if (match.status === "completed" || match.status === "abandoned") return failure("MATCH_ALREADY_FINISHED", "A terminal match cannot be abandoned.");
  const timestampError = validateCompletionTimestamp(match, completedAt);
  if (timestampError) return { ok: false, error: timestampError };
  const next: Match = { ...match, ...cloneMatchNestedState(match), status: "abandoned", winner: null, completedAt };
  const nextError = validateMatch(next);
  if (nextError) return { ok: false, error: nextError };
  return success(next);
}

