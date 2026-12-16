import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as gameControllerModule from "@/features/game/controllers/use-game-controller";
import type { ControllerPhase, GameSetup } from "@/features/game/controllers/use-game-controller";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
import { GameScreen, PLAY_NOW_INPUT_GUARD_MS } from "@/features/game/components/game-screen";
import { finishResultHold, finishRoundPresentation, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

type GameHook = ReturnType<typeof gameControllerModule.useGameController>;

// Vitest globals are off, so Testing Library does not auto-clean between tests.
afterEach(() => {
  cleanup();
  // RPS-011 V2.0: tests that assert a Quick Play result advance fake time past the presentation.
  restorePresentationTimers();
  vi.restoreAllMocks();
});

/** RPS-011 V2.0 OP-QP-11: the single Quick Play result announcement. */
const RESULT_ANNOUNCEMENT = /^(You win\.|You lose\.|Draw\.) You played (Rock|Paper|Scissors); the computer played (Rock|Paper|Scissors)\.$/;

/** Real-time wait past the PLAY NOW double-tap guard, after which pointer input reaches gameplay normally. */
const waitOutPlayNowGuard = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, PLAY_NOW_INPUT_GUARD_MS + 20)));

/** Wraps the real controller hook so tests can read the live controller state (no behaviour change). */
function observeRealController() {
  const realHook = gameControllerModule.useGameController;
  const observed: { latest: GameHook | null; initialSetups: GameSetup[] } = { latest: null, initialSetups: [] };
  vi.spyOn(gameControllerModule, "useGameController").mockImplementation((initialSetup) => {
    if (initialSetup) observed.initialSetups.push(initialSetup);
    const game = realHook(initialSetup);
    observed.latest = game;
    return game;
  });
  return observed;
}

/** A setup-phase hook double whose setup can be chosen, to verify the FR-04 handler in isolation. */
function mockSetupHook(setup: GameSetup, overrides: Partial<GameHook> = {}) {
  const calls: string[] = [];
  const setSetup = vi.fn((value: GameSetup) => calls.push(`setSetup:${value.mode}/${value.difficulty}`));
  const startMatch = vi.fn(() => calls.push("startMatch"));
  vi.spyOn(gameControllerModule, "useGameController").mockImplementation(() => ({
    phase: "setup" as ControllerPhase,
    setup,
    match: null,
    latestRound: null,
    error: null,
    setSetup,
    startMatch,
    submitMove: vi.fn(),
    completeEndless: vi.fn(),
    abandon: vi.fn(),
    retry: vi.fn(),
    replay: vi.fn(),
    returnToSetup: vi.fn(),
    resetSession: vi.fn(),
    ...overrides,
  }));
  return { calls, setSetup, startMatch };
}

const landingHeading = () => screen.queryByRole("heading", { level: 1, name: /rock paper scissors/i });
const playNow = () => screen.getByRole("button", { name: /play now/i });
const gameOptions = () => screen.getByRole("button", { name: /game options/i });
const playOnline = () => screen.getByRole("link", { name: /play online/i });
const leaderboard = () => screen.getByRole("link", { name: /rps ranking/i });
const helpButton = () => screen.getByRole("button", { name: "Help" });

