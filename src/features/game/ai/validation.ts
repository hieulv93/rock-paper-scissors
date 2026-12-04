import type { Difficulty, Move } from "@/features/game/types/domain";
import { AIInputError } from "./errors";
import type { AiInput, CompletedPlayerMove, RandomSource } from "./types";

const DIFFICULTIES: readonly Difficulty[] = ["easy", "normal", "hard"];
const MOVES: readonly Move[] = ["rock", "paper", "scissors"];

function invalid(message: string): never {
  throw new AIInputError(message);
}

export function isMove(value: unknown): value is Move {
  return typeof value === "string" && MOVES.includes(value as Move);
}

function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === "string" && DIFFICULTIES.includes(value as Difficulty);
}

export function validateRandomSource(value: unknown): asserts value is RandomSource {
  if (typeof value !== "function") {
    invalid("random must be a function");
  }
}

export function validateHistory(value: unknown): asserts value is readonly CompletedPlayerMove[] {
  if (!Array.isArray(value)) {
    invalid("history must be an Array");
  }

  const history = value as unknown[];
  if (history.length === 0) {
    return;
  }

  for (let index = 0; index < history.length; index += 1) {
    const entry = history[index];
    if (entry === null || typeof entry !== "object") {
      invalid(`history[${index}] must be an object`);
    }

    const candidate = entry as { move?: unknown; roundNumber?: unknown };
    if (!isMove(candidate.move)) {
      invalid(`history[${index}].move is invalid`);
    }
    if (typeof candidate.roundNumber !== "number" || !Number.isInteger(candidate.roundNumber) || candidate.roundNumber <= 0) {
      invalid(`history[${index}].roundNumber must be a positive integer`);
    }
    if (index === 0 && candidate.roundNumber !== 1) {
      invalid("history must start at roundNumber 1");
    }
    if (index > 0) {
      const previous = history[index - 1] as { roundNumber: number };
      if (candidate.roundNumber !== previous.roundNumber + 1) {
        invalid("history round numbers must be sequential and ordered oldest to newest");
      }
    }
  }
}

export function validateAiInput(value: unknown): asserts value is AiInput {
  if (value === null || typeof value !== "object") {
    invalid("AI input must be an object");
  }

  const input = value as { difficulty?: unknown; history?: unknown; random?: unknown };
  if (!isDifficulty(input.difficulty)) {
    invalid("difficulty is invalid");
  }
  validateHistory(input.history);
  validateRandomSource(input.random);
}
