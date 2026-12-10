import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Difficulty, Move } from "@/features/game/types/domain";
import {
  AIInputError,
  appendAiMemoryRound,
  chooseComputerMove,
  createEmptyAiMemory,
  type AiInput,
  type AiMemory,
} from "@/features/game/ai";

const moves: readonly Move[] = ["rock", "paper", "scissors"];
const beats: Record<Move, Move> = { rock: "paper", paper: "scissors", scissors: "rock" };

/** Session memory from completed rounds; the Computer's moves default to Rock when not relevant. */
function memoryOf(playerMoves: Move[], computerMoves: Move[] = []): AiMemory {
  return playerMoves.reduce(
    (memory, playerMove, index) => appendAiMemoryRound(memory, { playerMove, computerMove: computerMoves[index] ?? "rock" }),
    createEmptyAiMemory(),
  );
}

/** A RandomSource that returns the given values in order (and fails if more are consumed). */
function draws(...values: number[]): () => number {
  let index = 0;
  return () => {
    if (index >= values.length) throw new Error("unexpected extra random draw");
    return values[index++];
  };
}

function input(difficulty: Difficulty, playerMoves: Move[] = [], random: () => number = () => 0): AiInput {
  return { difficulty, memory: memoryOf(playerMoves), random };
}

function expectInvalid(value: unknown): void {
  try {
    chooseComputerMove(value as AiInput);
    throw new Error("Expected AIInputError");
  } catch (error) {
    expect(error).toBeInstanceOf(AIInputError);
    expect((error as AIInputError).code).toBe("INVALID_AI_INPUT");
  }
}

/** Seeded PRNG (mulberry32) so behavioural tests are reproducible. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Plays `rounds` rounds against a difficulty with session memory; returns Computer wins / losses in the last `tail`. */
function play(difficulty: Difficulty, player: (memory: AiMemory, round: number) => Move, rounds: number, tail: number, seed = 7) {
  const random = seeded(seed);
  let memory = createEmptyAiMemory();
  let computerWins = 0;
  let computerLosses = 0;
  for (let round = 0; round < rounds; round += 1) {
    const computerMove = chooseComputerMove({ difficulty, memory, random });
    const playerMove = player(memory, round); // chosen independently of the Computer's current move
    if (round >= rounds - tail && computerMove !== playerMove) {
      if (beats[playerMove] === computerMove) computerWins += 1;
      else computerLosses += 1;
    }
    memory = appendAiMemoryRound(memory, { playerMove, computerMove });
  }
  return { computerWins, computerLosses };
}

describe("AI Strategy — Easy", () => {
  it("selects the exact Easy random boundaries", () => {
    expect(chooseComputerMove(input("easy", [], () => 0))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 / 3))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3))).toBe("scissors");
  });

  it("selects the expected buckets immediately around boundaries", () => {
    expect(chooseComputerMove(input("easy", [], () => 1 / 3 - Number.EPSILON))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 / 3 + Number.EPSILON))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3 - Number.EPSILON))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3 + Number.EPSILON))).toBe("scissors");
  });

  it("maps zero and values near one to rock and scissors", () => {
    expect(chooseComputerMove(input("easy", [], () => 0))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 - Number.EPSILON))).toBe("scissors");
  });

  it("ignores learned memory: the same draw gives the same move whatever the Player did", () => {
    for (const learned of [[], ["rock", "rock", "rock", "rock"], ["rock", "paper", "scissors", "rock", "paper"]] as Move[][]) {
      expect(chooseComputerMove(input("easy", learned, draws(0.5)))).toBe("paper");
      expect(chooseComputerMove(input("easy", learned, draws(0.1)))).toBe("rock");
    }
  });

  it("is not exploited by and does not exploit an always-Rock Player", () => {
    const { computerWins, computerLosses } = play("easy", () => "rock", 600, 600);
    expect(computerWins / 600).toBeGreaterThan(0.27);
    expect(computerWins / 600).toBeLessThan(0.4);
    expect(computerLosses / 600).toBeGreaterThan(0.27);
  });
});