describe("RPS-010 Landing", () => {
  it("AC-01: opens on Landing with the brand and the top navigation (Ranking, Help, Settings)", () => {
    render(<GameScreen />);

    expect(landingHeading()).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("img", { name: /^RPS ARENA/ })).toBeInTheDocument();

    const header = screen.getByRole("banner");
    expect(within(header).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Help", "Settings"]);
    expect(within(header).getByRole("link", { name: "Ranking" })).toHaveAttribute("href", "/online/leaderboard");
    // No statistics feature exists, so its icon in the reference is not shown.
    expect(screen.queryByRole("button", { name: /statistic|stats/i })).toBeNull();
    expect(screen.getByRole("main")).toBeInTheDocument();
  });

  it("Settings (the gear) opens the same Game Options as GAME OPTIONS", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { level: 1, name: "Game Options" })).toBeInTheDocument();
    expect(landingHeading()).toBeNull();
  });

  it("AX-03 / AX-05: decorative layers are hidden; focus order is Ranking, Help, Settings, PLAY NOW, PLAY ONLINE, LEADERBOARD, GAME OPTIONS with no auto-focus", async () => {
    const user = userEvent.setup();
    const { container } = render(<GameScreen />);

    expect(document.body).toHaveFocus();
    for (const img of container.querySelectorAll("[data-testid$='-hand'] img, .landing-decor img, .landing-bg img")) {
      expect(img).toHaveAttribute("alt", "");
      expect(img.closest("[aria-hidden='true']")).not.toBeNull();
    }

    await user.tab();
    expect(screen.getByRole("link", { name: "Ranking" })).toHaveFocus();
    await user.tab();
    expect(helpButton()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Settings" })).toHaveFocus();
    await user.tab();
    expect(playNow()).toHaveFocus();
    await user.tab();
    expect(playOnline()).toHaveFocus();
    await user.tab();
    expect(leaderboard()).toHaveFocus();
    await user.tab();
    expect(gameOptions()).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it("Multiplayer Entry: PLAY ONLINE sits between PLAY NOW and GAME OPTIONS and links to the Online area", () => {
    const { container } = render(<GameScreen />);
    const link = playOnline();
    expect(link).toHaveAttribute("href", "/online");
    expect(link.compareDocumentPosition(gameOptions()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(playNow().compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Secondary actions are grouped; PLAY NOW stays a separate primary control; the mode strip stays non-interactive.
    expect(container.querySelector(".landing-secondary")).toContainElement(link);
    expect(container.querySelector(".landing-secondary")).toContainElement(gameOptions());
    expect(container.querySelector(".landing-secondary")).not.toContainElement(playNow());
    expect(container.querySelector(".landing-strip a, .landing-strip button")).toBeNull();
  });

  it("WS-08 WP-05: LEADERBOARD is a secondary link right after PLAY ONLINE, with a decorative trophy", () => {
    const { container } = render(<GameScreen />);
    const link = leaderboard();
    expect(link).toHaveAttribute("href", "/online/leaderboard");
    expect(link).toHaveAccessibleName("RPS RANKING");
    expect(container.querySelector(".landing-secondary")).toContainElement(link);
    expect(playOnline().compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(link.compareDocumentPosition(gameOptions()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const icon = link.querySelector("svg");
    expect(icon).toHaveAttribute("aria-hidden", "true");
    expect(link).not.toHaveClass("landing-play");
  });

  it("FR-03: supplies the approved defaults through the existing hook parameter", () => {
    const observed = observeRealController();
    render(<GameScreen />);
    expect(observed.initialSetups[0]).toEqual({ mode: "single", difficulty: "normal" });
  });

  it("UX-01 / UX-06: one PLAY NOW activation starts Single Round / Normal with no intermediate step", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(playNow());

    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.match?.mode).toBe("single");
    expect(observed.latest?.match?.difficulty).toBe("normal");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(landingHeading()).toBeNull();
    expect(screen.getByRole("button", { name: /play rock/i })).toBeEnabled();
    // RPS-011 V2.0 (QP-06, OP-QP-14): Single Round / Normal is shown as the Quick Play view, which has no badges.
    const quickPlay = screen.getByTestId("quick-play");
    expect(quickPlay).toHaveAttribute("data-mode", "single");
    expect(quickPlay).toHaveAttribute("data-difficulty", "normal");
    expect(document.querySelector(".game-badge")).toBeNull();
  });

  it("R-12: a repeated PLAY NOW activation starts exactly one match and raises no error", () => {
    const observed = observeRealController();
    render(<GameScreen />);
    const button = playNow();

    // Same render (stale closure) and after re-render.
    act(() => {
      button.click();
      button.click();
    });
    fireEvent.click(button);

    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.error).toBeNull();
    expect(observed.latest?.match?.rounds).toHaveLength(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Double-tap: a second tap ~120 ms after PLAY NOW does not play the gameplay control now under it", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(playNow());
    // The second tap of a double-tap lands on the gameplay view the first tap rendered (Play Paper at 390 × 844).
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 120)));
    await user.click(screen.getByRole("button", { name: /play paper/i }));

    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.match?.rounds).toHaveLength(0);
    expect(observed.latest?.latestRound).toBeNull();
    expect(screen.getByRole("button", { name: /play paper/i })).toBeEnabled();

    // Normal gameplay input works once the transition guard has passed.
    await waitOutPlayNowGuard();
    await user.click(screen.getByRole("button", { name: /play rock/i }));
    expect(observed.latest?.match?.rounds).toHaveLength(1);
    expect(observed.latest?.latestRound?.playerMove).toBe("rock");
  });

  it("AC-05: PLAY NOW falls back to the defaults for missing fields and never starts with null values", async () => {
    const user = userEvent.setup();
    const { calls } = mockSetupHook({ mode: null, difficulty: null });
    render(<GameScreen />);

    await user.click(playNow());

    expect(calls).toEqual(["setSetup:single/normal", "startMatch"]);
  });

  it("AC-05: PLAY NOW keeps a current selection and only fills the missing field", async () => {
    const user = userEvent.setup();
    const { calls } = mockSetupHook({ mode: "best_of_3", difficulty: null });
    render(<GameScreen />);

    await user.click(playNow());

    expect(calls).toEqual(["setSetup:best_of_3/normal", "startMatch"]);
  });

  it("AC-07 / AX-10: the mode strip is informational only and does not change setup", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    const strip = screen.getByRole("list", { name: /game modes/i });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(4);
    expect(within(strip).queryAllByRole("button")).toHaveLength(0);
    expect(within(strip).queryAllByRole("radio")).toHaveLength(0);
    expect(strip.querySelector("[tabindex], [aria-selected], [aria-pressed], [aria-checked]")).toBeNull();

    await user.click(within(strip).getByText("Endless"));
    await user.click(within(strip).getByText("Best of 3 / 5"));
    expect(observed.latest?.setup).toEqual({ mode: "single", difficulty: "normal" });
  });

  it("UX-08: no login or account UI exists in the Landing, Options, Help or gameplay flow", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);
    const authPattern = /log ?in|sign ?in|sign ?up|account|facebook|password/i;

    expect(document.body.textContent).not.toMatch(authPattern);
    await user.click(helpButton());
    expect(document.body.textContent).not.toMatch(authPattern);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(gameOptions());
    expect(document.body.textContent).not.toMatch(authPattern);
    await user.click(screen.getByRole("button", { name: /start game/i }));
    expect(document.body.textContent).not.toMatch(authPattern);
  });
});

