export type {
  CreateMatchInput,
  Difficulty,
  GameMode,
  Match,
  MatchConfig,
  MatchScore,
  MatchStatus,
  MatchWinner,
  Move,
  OpponentType,
  PlayRoundInput,
  Round,
  RoundResult,
} from "../types/domain";
export type { DomainError, DomainErrorCode, DomainResult } from "./errors";
export { abandonMatch, completeMatch, createMatch, isMatchFinished, playRound, startMatch } from "./match";
export { getMatchWinner, getRoundResult, updateScore } from "./rules";
