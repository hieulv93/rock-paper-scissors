import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GameScreen, PLAY_NOW_INPUT_GUARD_MS } from "@/features/game/components/game-screen";
import { createGameController, type GameRuntimeDependencies } from "@/features/game/controllers/use-game-controller";
import type { Difficulty, GameMode, Move } from "@/features/game/types/domain";
import { advance, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

/*
 * Best of 3, Best of 5 and Endless (S1.1 §8.3 – §8.5) through the real Controller, Engine and AI. A test may force
 * the Computer's next move through a wrapper around chooseComputerMove (test-only; the Engine still decides the
 * result). The wrapper also records how many AI Memory rounds the AI received at each decision, and the guest
 * store's reset() calls are counted.
 */
const forced = vi.hoisted(() => ({ moves: [] as Move[] }));
const ai = vi.hoisted(() => ({ seen: [] as number[], difficulties: [] as string[], resets: 0 }));
vi.mock("@/features/game/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game/ai")>();
  return {
    ...actual,
    chooseComputerMove: (input: Parameters<typeof actual.chooseComputerMove>[0]) => {
      ai.seen.push(input.memory.rounds.length);
      ai.difficulties.push(input.difficulty);
      const move = actual.chooseComputerMove(input); // every difficulty really runs
      return forced.moves.shift() ?? move;
    },
    createSessionAiMemoryStore: (...args: Parameters<typeof actual.createSessionAiMemoryStore>) => {
      const store = actual.createSessionAiMemoryStore(...args);
      return { ...store, reset: () => { ai.resets += 1; store.reset(); } };
    },
  };
});

const T_RESULT = 5500;
const beats: Record<Move, Move> = { rock: "scissors", paper: "rock", scissors: "paper" };
const loses: Record<Move, Move> = { rock: "paper", paper: "scissors", scissors: "rock" };
type Outcome = "W" | "L" | "D";
/** The Computer move that gives the Player `outcome` when the Player plays `player`. */
const computerFor = (player: Move, outcome: Outcome): Move => (outcome === "W" ? beats[player] : outcome === "L" ? loses[player] : player);

beforeEach(() => {
  forced.moves = [];
  ai.seen = [];
  ai.difficulties = [];
  ai.resets = 0;
});