describe("RPS-010 Game Options", () => {
  it("AC-06 / UX-03: Options is a view (not a dialog) with the defaults preselected and Start game enabled", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);

    await user.click(gameOptions());

    expect(landingHeading()).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Game Options" })).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector("[aria-modal]")).toBeNull();
    expect(screen.getByRole("radio", { name: /single round/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /normal/i })).toBeChecked();
    expect(screen.getByRole("button", { name: /start game/i })).toBeEnabled();
  });

  it("FR-13: radio names, ids and test ids are preserved", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);
    await user.click(gameOptions());

    for (const mode of ["single", "best_of_3", "best_of_5", "endless"]) {
      const radio = screen.getByTestId(`mode-${mode}`);
      expect(radio).toHaveAttribute("name", "game-mode");
      expect(radio).toHaveAttribute("id", `game-mode-${mode}`);
    }
    for (const difficulty of ["easy", "normal", "hard"]) {
      const radio = screen.getByTestId(`difficulty-${difficulty}`);
      expect(radio).toHaveAttribute("name", "difficulty");
      expect(radio).toHaveAttribute("id", `difficulty-${difficulty}`);
    }
  });

  it("UX-02: Options → Start game works with no selection made", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("button", { name: /start game/i }));

    expect(observed.latest?.match?.mode).toBe("single");
    expect(observed.latest?.match?.difficulty).toBe("normal");
  });

  const modes: { mode: GameMode; label: RegExp }[] = [
    { mode: "single", label: /single round/i },
    { mode: "best_of_3", label: /best of 3/i },
    { mode: "best_of_5", label: /best of 5/i },
    { mode: "endless", label: /endless/i },
  ];
  const difficulties: { difficulty: Difficulty; label: RegExp }[] = [
    { difficulty: "easy", label: /easy/i },
    { difficulty: "normal", label: /normal/i },
    { difficulty: "hard", label: /hard/i },
  ];
  const combinations = modes.flatMap((m) => difficulties.map((d) => ({ ...m, ...d, modeLabel: m.label, difficultyLabel: d.label })));

  it.each(combinations)("AC-08: Options starts $mode / $difficulty", async ({ mode, difficulty, modeLabel, difficultyLabel }) => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("radio", { name: modeLabel }));
    await user.click(screen.getByRole("radio", { name: difficultyLabel }));
    await user.click(screen.getByRole("button", { name: /start game/i }));

    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.match?.mode).toBe(mode);
    expect(observed.latest?.match?.difficulty).toBe(difficulty);
  });

  it("UX-04 / FR-15: Back to Home keeps the selection and PLAY NOW then uses it", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("radio", { name: /best of 5/i }));
    await user.click(screen.getByRole("radio", { name: /hard/i }));
    await user.click(screen.getByRole("button", { name: /back to home/i }));

    expect(landingHeading()).toBeInTheDocument();

    await user.click(gameOptions());
    expect(screen.getByRole("radio", { name: /best of 5/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /hard/i })).toBeChecked();
    await user.click(screen.getByRole("button", { name: /back to home/i }));

    await user.click(playNow());
    expect(observed.latest?.match?.mode).toBe("best_of_5");
    expect(observed.latest?.match?.difficulty).toBe("hard");
  });

  it("UX-04 / FR-06: the selection persists after a finished match and Back to Home", async () => {
    const user = setupWithFakeTimers();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("radio", { name: /endless/i }));
    await user.click(screen.getByRole("radio", { name: /hard/i }));
    await user.click(screen.getByRole("button", { name: /back to home/i }));
    await user.click(playNow());
    act(() => vi.advanceTimersByTime(PLAY_NOW_INPUT_GUARD_MS + 1));
    await user.click(screen.getByRole("button", { name: /play rock/i }));
    finishRoundPresentation();
    // Endless ends only by End game (S1.1 §8.5).
    await user.click(screen.getByRole("button", { name: /end game/i }));
    expect(observed.latest?.match?.status).toBe("completed");
    act(() => vi.advanceTimersByTime(PLAY_NOW_INPUT_GUARD_MS + 1)); // past the End game double-tap guard

    await user.click(screen.getByRole("button", { name: /back to home/i }));
    expect(landingHeading()).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(PLAY_NOW_INPUT_GUARD_MS + 1)); // past the Back to Home double-tap guard

    await user.click(playNow());
    expect(observed.latest?.match?.mode).toBe("endless");
    expect(observed.latest?.match?.difficulty).toBe("hard");
  });

  it("FR-07: Play again is unchanged and reuses the current setup", async () => {
    const user = setupWithFakeTimers();
    const observed = observeRealController();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("radio", { name: /endless/i }));
    await user.click(screen.getByRole("radio", { name: /easy/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));
    await user.click(screen.getByRole("button", { name: /play rock/i }));
    finishRoundPresentation();
    await user.click(screen.getByRole("button", { name: /end game/i }));
    act(() => vi.advanceTimersByTime(PLAY_NOW_INPUT_GUARD_MS + 1)); // past the End game double-tap guard
    await user.click(screen.getByRole("button", { name: /play again/i }));

    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.match?.mode).toBe("endless");
    expect(observed.latest?.match?.difficulty).toBe("easy");
  });
});

