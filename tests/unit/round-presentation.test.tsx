import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as gameControllerModule from "@/features/game/controllers/use-game-controller";
import type { ControllerPhase, GameControllerSnapshot } from "@/features/game/controllers/use-game-controller";
import * as engine from "@/features/game/engine";
import * as ai from "@/features/game/ai";
import type { GameMode, Match, MatchScore, Move, Round, RoundResult } from "@/features/game/types/domain";
import { GameScreen } from "@/features/game/components/game-screen";
import { battleEffectFor, type BattleEffectKind } from "@/features/game/components/battle/battle-effect";
import { PRESENTATION_TIMING, useRoundPresentation } from "@/features/game/hooks/use-round-presentation";
import { advance, finishRoundPresentation, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

// RPS-011 Gameplay Animation — unit tests for §3 – §9 and AC-01 – AC-16.

afterEach(() => {
  cleanup();
  restorePresentationTimers();
  vi.restoreAllMocks();
});

type Plan = { computerMove: Move; result: RoundResult };
type GameHook = ReturnType<typeof gameControllerModule.useGameController>;

const ZERO: MatchScore = { playerWins: 0, computerWins: 0, draws: 0 };

function newMatch(mode: GameMode, id = "match-1"): Match {
  return {
    id,
    mode,
    difficulty: "normal",
    opponentType: "computer",
    targetWins: mode === "single" ? 1 : null,
    status: "in_progress",
    score: { ...ZERO },
    rounds: [],
    winner: null,
    createdAt: 1,
    startedAt: 1,
    completedAt: null,
  };
}

/**
 * A scripted Controller double. It plays the Controller's role (the round, its result and the score arrive
 * in one snapshot), so the tests can fix the Computer move and the Engine result for each round.
 */
function scriptController({ mode = "endless", plans }: { mode?: GameMode; plans: Plan[] }) {
  const calls: string[] = [];
  // Like the real Controller, every round gets a unique Round.id (also across replays).
  let roundSequence = 0;
  const submitMove = vi.fn();
  vi.spyOn(gameControllerModule, "useGameController").mockImplementation(() => {
    const [state, setState] = useState<Pick<GameControllerSnapshot, "phase" | "match" | "latestRound">>(() => ({
      phase: "active",
      match: newMatch(mode),
      latestRound: null,
    }));
    const finish = (status: Match["status"]) =>
      setState((current) => ({ ...current, phase: "completed", match: { ...current.match!, status, completedAt: 2 } }));
    const hook: GameHook = {
      ...state,
      setup: { mode, difficulty: "normal" },
      error: null,
      setSetup: vi.fn(),
      startMatch: vi.fn(),
      submitMove: (playerMove: Move) => {
        submitMove(playerMove);
        calls.push(`submitMove:${playerMove}`);
        setState((current) => {
          const match = current.match!;
          const plan = plans[match.rounds.length];
          const round: Round = {
            id: `round-${++roundSequence}`,
            roundNumber: match.rounds.length + 1,
            playerMove,
            computerMove: plan.computerMove,
            result: plan.result,
            playedAt: 1,
          };
          const score = {
            playerWins: match.score.playerWins + (plan.result === "win" ? 1 : 0),
            computerWins: match.score.computerWins + (plan.result === "lose" ? 1 : 0),
            draws: match.score.draws + (plan.result === "draw" ? 1 : 0),
          };
          const completed = mode === "single";
          const phase: ControllerPhase = completed ? "completed" : "feedback";
          return {
            phase,
            latestRound: round,
            match: {
              ...match,
              score,
              rounds: [...match.rounds, round],
              status: completed ? "completed" : "in_progress",
              winner: completed ? (plan.result === "win" ? "player" : plan.result === "lose" ? "computer" : null) : null,
            },
          };
        });
      },
      completeEndless: () => {
        calls.push("completeEndless");
        finish("completed");
      },
      abandon: () => {
        calls.push("abandon");
        finish("abandoned");
      },
      retry: vi.fn(),
      replay: () => {
        calls.push("replay");
        setState({ phase: "active", match: newMatch(mode, "match-2"), latestRound: null });
      },
      returnToSetup: () => {
        calls.push("returnToSetup");
        setState({ phase: "setup", match: null, latestRound: null });
      },
    };
    return hook;
  });
  return { calls, submitMove };
}

const hand = (side: "player" | "computer") => screen.getByTestId(`battle-hand-${side}`);
const poses = () => [hand("player").dataset.pose, hand("computer").dataset.pose];
const countdown = () => screen.queryByTestId("countdown");
const effect = () => screen.queryByTestId("battle-effect");
const moveButton = (move: string) => screen.getByRole("button", { name: new RegExp(`play ${move}`, "i") });
const scoreText = () => screen.getByRole("region", { name: "Scoreboard" }).textContent;
const feedbackText = () => screen.getByRole("status").textContent;
const movesPlayed = () => screen.getByRole("region", { name: "Moves played" });
const moveLabels = (text: string) => within(movesPlayed()).queryAllByText(text, { selector: "p" });

describe("RPS-011 battle effect selection (§5, AC-07)", () => {
  const table: [Move, Move, BattleEffectKind][] = [
    ["rock", "rock", "clash"],
    ["rock", "paper", "wrap"],
    ["rock", "scissors", "crush"],
    ["paper", "rock", "wrap"],
    ["paper", "paper", "clash"],
    ["paper", "scissors", "slash"],
    ["scissors", "rock", "crush"],
    ["scissors", "paper", "slash"],
    ["scissors", "scissors", "clash"],
  ];
  it.each(table)("%s vs %s → %s", (player, computer, kind) => {
    expect(battleEffectFor(player, computer)).toBe(kind);
  });
});

describe("RPS-011 round presentation timeline", () => {
  it("AC-01 – AC-06 / AC-09 / AC-16: fists, 3-2-1 rhythm, simultaneous reveal at 3.0 s, result after 700 ms", async () => {
    const user = setupWithFakeTimers();
    const { submitMove } = scriptController({ plans: [{ computerMove: "scissors", result: "win" }] });
    render(<GameScreen />);

    // Idle: closed fists, "vs", no countdown.
    expect(poses()).toEqual(["fist", "fist"]);
    expect(countdown()).toBeNull();

    await user.click(moveButton("rock"));

    // First render after the move: nothing new is visible (AC-09 "including the first render").
    expect(submitMove).toHaveBeenCalledOnce();
    expect(poses()).toEqual(["fist", "fist"]);
    expect(countdown()).toHaveTextContent("Ready");
    expect(scoreText()).toBe("You0Draws0Computer0");
    expect(feedbackText()).toMatch(/choose rock, paper, or scissors/i);
    expect(moveLabels("Ready")).toHaveLength(2);
    expect(screen.queryByText(/you won this round/i)).toBeNull();
    for (const move of ["rock", "paper", "scissors"]) expect(moveButton(move)).toBeDisabled();

    advance(PRESENTATION_TIMING.beats[0]);
    expect(countdown()).toHaveTextContent("3");
    advance(PRESENTATION_TIMING.beats[1] - PRESENTATION_TIMING.beats[0]);
    expect(countdown()).toHaveTextContent("2");
    advance(PRESENTATION_TIMING.beats[2] - PRESENTATION_TIMING.beats[1]);
    expect(countdown()).toHaveTextContent("1");

    // 2,999 ms: still concealed (AC-04).
    advance(PRESENTATION_TIMING.reveal - 1 - PRESENTATION_TIMING.beats[2]);
    expect(poses()).toEqual(["fist", "fist"]);
    expect(effect()).toBeNull();
    expect(screen.getByTestId("battle-hand-player")).not.toHaveAttribute("data-flash");
    expect(scoreText()).toBe("You0Draws0Computer0");

    // 3,000 ms: both moves in the same render (AC-05); Rock reveal flash (AC-06); effect (AC-07).
    advance(1);
    expect(poses()).toEqual(["rock", "scissors"]);
    expect(hand("player")).toHaveAttribute("data-flash", "true");
    expect(screen.getByTestId("battle-flash-player")).toBeInTheDocument();
    expect(hand("computer")).not.toHaveAttribute("data-flash");
    expect(effect()).toHaveAttribute("data-effect", "crush");
    expect(countdown()).toBeNull();
    expect(moveLabels("Rock")).toHaveLength(1);
    expect(moveLabels("Scissors")).toHaveLength(1);
    // Score, outcome and input stay held during the battle effect.
    expect(scoreText()).toBe("You0Draws0Computer0");
    expect(feedbackText()).toMatch(/choose rock, paper, or scissors/i);
    expect(moveButton("paper")).toBeDisabled();

    // 3,699 ms: battle effect still running.
    advance(PRESENTATION_TIMING.battleEffect - 1);
    expect(effect()).not.toBeNull();
    expect(scoreText()).toBe("You0Draws0Computer0");

    // 3,700 ms: Result stage.
    advance(1);
    expect(effect()).toBeNull();
    expect(scoreText()).toBe("You1Draws0Computer0");
    expect(feedbackText()).toMatch(/you won this round/i);
    expect(poses()).toEqual(["rock", "scissors"]);
    expect(moveButton("paper")).toBeEnabled();
    // AC-16: focus (still in the move-selection group) returns to the move the player used.
    expect(moveButton("rock")).toHaveFocus();
    // The focus change itself queues a zero-delay DOM task; once flushed, no presentation timer remains.
    advance(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  const combos: [Move, Move, BattleEffectKind, RoundResult, RegExp][] = [
    ["rock", "rock", "clash", "draw", /this round was a draw/i],
    ["rock", "paper", "wrap", "lose", /computer won this round/i],
    ["rock", "scissors", "crush", "win", /you won this round/i],
    ["paper", "rock", "wrap", "win", /you won this round/i],
    ["paper", "paper", "clash", "draw", /this round was a draw/i],
    ["paper", "scissors", "slash", "lose", /computer won this round/i],
    ["scissors", "rock", "crush", "lose", /computer won this round/i],
    ["scissors", "paper", "slash", "win", /you won this round/i],
    ["scissors", "scissors", "clash", "draw", /this round was a draw/i],
  ];
  it.each(combos)("AC-07 / AC-08: %s vs %s shows the %s effect and the Engine result (%s)", async (player, computer, kind, result, text) => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: computer, result }] });
    render(<GameScreen />);

    await user.click(moveButton(player));
    advance(PRESENTATION_TIMING.reveal);
    expect(poses()).toEqual([player, computer]);
    expect(effect()).toHaveAttribute("data-effect", kind);
    expect(hand("player").hasAttribute("data-flash")).toBe(player === "rock");
    expect(hand("computer").hasAttribute("data-flash")).toBe(computer === "rock");
    expect(screen.queryByText(text)).toBeNull();

    advance(PRESENTATION_TIMING.battleEffect);
    expect(feedbackText()).toMatch(text);
  });

  it("AC-08: the displayed result is round.result, never derived from the moves or the effect", async () => {
    const user = setupWithFakeTimers();
    // A deliberately non-canonical result proves the UI displays the Engine value as given.
    scriptController({ plans: [{ computerMove: "scissors", result: "lose" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    advance(PRESENTATION_TIMING.reveal);
    expect(effect()).toHaveAttribute("data-effect", "crush");
    finishRoundPresentation();
    expect(feedbackText()).toMatch(/computer won this round/i);
    expect(scoreText()).toBe("You0Draws0Computer1");
  });

  it("§18 A-2: the move labels and RoundFeedback keep the previous settled round until reveal / Result", async () => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "scissors", result: "win" }, { computerMove: "paper", result: "draw" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    finishRoundPresentation();
    expect(feedbackText()).toMatch(/round 1/i);

    await user.click(moveButton("paper"));
    // New presentation: fists again; labels and feedback still show round 1.
    expect(poses()).toEqual(["fist", "fist"]);
    expect(moveLabels("Rock")).toHaveLength(1);
    expect(moveLabels("Scissors")).toHaveLength(1);
    expect(feedbackText()).toMatch(/round 1/i);
    expect(scoreText()).toBe("You1Draws0Computer0");

    advance(PRESENTATION_TIMING.reveal);
    expect(moveLabels("Paper")).toHaveLength(2);
    expect(feedbackText()).toMatch(/round 1/i);

    advance(PRESENTATION_TIMING.battleEffect);
    expect(feedbackText()).toMatch(/round 2: you played paper; the computer played paper/i);
    expect(scoreText()).toBe("You1Draws1Computer0");
  });
});

describe("RPS-011 input and lifecycle (§7)", () => {
  it("AC-11: no additional move can be submitted during the presentation", async () => {
    const user = setupWithFakeTimers();
    const { submitMove } = scriptController({ plans: [{ computerMove: "rock", result: "draw" }, { computerMove: "rock", result: "draw" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    await user.click(moveButton("paper"));
    await user.click(moveButton("rock"));
    advance(PRESENTATION_TIMING.reveal);
    await user.click(moveButton("scissors"));
    expect(submitMove).toHaveBeenCalledOnce();

    advance(PRESENTATION_TIMING.battleEffect);
    await user.click(moveButton("scissors"));
    expect(submitMove).toHaveBeenCalledTimes(2);
  });

  it("AC-12: Abandon cancels the presentation and shows the terminal result immediately", async () => {
    const user = setupWithFakeTimers();
    const { calls } = scriptController({ plans: [{ computerMove: "paper", result: "lose" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    advance(1000);
    await user.click(screen.getByRole("button", { name: /abandon match/i }));

    expect(calls).toEqual(["submitMove:rock", "abandon"]);
    expect(vi.getTimerCount()).toBe(0);
    expect(screen.getByRole("heading", { name: "Match abandoned", level: 2 })).toBeInTheDocument();
    expect(screen.getByText("Match abandoned", { selector: ".game-badge" })).toBeInTheDocument();
    expect(screen.queryByTestId("battle-hand-player")).toBeNull();
    expect(screen.getByRole("button", { name: /play again/i })).toBeInTheDocument();

    advance(PRESENTATION_TIMING.result);
    expect(screen.getByRole("heading", { name: "Match abandoned", level: 2 })).toBeInTheDocument();
  });

  it("AC-12: End match cancels the presentation and shows the terminal result immediately", async () => {
    const user = setupWithFakeTimers();
    const { calls } = scriptController({ plans: [{ computerMove: "scissors", result: "win" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    advance(PRESENTATION_TIMING.reveal + 100);
    await user.click(screen.getByRole("button", { name: /end match/i }));

    expect(calls).toEqual(["submitMove:rock", "completeEndless"]);
    expect(vi.getTimerCount()).toBe(0);
    // The existing terminal result, with the Controller's final score, is shown at once.
    expect(screen.getByText("Final result")).toBeInTheDocument();
    expect(scoreText()).toBe("You1Draws0Computer0");
    expect(screen.getByText("Match complete")).toBeInTheDocument();
    expect(screen.queryByTestId("battle-effect")).toBeNull();
  });

  it("AC-10: a final round holds MatchResult, header status, Play again and Back to Home until the presentation completes", async () => {
    const user = setupWithFakeTimers();
    const { calls } = scriptController({ mode: "single", plans: [{ computerMove: "rock", result: "win" }] });
    render(<GameScreen />);

    await user.click(moveButton("paper"));
    // Checked at 0 ms, 3,000 ms and 3,699 ms.
    for (const step of [0, PRESENTATION_TIMING.reveal, PRESENTATION_TIMING.battleEffect - 1]) {
      advance(step);
      expect(screen.queryByRole("heading", { name: /won the match|ended in a draw/i })).toBeNull();
      expect(screen.getByText("Match in progress")).toBeInTheDocument();
      expect(screen.queryByText("Match complete")).toBeNull();
      expect(screen.queryByRole("button", { name: /play again/i })).toBeNull();
      expect(screen.queryByRole("button", { name: /back to home/i })).toBeNull();
      // The final round completed the match, so Abandon / End are not offered (existing behaviour).
      expect(screen.queryByRole("button", { name: /abandon match/i })).toBeNull();
      expect(moveButton("rock")).toBeDisabled();
    }

    advance(1);
    expect(screen.getByRole("heading", { name: /you won the match/i })).toBeInTheDocument();
    expect(screen.getByText("Match complete")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /back to home/i })).toBeInTheDocument();

    // Replay starts a fresh match with a fresh presentation keyed to the new Round.id.
    await user.click(screen.getByRole("button", { name: /play again/i }));
    expect(calls.at(-1)).toBe("replay");
    expect(poses()).toEqual(["fist", "fist"]);
    expect(countdown()).toBeNull();
    expect(scoreText()).toBe("You0Draws0Computer0");
    expect(moveButton("rock")).toBeEnabled();

    // The replayed match's first round (scripted again as plan 1) is presented in full before its result.
    await user.click(moveButton("paper"));
    expect(scoreText()).toBe("You0Draws0Computer0");
    expect(countdown()).toHaveTextContent("Ready");
    expect(screen.queryByRole("heading", { name: /won the match/i })).toBeNull();
    finishRoundPresentation();
    expect(screen.getByRole("heading", { name: /you won the match/i })).toBeInTheDocument();
  });

  it("Back to Home after the presentation returns to Landing with no pending timers", async () => {
    const user = setupWithFakeTimers();
    const { calls } = scriptController({ mode: "single", plans: [{ computerMove: "rock", result: "draw" }] });
    render(<GameScreen />);

    await user.click(moveButton("rock"));
    finishRoundPresentation();
    await user.click(screen.getByRole("button", { name: /back to home/i }));
    expect(calls.at(-1)).toBe("returnToSetup");
    expect(screen.getByRole("heading", { level: 1, name: "Rock Paper Scissors" })).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("RPS-011 accessibility and reduced motion (§8, §9)", () => {
  it("AC-16: indicator, hands and effect are hidden from screen readers; one live region announces the result once", async () => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "paper", result: "draw" }] });
    render(<GameScreen />);

    await user.click(moveButton("paper"));
    expect(countdown()).toHaveAttribute("aria-hidden", "true");
    expect(hand("player")).toHaveAttribute("aria-hidden", "true");
    expect(hand("computer")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);

    advance(PRESENTATION_TIMING.reveal);
    expect(effect()).toHaveAttribute("aria-hidden", "true");
    expect(document.querySelectorAll("[aria-live]")).toHaveLength(1);
    expect(feedbackText()).not.toMatch(/draw/i);

    advance(PRESENTATION_TIMING.battleEffect);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getAllByText(/this round was a draw/i)).toHaveLength(1);
  });

  it("AC-14: hand movement is applied only through motion-safe: and the effect fades under motion-reduce:", async () => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "scissors", result: "win" }] });
    render(<GameScreen />);
    const animationClasses = () =>
      Array.from(movesPlayed().querySelectorAll<HTMLElement>("*"))
        .flatMap((element) => Array.from(element.classList))
        .filter((name) => name.includes("animate-"));

    await user.click(moveButton("rock"));
    advance(PRESENTATION_TIMING.beats[0]);
    expect(hand("player").className).toContain("motion-safe:animate-rps-hand-pump");
    expect(hand("computer").className).toContain("motion-safe:animate-rps-hand-pump");
    expect(animationClasses().every((name) => name.startsWith("motion-safe:"))).toBe(true);

    advance(PRESENTATION_TIMING.reveal - PRESENTATION_TIMING.beats[0]);
    expect(effect()!.className).toContain("motion-reduce:animate-rps-effect-fade");
    expect(animationClasses().every((name) => name.startsWith("motion-safe:") || name.startsWith("motion-reduce:"))).toBe(true);
    expect(animationClasses().filter((name) => name.startsWith("motion-reduce:"))).toEqual(["motion-reduce:animate-rps-effect-fade"]);
  });

  it("§4.1: hands use the six approved gestures; only A-04 Computer Rock is mirrored in CSS", () => {
    scriptController({ plans: [] });
    render(<GameScreen />);
    const sources = (side: "player" | "computer") =>
      Array.from(hand(side).querySelectorAll("img")).map((img) => [img.dataset.gesture, img.getAttribute("src"), img.classList.contains("-scale-x-100")]);
    expect(sources("player")).toEqual([
      ["rock", "/images/rps-011/player-rock-blue.svg", false],
      ["paper", "/images/rps-011/player-paper-blue.svg", false],
      ["scissors", "/images/rps-011/A-03-player-scissors-blue.svg", false],
    ]);
    expect(sources("computer")).toEqual([
      ["rock", "/images/rps-011/A-04-computer-rock-red.svg", true],
      ["paper", "/images/rps-011/computer-paper-red.svg", false],
      ["scissors", "/images/rps-011/computer-scissors-red.svg", false],
    ]);
    for (const img of screen.getByRole("region", { name: "Moves played" }).querySelectorAll("img")) expect(img).toHaveAttribute("alt", "");
  });
});

// AC-16 with PO clarification A-5 (§18): conditional focus restoration.
describe("RPS-011 focus restoration (§8, AC-16, §18 A-5)", () => {
  it("1. focus lost to document.body is restored to the move the player used", async () => {
    setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "rock", result: "win" }] });
    render(<GameScreen />);

    // Browsers drop focus to <body> once the used button is disabled; fireEvent leaves focus on <body> the same way.
    fireEvent.click(moveButton("paper"));
    expect(moveButton("paper")).toBeDisabled();
    expect(document.activeElement).toBe(document.body);

    finishRoundPresentation();
    expect(moveButton("paper")).toHaveFocus();
  });

  it("2. focus still inside the move-selection group is restored to the move the player used", async () => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "rock", result: "lose" }] });
    render(<GameScreen />);

    moveButton("scissors").focus();
    await user.keyboard("{Enter}");
    advance(1000);
    expect(screen.getByRole("region", { name: /choose your move/i }).contains(document.activeElement)).toBe(true);

    finishRoundPresentation();
    expect(moveButton("scissors")).toHaveFocus();
  });

  it("3. a user who tabs to End match during the presentation keeps focus on End match", async () => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "paper", result: "lose" }] });
    render(<GameScreen />);

    moveButton("rock").focus();
    await user.keyboard("{Enter}");
    advance(1000);
    await user.tab();
    const endMatch = screen.getByRole("button", { name: /end match/i });
    expect(endMatch).toHaveFocus();

    finishRoundPresentation();
    expect(feedbackText()).toMatch(/computer won this round/i);
    expect(moveButton("rock")).toBeEnabled();
    expect(endMatch).toHaveFocus();
    expect(moveButton("rock")).not.toHaveFocus();
  });

  it("4. a round that completes the match keeps the existing focus behaviour (no restoration)", async () => {
    const user = setupWithFakeTimers();
    scriptController({ mode: "single", plans: [{ computerMove: "scissors", result: "win" }] });
    render(<GameScreen />);

    moveButton("rock").focus();
    await user.keyboard("{Enter}");
    finishRoundPresentation();
    expect(screen.getByRole("heading", { name: /you won the match/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /play rock/i })).toBeNull();
    // As before RPS-011: the used move button unmounts with the move selection, nothing is focused programmatically.
    expect(document.activeElement).toBe(document.body);
    advance(PRESENTATION_TIMING.result);
    expect(document.activeElement).toBe(document.body);
  });

  it.each([/abandon match/i, /end match/i])("5. cancellation by %s does not restore focus", async (action) => {
    const user = setupWithFakeTimers();
    scriptController({ plans: [{ computerMove: "rock", result: "draw" }] });
    render(<GameScreen />);

    moveButton("rock").focus();
    await user.keyboard("{Enter}");
    advance(1000);
    await user.click(screen.getByRole("button", { name: action }));
    expect(screen.getByText("Final result")).toBeInTheDocument();
    const focusedAfterCancel = document.activeElement;

    advance(PRESENTATION_TIMING.result);
    expect(document.activeElement).toBe(focusedAfterCancel);
    expect(screen.getByRole("button", { name: /play again/i })).not.toHaveFocus();
    expect(screen.queryByRole("button", { name: /play rock/i })).toBeNull();
  });

});

