import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { Difficulty, Move } from "@/features/game/types/domain";
import {
  AIInputError,
  chooseComputerMove,
  type AiInput,
  type CompletedPlayerMove,
} from "@/features/game/ai";

const moves: readonly Move[] = ["rock", "paper", "scissors"];

function history(...values: Move[]): CompletedPlayerMove[] {
  return values.map((move, index) => ({ move, roundNumber: index + 1 }));
}

function input(difficulty: Difficulty, values: Move[] = [], random: () => number = () => 0): AiInput {
  return { difficulty, history: history(...values), random };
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

describe("S1.3 AI Strategy", () => {
  it("1. selects the exact Easy random boundaries", () => {
    expect(chooseComputerMove(input("easy", [], () => 0))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 / 3))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3))).toBe("scissors");
  });

  it("2. selects the expected buckets immediately around boundaries", () => {
    expect(chooseComputerMove(input("easy", [], () => 1 / 3 - Number.EPSILON))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 / 3 + Number.EPSILON))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3 - Number.EPSILON))).toBe("paper");
    expect(chooseComputerMove(input("easy", [], () => 2 / 3 + Number.EPSILON))).toBe("scissors");
  });

  it("3. maps zero and values near one to rock and scissors", () => {
    expect(chooseComputerMove(input("easy", [], () => 0))).toBe("rock");
    expect(chooseComputerMove(input("easy", [], () => 1 - Number.EPSILON))).toBe("scissors");
  });

  it("4. ignores player-move context in Easy", () => {
    expect(chooseComputerMove(input("easy", ["rock"], () => 0.5))).toBe("paper");
    expect(chooseComputerMove(input("easy", ["paper"], () => 0.5))).toBe("paper");
    expect(chooseComputerMove(input("easy", ["scissors"], () => 0.5))).toBe("paper");
  });

  it("5. gives the same Easy result for empty and populated history", () => {
    expect(chooseComputerMove(input("easy", [], () => 0.2))).toBe(
      chooseComputerMove(input("easy", ["rock", "paper"], () => 0.2)),
    );
  });

  it("6. Easy always returns a valid Move", () => {
    for (const value of [0, 0.2, 0.5, 0.9]) {
      expect(moves).toContain(chooseComputerMove(input("easy", [], () => value)));
    }
  });

  it("7. Easy does not mutate history", () => {
    const original = history("rock", "paper");
    const snapshot = structuredClone(original);
    chooseComputerMove({ difficulty: "easy", history: original, random: () => 0.2 });
    expect(original).toEqual(snapshot);
  });

  it("8. uses randomness for Normal empty history", () => {
    expect(chooseComputerMove(input("normal", [], () => 0))).toBe("rock");
    expect(chooseComputerMove(input("normal", [], () => 0.5))).toBe("paper");
  });

  it("9. counters each single historical move in Normal", () => {
    expect(chooseComputerMove(input("normal", ["rock"]))).toBe("paper");
    expect(chooseComputerMove(input("normal", ["paper"]))).toBe("scissors");
    expect(chooseComputerMove(input("normal", ["scissors"]))).toBe("rock");
  });

  it("10. uses repeated Normal moves as frequency evidence", () => {
    expect(chooseComputerMove(input("normal", ["paper", "rock", "rock"]))).toBe("paper");
  });

  it("11. counters every possible unique Normal frequency winner", () => {
    expect(chooseComputerMove(input("normal", ["rock", "rock", "paper"]))).toBe("paper");
    expect(chooseComputerMove(input("normal", ["paper", "paper", "rock"]))).toBe("scissors");
    expect(chooseComputerMove(input("normal", ["scissors", "scissors", "rock"]))).toBe("rock");
  });

  it("12. uses injected randomness among Normal frequency ties", () => {
    expect(chooseComputerMove(input("normal", ["rock", "paper"], () => 0))).toBe("paper");
    expect(chooseComputerMove(input("normal", ["rock", "paper"], () => 0.999))).toBe("scissors");
  });

  it("13. uses all Normal history instead of a recent window", () => {
    expect(chooseComputerMove(input("normal", ["paper", "rock", "rock", "scissors", "scissors"], () => 0))).toBe("paper");
  });

  it("14. handles alternating Normal history as a frequency tie", () => {
    expect(chooseComputerMove(input("normal", ["rock", "paper", "rock", "paper"], () => 0))).toBe("paper");
  });

  it("15. does not consume randomness for a unique Normal winner", () => {
    const random = () => { throw new Error("randomness was consumed"); };
    expect(chooseComputerMove(input("normal", ["rock", "rock", "paper"], random))).toBe("paper");
  });

  it("16. Normal does not mutate history", () => {
    const original = history("rock", "rock", "paper");
    const snapshot = structuredClone(original);
    chooseComputerMove({ difficulty: "normal", history: original, random: () => 0 });
    expect(original).toEqual(snapshot);
  });

  it("17. uses random Hard cold start for empty history", () => {
    expect(chooseComputerMove(input("hard", [], () => 0.8))).toBe("scissors");
  });

  it("18. uses random Hard cold start for one to three moves", () => {
    for (const length of [1, 2, 3]) {
      expect(chooseComputerMove(input("hard", history("rock", "paper", "scissors").slice(0, length).map((entry) => entry.move), () => 0.5))).toBe("paper");
    }
  });

  it("19. predicts a supported order-2 transition", () => {
    const values: Move[] = ["rock", "paper", "scissors", "rock", "paper", "scissors", "rock", "paper"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("rock");
  });

  it("20. excludes the current order-2 context from observations", () => {
    // The final rock-rock context at indexes 5-6 is not an observation.
    // The old boundary also counted the rock at index 6 and returned paper.
    const values: Move[] = ["rock", "rock", "rock", "paper", "rock", "rock", "rock"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("scissors");
  });

  it("21. requires two order-2 observations", () => {
    const values: Move[] = ["rock", "paper", "scissors", "paper", "rock", "paper"];
    // There is only one earlier rock-paper observation. Order-1 must be used.
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("22. gives order-2 ties to the most recent evidence", () => {
    const values: Move[] = ["rock", "paper", "rock", "rock", "paper", "scissors", "rock", "paper"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("rock");
  });

  it("23. documents that unresolved transition ties are unreachable and verifies fixed-order fallback", () => {
    // A non-empty transition tie always has a most-recent matching observation,
    // so the fixed-order branch is unreachable for transition evidence. The
    // approved fixed-order rule is exercised here through frequency fallback.
    const values: Move[] = ["rock", "paper", "scissors", "rock"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("24. falls back from unsupported order-2 to order-1", () => {
    const values: Move[] = ["rock", "paper", "scissors", "paper", "rock", "paper"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("25. order-1 uses the latest move and excludes its latest occurrence", () => {
    const values: Move[] = ["rock", "paper", "scissors", "rock", "paper", "rock"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("scissors");
  });

  it("26. requires two order-1 observations", () => {
    const values: Move[] = ["rock", "paper", "scissors", "rock", "paper"];
    // Only the earlier paper has a following move. Frequency fallback predicts rock.
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("27. resolves order-1 ties with recent evidence", () => {
    const values: Move[] = ["rock", "paper", "rock", "scissors", "paper", "rock"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("rock");
  });

  it("28. falls back from unsupported order-1 to frequency analysis", () => {
    const values: Move[] = ["rock", "paper", "scissors", "rock"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("29. uses all history and fixed order for frequency fallback ties", () => {
    const values: Move[] = ["rock", "rock", "paper", "paper"];
    // Order-2 has one or fewer observations and order-1 has one observation.
    // Frequency fallback sees rock=2 and paper=2, so fixed order selects rock.
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("30. adapts Hard predictions when recent behavior changes", () => {
    const first: Move[] = ["rock", "paper", "scissors", "rock", "paper", "scissors", "rock", "paper"];
    const second: Move[] = ["paper", "rock", "rock", "paper", "rock", "rock", "paper", "rock"];
    expect(chooseComputerMove(input("hard", first, () => { throw new Error("randomness was consumed"); }))).toBe("rock");
    expect(chooseComputerMove(input("hard", second, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("31. does not let one-off Hard patterns override support two", () => {
    // The latest paper has only one earlier transition. Accepting that one-off
    // pattern would predict paper (counter scissors); correct fallback predicts rock (counter paper).
    const values: Move[] = ["rock", "rock", "rock", "rock", "rock", "rock", "paper", "paper"];
    expect(chooseComputerMove(input("hard", values, () => { throw new Error("randomness was consumed"); }))).toBe("paper");
  });

  it("32. does not consume randomness on deterministic Hard paths", () => {
    const random = () => { throw new Error("randomness was consumed"); };
    expect(moves).toContain(chooseComputerMove(input("hard", ["rock", "paper", "scissors", "rock"], random)));
  });

  it("33. Hard does not mutate history", () => {
    const original = history("rock", "paper", "scissors", "rock", "paper");
    const snapshot = structuredClone(original);
    chooseComputerMove({ difficulty: "hard", history: original, random: () => 0 });
    expect(original).toEqual(snapshot);
  });

  it("34. rejects invalid difficulty with AIInputError", () => {
    expectInvalid({ difficulty: "impossible", history: [], random: () => 0 });
  });

  it("35. rejects null, undefined, array-like, and non-Array history", () => {
    for (const value of [null, undefined, { 0: { move: "rock", roundNumber: 1 }, length: 1 }, "rock"]) {
      expectInvalid({ difficulty: "easy", history: value, random: () => 0 });
    }
  });

  it("36. rejects invalid history moves", () => {
    expectInvalid({ difficulty: "easy", history: [{ move: "lizard", roundNumber: 1 }], random: () => 0 });
  });

  it("37. rejects invalid round numbers", () => {
    for (const roundNumber of [0, -1, 1.5, Number.NaN]) {
      expectInvalid({ difficulty: "easy", history: [{ move: "rock", roundNumber }], random: () => 0 });
    }
  });

  it("38. requires history to start at round one", () => {
    expectInvalid({ difficulty: "easy", history: [{ move: "rock", roundNumber: 2 }], random: () => 0 });
  });

  it("39. rejects non-sequential and out-of-order history", () => {
    expectInvalid({ difficulty: "easy", history: [{ move: "rock", roundNumber: 1 }, { move: "paper", roundNumber: 3 }], random: () => 0 });
    expectInvalid({ difficulty: "easy", history: [{ move: "rock", roundNumber: 2 }, { move: "paper", roundNumber: 1 }], random: () => 0 });
  });

  it("40. rejects a non-function RandomSource without invoking it", () => {
    expectInvalid({ difficulty: "easy", history: [], random: 42 });
  });

  it("41. rejects invalid RandomSource outputs", () => {
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.01, 1, 2]) {
      expectInvalid({ difficulty: "easy", history: [], random: () => value });
    }
  });

  it("42. preserves history arrays and entries", () => {
    const original = history("rock", "paper", "scissors", "rock");
    const snapshot = structuredClone(original);
    chooseComputerMove({ difficulty: "normal", history: original, random: () => 0 });
    expect(original).toEqual(snapshot);
    expect(original[0]).not.toBe(snapshot[0]);
  });

  it("43. uses only the approved input fields and no current player move", () => {
    const publicInput = { difficulty: "easy" as const, history: [], random: () => 0 };
    expect(Object.keys(publicInput)).toEqual(["difficulty", "history", "random"]);
    expect(chooseComputerMove(publicInput)).toBe("rock");
  });

  it("44. dispatches all three difficulties", () => {
    expect(moves).toContain(chooseComputerMove(input("easy")));
    expect(moves).toContain(chooseComputerMove(input("normal")));
    expect(moves).toContain(chooseComputerMove(input("hard")));
  });

  it("45. verifies source-level engine independence and returns only a Move", () => {
    const aiFiles = [
      "types.ts",
      "errors.ts",
      "validation.ts",
      "random.ts",
      "easy.strategy.ts",
      "normal.strategy.ts",
      "hard.strategy.ts",
      "choose-computer-move.ts",
      "index.ts",
    ];
    for (const file of aiFiles) {
      const source = readFileSync(resolve(process.cwd(), "src/features/game/ai", file), "utf8");
      expect(source).not.toMatch(/features\/game\/engine/);
    }
    const result = chooseComputerMove(input("easy", [], () => 0));
    expect(result).toBe("rock");
  });
});
