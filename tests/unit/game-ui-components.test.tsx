import { useState } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Match } from "@/features/game/types/domain";
import * as gameControllerModule from "@/features/game/controllers/use-game-controller";
import type { ControllerPhase } from "@/features/game/controllers/use-game-controller";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameScreen } from "@/features/game/components/game-screen";
import { finishRoundPresentation, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

// Vitest globals are off, so Testing Library does not auto-clean between tests.
afterEach(() => {
  cleanup();
  restorePresentationTimers();
  vi.restoreAllMocks();
});

describe("Game Screen", () => {
  it("provides accessible setup controls and starts a keyboard-playable match", async () => {
    // RPS-011 V2.0: a Single Round match is Quick Play; its result follows the 5.5 s presentation (fake timers, A-3).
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
    // RPS-011 V2.0 OP-QP-11: the single result announcement ("You win." / "You lose." / "Draw." plus both moves).
    expect(screen.getByRole("status")).toHaveTextContent(/^(You win\.|You lose\.|Draw\.) You played Rock; the computer played (Rock|Paper|Scissors)\.$/);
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
        resetSession: vi.fn(),
      };
    });

    render(<GameScreen />);

    expect(screen.getByRole("alert")).toHaveTextContent("Simulated move failure.");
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
