import type { Difficulty, Move } from "@/features/game/types/domain";

export type RandomSource = () => number;

export interface CompletedPlayerMove {
  move: Move;
  roundNumber: number;
}

export interface AiInput {
  difficulty: Difficulty;
  history: readonly CompletedPlayerMove[];
  random: RandomSource;
}

export interface AiStrategy {
  chooseMove(input: AiInput): Move;
}