afterEach(() => {
  cleanup();
  restorePresentationTimers();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------------------------------------------
// Controller: match rules come from the Engine; AI Memory spans rounds and matches.
// ---------------------------------------------------------------------------------------------------------------

function runtime(): GameRuntimeDependencies {
  let id = 0;
  return { createId: (kind) => `${kind}-${++id}`, now: () => 1, random: () => 0.42 };
}

function controllerFor(mode: GameMode, difficulty: Difficulty = "normal") {
  const controller = createGameController(runtime(), { mode, difficulty });
  controller.startMatch();
  return controller;
}

/** Plays `outcomes` with the Player always on Rock; returns the snapshot after each round. */
function play(controller: ReturnType<typeof createGameController>, outcomes: Outcome[]) {
  return outcomes.map((outcome) => {
    forced.moves.push(computerFor("rock", outcome));
    return controller.submitMove("rock");
  });
}

describe("multi-round match rules through the Controller (S1.1 §8.3 – §8.5)", () => {
  it("Best of 3 ends when either side reaches 2 wins, not before; draws never score", () => {
    const player = controllerFor("best_of_3");
    const steps = play(player, ["W", "D", "D", "L", "W"]);
    expect(steps.slice(0, 4).map((step) => step.match?.status)).toEqual(["in_progress", "in_progress", "in_progress", "in_progress"]);
    expect(steps[2].match?.score).toEqual({ playerWins: 1, computerWins: 0, draws: 2 });
    const last = steps[4].match!;
    expect(last.status).toBe("completed");
    expect(last.winner).toBe("player");
    expect(last.score).toEqual({ playerWins: 2, computerWins: 1, draws: 2 });
    expect(last.rounds).toHaveLength(5); // draws extend the match (no 3-round cap in S1.1)

    const computer = controllerFor("best_of_3");
    const end = play(computer, ["L", "L"]).at(-1)!.match!;
    expect(end.status).toBe("completed");
    expect(end.winner).toBe("computer");
  });

  it("Best of 5 ends when either side reaches 3 wins, not before", () => {
    const controller = controllerFor("best_of_5");
    const steps = play(controller, ["W", "L", "W", "L", "D", "W"]);
    expect(steps.slice(0, 5).every((step) => step.match?.status === "in_progress")).toBe(true);
    expect(steps[4].match?.score).toEqual({ playerWins: 2, computerWins: 2, draws: 1 });
    expect(steps[5].match?.status).toBe("completed");
    expect(steps[5].match?.winner).toBe("player");

    const computer = controllerFor("best_of_5");
    expect(play(computer, ["L", "L", "L"]).at(-1)!.match?.winner).toBe("computer");
  });

  it("no further round is accepted after a match has ended", () => {
    const controller = controllerFor("best_of_3");
    play(controller, ["W", "W"]);
    const after = controller.submitMove("paper");
    expect(after.phase).toBe("error");
    expect(after.match?.rounds).toHaveLength(2);
    expect(after.match?.status).toBe("completed");
    expect(controller.getAiMemory().rounds).toHaveLength(2);
  });

  it("Endless continues beyond 5 rounds and ends only by End game, with the Engine's winner", () => {
    const controller = controllerFor("endless");
    const steps = play(controller, ["W", "L", "D", "W", "W", "L", "D", "W"]);
    expect(steps.every((step) => step.match?.status === "in_progress")).toBe(true);
    expect(steps.at(-1)!.match?.score).toEqual({ playerWins: 4, computerWins: 2, draws: 2 });
    const ended = controller.completeEndless();
    expect(ended.match?.status).toBe("completed");
    expect(ended.match?.winner).toBe("player");
    expect(controller.submitMove("rock").match?.rounds).toHaveLength(8);
  });

  it("all three difficulties run in every multi-round mode", () => {
    for (const mode of ["best_of_3", "best_of_5", "endless"] as const) {
      for (const difficulty of ["easy", "normal", "hard"] as const) {
        ai.difficulties = [];
        const controller = controllerFor(mode, difficulty);
        for (const move of ["rock", "paper", "scissors", "rock"] as const) {
          if (controller.getState().match?.status !== "in_progress") break;
          const state = controller.submitMove(move);
          expect(state.error).toBeNull();
        }
        expect(ai.difficulties.length).toBeGreaterThan(0);
        expect(new Set(ai.difficulties)).toEqual(new Set([difficulty]));
      }
    }
  });

  it("AI Memory: every completed round (draws included) is recorded once, across rounds, matches and modes", () => {
    const controller = controllerFor("best_of_3");
    play(controller, ["D", "W", "L", "W"]); // match ends at 2 wins
    expect(controller.getAiMemory().rounds).toHaveLength(4);
    controller.replay(); // Play again: a fresh match
    expect(controller.getState().match?.score).toEqual({ playerWins: 0, computerWins: 0, draws: 0 });
    play(controller, ["D"]);
    controller.abandon();
    controller.returnToSetup(); // Back to Home
    controller.setSetup({ mode: "endless", difficulty: "hard" }); // change Game Mode
    controller.startMatch();
    play(controller, ["W", "D"]);
    // The AI saw 0, 1, 2, … completed rounds: never the round it was deciding, and nothing was lost or doubled.
    expect(ai.seen).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(controller.getAiMemory().rounds).toHaveLength(7);
    expect(controller.getAiMemory().rounds.filter((round) => round.playerMove === round.computerMove)).toHaveLength(3); // draws
    expect(ai.resets).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// UI: the Quick Play view for Best of 3 / 5 and Endless.
// ---------------------------------------------------------------------------------------------------------------

const quickPlay = () => screen.getByTestId("quick-play");
const moveButton = (move: Move) => screen.getByRole("button", { name: `Play ${move[0].toUpperCase()}${move.slice(1)}` });
const button = (name: RegExp) => screen.queryByRole("button", { name });
const score = () => screen.getByTestId("match-score");
const progress = () => screen.getByTestId("match-progress");
const resultLabel = () => screen.getByTestId("quick-play-result").querySelector("h2");
const stat = (name: string) => within(screen.getByTestId("session-stats")).getByText((_, node) => node?.getAttribute("data-stat") === name);

async function startMode(user: ReturnType<typeof setupWithFakeTimers>, mode: RegExp, difficulty?: RegExp) {
  await user.click(screen.getByRole("button", { name: /game options/i }));
  await user.click(screen.getByRole("radio", { name: mode }));
  if (difficulty) await user.click(screen.getByRole("radio", { name: difficulty }));
  await user.click(screen.getByRole("button", { name: /start game/i }));
}

/** Plays one round with the forced outcome and waits for its result (T_result). */
async function playRound(user: ReturnType<typeof setupWithFakeTimers>, outcome: Outcome, move: Move = "rock") {
  forced.moves.push(computerFor(move, outcome));
  await user.click(moveButton(move));
  advance(T_RESULT);
}

async function nextRound(user: ReturnType<typeof setupWithFakeTimers>) {
  await user.click(button(/^next round$/i)!);
  advance(PLAY_NOW_INPUT_GUARD_MS + 1);
}

describe("Best of 3 / Best of 5 view", () => {
  it("shows the format, score and round progress; the score updates with the result, not before", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i, /hard/i);

    expect(screen.getByTestId("match-format")).toHaveTextContent("Best of 3 · Hard");
    expect(score()).toHaveAttribute("data-player", "0");
    expect(score()).toHaveAttribute("data-computer", "0");
    expect(progress()).toHaveTextContent("Round 1 · First to 2 wins · Draws 0");

    forced.moves.push("scissors");
    await user.click(moveButton("rock"));
    advance(T_RESULT - 1);
    expect(score()).toHaveAttribute("data-player", "0"); // not revealed during the presentation
    advance(1);
    expect(score()).toHaveAttribute("data-player", "1");
    expect(progress()).toHaveTextContent("Round 1 · First to 2 wins · Draws 0");
  });

  it("a round result is distinct from the match result: WIN + Next round mid-match, MATCH WON + Play again at the end", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);

    await playRound(user, "W");
    expect(resultLabel()).toHaveTextContent(/^WIN$/);
    expect(quickPlay()).toHaveAttribute("data-match", "in-progress");
    expect(button(/^next round$/i)).toHaveFocus();
    expect(button(/play again/i)).toBeNull();

    await nextRound(user);
    expect(resultLabel()).toBeNull();
    expect(progress()).toHaveTextContent("Round 2 · First to 2 wins · Draws 0");
    for (const move of ["rock", "paper", "scissors"] as const) expect(moveButton(move)).toBeEnabled();

    await playRound(user, "D");
    expect(resultLabel()).toHaveTextContent(/^DRAW$/);
    expect(score()).toHaveAttribute("data-player", "1");
    expect(score()).toHaveAttribute("data-computer", "0");
    expect(progress()).toHaveTextContent("Draws 1");
    await nextRound(user);

    await playRound(user, "W");
    expect(quickPlay()).toHaveAttribute("data-match", "over");
    expect(resultLabel()).toHaveTextContent("MATCH WON");
    expect(screen.getByTestId("quick-play-result")).toHaveAttribute("data-match-result", "win");
    expect(screen.getByText("Final score 2–0 · 3 rounds")).toBeInTheDocument();
    expect(screen.getByTestId("quick-play-announcement")).toHaveTextContent(/You win\..* You win the match, 2–0\./);
    expect(button(/^next round$/i)).toBeNull();
    expect(button(/play again/i)).toHaveFocus();
    // No further round can start: the move controls are hidden and disabled.
    expect(screen.getByRole("button", { name: "Play Rock", hidden: true })).toBeDisabled();
  });

  it("MATCH LOST when the Computer reaches 3 first in Best of 5", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 5/i);
    for (const outcome of ["L", "W", "L", "D"] as const) {
      await playRound(user, outcome);
      expect(quickPlay()).toHaveAttribute("data-match", "in-progress");
      await nextRound(user);
    }
    expect(progress()).toHaveTextContent("Round 5 · First to 3 wins · Draws 1");
    await playRound(user, "L");
    expect(resultLabel()).toHaveTextContent("MATCH LOST");
    expect(screen.getByText("Final score 1–3 · 5 rounds")).toBeInTheDocument();
  });

  it("Play again starts a fresh match (0–0, Round 1) and keeps AI Memory and the round statistics", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);
    await playRound(user, "W");
    await nextRound(user);
    await playRound(user, "W");
    expect(stat("played")).toHaveTextContent("2");

    await user.click(button(/play again/i)!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    expect(quickPlay()).toHaveAttribute("data-match", "in-progress");
    expect(score()).toHaveAttribute("data-player", "0");
    expect(progress()).toHaveTextContent("Round 1 · First to 2 wins · Draws 0");
    await playRound(user, "D");
    expect(ai.seen).toEqual([0, 1, 2]); // learning continues across matches
    expect(stat("played")).toHaveTextContent("3");
    expect(stat("wins")).toHaveTextContent("2");
    expect(stat("draws")).toHaveTextContent("1");
  });

  it("Session Statistics record each round once (Next round, re-renders and the match end add nothing)", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);
    await playRound(user, "W");
    advance(10_000);
    await nextRound(user);
    await playRound(user, "L");
    await nextRound(user);
    await playRound(user, "W");
    advance(60_000);
    expect(stat("played")).toHaveTextContent("3");
    expect(within(screen.getByTestId("recent-results")).getAllByRole("listitem").map((item) => item.getAttribute("data-result"))).toEqual(["win", "lose", "win"]);
  });

  it("Back to Home between rounds leaves the match and keeps AI Memory", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 5/i);
    await playRound(user, "D");
    expect(button(/back to home/i)).toBeInTheDocument(); // offered between rounds, in the top bar
    await user.click(button(/back to home/i)!);
    expect(screen.getByRole("heading", { level: 1, name: /rock paper scissors/i })).toBeInTheDocument();
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);

    await user.click(screen.getByRole("button", { name: /play vs computer/i })); // same Best of 5 setup
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    expect(quickPlay()).toHaveAttribute("data-mode", "best_of_5");
    await playRound(user, "W");
    expect(ai.seen).toEqual([0, 1]);
    expect(ai.resets).toBe(0);
  });

  it("Back to Home and Next round are not offered while a round is being presented", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);
    forced.moves.push("rock");
    await user.click(moveButton("rock"));
    advance(1000);
    expect(button(/back to home/i)).toBeNull();
    expect(button(/^next round$/i)).toBeNull();
    advance(T_RESULT - 1000);
    expect(button(/^next round$/i)).toBeEnabled();
  });

  it("keyboard: Next round takes focus at the result; Enter returns to the moves with the first move focused", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);
    moveButton("paper").focus();
    forced.moves.push("rock");
    await user.keyboard("{Enter}");
    advance(T_RESULT - 1);
    expect(button(/^next round$/i)).toBeNull();
    advance(1);
    expect(button(/^next round$/i)).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(moveButton("rock")).toHaveFocus();
  });

  it("touch: tapped moves and a tapped Next round play the match", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /best of 3/i);
    forced.moves.push("scissors");
    await user.pointer({ keys: "[TouchA]", target: moveButton("rock") });
    advance(T_RESULT);
    await user.pointer({ keys: "[TouchA]", target: button(/^next round$/i)! });
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    forced.moves.push("scissors");
    await user.pointer({ keys: "[TouchA]", target: moveButton("rock") });
    advance(T_RESULT);
    expect(resultLabel()).toHaveTextContent("MATCH WON");
  });
});

