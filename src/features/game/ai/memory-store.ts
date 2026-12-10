import { appendAiMemoryRound, createEmptyAiMemory, type AiMemory, type AiMemoryRound } from "./memory";

/**
 * The boundary through which the game obtains and updates AI Memory. The guest implementation below lives in memory
 * for one play session. A future account implementation can satisfy the same interface: load the user's snapshot
 * (restoreAiMemory) on login, persist after record (serializeAiMemory), and delete on reset.
 */
export interface AiMemoryStore {
  /** The current memory (immutable value). */
  read(): AiMemory;
  /**
   * Records one completed round, keyed by its Round id. A round already recorded is ignored, so retries, re-renders
   * or repeated calls can never add the same observation twice. Returns whether the round was recorded.
   */
  record(roundId: string, round: AiMemoryRound): boolean;
  /** Ends the session's learning: memory becomes empty. */
  reset(): void;
}

const RECORDED_ID_LIMIT = 256;

/** Guest, session-scoped store: nothing is persisted; a new store (e.g. after a page reload) starts empty. */
export function createSessionAiMemoryStore(initial: AiMemory = createEmptyAiMemory()): AiMemoryStore {
  let memory = initial;
  let recordedRoundIds = new Set<string>();
  return {
    read: () => memory,
    record(roundId, round) {
      if (recordedRoundIds.has(roundId)) return false;
      recordedRoundIds.add(roundId);
      // A duplicate can only be a recent round; keep the id set bounded (Set iterates oldest first).
      if (recordedRoundIds.size > RECORDED_ID_LIMIT) recordedRoundIds.delete(recordedRoundIds.values().next().value as string);
      memory = appendAiMemoryRound(memory, round);
      return true;
    },
    reset() {
      memory = createEmptyAiMemory();
      recordedRoundIds = new Set();
    },
  };
}
