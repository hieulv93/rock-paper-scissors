import { describe, expect, it } from "vitest";
import {
  AI_MEMORY_CAPACITY,
  appendAiMemoryRound,
  createEmptyAiMemory,
  createSessionAiMemoryStore,
  restoreAiMemory,
  serializeAiMemory,
} from "@/features/game/ai";

describe("AI Session Memory", () => {
  it("starts empty and versioned", () => {
    expect(createEmptyAiMemory()).toEqual({ version: 1, rounds: [] });
  });

  it("appends immutably and keeps only the most recent rounds", () => {
    const empty = createEmptyAiMemory();
    const one = appendAiMemoryRound(empty, { playerMove: "rock", computerMove: "paper" });
    expect(empty.rounds).toHaveLength(0);
    expect(one.rounds).toEqual([{ playerMove: "rock", computerMove: "paper" }]);

    let memory = createEmptyAiMemory();
    for (let index = 0; index < AI_MEMORY_CAPACITY + 5; index += 1) {
      memory = appendAiMemoryRound(memory, { playerMove: index < 5 ? "scissors" : "rock", computerMove: "rock" });
    }
    expect(memory.rounds).toHaveLength(AI_MEMORY_CAPACITY);
    expect(memory.rounds.every((round) => round.playerMove === "rock")).toBe(true);
  });

  it("round-trips through a versioned snapshot", () => {
    const memory = appendAiMemoryRound(appendAiMemoryRound(createEmptyAiMemory(), { playerMove: "rock", computerMove: "paper" }), {
      playerMove: "scissors",
      computerMove: "rock",
    });
    const snapshot = serializeAiMemory(memory);
    expect(snapshot).toEqual({ schema: "rps-arena/ai-memory", version: 1, rounds: [["rock", "paper"], ["scissors", "rock"]] });
    expect(restoreAiMemory(JSON.parse(JSON.stringify(snapshot)))).toEqual(memory);
  });

  it("rejects invalid or outdated snapshots safely", () => {
    const invalid: unknown[] = [
      null,
      undefined,
      "memory",
      42,
      {},
      { schema: "other", version: 1, rounds: [] },
      { schema: "rps-arena/ai-memory", version: 0, rounds: [] },
      { schema: "rps-arena/ai-memory", version: 2, rounds: [] },
      { schema: "rps-arena/ai-memory", version: 1 },
      { schema: "rps-arena/ai-memory", version: 1, rounds: "rock" },
      { schema: "rps-arena/ai-memory", version: 1, rounds: [["rock"]] },
      { schema: "rps-arena/ai-memory", version: 1, rounds: [["rock", "lizard"]] },
      { schema: "rps-arena/ai-memory", version: 1, rounds: [{ playerMove: "rock", computerMove: "rock" }] },
    ];
    for (const value of invalid) expect(restoreAiMemory(value)).toBeNull();
  });

  it("trims an oversized snapshot to the most recent rounds", () => {
    const rounds = Array.from({ length: AI_MEMORY_CAPACITY + 10 }, (_, index) => [index < 10 ? "paper" : "rock", "rock"]);
    const restored = restoreAiMemory({ schema: "rps-arena/ai-memory", version: 1, rounds });
    expect(restored?.rounds).toHaveLength(AI_MEMORY_CAPACITY);
    expect(restored?.rounds.every((round) => round.playerMove === "rock")).toBe(true);
  });
});

describe("guest session AI Memory store", () => {
  it("starts empty", () => {
    expect(createSessionAiMemoryStore().read().rounds).toEqual([]);
  });

  it("records a completed round exactly once per round id", () => {
    const store = createSessionAiMemoryStore();
    expect(store.record("round-1", { playerMove: "rock", computerMove: "paper" })).toBe(true);
    expect(store.record("round-1", { playerMove: "rock", computerMove: "paper" })).toBe(false);
    expect(store.record("round-2", { playerMove: "paper", computerMove: "paper" })).toBe(true);
    expect(store.read().rounds.map((round) => round.playerMove)).toEqual(["rock", "paper"]);
  });

  it("resets to an empty memory", () => {
    const store = createSessionAiMemoryStore();
    store.record("round-1", { playerMove: "rock", computerMove: "paper" });
    store.reset();
    expect(store.read().rounds).toEqual([]);
    expect(store.record("round-2", { playerMove: "scissors", computerMove: "rock" })).toBe(true);
    expect(store.read().rounds).toHaveLength(1);
  });

  it("can start from a restored snapshot (future account load)", () => {
    const restored = restoreAiMemory({ schema: "rps-arena/ai-memory", version: 1, rounds: [["rock", "rock"]] });
    const store = createSessionAiMemoryStore(restored ?? undefined);
    expect(store.read().rounds).toEqual([{ playerMove: "rock", computerMove: "rock" }]);
  });

  it("separate stores never share memory (no global state)", () => {
    const first = createSessionAiMemoryStore();
    const second = createSessionAiMemoryStore();
    first.record("round-1", { playerMove: "rock", computerMove: "paper" });
    expect(second.read().rounds).toEqual([]);
  });
});
