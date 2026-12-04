import type { Move } from "@/features/game/types/domain";
import { AIInputError } from "./errors";
import type { RandomSource } from "./types";
import { validateRandomSource } from "./validation";

const MOVES: readonly Move[] = ["rock", "paper", "scissors"];

export function readRandomValue(random: RandomSource): number {
  validateRandomSource(random);
  const value = random();
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value >= 1) {
    throw new AIInputError("RandomSource must return a finite number in [0, 1)");
  }
  return value;
}

export function selectRandomMove(random: RandomSource): Move {
  const value = readRandomValue(random);
  if (value < 1 / 3) {
    return "rock";
  }
  if (value < 2 / 3) {
    return "paper";
  }
  return "scissors";
}

export function selectRandomCandidate(candidates: readonly Move[], random: RandomSource): Move {
  if (candidates.length === 0) {
    throw new AIInputError("At least one candidate is required");
  }
  const value = readRandomValue(random);
  return candidates[Math.floor(value * candidates.length)];
}

export function orderedMoves(): readonly Move[] {
  return MOVES;
}