describe("Endless view", () => {
  it("shows the round number and running totals, continues past 5 rounds, and End game shows the result", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /endless/i);
    expect(screen.getByTestId("match-format")).toHaveTextContent("Endless · Normal");
    expect(progress()).toHaveTextContent("Round 1 · Draws 0");
    expect(button(/end game/i)).toBeNull(); // nothing to end before the first round

    const outcomes: Outcome[] = ["W", "L", "D", "W", "W", "L"];
    for (const [index, outcome] of outcomes.entries()) {
      await playRound(user, outcome);
      expect(quickPlay()).toHaveAttribute("data-match", "in-progress");
      expect(progress()).toHaveTextContent(`Round ${index + 1}`);
      if (index < outcomes.length - 1) await nextRound(user);
    }
    expect(score()).toHaveAttribute("data-player", "3");
    expect(score()).toHaveAttribute("data-computer", "2");
    expect(progress()).toHaveTextContent("Draws 1");

    await user.click(button(/end game/i)!);
    expect(quickPlay()).toHaveAttribute("data-match", "over");
    expect(resultLabel()).toHaveTextContent("MATCH WON");
    expect(screen.getByText("Final score 3–2 · 6 rounds")).toBeInTheDocument();
    expect(button(/play again/i)).toHaveFocus();
    expect(stat("played")).toHaveTextContent("6");
  });

  it("End game from Choose Move (top bar) ends the match; a tie shows MATCH TIED", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /endless/i);
    await playRound(user, "W");
    await nextRound(user);
    await playRound(user, "L");
    await nextRound(user);

    await user.click(button(/end game/i)!);
    expect(resultLabel()).toHaveTextContent("MATCH TIED");
    expect(screen.getByTestId("quick-play-result")).toHaveAttribute("data-match-result", "tie");
    expect(button(/play again/i)).toBeInTheDocument();
    expect(button(/end game/i)).toBeNull();
  });

  it("a second tap right after End game does not hit the Back to Home that replaces it", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /endless/i);
    await playRound(user, "W");
    await user.click(button(/end game/i)!);
    advance(120);
    await user.click(button(/back to home/i)!); // the second tap of a double-tap
    expect(quickPlay()).toHaveAttribute("data-match", "over"); // still on the result, not Landing
    advance(PLAY_NOW_INPUT_GUARD_MS);
    await user.click(button(/back to home/i)!); // a deliberate tap works
    expect(screen.getByRole("heading", { level: 1, name: /rock paper scissors/i })).toBeInTheDocument();
  });

  it("Play again after End game starts a new Endless match; Back to Home mid-match keeps AI Memory", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startMode(user, /endless/i);
    await playRound(user, "D");
    await user.click(button(/end game/i)!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1); // End game installs the double-tap guard (its spot becomes Back to Home)
    await user.click(button(/play again/i)!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    expect(progress()).toHaveTextContent("Round 1 · Draws 0");
    await playRound(user, "W");

    await user.click(button(/back to home/i)!); // between rounds (abandons this match)
    expect(screen.getByRole("heading", { level: 1, name: /rock paper scissors/i })).toBeInTheDocument();
    expect(ai.seen).toEqual([0, 1]);
    expect(ai.resets).toBe(0);
  });
});

describe("a new guest session", () => {
  it("a reload (new Game screen) starts with empty AI Memory in any mode", async () => {
    const user = setupWithFakeTimers();
    const first = render(<GameScreen />);
    await startMode(user, /best of 3/i);
    await playRound(user, "D");
    first.unmount();

    render(<GameScreen />);
    await startMode(user, /endless/i);
    await playRound(user, "W");
    expect(ai.seen).toEqual([0, 0]);
  });
});