describe("RPS-010 Back to Home", () => {
  it("AC-15: the result screen returns to Landing, not Game Options", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("button", { name: /start game/i }));
    await user.click(screen.getByRole("button", { name: /play rock/i }));
    // RPS-011 V2.0: the Quick Play result actions appear after the presentation and the 2 s Result Hold.
    finishRoundPresentation();
    finishResultHold();

    expect(screen.queryByRole("button", { name: /return to setup/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /back to home/i }));

    expect(landingHeading()).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Game Options" })).toBeNull();
  });

  it("AC-15: the start-failure card shows Back to Home and returns to Landing", async () => {
    const user = userEvent.setup();
    const returnToSetup = vi.fn();
    let phase: ControllerPhase = "error";
    vi.spyOn(gameControllerModule, "useGameController").mockImplementation(() => ({
      phase,
      setup: { mode: "single", difficulty: "normal" },
      match: null,
      latestRound: null,
      error: phase === "error" ? { code: "CONTROLLER_ERROR", message: "Simulated start failure." } : null,
      setSetup: vi.fn(),
      startMatch: vi.fn(),
      submitMove: vi.fn(),
      completeEndless: vi.fn(),
      abandon: vi.fn(),
      retry: vi.fn(),
      replay: vi.fn(),
      resetSession: vi.fn(),
      returnToSetup: () => {
        returnToSetup();
        phase = "setup";
      },
    }));
    const { rerender } = render(<GameScreen />);

    expect(screen.getByRole("alert")).toHaveTextContent("Simulated start failure.");
    expect(screen.queryByRole("button", { name: /return to setup/i })).toBeNull();
    await user.click(screen.getByRole("button", { name: /back to home/i }));
    rerender(<GameScreen />);

    expect(returnToSetup).toHaveBeenCalledOnce();
    expect(landingHeading()).toBeInTheDocument();
  });

  it("AC-15: a match started from Options also returns to Landing", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);

    await user.click(gameOptions());
    await user.click(screen.getByRole("radio", { name: /endless/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));
    // Back to Home leaves the Endless match in progress (abandon + return in one step).
    await user.click(screen.getByRole("button", { name: /back to home/i }));

    expect(landingHeading()).toBeInTheDocument();
  });
});

