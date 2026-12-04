import type { CreateMatchInput, GameMode, Match, MatchConfig, MatchStatus, Round } from "../types/domain";
import { failure, success, type DomainError, type DomainResult } from "./errors";
import { getMatchWinner, getRoundResult, getTargetWins, isMove, isRoundResult, updateScore } from "./rules";

const modes: readonly GameMode[] = ["single", "best_of_3", "best_of_5", "endless"];
const statuses: readonly MatchStatus[] = ["ready", "in_progress", "completed", "abandoned"];
const difficulties = ["easy", "normal", "hard"] as const;
const opponents = ["computer", "human"] as const;

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function configurationError(message: string): DomainError {
  return { code: "INVALID_CONFIGURATION", message };
}

function matchStateError(message: string): DomainError {
  return { code: "INVALID_MATCH_STATE", message };
}

export function validateMatchConfig(config: unknown): DomainError | null {
  if (!config || typeof config !== "object") return configurationError("Match configuration must be an object.");
  const value = config as Partial<MatchConfig>;
  if (!modes.includes(value.mode as GameMode)) return configurationError("Match mode is invalid.");
  if (!opponents.includes(value.opponentType as (typeof opponents)[number])) return configurationError("Opponent type is invalid.");
  if (value.difficulty !== null && !difficulties.includes(value.difficulty as (typeof difficulties)[number])) {
    return configurationError("Difficulty is invalid.");
  }
  if (value.opponentType === "computer" && value.difficulty === null) {
    return configurationError("Computer matches require a difficulty.");
  }
  if (value.opponentType === "human" && value.difficulty !== null) {
    return configurationError("Human matches must not specify a difficulty.");
  }
  if (value.targetWins !== getTargetWins(value.mode as GameMode)) {
    return configurationError("Target wins do not match the selected game mode.");
  }
  return null;
}

function validateRound(round: unknown): string | null {
  if (!round || typeof round !== "object") return "Round must be an object.";
  const value = round as Partial<Round>;
  if (typeof value.id !== "string" || value.id.trim().length === 0) return "Round ID is invalid.";
  if (typeof value.roundNumber !== "number" || !Number.isInteger(value.roundNumber) || value.roundNumber < 1) return "Round number is invalid.";
  if (!isMove(value.playerMove) || !isMove(value.computerMove)) return "Round move is invalid.";
  if (!isRoundResult(value.result)) return "Round result is invalid.";
  if (!isFiniteNumber(value.playedAt)) return "Round timestamp is invalid.";
  return null;
}

function validateTimestampOrdering(match: Match): string | null {
  if (!isFiniteNumber(match.createdAt)) return "createdAt must be a finite number.";
  if (match.status === "ready") {
    if (match.startedAt !== null || match.completedAt !== null) return "Ready timestamps must be null.";
    return null;
  }
  if (!isFiniteNumber(match.startedAt)) return "Started matches require a finite startedAt.";
  if (match.createdAt > match.startedAt) return "createdAt must be less than or equal to startedAt.";

  let previousPlayedAt: number | null = null;
  for (const round of match.rounds) {
    if (round.playedAt < match.startedAt) return "Round playedAt must not precede startedAt.";
    if (previousPlayedAt !== null && round.playedAt < previousPlayedAt) return "Round timestamps must be non-decreasing.";
    previousPlayedAt = round.playedAt;
  }

  if (match.status === "in_progress") {
    if (match.completedAt !== null) return "In-progress completedAt must be null.";
    return null;
  }
  if (!isFiniteNumber(match.completedAt)) return "Terminal matches require a finite completedAt.";
  if (match.startedAt > match.completedAt) return "startedAt must be less than or equal to completedAt.";
  if (previousPlayedAt !== null && previousPlayedAt > match.completedAt) return "The final round must not follow completedAt.";
  return null;
}

export function validateMatch(match: unknown): DomainError | null {
  if (!match || typeof match !== "object") return matchStateError("Match must be an object.");
  const value = match as Partial<Match>;
  if (typeof value.id !== "string" || value.id.trim().length === 0) return matchStateError("Match ID is invalid.");
  if (validateMatchConfig(value)) return matchStateError("Match configuration is invalid.");
  if (!statuses.includes(value.status as MatchStatus)) return matchStateError("Match status is invalid.");
  if (!value.score || typeof value.score !== "object") return matchStateError("Match score is invalid.");
  const score = value.score;
  if (!Number.isInteger(score.playerWins) || score.playerWins < 0 ||
      !Number.isInteger(score.computerWins) || score.computerWins < 0 ||
      !Number.isInteger(score.draws) || score.draws < 0) {
    return matchStateError("Score counters must be non-negative integers.");
  }
  if (!Array.isArray(value.rounds)) return matchStateError("Match rounds must be an array.");
  if (value.rounds.length !== score.playerWins + score.computerWins + score.draws) {
    return matchStateError("Round count and score counters are inconsistent.");
  }

  const ids = new Set<string>();
  for (let index = 0; index < value.rounds.length; index += 1) {
    const round = value.rounds[index];
    const error = validateRound(round);
    if (error) return matchStateError(error);
    if ((round as Round).roundNumber !== index + 1) return matchStateError("Round numbers must be sequential.");
    if (ids.has((round as Round).id)) return matchStateError("Round IDs must be unique.");
    ids.add((round as Round).id);
  }

  if (value.winner !== null && value.winner !== "player" && value.winner !== "computer") return matchStateError("Winner is invalid.");
  if ((value.status === "ready" || value.status === "in_progress" || value.status === "abandoned") && value.winner !== null) {
    return matchStateError("Non-completed matches must have a null winner.");
  }
  if (value.status === "ready" && value.rounds.length !== 0) return matchStateError("Ready matches cannot contain rounds.");
  if (value.status === "ready" && (score.playerWins !== 0 || score.computerWins !== 0 || score.draws !== 0)) {
    return matchStateError("Ready matches must have a zero score.");
  }
  const historyError = validateRoundHistory(value as Match);
  if (historyError) return matchStateError(historyError);

  const timestampError = validateTimestampOrdering(value as Match);
  if (timestampError) return matchStateError(timestampError);
  if (value.status === "completed" && value.winner !== getMatchWinner(value as Match)) {
    return matchStateError("Completed winner does not agree with the final result.");
  }
  return null;
}

