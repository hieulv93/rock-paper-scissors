import { describe, expect, it } from "vitest";
import { createSessionAiMemoryStore, type AiMemoryStore } from "@/features/game/ai";
import { createGameController, type GameRuntimeDependencies } from "@/features/game/controllers/use-game-controller";
import type { GameMode, Move } from "@/features/game/types/domain";

function runtime(random = 0.1): GameRuntimeDependencies {
  let id = 0;
  let time = 100;
  return {
    createId: (kind) => `${kind}-${++id}`,
    now: () => ++time,
    random: () => random,
  };
}

function start(mode: GameMode = "single", random = 0.1) {
  const controller = createGameController(runtime(random), { mode, difficulty: "easy" });
  const started = controller.startMatch();
  expect(started.phase).toBe("active");
  return controller;
}

describe("game controller", () => {
  it("creates and starts a Computer match with injected identity and timestamps", () => {
    const controller = createGameController(runtime(), { mode: "best_of_3", difficulty: "normal" });
    const state = controller.startMatch();
    expect(state.match).toMatchObject({ mode: "best_of_3", difficulty: "normal", opponentType: "computer", status: "in_progress" });
    expect(state.match?.createdAt).toBeLessThanOrEqual(state.match?.startedAt ?? 0);
  });

  it("rejects start without a complete setup", () => {
    const state = createGameController(runtime()).startMatch();
    expect(state.error?.code).toBe("INVALID_STATE_TRANSITION");
  });

  it.each<[Move, Move]>([["rock", "rock"], ["paper", "paper"], ["scissors", "scissors"]])(
    "projects completed history and sends the selected player move (%s) to the Engine",
    (move) => {
      const controller = start("best_of_3");
      const first = controller.submitMove(move);
      expect(first.match?.rounds[0].playerMove).toBe(move);
      const second = controller.submitMove("rock");
      expect(second.match?.rounds).toHaveLength(2);
    },
  );

  it("uses all four modes through the Engine lifecycle", () => {
    for (const mode of ["single", "best_of_3", "best_of_5", "endless"] as const) {
      const controller = start(mode);
      const state = controller.submitMove("rock");
      expect(state.match?.mode).toBe(mode);
      expect(state.match?.status).toBe(mode === "single" ? "completed" : "in_progress");
    }
  });

  it("does not accept a move after Single Round completion", () => {
    const controller = start();
    controller.submitMove("rock");
    const rejected = controller.submitMove("paper");
    expect(rejected.error?.code).toBe("INVALID_STATE_TRANSITION");
    expect(rejected.match?.rounds).toHaveLength(1);
  });

  it("manually completes Endless and preserves the Engine winner", () => {
    const controller = start("endless");
    controller.submitMove("rock");
    const completed = controller.completeEndless();
    expect(completed.match?.status).toBe("completed");
    expect(completed.match?.winner).toBeNull();
  });

  it("replays with a clean match and empty AI history", () => {
    const controller = start();
    const first = controller.submitMove("rock");
    expect(first.match?.status).toBe("completed");
    const replayed = controller.replay();
    expect(replayed.phase).toBe("active");
    expect(replayed.match?.rounds).toEqual([]);
    expect(replayed.match?.id).not.toBe(first.match?.id);
  });

  it("returns to setup after a terminal match", () => {
    const controller = start();
    controller.submitMove("rock");
    expect(controller.returnToSetup().phase).toBe("setup");
  });

  it("preserves the previous Match after an Engine/AI failure and retries safely", () => {
    let calls = 0;
    const dependencies = runtime();
    const controller = createGameController({
      ...dependencies,
      random: () => {
        calls += 1;
        if (calls === 1) throw new Error("AI unavailable");
        return 0.1;
      },
    }, { mode: "single", difficulty: "easy" });
    controller.startMatch();
    const failed = controller.submitMove("rock");
    expect(failed.phase).toBe("error");
    expect(failed.match?.rounds).toEqual([]);
    const retried = controller.retry();
    expect(retried.match?.rounds).toHaveLength(1);
  });

  it("rejects a new move after AI failure and preserves the original pending move", () => {
    let calls = 0;
    const controller = createGameController({
      ...runtime(),
      random: () => {
        calls += 1;
        if (calls === 1) throw new Error("AI unavailable");
        return 0.1;
      },
    }, { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    expect(controller.submitMove("rock").phase).toBe("error");
    const rejected = controller.submitMove("paper");
    expect(rejected.error?.message).toContain("original move");
    const retried = controller.retry();
    expect(retried.match?.rounds).toHaveLength(1);
    expect(retried.match?.rounds[0].playerMove).toBe("rock");
  });

  it("rejects a new move after Engine failure and retries the original move exactly once", () => {
    let playedAtCalls = 0;
    const controller = createGameController({
      ...runtime(0.1),
      now: (kind) => {
        if (kind === "playedAt") {
          playedAtCalls += 1;
          return playedAtCalls === 1 ? Number.NaN : 200 + playedAtCalls;
        }
        return 100;
      },
    }, { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    expect(controller.submitMove("scissors").phase).toBe("error");
    const rejected = controller.submitMove("paper");
    expect(rejected.match?.rounds).toEqual([]);
    const retried = controller.retry();
    expect(retried.match?.rounds).toHaveLength(1);
    expect(retried.match?.rounds[0].playerMove).toBe("scissors");
    expect(controller.getState().match?.rounds).toHaveLength(1);
  });

  it("prevents re-entrant setup mutation during startMatch", () => {
    const dependencies = runtime();
    const createId = (kind: "match" | "round") => {
      if (kind === "match") controller.setSetup({ mode: "single", difficulty: "hard" });
      return dependencies.createId(kind);
    };
    const controller = createGameController({ ...dependencies, createId }, { mode: "best_of_3", difficulty: "easy" });
    const started = controller.startMatch();
    expect(started.match?.mode).toBe("best_of_3");
    expect(started.match?.difficulty).toBe("easy");
  });

  it("completes Best of 3 at two wins and Best of 5 at three wins", () => {
    const bestOf3 = start("best_of_3", 0.9);
    bestOf3.submitMove("rock");
    const bestOf3Final = bestOf3.submitMove("rock");
    expect(bestOf3Final.match?.status).toBe("completed");
    expect(bestOf3Final.match?.score.playerWins).toBe(2);

    const bestOf5 = start("best_of_5", 0.9);
    bestOf5.submitMove("rock");
    bestOf5.submitMove("rock");
    const bestOf5Final = bestOf5.submitMove("rock");
    expect(bestOf5Final.match?.status).toBe("completed");
    expect(bestOf5Final.match?.score.playerWins).toBe(3);
  });

  it("increments only the draw counter for a draw", () => {
    const state = start("endless", 0.1).submitMove("rock");
    expect(state.match?.score).toEqual({ playerWins: 0, computerWins: 0, draws: 1 });
  });

  it("abandons an active match with no winner", () => {
    const state = start("endless").abandon();
    expect(state.match?.status).toBe("abandoned");
    expect(state.match?.winner).toBeNull();
  });

  it("uses current-match completed player moves in chronological order", () => {
    const controller = start("endless", 0.1);
    controller.submitMove("rock");
    controller.submitMove("paper");
    controller.submitMove("scissors");
    controller.submitMove("rock");
    const fifth = controller.submitMove("paper");
    expect(fifth.match?.rounds.map((round) => round.playerMove)).toEqual(["rock", "paper", "scissors", "rock", "paper"]);
    expect(fifth.match?.rounds.map((round) => round.roundNumber)).toEqual([1, 2, 3, 4, 5]);
  });

  it("preserves AI session memory across Replay (PLAY AGAIN)", () => {
    const controller = createGameController(runtime(0.5), { mode: "endless", difficulty: "hard" });
    controller.startMatch();
    for (let round = 0; round < 4; round += 1) controller.submitMove("rock");
    controller.abandon();
    controller.replay();
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock", "rock", "rock", "rock"]);
    // Hard has learned the Rock habit from the previous match: the first round of the new match counters it.
    expect(controller.submitMove("rock").match?.rounds[0].computerMove).toBe("paper");
  });

  it("blocks synchronous duplicate submissions before AI is called", () => {
    let duplicate: ReturnType<typeof createGameController> extends never ? never : unknown;
    const dependencies = runtime();
    const controller = createGameController({
      ...dependencies,
      random: () => {
        duplicate = controller.submitMove("paper");
        return 0.1;
      },
    }, { mode: "single", difficulty: "easy" });
    controller.startMatch();
    const state = controller.submitMove("rock");
    expect((duplicate as { match?: { rounds: unknown[] } }).match?.rounds).toEqual([]);
    expect(state.match?.rounds).toHaveLength(1);
  });

  it("keeps the controller memory-only and does not mutate the returned state", () => {
    const controller = start("endless");
    const state = controller.submitMove("rock");
    state.match!.rounds.push({ ...state.match!.rounds[0] });
    state.match!.score.playerWins = 99;
    const current = controller.getState();
    expect(current.match?.rounds).toHaveLength(1);
    expect(current.match?.score.playerWins).toBe(0);
  });
});

/** A guest store spy: records what the AI could read at each decision and every record call. */
function spyStore() {
  const store = createSessionAiMemoryStore();
  const readLengths: number[] = [];
  const recorded: string[] = [];
  const resets = { count: 0 };
  const spy: AiMemoryStore = {
    read: () => {
      readLengths.push(store.read().rounds.length);
      return store.read();
    },
    record: (roundId, round) => {
      recorded.push(roundId);
      return store.record(roundId, round);
    },
    reset: () => {
      resets.count += 1;
      store.reset();
    },
  };
  return { spy, readLengths, recorded, resets };
}

describe("game controller — AI Session Memory", () => {
  it("starts a new session with empty memory", () => {
    expect(createGameController(runtime()).getAiMemory().rounds).toEqual([]);
  });

  it("records each completed round once, after the Engine accepts it", () => {
    const { spy, readLengths, recorded } = spyStore();
    const controller = createGameController({ ...runtime(), aiMemory: spy }, { mode: "endless", difficulty: "normal" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.submitMove("paper");
    controller.submitMove("scissors");
    // The AI read 0, 1 and 2 rounds: never the round it was deciding.
    expect(readLengths).toEqual([0, 1, 2]);
    expect(recorded).toEqual(["round-2", "round-3", "round-4"]);
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock", "paper", "scissors"]);
    expect(controller.getAiMemory().rounds.map((round) => round.computerMove)).toEqual(controller.getState().match?.rounds.map((round) => round.computerMove));
  });

  it("Quick Play: memory carries across separate Single Round matches", () => {
    const controller = createGameController(runtime(0.5), { mode: "single", difficulty: "normal" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.replay();
    controller.submitMove("paper");
    controller.replay();
    controller.submitMove("rock");
    expect(controller.getState().match?.rounds).toHaveLength(1);
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock", "paper", "rock"]);
  });

  it("multi-round: the next round's AI input includes the previous rounds of the same match", () => {
    const { spy, readLengths } = spyStore();
    const controller = createGameController({ ...runtime(0.5), aiMemory: spy }, { mode: "best_of_5", difficulty: "hard" });
    controller.startMatch();
    for (const move of ["rock", "rock", "rock"] as const) controller.submitMove(move);
    expect(readLengths).toEqual([0, 1, 2]);
  });

  it("a new match after returning to setup, and a mode change, keep the memory", () => {
    const controller = createGameController(runtime(), { mode: "single", difficulty: "easy" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.returnToSetup();
    controller.setSetup({ mode: "best_of_3", difficulty: "hard" });
    controller.startMatch();
    controller.submitMove("paper");
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock", "paper"]);
  });

  it("only Reset Session clears memory: replay, abandon, return to setup, mode changes and new matches never reset", () => {
    const { spy, resets } = spyStore();
    const controller = createGameController({ ...runtime(), aiMemory: spy }, { mode: "single", difficulty: "easy" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.replay(); // PLAY AGAIN
    controller.submitMove("paper");
    controller.returnToSetup(); // Back to Home
    controller.setSetup({ mode: "best_of_3", difficulty: "normal" }); // Change Game Mode
    controller.startMatch(); // Start New Match
    controller.abandon();
    controller.returnToSetup();
    controller.setSetup({ mode: "endless", difficulty: "hard" });
    controller.startMatch();
    controller.submitMove("scissors");
    expect(resets.count).toBe(0);
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock", "paper", "scissors"]);
  });

  it("Reset Session clears memory exactly once without touching match state", () => {
    const { spy, resets } = spyStore();
    const controller = createGameController({ ...runtime(), aiMemory: spy }, { mode: "single", difficulty: "easy" });
    controller.startMatch();
    const played = controller.submitMove("rock");
    expect(controller.getAiMemory().rounds).toHaveLength(1);
    const reset = controller.resetSession();
    expect(resets.count).toBe(1);
    expect(controller.getAiMemory().rounds).toEqual([]);
    expect(reset.match).toEqual(played.match);
    expect(reset.phase).toBe(played.phase);
  });

  it("the new session after Reset Session starts empty and learns from its own rounds only", () => {
    const { spy, readLengths } = spyStore();
    const controller = createGameController({ ...runtime(), aiMemory: spy }, { mode: "single", difficulty: "easy" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.returnToSetup();
    controller.resetSession();
    readLengths.length = 0;
    controller.startMatch();
    controller.submitMove("paper");
    expect(readLengths).toEqual([0]); // the first AI decision of the new session sees no memory
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["paper"]);
  });

  it("separate controllers (a reload or new page session) never share memory", () => {
    const first = createGameController(runtime(), { mode: "single", difficulty: "easy" });
    first.startMatch();
    first.submitMove("rock");
    expect(createGameController(runtime(), { mode: "single", difficulty: "easy" }).getAiMemory().rounds).toEqual([]);
  });

  it("does not record a round that failed, and records its retry exactly once", () => {
    let calls = 0;
    const { spy, recorded } = spyStore();
    const controller = createGameController({
      ...runtime(),
      aiMemory: spy,
      random: () => {
        calls += 1;
        if (calls === 1) throw new Error("AI unavailable");
        return 0.1;
      },
    }, { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    expect(controller.submitMove("rock").phase).toBe("error");
    expect(recorded).toEqual([]);
    controller.retry();
    expect(recorded).toHaveLength(1);
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock"]);
  });

  it("does not record a round rejected by the Engine", () => {
    const controller = start("single");
    controller.submitMove("rock");
    controller.submitMove("paper"); // rejected: the Single Round match is complete
    expect(controller.getAiMemory().rounds.map((round) => round.playerMove)).toEqual(["rock"]);
  });
});
