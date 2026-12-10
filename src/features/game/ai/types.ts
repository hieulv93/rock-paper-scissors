import type { Difficulty, Move } from "@/features/game/types/domain";
import type { AiMemory } from "./memory";

export type RandomSource = () => number;

/**
 * Everything a strategy may see: the difficulty, the session's completed rounds (AI Memory) and a random source.
 * The current Player move is never part of the input.
 */
export interface AiInput {
  difficulty: Difficulty;
  memory: AiMemory;
  random: RandomSource;
}

export interface AiStrategy {
  chooseMove(input: AiInput): Move;
}
