import type { Difficulty, Move } from "@/features/game/types/domain";
import { AIInputError } from "./errors";
import { AI_MEMORY_VERSION, type AiMemory } from "./memory";
import type { AiInput, RandomSource } from "./types";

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

export function validateMemory(value: unknown): asserts value is AiMemory {
  if (value === null || typeof value !== "object") {
    invalid("memory must be an object");
  }
  const memory = value as { version?: unknown; rounds?: unknown };
  if (memory.version !== AI_MEMORY_VERSION) {
    invalid("memory version is not supported");
  }
  if (!Array.isArray(memory.rounds)) {
    invalid("memory.rounds must be an Array");
  }
  const rounds = memory.rounds as unknown[];
  for (let index = 0; index < rounds.length; index += 1) {
    const entry = rounds[index];
    if (entry === null || typeof entry !== "object") {
      invalid(`memory.rounds[${index}] must be an object`);
    }
    const round = entry as { playerMove?: unknown; computerMove?: unknown };
    if (!isMove(round.playerMove)) {
      invalid(`memory.rounds[${index}].playerMove is invalid`);
    }
    if (!isMove(round.computerMove)) {
      invalid(`memory.rounds[${index}].computerMove is invalid`);
    }
  }
}

export function validateAiInput(value: unknown): asserts value is AiInput {
  if (value === null || typeof value !== "object") {
    invalid("AI input must be an object");
  }

  const input = value as { difficulty?: unknown; memory?: unknown; random?: unknown };
  if (!isDifficulty(input.difficulty)) {
    invalid("difficulty is invalid");
  }
  validateMemory(input.memory);
  validateRandomSource(input.random);
}