describe("RPS-011 presentation hook (§7, AC-13, AC-15)", () => {
  const round = (id: string, playerMove: Move = "rock", computerMove: Move = "paper"): Round => ({
    id,
    roundNumber: 1,
    playerMove,
    computerMove,
    result: "lose",
    playedAt: 1,
  });

  it("a round already present at mount is settled and not replayed", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useRoundPresentation({ latestRound: round("r1"), score: ZERO, status: "in_progress" }));
    expect(result.current.presenting).toBe(false);
    expect(result.current.stage).toBe("idle");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("holds the settled score while presenting and releases it in the Result stage", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook((props) => useRoundPresentation(props), {
      initialProps: { latestRound: null as Round | null, score: ZERO, status: "in_progress" as Match["status"] },
    });
    rerender({ latestRound: round("r1"), score: { playerWins: 0, computerWins: 1, draws: 0 }, status: "in_progress" });
    expect(result.current.presenting).toBe(true);
    expect(result.current.visibleScore).toEqual(ZERO);
    expect(result.current.visibleRound).toBeNull();
    advance(PRESENTATION_TIMING.result);
    expect(result.current.presenting).toBe(false);
    expect(result.current.visibleScore).toEqual({ playerWins: 0, computerWins: 1, draws: 0 });
    expect(result.current.completedRoundId).toBe("r1");
  });

  it("AC-13: a new round resets the stage and never receives the previous round's callbacks", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook((props) => useRoundPresentation(props), {
      initialProps: { latestRound: null as Round | null, score: ZERO, status: "in_progress" as Match["status"] },
    });
    rerender({ latestRound: round("r1"), score: ZERO, status: "in_progress" });
    advance(2000);
    expect(result.current.stage).toBe("rhythm");

    rerender({ latestRound: round("r2"), score: ZERO, status: "in_progress" });
    expect(result.current.stage).toBe("ready");
    expect(result.current.beat).toBeNull();
    // r1 would have revealed at +1,000 ms and finished at +1,700 ms.
    advance(PRESENTATION_TIMING.result - 2000);
    expect(result.current.presentedRound?.id).toBe("r2");
    expect(result.current.stage).toBe("rhythm");
    expect(result.current.completedRoundId).toBeNull();
    advance(2000);
    expect(result.current.presenting).toBe(false);
    expect(result.current.completedRoundId).toBe("r2");
  });

  it("cancel() stops the presentation at once and clears every timer", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook((props) => useRoundPresentation(props), {
      initialProps: { latestRound: null as Round | null, score: ZERO, status: "in_progress" as Match["status"] },
    });
    rerender({ latestRound: round("r1"), score: ZERO, status: "in_progress" });
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    advance(500);
    act(() => result.current.cancel());
    expect(vi.getTimerCount()).toBe(0);
    expect(result.current.presenting).toBe(false);
    expect(result.current.stage).toBe("idle");
    expect(result.current.completedRoundId).toBeNull();
  });

  it("AC-15: unmount clears pending timers and no stale update is reported", () => {
    vi.useFakeTimers();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender, unmount } = renderHook((props) => useRoundPresentation(props), {
      initialProps: { latestRound: null as Round | null, score: ZERO, status: "in_progress" as Match["status"] },
    });
    rerender({ latestRound: round("r1"), score: ZERO, status: "in_progress" });
    advance(1000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(PRESENTATION_TIMING.result);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("RPS-011 architecture boundary (§10)", () => {
  it("the presentation makes no additional Engine or AI calls with the real Controller", async () => {
    const user = setupWithFakeTimers();
    const playRound = vi.spyOn(engine, "playRound");
    const chooseComputerMove = vi.spyOn(ai, "chooseComputerMove");
    render(<GameScreen />);

    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("radio", { name: /endless/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));
    await user.click(moveButton("rock"));
    expect(playRound).toHaveBeenCalledOnce();
    expect(chooseComputerMove).toHaveBeenCalledOnce();

    finishRoundPresentation();
    expect(playRound).toHaveBeenCalledOnce();
    expect(chooseComputerMove).toHaveBeenCalledOnce();
    expect(feedbackText()).toMatch(/round 1/i);
  });
});
