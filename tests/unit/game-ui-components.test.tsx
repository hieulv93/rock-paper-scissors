import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Match } from "@/features/game/types/domain";
import * as gameControllerModule from "@/features/game/controllers/use-game-controller";
import type { ControllerPhase } from "@/features/game/controllers/use-game-controller";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameScreen } from "@/features/game/components/game-screen";
import { advance, finishRoundPresentation, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

// Unmount between tests (no Vitest globals, so Testing Library does not clean up automatically).
afterEach(() => {
  cleanup();
  restorePresentationTimers();
  vi.restoreAllMocks();
});

describe("Game Screen", () => {
  it("provides accessible setup controls and starts a keyboard-playable match", async () => {
    // RPS-011: the round result is shown after the presentation, so its time is advanced with fake timers.
    const user = setupWithFakeTimers();
    render(<GameScreen />);

    // RPS-010: the app opens on Landing; setup controls live in the Game Options view.
    await user.click(screen.getByRole("button", { name: /game options/i }));

    await user.click(screen.getByRole("radio", { name: /single round/i }));
    await user.click(screen.getByRole("radio", { name: /easy/i }));
    const start = screen.getByRole("button", { name: /start game/i });
    expect(start).toBeEnabled();
    await user.click(start);

    const rock = screen.getByRole("button", { name: /play rock/i });
    rock.focus();
    await user.keyboard("{Enter}");
    finishRoundPresentation();
    expect(screen.getByRole("status")).toHaveTextContent(/round|match/i);
    expect(screen.queryByRole("button", { name: /play paper/i })).toBeNull();
  });

  it("disables every move while an error is displayed and enables moves after retry", async () => {
    const user = userEvent.setup();

    const match: Match = {
      id: "test-match",
      mode: "endless",
      difficulty: "normal",
      opponentType: "computer",
      targetWins: null,
      status: "in_progress",
      score: { playerWins: 0, computerWins: 0, draws: 0 },
      rounds: [],
      winner: null,
      createdAt: 1,
      startedAt: 1,
      completedAt: null,
    };

    const retry = vi.fn();

    vi.spyOn(gameControllerModule, "useGameController").mockImplementation(() => {
      const [phase, setPhase] = useState<ControllerPhase>("error");

      const handleRetry = () => {
        retry();
        setPhase("feedback");
      };

      return {
        phase,
        setup: { mode: "endless", difficulty: "normal" },
        match,
        latestRound: null,
        error:
          phase === "error"
            ? { code: "CONTROLLER_ERROR", message: "Simulated move failure." }
            : null,
        setSetup: vi.fn(),
        startMatch: vi.fn(),
        submitMove: vi.fn(),
        completeEndless: vi.fn(),
        abandon: vi.fn(),
        retry: handleRetry,
        replay: vi.fn(),
        returnToSetup: vi.fn(),
      };
    });

    render(<GameScreen />);

    // RPS-012 AC-12-06: a move-related title and a user-facing message; the raw Controller message is not shown.
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("That move could not be completed");
    expect(alert).toHaveTextContent("Your move was not played and the score has not changed.");
    expect(alert).not.toHaveTextContent("Simulated move failure.");
    expect(alert).toHaveAttribute("data-error-code", "CONTROLLER_ERROR");
    expect(screen.getByRole("button", { name: /retry move/i })).toBeEnabled();

    for (const move of ["rock", "paper", "scissors"]) {
      expect(screen.getByRole("button", { name: new RegExp(`play ${move}`, "i") })).toBeDisabled();
    }

    await user.click(screen.getByRole("button", { name: /retry move/i }));

    expect(retry).toHaveBeenCalledOnce();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: /retry move/i })).toBeNull();

    for (const move of ["rock", "paper", "scissors"]) {
      expect(screen.getByRole("button", { name: new RegExp(`play ${move}`, "i") })).toBeEnabled();
    }
  });
});