export function validateCreateMatchInput(input: unknown): DomainResult<CreateMatchInput> {
  if (!input || typeof input !== "object") return failure("INVALID_CONFIGURATION", "Match creation input must be an object.");
  const value = input as Partial<CreateMatchInput>;
  const configError = validateMatchConfig(value);
  if (configError) return { ok: false, error: configError };
  if (typeof value.id !== "string" || value.id.trim().length === 0) return failure("INVALID_CONFIGURATION", "Match ID must be non-empty after trimming.");
  if (!isFiniteNumber(value.createdAt)) return failure("INVALID_CONFIGURATION", "createdAt must be finite.");
  return success(value as CreateMatchInput);
}

function validateRoundHistory(match: Match): string | null {
  let reconstructed = { playerWins: 0, computerWins: 0, draws: 0 };
  let firstWinningRound = -1;
  let firstWinningSide: "player" | "computer" | null = null;
  const target = getTargetWins(match.mode);

  for (let index = 0; index < match.rounds.length; index += 1) {
    const round = match.rounds[index];
    const expectedResult = getRoundResult(round.playerMove, round.computerMove);
    if (!expectedResult.ok || expectedResult.value !== round.result) return "Round result does not match its moves.";
    reconstructed = updateScore(reconstructed, round.result);

    if (target !== null && firstWinningRound === -1 &&
        (reconstructed.playerWins >= target || reconstructed.computerWins >= target)) {
      firstWinningRound = index;
      firstWinningSide = reconstructed.playerWins >= target ? "player" : "computer";
    }
  }

  if (reconstructed.playerWins !== match.score.playerWins ||
      reconstructed.computerWins !== match.score.computerWins ||
      reconstructed.draws !== match.score.draws) {
    return "Stored score does not match the Round history.";
  }

  if (match.mode === "single") {
    if (match.status === "completed" && match.rounds.length !== 1) return "Completed Single Round matches require exactly one Round.";
    if (match.status !== "completed" && match.rounds.length !== 0) return "Single Round cannot contain rounds before completion.";
    return null;
  }

  if (target === null) return null;
  if (match.status === "completed") {
    if (firstWinningRound === -1 || firstWinningRound !== match.rounds.length - 1 || firstWinningSide === null) {
      return "A completed finite match must end on the first winning Round.";
    }
    const playerReached = match.score.playerWins >= target;
    const computerReached = match.score.computerWins >= target;
    if (playerReached === computerReached) return "Exactly one side must reach the finite target.";
  } else if (firstWinningRound !== -1) {
    return "Finite matches cannot contain rounds after reaching their target.";
  }

  return null;
}

export function validateRoundTimestamp(match: Match, playedAt: unknown): DomainError | null {
  if (!isFiniteNumber(playedAt)) return { code: "INVALID_STATE_TRANSITION", message: "playedAt must be finite." };
  if (playedAt < match.startedAt!) return { code: "INVALID_STATE_TRANSITION", message: "playedAt must not precede startedAt." };
  const previous = match.rounds.at(-1)?.playedAt;
  if (previous !== undefined && playedAt < previous) return { code: "INVALID_STATE_TRANSITION", message: "Round timestamps must be non-decreasing." };
  return null;
}

export function validateCompletionTimestamp(match: Match, completedAt: unknown): DomainError | null {
  if (!isFiniteNumber(completedAt)) return { code: "INVALID_STATE_TRANSITION", message: "completedAt must be finite." };
  if (completedAt < match.createdAt || completedAt < match.startedAt!) return { code: "INVALID_STATE_TRANSITION", message: "completedAt must not precede match timestamps." };
  const previous = match.rounds.at(-1)?.playedAt;
  if (previous !== undefined && previous > completedAt) return { code: "INVALID_STATE_TRANSITION", message: "completedAt must not precede the final round." };
  return null;
}