describe("AI Strategy — Normal", () => {
  it("plays random on empty memory", () => {
    expect(chooseComputerMove(input("normal", [], draws(0)))).toBe("rock");
    expect(chooseComputerMove(input("normal", [], draws(0.5)))).toBe("paper");
  });

  it("counters a learned habit", () => {
    expect(chooseComputerMove(input("normal", ["rock", "rock", "rock", "rock"], draws(0.5)))).toBe("paper");
  });

  it("plays a controlled share of random moves even with clear evidence", () => {
    // First draw below the 30 % random rate: the second draw picks the move, ignoring the all-Rock evidence.
    expect(chooseComputerMove(input("normal", ["rock", "rock", "rock", "rock"], draws(0.1, 0.9)))).toBe("scissors");
    expect(chooseComputerMove(input("normal", ["rock", "rock", "rock", "rock"], draws(0.29, 0.0)))).toBe("rock");
  });

  it("prefers recent behaviour over stale behaviour", () => {
    const learned: Move[] = [...Array<Move>(8).fill("scissors"), ...Array<Move>(4).fill("rock")];
    expect(chooseComputerMove(input("normal", learned, draws(0.5)))).toBe("paper");
  });

  it("uses what the Player played after their latest move", () => {
    // After every Paper the Player played Scissors; the latest move is Paper, so Rock counters the predicted Scissors.
    const learned: Move[] = ["paper", "scissors", "paper", "scissors", "paper", "scissors", "paper"];
    expect(chooseComputerMove(input("normal", learned, draws(0.5)))).toBe("rock");
  });

  it("beats an always-Rock Player clearly but not every round", () => {
    const { computerWins } = play("normal", () => "rock", 300, 300);
    expect(computerWins / 300).toBeGreaterThan(0.65);
    expect(computerWins / 300).toBeLessThan(0.95);
  });

  it("is not farmed by a Player who plays what beats the Computer's last move", () => {
    const { computerWins, computerLosses } = play("normal", (memory, round) => (round === 0 ? "rock" : beats[memory.rounds.at(-1)!.computerMove]), 400, 400);
    expect(computerWins).toBeGreaterThanOrEqual(computerLosses);
  });
});

describe("AI Strategy — Hard", () => {
  it("plays random on empty memory", () => {
    expect(chooseComputerMove(input("hard", [], draws(0.8)))).toBe("scissors");
  });

  it("adapts from early observations: no fixed four-round warm-up", () => {
    // After two completed Rock rounds, the habit tactic has already won its replayed round.
    expect(chooseComputerMove(input("hard", ["rock", "rock"], draws(0.5)))).toBe("paper");
  });

  it("plays random when no tactic has a reliable record", () => {
    // One round: nothing to score yet, so the move is the random draw.
    expect(chooseComputerMove(input("hard", ["rock"], draws(0.8)))).toBe("scissors");
  });

  it("keeps a controlled share of random moves even when confident", () => {
    // First draw below the 10 % random rate: the next draw picks the move.
    expect(chooseComputerMove(input("hard", ["rock", "rock", "rock", "rock"], draws(0.05, 0.0)))).toBe("rock");
    expect(chooseComputerMove(input("hard", ["rock", "rock", "rock", "rock"], draws(0.5)))).toBe("paper");
  });

  it("analyses sequences: predicts the next step of a Rock → Paper → Scissors cycle", () => {
    const cycle: Move[] = ["rock", "paper", "scissors", "rock", "paper", "scissors", "rock", "paper", "scissors"];
    expect(chooseComputerMove(input("hard", cycle, draws(0.5)))).toBe("paper"); // next is Rock
    expect(chooseComputerMove(input("hard", [...cycle, "rock"], draws(0.5)))).toBe("scissors"); // next is Paper
  });

  it("follows a change of habit once the old prediction stops working", () => {
    const learned: Move[] = [...Array<Move>(10).fill("rock"), ...Array<Move>(6).fill("paper")];
    expect(chooseComputerMove(input("hard", learned, draws(0.5)))).toBe("scissors");
  });

  it("learns how the Player reacts to the Computer (beat-the-last-move Player)", () => {
    const { computerWins, computerLosses } = play("hard", (memory, round) => (round === 0 ? "rock" : beats[memory.rounds.at(-1)!.computerMove]), 80, 60);
    expect(computerWins).toBeGreaterThan(computerLosses * 2);
  });

  it("adapts when a Player switches strategy and its predictions become inaccurate", () => {
    // 40 rounds of Rock, then a Player who plays what beats the Computer's previous move.
    const switching = (memory: AiMemory, round: number): Move => (round < 40 ? "rock" : beats[memory.rounds.at(-1)!.computerMove]);
    const { computerWins, computerLosses } = play("hard", switching, 100, 40);
    expect(computerWins).toBeGreaterThan(computerLosses);
  });

  it("is stronger than Normal against a win-stay / lose-shift Player", () => {
    const winStayLoseShift = (memory: AiMemory, round: number): Move => {
      const last = memory.rounds.at(-1);
      if (round === 0 || !last) return "rock";
      if (last.playerMove === last.computerMove) return moves[round % 3];
      return beats[last.computerMove] === last.playerMove ? last.playerMove : beats[last.computerMove];
    };
    const normal = play("normal", winStayLoseShift, 300, 300);
    const hard = play("hard", winStayLoseShift, 300, 300);
    expect(hard.computerWins - hard.computerLosses).toBeGreaterThan(normal.computerWins - normal.computerLosses);
  });

  it("does not gain an edge over a uniformly random Player", () => {
    const random = seeded(99);
    const { computerWins, computerLosses } = play("hard", () => moves[Math.floor(random() * 3)], 900, 900);
    expect(Math.abs(computerWins - computerLosses) / 900).toBeLessThan(0.08);
  });
});

