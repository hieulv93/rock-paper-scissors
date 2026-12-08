import { describe, expect, it } from "vitest";
import { createBrowserDependencies, createGameController, type GameRuntimeDependencies } from "@/features/game/controllers/use-game-controller";
import { createMonotonicClock } from "@/features/game/controllers/monotonic-clock";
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

  it("starts Replay with empty AI history", () => {
    let calls = 0;
    const controller = createGameController({
      ...runtime(),
      random: () => {
        calls += 1;
        return calls <= 4 ? 0.1 : 0.9;
      },
    }, { mode: "endless", difficulty: "hard" });
    controller.startMatch();
    controller.submitMove("rock");
    controller.submitMove("rock");
    controller.submitMove("rock");
    controller.submitMove("rock");
    controller.abandon();
    const replayed = controller.replay();
    const firstRound = replayed.match && controller.submitMove("rock").match?.rounds[0];
    expect(firstRound?.computerMove).toBe("scissors");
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

// RPS-012 D-03 / AC-12-06: a backward system-clock step must not block the match. The fix is the
// non-decreasing browser runtime clock; Engine timestamp validation stays strict.
describe("RPS-012 D-03 non-decreasing runtime clock", () => {
  const TEN_MINUTES = 10 * 60 * 1000;

  /** A wall clock the test can step, like Date.now() under a manual / NTP adjustment. */
  function wallClock(start = 1_000_000) {
    let time = start;
    return { read: () => time, advance: (ms: number) => { time += ms; } };
  }

  it("never returns a smaller value than before and follows the source forward again", () => {
    const wall = wallClock();
    const clock = createMonotonicClock(wall.read);
    expect(clock()).toBe(1_000_000);
    wall.advance(5);
    expect(clock()).toBe(1_000_005);
    wall.advance(-TEN_MINUTES);
    expect(clock()).toBe(1_000_005);
    expect(clock()).toBe(1_000_005);
    wall.advance(TEN_MINUTES + 10);
    expect(clock()).toBe(1_000_015);
  });

  it("passes a non-finite source value through so the Engine still rejects it", () => {
    const clock = createMonotonicClock(() => Number.NaN);
    expect(clock()).toBeNaN();
  });

  it("after a backward step the player can still play, and Engine timestamps stay ordered", () => {
    const wall = wallClock();
    const controller = createGameController(createBrowserDependencies(wall.read, () => 0.1), { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    wall.advance(1000);
    expect(controller.submitMove("paper").match?.rounds).toHaveLength(1);
    wall.advance(-TEN_MINUTES);
    const next = controller.submitMove("rock");
    expect(next.phase).toBe("feedback");
    expect(next.error).toBeNull();
    const match = next.match!;
    expect(match.rounds).toHaveLength(2);
    expect(match.rounds[1].playedAt).toBeGreaterThanOrEqual(match.rounds[0].playedAt);
    expect(match.rounds[0].playedAt).toBeGreaterThanOrEqual(match.startedAt!);
  });

  it("after a backward step the player can abandon the match", () => {
    const wall = wallClock();
    const controller = createGameController(createBrowserDependencies(wall.read, () => 0.1), { mode: "best_of_3", difficulty: "easy" });
    controller.startMatch();
    wall.advance(1000);
    controller.submitMove("paper");
    wall.advance(-TEN_MINUTES);
    const abandoned = controller.abandon();
    expect(abandoned.error).toBeNull();
    expect(abandoned.match?.status).toBe("abandoned");
    expect(abandoned.match!.completedAt).toBeGreaterThanOrEqual(abandoned.match!.rounds[0].playedAt);
    expect(controller.replay().phase).toBe("active");
  });

  it("after a backward step the player can end an Endless match", () => {
    const wall = wallClock();
    const controller = createGameController(createBrowserDependencies(wall.read, () => 0.1), { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    wall.advance(1000);
    controller.submitMove("paper");
    wall.advance(-TEN_MINUTES);
    const ended = controller.completeEndless();
    expect(ended.error).toBeNull();
    expect(ended.match).toMatchObject({ status: "completed", winner: "player" });
  });

  it("after a backward step a failed move can be retried", () => {
    const wall = wallClock();
    let calls = 0;
    const random = () => {
      calls += 1;
      if (calls === 2) throw new Error("AI unavailable");
      return 0.1;
    };
    const controller = createGameController(createBrowserDependencies(wall.read, random), { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    wall.advance(1000);
    controller.submitMove("paper");
    wall.advance(-TEN_MINUTES);
    expect(controller.submitMove("scissors").phase).toBe("error");
    const retried = controller.retry();
    expect(retried.error).toBeNull();
    expect(retried.match?.rounds.map((round) => round.playerMove)).toEqual(["paper", "scissors"]);
  });

  it("an injected clock that goes backwards is still rejected by the Engine (validation not bypassed)", () => {
    let time = 1_000_000;
    const controller = createGameController({ ...runtime(), now: () => time }, { mode: "endless", difficulty: "easy" });
    controller.startMatch();
    time -= TEN_MINUTES;
    const failed = controller.submitMove("rock");
    expect(failed.phase).toBe("error");
    expect(failed.error?.message).toMatch(/must not precede/);
    expect(failed.match?.rounds).toEqual([]);
  });
});
