export type Move = "rock" | "paper" | "scissors";
export type RoundResult = "win" | "lose" | "draw";
export type GameMode = "single" | "best_of_3" | "best_of_5" | "endless";
export type Difficulty = "easy" | "normal" | "hard";
export type OpponentType = "computer" | "human";
export type MatchStatus = "ready" | "in_progress" | "completed" | "abandoned";
export type MatchWinner = "player" | "computer" | null;

export interface MatchConfig {
  mode: GameMode;
  difficulty: Difficulty | null;
  opponentType: OpponentType;
  targetWins: number | null;
}

export interface MatchScore {
  playerWins: number;
  computerWins: number;
  draws: number;
}

export interface Round {
  id: string;
  roundNumber: number;
  playerMove: Move;
  computerMove: Move;
  result: RoundResult;
  playedAt: number;
}

export interface Match extends MatchConfig {
  id: string;
  status: MatchStatus;
  score: MatchScore;
  rounds: Round[];
  winner: MatchWinner;
  createdAt: number;
  startedAt: number | null;
  completedAt: number | null;
}

export interface CreateMatchInput extends MatchConfig {
  id: string;
  createdAt: number;
}

export interface PlayRoundInput {
  roundId: string;
  playedAt: number;
  playerMove: unknown;
  computerMove: unknown;
}