describe("RPS-010 Help dialog", () => {
  it("UX-05: Help never opens automatically and is not required before PLAY NOW", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    render(<GameScreen />);

    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(playNow());
    expect(observed.latest?.phase).toBe("active");
  });

  it("AC-16 / AX-20 / AX-21: opens a labelled modal dialog with focus inside and an inert background", async () => {
    const user = userEvent.setup();
    const { container } = render(<GameScreen />);

    await user.click(helpButton());

    const dialog = screen.getByRole("dialog", { name: "Help" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(container.querySelector(".landing")).toHaveAttribute("inert");
    expect(within(dialog).queryAllByRole("link")).toHaveLength(0);
    expect(dialog.querySelector("a")).toBeNull();

    for (const text of [
      "Rock beats Scissors. Scissors beats Paper. Paper beats Rock. Same move is a draw.",
      "One round decides the match.",
      "First to 2 wins.",
      "First to 3 wins.",
      "Play until you end the match.",
      "Draws do not count as wins.",
      "Difficulty changes how the Computer plays; it does not change scoring or match-ending rules.",
    ]) {
      expect(within(dialog).getByText(text)).toBeInTheDocument();
    }
    expect(dialog.textContent).not.toMatch(/online|leaderboard|statistic|http/i);
  });

  it("AX-21: Tab and Shift+Tab stay inside the dialog", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);
    await user.click(helpButton());
    const dialog = screen.getByRole("dialog", { name: "Help" });
    const close = within(dialog).getByRole("button", { name: "Close" });

    await user.tab();
    expect(close).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
  });

  it("FR-22 / AX-22: Close returns to Landing with focus on Help and state unchanged", async () => {
    const user = userEvent.setup();
    const observed = observeRealController();
    const { container } = render(<GameScreen />);

    await user.click(helpButton());
    await user.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(container.querySelector(".landing")).not.toHaveAttribute("inert");
    expect(helpButton()).toHaveFocus();
    expect(observed.latest?.phase).toBe("setup");
    expect(observed.latest?.setup).toEqual({ mode: "single", difficulty: "normal" });

    await user.click(playNow());
    expect(observed.latest?.phase).toBe("active");
  });

  it("FR-22 / AX-22: Escape closes Help and returns focus to the Help control", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);

    helpButton().focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("dialog", { name: "Help" })).toBeInTheDocument();
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(helpButton()).toHaveFocus();
    expect(landingHeading()).toBeInTheDocument();
  });
});

describe("RPS-010 keyboard paths (AC-10)", () => {
  it("Landing → PLAY NOW → play a move", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);

    for (let i = 0; i < 4; i += 1) await user.tab(); // after Ranking, Help and Settings
    expect(playNow()).toHaveFocus();
    await user.keyboard("{Enter}");

    const rock = screen.getByRole("button", { name: /play rock/i });
    rock.focus();
    await user.keyboard("{Enter}");
    finishRoundPresentation();
    expect(screen.getByRole("status")).toHaveTextContent(RESULT_ANNOUNCEMENT);
  });

  it("Landing → GAME OPTIONS → Start game → play a move", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);

    // Ranking, Help, Settings, PLAY NOW, PLAY ONLINE, RPS RANKING, GAME OPTIONS.
    for (let i = 0; i < 7; i += 1) await user.tab();
    expect(gameOptions()).toHaveFocus();
    await user.keyboard("{Enter}");

    const start = screen.getByRole("button", { name: /start game/i });
    start.focus();
    await user.keyboard("{Enter}");

    const paper = screen.getByRole("button", { name: /play paper/i });
    paper.focus();
    await user.keyboard("{Enter}");
    finishRoundPresentation();
    expect(screen.getByRole("status")).toHaveTextContent(RESULT_ANNOUNCEMENT);
  });

  it("Landing → Help → Escape → focus on Help", async () => {
    const user = userEvent.setup();
    render(<GameScreen />);

    await user.tab();
    await user.tab();
    expect(helpButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard("{Escape}");
    expect(helpButton()).toHaveFocus();
  });
});
