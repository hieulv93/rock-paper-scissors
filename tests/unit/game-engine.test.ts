import { describe, expect, it } from "vitest";
import {
  abandonMatch,
  completeMatch,
  createMatch,
  getMatchWinner,
  getRoundResult,
  isMatchFinished,
  playRound,
  startMatch,
  updateScore,
  type DomainResult,
  type GameMode,
  type Match,
  type PlayRoundInput,
} from "@/features/game/engine";

const makeConfig = (mode: GameMode = "endless") => ({
  mode,
  difficulty: "easy" as const,
  opponentType: "computer" as const,
  targetWins: mode === "single" ? 1 : mode === "best_of_3" ? 2 : mode === "best_of_5" ? 3 : null,
});

function expectSuccess<T>(result: DomainResult<T>): T {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function expectError<T>(result: DomainResult<T>, code: string): void {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("Expected a domain error.");
  expect(result.error.code).toBe(code);
}

function createReady(mode: GameMode = "endless", createdAt = 100): Match {
  return expectSuccess(createMatch({ id: `${mode}-match`, createdAt, ...makeConfig(mode) }));
}

function createStarted(mode: GameMode = "endless", createdAt = 100, startedAt = 100): Match {
  return expectSuccess(startMatch(createReady(mode, createdAt), startedAt));
}

function round(match: Match, id: string, playedAt: number, playerMove: string, computerMove: string): Match {
  return expectSuccess(playRound(match, { roundId: id, playedAt, playerMove, computerMove }));
}

describe("S1.2 Game Engine — specification acceptance criteria", () => {
  it("AC1: resolves all nine move combinations", () => {
    const cases = [
      ["rock", "rock", "draw"], ["rock", "paper", "lose"], ["rock", "scissors", "win"],
      ["paper", "rock", "win"], ["paper", "paper", "draw"], ["paper", "scissors", "lose"],
      ["scissors", "rock", "lose"], ["scissors", "paper", "win"], ["scissors", "scissors", "draw"],
    ] as const;
    for (const [player, computer, result] of cases) expect(expectSuccess(getRoundResult(player, computer))).toBe(result);
  });

  it("AC2: updates win, lose, and draw scores", () => {
    expect(updateScore({ playerWins: 0, computerWins: 0, draws: 0 }, "win")).toEqual({ playerWins: 1, computerWins: 0, draws: 0 });
    expect(updateScore({ playerWins: 0, computerWins: 0, draws: 0 }, "lose")).toEqual({ playerWins: 0, computerWins: 1, draws: 0 });
    expect(updateScore({ playerWins: 0, computerWins: 0, draws: 0 }, "draw")).toEqual({ playerWins: 0, computerWins: 0, draws: 1 });
  });

  it("AC3: completes Single Round for win, lose, and draw", () => {
    for (const [player, computer, winner] of [["rock", "scissors", "player"], ["rock", "paper", "computer"], ["rock", "rock", null]] as const) {
      const result = round(createStarted("single"), "r1", 100, player, computer);
      expect(result.status).toBe("completed");
      expect(result.winner).toBe(winner);
      expect(result.rounds).toHaveLength(1);
    }
  });

  it("AC4: completes Best of 3 at two player wins", () => {
    let match = createStarted("best_of_3");
    match = round(match, "r1", 100, "rock", "scissors");
    match = round(match, "r2", 101, "paper", "rock");
    expect(match.status).toBe("completed");
    expect(match.winner).toBe("player");
  });

  it("AC5: completes Best of 3 at two computer wins", () => {
    let match = createStarted("best_of_3");
    match = round(match, "r1", 100, "rock", "paper");
    match = round(match, "r2", 101, "paper", "scissors");
    expect(match.status).toBe("completed");
    expect(match.winner).toBe("computer");
  });

  it("AC6: ignores Best of 3 intermediate draws", () => {
    let match = round(createStarted("best_of_3"), "r1", 100, "rock", "rock");
    expect(match.status).toBe("in_progress");
    match = round(match, "r2", 101, "rock", "scissors");
    expect(match.status).toBe("in_progress");
    expect(match.score).toEqual({ playerWins: 1, computerWins: 0, draws: 1 });
  });

  it("AC7: completes Best of 5 at three player wins", () => {
    let match = createStarted("best_of_5");
    for (let i = 1; i <= 3; i += 1) match = round(match, `r${i}`, 99 + i, "rock", "scissors");
    expect(match.status).toBe("completed");
    expect(match.winner).toBe("player");
  });

  it("AC8: completes Best of 5 at three computer wins", () => {
    let match = createStarted("best_of_5");
    for (let i = 1; i <= 3; i += 1) match = round(match, `r${i}`, 99 + i, "rock", "paper");
    expect(match.status).toBe("completed");
    expect(match.winner).toBe("computer");
  });

  it("AC9: ignores Best of 5 intermediate draws", () => {
    let match = createStarted("best_of_5");
    match = round(match, "r1", 100, "rock", "rock");
    match = round(match, "r2", 101, "rock", "scissors");
    expect(match.status).toBe("in_progress");
  });

  it("AC10-12: completes Endless with player, computer, or equal totals", () => {
    let playerAhead = round(createStarted(), "r1", 100, "rock", "scissors");
    playerAhead = round(playerAhead, "r2", 101, "rock", "rock");
    expect(expectSuccess(completeMatch(playerAhead, 101)).winner).toBe("player");

    let computerAhead = round(createStarted(), "r1", 100, "rock", "paper");
    computerAhead = round(computerAhead, "r2", 101, "rock", "rock");
    expect(expectSuccess(completeMatch(computerAhead, 101)).winner).toBe("computer");

    const equal = round(createStarted(), "r1", 100, "rock", "rock");
    expect(expectSuccess(completeMatch(equal, 100)).winner).toBeNull();
  });

  it("AC13-14: rejects rounds after completion and abandonment", () => {
    const completed = round(createStarted("single"), "r1", 100, "rock", "scissors");
    expectError(playRound(completed, { roundId: "r2", playedAt: 101, playerMove: "rock", computerMove: "rock" }), "MATCH_ALREADY_FINISHED");
    const abandoned = expectSuccess(abandonMatch(createStarted(), 100));
    expectError(playRound(abandoned, { roundId: "r1", playedAt: 101, playerMove: "rock", computerMove: "rock" }), "MATCH_ALREADY_FINISHED");
  });

  it("AC15: rejects invalid state transitions", () => {
    expectError(startMatch(createStarted(), 100), "INVALID_STATE_TRANSITION");
    expectError(completeMatch(createStarted("best_of_3"), 100), "INVALID_STATE_TRANSITION");
  });

  it("AC16: assigns sequential round numbers", () => {
    let match = createStarted();
    match = round(match, "r1", 100, "rock", "rock");
    match = round(match, "r2", 101, "rock", "rock");
    expect(match.rounds.map((item) => item.roundNumber)).toEqual([1, 2]);
  });

  it("AC17: preserves score and round-count consistency", () => {
    let match = createStarted();
    match = round(match, "r1", 100, "rock", "rock");
    match = round(match, "r2", 101, "rock", "scissors");
    expect(match.rounds.length).toBe(match.score.playerWins + match.score.computerWins + match.score.draws);
  });

  it("AC18-20: preserves null winner for ready, active, and abandoned states", () => {
    const ready = createReady();
    expect(ready.winner).toBeNull();
    const active = createStarted();
    expect(active.winner).toBeNull();
    expect(expectSuccess(abandonMatch(active, 100)).winner).toBeNull();
  });

  it("AC21: exposes all six structured error codes", () => {
    expectError(playRound(createReady(), { roundId: "r1", playedAt: 100, playerMove: "rock", computerMove: "rock" }), "MATCH_NOT_STARTED");
    expectError(startMatch(createStarted(), 100), "INVALID_STATE_TRANSITION");
    expectError(getRoundResult("invalid", "rock"), "INVALID_MOVE");
    expectError(createMatch({ ...makeConfig(), id: "bad", createdAt: Number.NaN }), "INVALID_CONFIGURATION");
    const malformed = { ...createStarted(), score: { playerWins: 1, computerWins: 0, draws: 0 } } as Match;
    expectError(startMatch(malformed, 100), "INVALID_MATCH_STATE");
    const terminal = round(createStarted("single"), "r1", 100, "rock", "scissors");
    expectError(startMatch(terminal, 101), "MATCH_ALREADY_FINISHED");
  });

  it("AC22: rejected operations do not mutate nested state", () => {
    const match = createStarted();
    const snapshot = structuredClone(match);
    const rounds = match.rounds;
    expectError(playRound(match, { roundId: "r1", playedAt: 99, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
    expect(match).toEqual(snapshot);
    expect(match.rounds).toBe(rounds);
  });

  it("AC23: rejects invalid moves with INVALID_MOVE", () => {
    expectError(playRound(createStarted(), { roundId: "r1", playedAt: 100, playerMove: "lizard", computerMove: "rock" }), "INVALID_MOVE");
  });

  it("AC24: retains the supplied computerMove and no Human model field", () => {
    const result = round(createStarted(), "r1", 100, "rock", "scissors");
    expect(result.rounds[0].computerMove).toBe("scissors");
    expect(result.rounds[0]).not.toHaveProperty("opponentMove");
  });
});

describe("S1.2 defensive validation", () => {
  it("D1-D4: maps startMatch transitions consistently", () => {
    expect(expectSuccess(startMatch(createReady(), 100))).toMatchObject({ status: "in_progress", startedAt: 100, winner: null });
    expectError(startMatch(createStarted(), 100), "INVALID_STATE_TRANSITION");
    expectError(startMatch(round(createStarted("single"), "r1", 100, "rock", "scissors"), 101), "MATCH_ALREADY_FINISHED");
    expectError(startMatch(expectSuccess(abandonMatch(createStarted(), 100)), 101), "MATCH_ALREADY_FINISHED");
  });

  it("D5-D8: maps completeMatch transitions consistently", () => {
    expectError(completeMatch(createReady(), 100), "MATCH_NOT_STARTED");
    expect(expectSuccess(completeMatch(createStarted(), 100))).toMatchObject({ status: "completed", completedAt: 100 });
    expectError(completeMatch(createStarted("best_of_3"), 100), "INVALID_STATE_TRANSITION");
    const completed = expectSuccess(completeMatch(createStarted(), 100));
    expectError(completeMatch(completed, 100), "MATCH_ALREADY_FINISHED");
  });

  it("D9-D11: maps abandonMatch transitions consistently", () => {
    expectError(abandonMatch(createReady(), 100), "MATCH_NOT_STARTED");
    expect(expectSuccess(abandonMatch(createStarted(), 100))).toMatchObject({ status: "abandoned", winner: null });
    expectError(abandonMatch(expectSuccess(abandonMatch(createStarted(), 100)), 100), "MATCH_ALREADY_FINISHED");
  });

  it("D12-D14: rejects malformed Match data and duplicate IDs", () => {
    const started = createStarted();
    expectError(startMatch({ ...started, score: { playerWins: 1, computerWins: 0, draws: 0 } }, 100), "INVALID_MATCH_STATE");
    const withRound = round(started, "r1", 100, "rock", "rock");
    expectError(playRound(withRound, { roundId: "r1", playedAt: 101, playerMove: "rock", computerMove: "rock" }), "INVALID_MATCH_STATE");
    const nonSequentialRounds = { ...withRound, rounds: withRound.rounds.map((item) => ({ ...item, roundNumber: 2 })) };
    expectError(startMatch(nonSequentialRounds, 100), "INVALID_MATCH_STATE");
    expectError(startMatch({ ...started, winner: "player" }, 100), "INVALID_MATCH_STATE");
  });

  it("D15: rejects invalid configuration before creation", () => {
    expectError(createMatch({ ...makeConfig("best_of_3"), targetWins: 3, id: "bad", createdAt: 100 }), "INVALID_CONFIGURATION");
    expectError(createMatch({ ...makeConfig(), difficulty: null, id: "bad", createdAt: 100 }), "INVALID_CONFIGURATION");
  });

  it("D16: enforces finite numeric timestamps and ordering, while allowing equality", () => {
    expectError(startMatch(createReady(), Number.NaN), "INVALID_STATE_TRANSITION");
    expectError(startMatch(createReady( "endless", 101), 100), "INVALID_STATE_TRANSITION");
    expectError(playRound(createStarted(), { roundId: "r1", playedAt: 99, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
    const match = round(createStarted(), "r1", 100, "rock", "rock");
    expectError(playRound(match, { roundId: "r2", playedAt: 99, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
    expectError(completeMatch(match, 99), "INVALID_STATE_TRANSITION");
    expect(expectSuccess(completeMatch(match, 100))).toMatchObject({ completedAt: 100 });
    expect(expectSuccess(abandonMatch(createStarted(), 100))).toMatchObject({ completedAt: 100 });
  });

  it("covers all domain invariants through valid and invalid states", () => {
    const match = round(createStarted("best_of_3"), "r1", 100, "rock", "rock");
    expect(match.rounds.length).toBe(match.score.playerWins + match.score.computerWins + match.score.draws);
    expect(match.score.playerWins).toBeGreaterThanOrEqual(0);
    expect(match.score.computerWins).toBeGreaterThanOrEqual(0);
    expect(match.score.draws).toBeGreaterThanOrEqual(0);
    expect(isMatchFinished(match)).toBe(false);
    let completed = round(match, "r2", 100, "rock", "scissors");
    completed = round(completed, "r3", 100, "rock", "scissors");
    expect(completed.rounds).toHaveLength(3);
    expect(isMatchFinished(completed)).toBe(true);
    expect(getMatchWinner(completed)).toBe("player");
  });

  it("hardens successful transition immutability for startMatch", () => {
    const original = createReady();
    const originalSnapshot = structuredClone(original);
    const transitioned = expectSuccess(startMatch(original, 100));
    transitioned.score.playerWins = 99;
    transitioned.rounds.push({ id: "mutated", roundNumber: 1, playerMove: "rock", computerMove: "rock", result: "draw", playedAt: 100 });
    expect(original).toEqual(originalSnapshot);
  });

  it("hardens successful transition immutability for playRound", () => {
    const original = round(createStarted(), "r1", 100, "rock", "rock");
    const originalSnapshot = structuredClone(original);
    const transitioned = expectSuccess(playRound(original, { roundId: "r2", playedAt: 100, playerMove: "rock", computerMove: "rock" }));
    transitioned.score.draws = 99;
    transitioned.rounds.push({ id: "mutated", roundNumber: 3, playerMove: "rock", computerMove: "rock", result: "draw", playedAt: 100 });
    transitioned.rounds[0].id = "mutated-original-round";
    expect(original).toEqual(originalSnapshot);
  });

  it("hardens successful transition immutability for completeMatch", () => {
    const original = round(createStarted(), "r1", 100, "rock", "rock");
    const originalSnapshot = structuredClone(original);
    const transitioned = expectSuccess(completeMatch(original, 100));
    transitioned.score.draws = 99;
    transitioned.rounds.push({ id: "mutated", roundNumber: 2, playerMove: "rock", computerMove: "rock", result: "draw", playedAt: 100 });
    transitioned.rounds[0].id = "mutated-original-round";
    expect(original).toEqual(originalSnapshot);
  });

  it("hardens successful transition immutability for abandonMatch", () => {
    const original = round(createStarted(), "r1", 100, "rock", "rock");
    const originalSnapshot = structuredClone(original);
    const transitioned = expectSuccess(abandonMatch(original, 100));
    transitioned.score.draws = 99;
    transitioned.rounds.push({ id: "mutated", roundNumber: 2, playerMove: "rock", computerMove: "rock", result: "draw", playedAt: 100 });
    transitioned.rounds[0].id = "mutated-original-round";
    expect(original).toEqual(originalSnapshot);
  });

  it("rejects malformed terminal histories", () => {
    const startedSingle = createStarted("single");
    const malformedSingle = {
      ...startedSingle,
      status: "completed" as const,
      score: { playerWins: 2, computerWins: 0, draws: 0 },
      rounds: [
        { id: "r1", roundNumber: 1, playerMove: "rock" as const, computerMove: "scissors" as const, result: "win" as const, playedAt: 100 },
        { id: "r2", roundNumber: 2, playerMove: "rock" as const, computerMove: "scissors" as const, result: "win" as const, playedAt: 100 },
      ],
      winner: "player" as const,
      completedAt: 100,
    };
    expectError(startMatch(malformedSingle, 100), "INVALID_MATCH_STATE");

    let finite = createStarted("best_of_3");
    finite = round(finite, "r1", 100, "rock", "scissors");
    finite = round(finite, "r2", 100, "rock", "scissors");
    const afterThreshold = {
      ...finite,
      status: "completed" as const,
      rounds: [...finite.rounds, { id: "r3", roundNumber: 3, playerMove: "rock" as const, computerMove: "rock" as const, result: "draw" as const, playedAt: 100 }],
      score: { playerWins: 2, computerWins: 0, draws: 1 },
      winner: "player" as const,
      completedAt: 100,
    };
    expectError(startMatch(afterThreshold, 100), "INVALID_MATCH_STATE");

    const oneWin = round(createStarted("best_of_3"), "r1", 100, "rock", "scissors");
    const noWinningFinalRound = { ...oneWin, status: "completed" as const, winner: "player" as const, completedAt: 100 };
    expectError(startMatch(noWinningFinalRound, 100), "INVALID_MATCH_STATE");
  });

  it("rejects malformed PlayRoundInput and trimmed IDs", () => {
    const active = createStarted();
    expectError(playRound(active, null as unknown as PlayRoundInput), "INVALID_STATE_TRANSITION");
    expectError(playRound(active, undefined as unknown as PlayRoundInput), "INVALID_STATE_TRANSITION");
    expectError(playRound(active, {} as PlayRoundInput), "INVALID_STATE_TRANSITION");
    expectError(playRound(active, { roundId: "", playedAt: 100, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
    expectError(playRound(active, { roundId: "   ", playedAt: 100, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
    expectError(createMatch({ ...makeConfig(), id: "   ", createdAt: 100 }), "INVALID_CONFIGURATION");
    expectError(playRound(active, { roundId: "r1", playedAt: 100, playerMove: "invalid", computerMove: "rock" }), "INVALID_MOVE");
  });

  it("validates finite timestamps for creation, start, rounds, completion, and existing Matches", () => {
    for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expectError(createMatch({ ...makeConfig(), id: "bad", createdAt: timestamp }), "INVALID_CONFIGURATION");
      expectError(startMatch(createReady(), timestamp), "INVALID_STATE_TRANSITION");
      expectError(playRound(createStarted(), { roundId: "r1", playedAt: timestamp, playerMove: "rock", computerMove: "rock" }), "INVALID_STATE_TRANSITION");
      expectError(completeMatch(createStarted(), timestamp), "INVALID_STATE_TRANSITION");
    }

    expectError(startMatch({ ...createReady(), createdAt: Number.NaN }, 100), "INVALID_MATCH_STATE");
    expectError(startMatch({ ...createStarted(), startedAt: Number.POSITIVE_INFINITY }, 100), "INVALID_MATCH_STATE");
    const invalidRoundTimestamp = { ...createStarted(), rounds: [{ id: "r1", roundNumber: 1, playerMove: "rock" as const, computerMove: "rock" as const, result: "draw" as const, playedAt: Number.NaN }], score: { playerWins: 0, computerWins: 0, draws: 1 } };
    expectError(startMatch(invalidRoundTimestamp, 100), "INVALID_MATCH_STATE");
    const completed = expectSuccess(completeMatch(createStarted(), 100));
    expectError(startMatch({ ...completed, completedAt: Number.NEGATIVE_INFINITY }, 100), "INVALID_MATCH_STATE");
  });

  it("accepts equal timestamps for zero-round completion and abandonment", () => {
    const endless = createStarted("endless", 100, 100);
    expect(expectSuccess(completeMatch(endless, 100))).toMatchObject({ status: "completed", completedAt: 100 });
    expect(expectSuccess(abandonMatch(endless, 100))).toMatchObject({ status: "abandoned", completedAt: 100 });
  });
});
