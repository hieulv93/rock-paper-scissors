import type { Move } from "@/features/game/types/domain";

/**
 * AI Session Memory: the completed rounds the Computer has observed in the current play session, independent of any
 * Match. It holds moves only (no identity or personal data). Frequencies, transitions and prediction accuracy are
 * derived from these rounds by the strategies, so the memory can never disagree with itself.
 *
 * Values are immutable: every operation returns a new memory.
 */
export const AI_MEMORY_VERSION = 1;
/** Oldest rounds are dropped beyond this many, so memory stays small and recent behaviour dominates. */
export const AI_MEMORY_CAPACITY = 100;

export interface AiMemoryRound {
  /** The Player's move of a completed round. */
  playerMove: Move;
  /** The Computer's move of that round (needed to learn how the Player reacts to the Computer). */
  computerMove: Move;
}

export interface AiMemory {
  readonly version: typeof AI_MEMORY_VERSION;
  /** Oldest first. */
  readonly rounds: readonly AiMemoryRound[];
}

const MOVES: readonly Move[] = ["rock", "paper", "scissors"];
const isMove = (value: unknown): value is Move => typeof value === "string" && MOVES.includes(value as Move);

export function createEmptyAiMemory(): AiMemory {
  return { version: AI_MEMORY_VERSION, rounds: [] };
}

/** Returns a new memory with one completed round appended (capacity-limited). */
export function appendAiMemoryRound(memory: AiMemory, round: AiMemoryRound): AiMemory {
  const rounds = [...memory.rounds, { playerMove: round.playerMove, computerMove: round.computerMove }];
  return { version: AI_MEMORY_VERSION, rounds: rounds.slice(-AI_MEMORY_CAPACITY) };
}

/**
 * Versioned, JSON-safe snapshot for a future account-backed store (load on login, save after play, restore on another
 * device). Guest memory is never written to browser storage.
 */
export interface SerializedAiMemory {
  schema: "rps-arena/ai-memory";
  version: typeof AI_MEMORY_VERSION;
  /** [playerMove, computerMove], oldest first. */
  rounds: [Move, Move][];
}

export function serializeAiMemory(memory: AiMemory): SerializedAiMemory {
  return {
    schema: "rps-arena/ai-memory",
    version: AI_MEMORY_VERSION,
    rounds: memory.rounds.map((round) => [round.playerMove, round.computerMove]),
  };
}

/**
 * Validates a snapshot. Returns null for anything invalid or from another schema version, so a caller can safely fall
 * back to an empty memory. Oversized snapshots keep only the most recent AI_MEMORY_CAPACITY rounds.
 */
export function restoreAiMemory(value: unknown): AiMemory | null {
  if (value === null || typeof value !== "object") return null;
  const snapshot = value as Partial<SerializedAiMemory>;
  if (snapshot.schema !== "rps-arena/ai-memory" || snapshot.version !== AI_MEMORY_VERSION) return null;
  if (!Array.isArray(snapshot.rounds)) return null;
  const rounds: AiMemoryRound[] = [];
  for (const entry of snapshot.rounds as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2 || !isMove(entry[0]) || !isMove(entry[1])) return null;
    rounds.push({ playerMove: entry[0], computerMove: entry[1] });
  }
  return { version: AI_MEMORY_VERSION, rounds: rounds.slice(-AI_MEMORY_CAPACITY) };
}