// RPS-012 AC-12-06: failures are titled by the action that failed, with user-facing copy and no raw message.
describe("RPS-012 gameplay error presentation", () => {
  const RAW = "completedAt must not precede match timestamps";

  function mockFailingLifecycle() {
    const match: Match = {
      id: "m",
      mode: "endless",
      difficulty: "easy",
      opponentType: "computer",
      targetWins: null,
      status: "in_progress",
      score: { playerWins: 0, computerWins: 0, draws: 0 },
      rounds: [],
      winner: null,
      createdAt: 1,
      startedAt: 1,
      completedAt: null,
    };
    vi.spyOn(gameControllerModule, "useGameController").mockImplementation(() => {
      const [failed, setFailed] = useState(false);
      return {
        phase: failed ? "error" : "active",
        setup: { mode: "endless", difficulty: "easy" },
        match,
        latestRound: null,
        error: failed ? { code: "INVALID_TIMESTAMP", message: RAW } : null,
        setSetup: vi.fn(),
        startMatch: vi.fn(),
        submitMove: vi.fn(),
        completeEndless: () => setFailed(true),
        abandon: () => setFailed(true),
        retry: vi.fn(),
        replay: vi.fn(),
        returnToSetup: vi.fn(),
      };
    });
  }

  it.each([
    ["Abandon match", "The match could not be abandoned"],
    ["End match", "The match could not be ended"],
  ])("a failed %s is not presented as a move failure and offers no Retry move", async (action, title) => {
    const user = userEvent.setup();
    mockFailingLifecycle();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: action }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(title);
    expect(alert).toHaveTextContent("The match is still in progress. Please try again.");
    expect(alert).not.toHaveTextContent("That move could not be completed");
    expect(alert).not.toHaveTextContent(RAW);
    expect(screen.queryByRole("button", { name: /retry move/i })).toBeNull();
    // The player can still try to leave the match.
    expect(screen.getByRole("button", { name: "Abandon match" })).toBeEnabled();
  });

  it("Move error -> Retry move succeeds through the real Controller (test-only fault injection)", async () => {
    // TEST-ONLY FAULT INJECTION: 1.5 is outside the RandomSource contract [0, 1), so the real AI rejects it and the
    // real Controller reports a move failure. Math.random never returns 1.5; this is not a production failure mode.
    const values = [1.5, 0.9];
    vi.spyOn(Math, "random").mockImplementation(() => values.shift() ?? 0.1);
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("radio", { name: /endless/i }));
    await user.click(screen.getByRole("radio", { name: /easy/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));

    await user.click(screen.getByRole("button", { name: /play rock/i }));
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("That move could not be completed");
    expect(alert).not.toHaveTextContent(/RandomSource/);
    expect(alert).toHaveAttribute("data-error-code", "INVALID_AI_INPUT");
    expect(screen.getByRole("button", { name: /play paper/i })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: /retry move/i }));
    expect(screen.queryByRole("alert")).toBeNull();
    finishRoundPresentation();
    // The original move (Rock) was retried once against the scripted Scissors (0.9): one round, a player win.
    expect(screen.getByRole("status")).toHaveTextContent("You won this round");
    expect(screen.getByRole("status")).toHaveTextContent("Round 1: You played rock; the computer played scissors.");
    expect(screen.queryByRole("button", { name: /retry move/i })).toBeNull();
  });
});

// RPS-012 AC-12-10 (PO-approved live-region improvement). Automated DOM evidence only: this is NOT a screen-reader
// result. A MutationObserver records every DOM change inside the polite round live region.
describe("RPS-012 round result live region", () => {
  async function startBestOf3(values: number[]) {
    // Scripted Easy computer moves via Math.random (test-only): 0.1 Rock, 0.5 Paper, 0.9 Scissors.
    vi.spyOn(Math, "random").mockImplementation(() => values.shift() ?? 0.1);
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("radio", { name: /best of 3/i }));
    await user.click(screen.getByRole("radio", { name: /easy/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));
    return user;
  }

  function observe(region: HTMLElement) {
    // Records delivered to the callback (after awaited user events) and still-pending records are both counted.
    let delivered = 0;
    const observer = new MutationObserver((records) => { delivered += records.length; });
    observer.observe(region, { subtree: true, childList: true, characterData: true, attributes: true });
    /** DOM changes inside the region since the last call. */
    const changes = () => {
      const count = delivered + observer.takeRecords().length;
      delivered = 0;
      return count;
    };
    return { changes, stop: () => observer.disconnect() };
  }

  it("keeps one stable polite region and updates it exactly once per round, never during the countdown", async () => {
    const user = await startBestOf3([0.1, 0.1]);
    // The region exists, with the hint, before any result content is inserted.
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveAttribute("aria-atomic", "true");
    expect(region).toHaveTextContent("Choose Rock, Paper, or Scissors to play.");
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);
    const log = observe(region);

    for (const [round, move, text] of [
      [1, "rock", "This round was a draw"],
      [2, "paper", "You won this round"],
    ] as const) {
      const before = region.textContent;
      await user.click(screen.getByRole("button", { name: new RegExp(`play ${move}`, "i") }));
      // Ready, rhythm (3-2-1), reveal and battle effect: no change inside the live region.
      for (const step of [500, 833, 834, 833, 699]) {
        advance(step);
        expect(log.changes(), `round ${round}: no announcement during the presentation`).toBe(0);
        expect(region.textContent).toBe(before);
      }
      // 3.7 s: the result is written into the same element, in one update.
      advance(1);
      expect(log.changes(), `round ${round}: updated`).toBeGreaterThan(0);
      expect(screen.getByRole("status")).toBe(region);
      expect(region).toHaveTextContent(text);
      expect(region).toHaveTextContent(`Round ${round}: You played ${move}; the computer played rock.`);
      // No duplicate: later renders (focus restoration, timers) do not touch the region again.
      advance(5000);
      expect(log.changes(), `round ${round}: no second update`).toBe(0);
      expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);
    }
    log.stop();
  });

  it("a round result announced once is not re-announced by an identical later state", async () => {
    const user = await startBestOf3([0.1]);
    const region = screen.getByRole("status");
    const log = observe(region);
    await user.click(screen.getByRole("button", { name: /play rock/i }));
    advance(3700);
    expect(log.changes()).toBeGreaterThan(0);
    const announced = region.textContent;
    // Interacting without a new round (focus moves, a disabled-move click) leaves the region untouched.
    await user.tab();
    await user.tab();
    advance(1000);
    expect(log.changes()).toBe(0);
    expect(region.textContent).toBe(announced);
    log.stop();
  });
});