describe("AI Strategy — shared contract", () => {
  it("dispatches all three difficulties to valid moves for many random memories", () => {
    const random = seeded(3);
    for (let sample = 0; sample < 200; sample += 1) {
      const learned = Array.from({ length: Math.floor(random() * 40) }, () => moves[Math.floor(random() * 3)]);
      for (const difficulty of ["easy", "normal", "hard"] as const) {
        expect(moves).toContain(chooseComputerMove({ difficulty, memory: memoryOf(learned, learned.map(() => moves[Math.floor(random() * 3)])), random }));
      }
    }
  });

  it("does not mutate memory", () => {
    for (const difficulty of ["easy", "normal", "hard"] as const) {
      const memory = memoryOf(["rock", "paper", "scissors", "rock", "paper"]);
      const snapshot = structuredClone(memory);
      chooseComputerMove({ difficulty, memory, random: () => 0.5 });
      expect(memory).toEqual(snapshot);
    }
  });

  it("uses only the approved input fields and no current player move", () => {
    const publicInput: AiInput = { difficulty: "easy", memory: createEmptyAiMemory(), random: () => 0 };
    expect(Object.keys(publicInput)).toEqual(["difficulty", "memory", "random"]);
    expect(chooseComputerMove(publicInput)).toBe("rock");
  });

  it("rejects invalid difficulty with AIInputError", () => {
    expectInvalid({ difficulty: "impossible", memory: createEmptyAiMemory(), random: () => 0 });
  });

  it("rejects missing, non-object, unversioned and wrong-version memory", () => {
    for (const memory of [null, undefined, "rock", { rounds: [] }, { version: 2, rounds: [] }]) {
      expectInvalid({ difficulty: "easy", memory, random: () => 0 });
    }
  });

  it("rejects non-Array rounds and invalid round moves", () => {
    expectInvalid({ difficulty: "easy", memory: { version: 1, rounds: { 0: { playerMove: "rock", computerMove: "rock" }, length: 1 } }, random: () => 0 });
    expectInvalid({ difficulty: "easy", memory: { version: 1, rounds: [{ playerMove: "lizard", computerMove: "rock" }] }, random: () => 0 });
    expectInvalid({ difficulty: "easy", memory: { version: 1, rounds: [{ playerMove: "rock", computerMove: "spock" }] }, random: () => 0 });
    expectInvalid({ difficulty: "easy", memory: { version: 1, rounds: [null] }, random: () => 0 });
  });

  it("rejects a non-function RandomSource without invoking it", () => {
    expectInvalid({ difficulty: "easy", memory: createEmptyAiMemory(), random: 42 });
  });

  it("rejects invalid RandomSource outputs", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.01, 1, 2]) {
      for (const difficulty of ["easy", "normal", "hard"] as const) {
        expectInvalid({ difficulty, memory: memoryOf(["rock", "rock", "rock"]), random: () => value });
      }
    }
  });

  it("verifies source-level engine and UI independence", () => {
    const aiFiles = [
      "types.ts",
      "errors.ts",
      "validation.ts",
      "random.ts",
      "memory.ts",
      "memory-store.ts",
      "prediction.ts",
      "tactics.ts",
      "easy.strategy.ts",
      "normal.strategy.ts",
      "hard.strategy.ts",
      "choose-computer-move.ts",
      "index.ts",
    ];
    for (const file of aiFiles) {
      const source = readFileSync(resolve(process.cwd(), "src/features/game/ai", file), "utf8");
      expect(source).not.toMatch(/features\/game\/engine/);
      expect(source).not.toMatch(/from "react"|localStorage|sessionStorage|indexedDB|fetch\(/);
    }
  });
});