// RPS-012 AC-12-10 (PO-approved persistent region): the final match result is written into the same region, which
// becomes assertive before the result text. Automated DOM evidence only, NOT a screen-reader result.
describe("RPS-012 final match result live region", () => {
  async function start(mode: RegExp, values: number[]) {
    vi.spyOn(Math, "random").mockImplementation(() => values.shift() ?? 0.1);
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("radio", { name: mode }));
    await user.click(screen.getByRole("radio", { name: /easy/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));
    return user;
  }

  /** Splits DOM changes inside the region into content changes and aria-live attribute changes. */
  function observe(region: HTMLElement) {
    // Records delivered to the callback (after awaited user events) and still-pending records are both counted.
    let delivered: MutationRecord[] = [];
    const observer = new MutationObserver((records) => delivered.push(...records));
    observer.observe(region, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-live"] });
    return () => {
      const records = [...delivered, ...observer.takeRecords()];
      delivered = [];
      return {
        content: records.filter((r) => r.type !== "attributes").length,
        politeness: records.filter((r) => r.type === "attributes").length,
      };
    };
  }

  const liveRegions = () => document.querySelectorAll("[aria-live]");

  it("final round: priority turns assertive at the move, the result text is written once at 3.7 s into the same region", async () => {
    // Best of 3, Easy: computer plays Rock twice; Paper wins both rounds, the second is final.
    const user = await start(/best of 3/i, [0.1, 0.1]);
    const region = screen.getByRole("status");
    const changes = observe(region);

    await user.click(screen.getByRole("button", { name: /play paper/i }));
    advance(3700);
    expect(changes()).toEqual({ content: expect.any(Number), politeness: 0 });
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toHaveTextContent("You won this round");

    // Final move: the Controller has finished the match; only the priority changes, the text does not.
    const before = region.textContent;
    await user.click(screen.getByRole("button", { name: /play paper/i }));
    expect(region).toHaveAttribute("aria-live", "assertive");
    expect(changes()).toEqual({ content: 0, politeness: 1 });
    for (const step of [500, 833, 834, 833, 699]) {
      advance(step);
      expect(changes(), "nothing announced during countdown, reveal and effect").toEqual({ content: 0, politeness: 0 });
      expect(region.textContent).toBe(before);
    }
    // 3.7 s: the final result is written into the same, already assertive region.
    advance(1);
    const final = changes();
    expect(final.content).toBeGreaterThan(0);
    expect(final.politeness).toBe(0);
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveAttribute("aria-live", "assertive");
    expect(region).toHaveAttribute("aria-atomic", "true");
    expect(region).toHaveTextContent("You won the match. Final score: You 2, Draws 0, Computer 0.");
    // Visible result unchanged and not a second live region.
    expect(screen.getByRole("heading", { level: 2, name: "You won the match" })).toBeVisible();
    expect(screen.getByRole("region", { name: "You won the match" })).not.toHaveAttribute("aria-live");
    expect(liveRegions()).toHaveLength(1);
    // No duplicate final announcement.
    advance(5000);
    await user.tab();
    expect(changes()).toEqual({ content: 0, politeness: 0 });
    expect(liveRegions()).toHaveLength(1);
  });

  it.each([
    ["End match", /endless/i, "You won the match. Final score: You 1, Draws 0, Computer 0."],
    ["Abandon match", /endless/i, "Match abandoned. Final score: You 1, Draws 0, Computer 0."],
  ])("%s updates the same region with an assertive final result, once", async (action, mode, text) => {
    const user = await start(mode, [0.1]);
    const region = screen.getByRole("status");
    await user.click(screen.getByRole("button", { name: /play paper/i }));
    advance(3700);
    expect(region).toHaveAttribute("aria-live", "polite");
    const changes = observe(region);
    await user.click(screen.getByRole("button", { name: action }));
    expect(screen.getByRole("status")).toBe(region);
    expect(region).toHaveAttribute("aria-live", "assertive");
    expect(region).toHaveTextContent(text);
    expect(changes().content).toBeGreaterThan(0);
    expect(liveRegions()).toHaveLength(1);
    advance(5000);
    expect(changes()).toEqual({ content: 0, politeness: 0 });
  });

  it("Play again starts a new polite region for the new match", async () => {
    const user = await start(/single round/i, [0.1]);
    const first = screen.getByRole("status");
    await user.click(screen.getByRole("button", { name: /play paper/i }));
    advance(3700);
    expect(first).toHaveAttribute("aria-live", "assertive");
    await user.click(screen.getByRole("button", { name: "Play again" }));
    const next = screen.getByRole("status");
    expect(next).not.toBe(first);
    expect(next).toHaveAttribute("aria-live", "polite");
    expect(next).toHaveTextContent("Choose Rock, Paper, or Scissors to play.");
    expect(liveRegions()).toHaveLength(1);
  });
});
