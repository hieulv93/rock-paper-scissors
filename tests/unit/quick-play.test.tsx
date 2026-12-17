import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as gameControllerModule from "@/features/game/controllers/use-game-controller";
import type { Move, RoundResult } from "@/features/game/types/domain";
import { GameScreen, PLAY_NOW_INPUT_GUARD_MS } from "@/features/game/components/game-screen";
import { PRESENTATION_TIMING } from "@/features/game/hooks/use-round-presentation";
import { advance, restorePresentationTimers, setupWithFakeTimers } from "./presentation-test-utils";

/*
 * RPS-011 V2.0 Quick Play – Computer Mode. The real Controller, Engine and AI run in every test. To reach all
 * nine move pairs deterministically, a test may force the Computer's next move through a wrapper around the
 * existing chooseComputerMove (test-only; the result is still decided by the Engine).
 */
const forcedComputerMove = vi.hoisted(() => ({ next: null as Move | null }));
// Test-only observation: the number of AI Session Memory rounds the AI received at each decision.
const aiMemorySeen = vi.hoisted(() => ({ lengths: [] as number[], resets: 0 }));
vi.mock("@/features/game/ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/game/ai")>();
  return {
    ...actual,
    chooseComputerMove: (input: Parameters<typeof actual.chooseComputerMove>[0]) => {
      aiMemorySeen.lengths.push(input.memory.rounds.length);
      return forcedComputerMove.next ?? actual.chooseComputerMove(input);
    },
    // The real guest store, with its reset() calls counted.
    createSessionAiMemoryStore: (...args: Parameters<typeof actual.createSessionAiMemoryStore>) => {
      const store = actual.createSessionAiMemoryStore(...args);
      return {
        ...store,
        reset: () => {
          aiMemorySeen.resets += 1;
          store.reset();
        },
      };
    },
  };
});

type GameHook = ReturnType<typeof gameControllerModule.useGameController>;
const ACTIONS = ["setSetup", "startMatch", "submitMove", "completeEndless", "abandon", "retry", "replay", "returnToSetup", "resetSession"] as const;

/** Wraps the real controller hook: exposes the live state and records every Controller action call in order. */
function observeController() {
  const realHook = gameControllerModule.useGameController;
  const observed: { latest: GameHook | null; calls: string[] } = { latest: null, calls: [] };
  vi.spyOn(gameControllerModule, "useGameController").mockImplementation((initialSetup) => {
    const game = realHook(initialSetup);
    observed.latest = game;
    const wrapped = { ...game };
    for (const name of ACTIONS) {
      const action = game[name] as (...args: unknown[]) => void;
      (wrapped as Record<string, unknown>)[name] = (...args: unknown[]) => {
        observed.calls.push(name);
        return action(...args);
      };
    }
    return wrapped;
  });
  return observed;
}

// The approved RPS-011 V2.0 boundaries, as literals: the tests must fail if the implementation constants drift.
const reveal = 3000;
const battleEffect = 2500;
const T_RESULT = 5500;
// PO change (use-round-presentation.ts): the 2,000 ms Result Hold was removed; the actions appear at T_result.
const resultHold = 0;
const labels: Record<RoundResult, string> = { win: "WIN", lose: "LOSE", draw: "DRAW" };
const moveName: Record<Move, string> = { rock: "Rock", paper: "Paper", scissors: "Scissors" };
const moves: Move[] = ["rock", "paper", "scissors"];
const beats: Record<Move, Move> = { rock: "scissors", paper: "rock", scissors: "paper" };
const expectedResult = (player: Move, computer: Move): RoundResult =>
  player === computer ? "draw" : beats[player] === computer ? "win" : "lose";
const expectedEffect = (a: Move, b: Move) => {
  if (a === b) return "clash";
  const pair = [a, b].sort().join("+");
  return { "rock+scissors": "crush", "paper+scissors": "slash", "paper+rock": "wrap" }[pair];
};

const quickPlay = () => screen.getByTestId("quick-play");
const moveButton = (move: Move) => screen.getByRole("button", { name: `Play ${moveName[move]}` });
const playAgain = () => screen.queryByRole("button", { name: /play again/i });
const backToHome = () => screen.queryByRole("button", { name: /back to home/i });
const resultLabel = () => screen.queryByRole("heading", { level: 2, name: /^(WIN|LOSE|DRAW)$/ });
const announcement = () => screen.getByTestId("quick-play-announcement");
const hand = (side: "player" | "computer") => screen.getByTestId(`battle-hand-${side}`);
const landingHeading = () => screen.queryByRole("heading", { level: 1, name: /rock paper scissors/i });

/** Landing → PLAY VS COMPUTER (default setup) → S1, then past the PLAY VS COMPUTER double-tap guard window. */
async function startQuickPlay(user: ReturnType<typeof setupWithFakeTimers>) {
  await user.click(screen.getByRole("button", { name: /play vs computer/i }));
  advance(PLAY_NOW_INPUT_GUARD_MS + 1);
}

/** Plays one move at fake time T0 (the Controller resolves it in the same handler). */
async function playMove(user: ReturnType<typeof setupWithFakeTimers>, player: Move, computer: Move | null = null) {
  forcedComputerMove.next = computer;
  await user.click(moveButton(player));
}

beforeEach(() => {
  forcedComputerMove.next = null;
  aiMemorySeen.lengths = [];
  aiMemorySeen.resets = 0;
});

afterEach(() => {
  cleanup();
  restorePresentationTimers();
  vi.restoreAllMocks();
  document.querySelectorAll("[data-test-outside]").forEach((node) => node.remove());
});

describe("RPS-011 V2.0 Quick Play — S1 Choose Move", () => {
  it("QP-AC-01 / QP-AC-02: one PLAY VS COMPUTER starts Single Round / Normal and shows only the three move controls", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);

    expect(observed.latest?.match?.mode).toBe("single");
    expect(observed.latest?.match?.difficulty).toBe("normal");
    expect(quickPlay()).toHaveAttribute("data-mode", "single");
    expect(quickPlay()).toHaveAttribute("data-stage", "choose");

    const panel = screen.getByRole("region", { name: "Quick Play" });
    expect(within(panel).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Play Rock", "Play Paper", "Play Scissors"]);
    for (const move of moves) expect(moveButton(move)).toBeEnabled();
    expect(document.querySelector(".game-badge")).toBeNull();
    expect(screen.queryByRole("region", { name: "Scoreboard" })).toBeNull();
    expect(screen.queryByText(/^Ready$/)).toBeNull();
    expect(screen.queryByText(/single round|match in progress/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /abandon match/i })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "Rock, Paper, Scissors" })).toBeInTheDocument();

    // BH-01: one secondary Back to Home outside the move controls.
    expect(backToHome()).toBeInTheDocument();
    expect(panel).not.toContainElement(backToHome());
    // Both hands rest as closed fists; nothing is announced yet.
    expect(hand("player")).toHaveAttribute("data-pose", "fist");
    expect(hand("computer")).toHaveAttribute("data-pose", "fist");
    expect(announcement()).toHaveTextContent("");
  });

  it("QP-AC-04 / AN-03: the stage is decorative; Player is Blue and Computer is Red artwork", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startQuickPlay(user);

    expect(screen.getByTestId("battle-stage")).toHaveAttribute("aria-hidden", "true");
    expect(hand("player").querySelector("img[data-gesture='rock']")).toHaveAttribute("src", "/images/quick-play/hands/player-rock.svg");
    expect(hand("computer").querySelector("img[data-gesture='rock']")).toHaveAttribute("src", "/images/quick-play/hands/computer-rock.svg");
    expect(hand("player").querySelector("img[data-gesture='scissors']")).toHaveAttribute("src", "/images/quick-play/hands/player-scissors.svg");
    expect(hand("computer").querySelector("img[data-gesture='paper']")).toHaveAttribute("src", "/images/quick-play/hands/computer-paper.svg");
  });
});

describe("RPS-011 V2.0 Quick Play — timeline and Result Hold", () => {
  it("§6: the presentation constants equal the approved timeline (reveal 3,000; effect 2,500; result 5,500; hold 0; actions 5,500)", () => {
    expect(PRESENTATION_TIMING.reveal).toBe(3000);
    expect(PRESENTATION_TIMING.battleEffect).toBe(2500);
    expect(PRESENTATION_TIMING.result).toBe(PRESENTATION_TIMING.reveal + PRESENTATION_TIMING.battleEffect);
    expect(PRESENTATION_TIMING.resultHold).toBe(0);
    expect(PRESENTATION_TIMING.actions).toBe(5500);
    expect(PRESENTATION_TIMING.actions).toBe(PRESENTATION_TIMING.result + PRESENTATION_TIMING.resultHold);
  });

  it("QP-AC-05 – QP-AC-10: reveal at 3,000 ms, result and actions together at 5,500 ms", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);

    await playMove(user, "rock", "scissors"); // T0
    expect(observed.latest?.latestRound?.result).toBe("win"); // resolved by the Engine at T0 ...
    for (const move of moves) expect(moveButton(move)).toBeDisabled(); // ... but presented later (UI-08)
    expect(backToHome()).toBeNull(); // BH-05: ignored once a move has been submitted
    expect(hand("player")).toHaveAttribute("data-pose", "fist");

    advance(reveal - 1); // 2,999 ms
    expect(hand("player")).toHaveAttribute("data-pose", "fist");
    expect(hand("computer")).toHaveAttribute("data-pose", "fist");
    expect(screen.queryByTestId("battle-effect")).toBeNull();
    expect(resultLabel()).toBeNull();
    expect(announcement()).toHaveTextContent("");

    advance(1); // 3,000 ms: simultaneous reveal
    expect(hand("player")).toHaveAttribute("data-pose", "rock");
    expect(hand("computer")).toHaveAttribute("data-pose", "scissors");
    expect(screen.getByTestId("battle-flash-player")).toBeInTheDocument(); // Rock reveal flash
    expect(screen.getByTestId("battle-effect")).toHaveAttribute("data-effect", "crush");
    expect(screen.getByTestId("battle-effect")).not.toHaveAttribute("data-settled");

    advance(battleEffect - 1); // 5,499 ms
    expect(resultLabel()).toBeNull();
    expect(announcement()).toHaveTextContent("");
    expect(playAgain()).toBeNull(); // no action before T_result
    expect(backToHome()).toBeNull();
    expect(screen.getByTestId("quick-play-actions")).toBeEmptyDOMElement();

    advance(1); // 5,500 ms = T_result = T_actions: result shown, all motion ended, move controls removed, actions usable
    expect(resultLabel()).toHaveTextContent("WIN");
    expect(screen.getByText("You: Rock · Computer: Scissors")).toBeInTheDocument();
    expect(announcement()).toHaveTextContent("You win. You played Rock; the computer played Scissors.");
    expect(screen.queryByRole("button", { name: /play rock/i })).toBeNull();
    expect(screen.getByTestId("battle-effect")).toHaveAttribute("data-settled", "true");
    expect(quickPlay()).not.toHaveAttribute("data-stage", "result-hold"); // no Result Hold stage
    expect(playAgain()).toBeEnabled();
    expect(backToHome()).toBeEnabled();
    expect(quickPlay()).toHaveAttribute("data-stage", "result");
    // QP-AC-10: gestures, effect and result stay after T_actions.
    expect(hand("player")).toHaveAttribute("data-pose", "rock");
    expect(hand("computer")).toHaveAttribute("data-pose", "scissors");
    expect(screen.getByTestId("battle-effect")).toHaveAttribute("data-effect", "crush");
    expect(resultLabel()).toHaveTextContent("WIN");
  });

  it("QP-AC-07 / QP-AC-08: all nine move pairs show the Engine result and the move-pair effect", async () => {
    for (const player of moves) {
      for (const computer of moves) {
        const user = setupWithFakeTimers();
        const observed = observeController();
        render(<GameScreen />);
        await startQuickPlay(user);
        await playMove(user, player, computer);
        advance(T_RESULT);

        const round = observed.latest?.latestRound;
        expect(round?.playerMove).toBe(player);
        expect(round?.computerMove).toBe(computer);
        expect(round?.result).toBe(expectedResult(player, computer)); // Engine result (S1.1 rules)
        expect(resultLabel()).toHaveTextContent(labels[round!.result]); // UI shows the Engine's value
        expect(screen.getByTestId("quick-play-result")).toHaveAttribute("data-result", round!.result);
        expect(screen.getByTestId("battle-effect")).toHaveAttribute("data-effect", expectedEffect(player, computer));
        expect(hand("player")).toHaveAttribute("data-pose", player);
        expect(hand("computer")).toHaveAttribute("data-pose", computer);
        expect(screen.getByText(`You: ${moveName[player]} · Computer: ${moveName[computer]}`)).toBeInTheDocument();

        cleanup();
        restorePresentationTimers();
        vi.restoreAllMocks();
      }
    }
  });

  it("QP-AC-08 with the real AI strategy: the label equals the Engine result", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "paper");
    advance(T_RESULT);

    const round = observed.latest?.latestRound;
    expect(round).not.toBeNull();
    expect(resultLabel()).toHaveTextContent(labels[round!.result]);
    expect(round!.result).toBe(expectedResult(round!.playerMove, round!.computerMove));
  });

  it("QP-AC-11: no automatic navigation, new round or hiding for 60 s after the result", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "paper", "paper");
    advance(T_RESULT);
    advance(resultHold);

    const matchId = observed.latest?.match?.id;
    const callsBefore = [...observed.calls];
    advance(60_000);

    expect(observed.calls).toEqual(callsBefore);
    expect(observed.latest?.match?.id).toBe(matchId);
    expect(observed.latest?.phase).toBe("completed");
    expect(landingHeading()).toBeNull();
    expect(resultLabel()).toHaveTextContent("DRAW");
    expect(announcement()).toHaveTextContent("Draw. You played Paper; the computer played Paper.");
    expect(playAgain()).toBeEnabled();
  });
});

describe("RPS-011 V2.0 Quick Play — actions", () => {
  it("QP-AC-12 / QP-AC-15: PLAY AGAIN calls replay() once and returns to a fresh S1", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "rock", "paper");
    advance(T_RESULT);
    advance(resultHold);
    const firstMatch = observed.latest?.match?.id;

    const button = playAgain()!;
    await user.click(button);
    await user.click(button); // a rapid second activation on the same (now removed) control
    expect(observed.calls.filter((name) => name === "replay")).toHaveLength(1);

    expect(observed.latest?.match?.id).not.toBe(firstMatch);
    expect(observed.latest?.match?.mode).toBe("single");
    expect(observed.latest?.phase).toBe("active");
    expect(observed.latest?.latestRound).toBeNull();
    expect(quickPlay()).toHaveAttribute("data-stage", "choose");
    expect(resultLabel()).toBeNull();
    expect(announcement()).toHaveTextContent("");
    expect(hand("player")).toHaveAttribute("data-pose", "fist");

    // The new round plays normally once the double-tap guard window has passed.
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    for (const move of moves) expect(moveButton(move)).toBeEnabled();
    await playMove(user, "scissors", "paper");
    advance(T_RESULT);
    expect(resultLabel()).toHaveTextContent("WIN");
    expect(observed.latest?.match?.rounds).toHaveLength(1);
  });

  it("QP-AC-15 / RH-08: a second tap right after PLAY AGAIN does not play the move control now under it", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "rock", "rock");
    advance(T_RESULT);
    advance(resultHold);

    await user.click(playAgain()!);
    advance(120);
    await user.click(moveButton("paper")); // the second tap of a double-tap lands on the new S1 view
    expect(observed.calls.filter((name) => name === "submitMove")).toHaveLength(1); // only the first round's move
    expect(observed.latest?.latestRound).toBeNull();
    for (const move of moves) expect(moveButton(move)).toBeEnabled();
  });

  it("QP-AC-13: Back to Home after the result calls returnToSetup() and shows Landing", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "scissors", "rock");
    advance(T_RESULT);
    advance(resultHold);

    observed.calls.length = 0;
    await user.click(backToHome()!);
    expect(observed.calls).toEqual(["returnToSetup"]); // AI Session Memory is kept (only Reset Session clears it)
    expect(landingHeading()).toBeInTheDocument();
    expect(observed.latest?.phase).toBe("setup");
    expect(observed.latest?.match).toBeNull();
  });

  it("QP-AC-14 / BH-02 – BH-06: Back to Home before a move runs abandon() then returnToSetup() once, with no abandoned-result render", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    const { container } = render(<GameScreen />);
    await startQuickPlay(user);

    const seenTexts: string[] = [];
    const observer = new MutationObserver(() => seenTexts.push(container.textContent ?? ""));
    observer.observe(container, { childList: true, subtree: true, characterData: true });

    observed.calls.length = 0;
    const button = backToHome()!;
    await user.dblClick(button); // rapid repeated activation
    await act(async () => {}); // flush MutationObserver records
    observer.disconnect();

    expect(observed.calls).toEqual(["abandon", "returnToSetup"]);
    expect(observed.latest?.phase).toBe("setup");
    expect(observed.latest?.match).toBeNull();
    expect(observed.latest?.latestRound).toBeNull();
    expect(observed.latest?.error).toBeNull();
    expect(landingHeading()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(seenTexts.length).toBeGreaterThan(0);
    for (const text of seenTexts) expect(text).not.toMatch(/match abandoned|play again/i);

    // Landing works afterwards: PLAY VS COMPUTER starts a new Quick Play match.
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await startQuickPlay(user);
    expect(observed.latest?.match?.status).toBe("in_progress");
  });

  it("QP-AC-14: Back to Home before a move also works from the keyboard", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);

    backToHome()!.focus();
    await user.keyboard("{Enter}");
    expect(observed.latest?.phase).toBe("setup");
    expect(landingHeading()).toBeInTheDocument();
  });
});

describe("RPS-011 V2.0 Quick Play — focus and announcement", () => {
  it("QP-AC-21: focus is never left on a removed control, then goes to PLAY AGAIN when the actions appear", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startQuickPlay(user);

    moveButton("rock").focus();
    forcedComputerMove.next = "rock";
    await user.keyboard("{Enter}"); // T0, keyboard
    expect(document.activeElement).toBe(moveButton("rock"));

    // Focus is not moved prematurely: not during anticipation, not at reveal, not during the battle effect.
    advance(reveal - 1); // anticipation
    expect(playAgain()).toBeNull();
    expect(document.activeElement).toBe(moveButton("rock"));
    advance(1); // reveal
    expect(playAgain()).toBeNull();
    expect(document.activeElement).toBe(moveButton("rock"));

    advance(battleEffect - 1); // T_result - 1
    expect(playAgain()).toBeNull();
    expect(document.activeElement).toBe(moveButton("rock"));

    advance(1); // T_result = T_actions: the move controls are removed and PLAY AGAIN takes the lost focus
    expect(document.activeElement?.isConnected).toBe(true);
    expect(playAgain()).toHaveFocus();

    // FC-05: Back to Home is the next Tab stop and works with Enter.
    await user.tab();
    expect(backToHome()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(landingHeading()).toBeInTheDocument();
  });

  it("QP-AC-21 (e): a focus the player placed deliberately is kept when the actions appear", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "paper", "rock");

    const outside = document.createElement("button");
    outside.textContent = "Outside";
    outside.setAttribute("data-test-outside", "");
    document.body.append(outside);
    advance(T_RESULT - 1000);
    outside.focus(); // placed before the actions appear
    advance(1000 + resultHold);

    expect(playAgain()).toBeInTheDocument();
    expect(outside).toHaveFocus();
  });

  it("QP-AC-22: the result is written exactly once into exactly one polite live region, at T_result", async () => {
    const user = setupWithFakeTimers();
    const { container } = render(<GameScreen />);
    await startQuickPlay(user);

    const liveRegions = () => [...container.querySelectorAll("[aria-live], [role='status'], [role='alert']")];
    expect(liveRegions()).toHaveLength(1);
    const [region] = liveRegions();
    expect(region).toHaveAttribute("aria-live", "polite");

    const writes: { at: number; text: string }[] = [];
    let now = 0;
    const observer = new MutationObserver(() => {
      const texts = liveRegions().map((node) => node.textContent ?? "");
      writes.push({ at: now, text: texts.join(" | ") });
    });
    observer.observe(container, { childList: true, subtree: true, characterData: true, attributes: true });
    const step = async (ms: number) => {
      now += ms;
      advance(ms);
      await act(async () => {});
    };

    await playMove(user, "scissors", "paper");
    await act(async () => {});
    await step(reveal - 1);
    await step(1);
    await step(battleEffect - 1);
    const beforeResult = writes.map((write) => write.text).filter((text) => /played|win|lose|draw/i.test(text));
    expect(beforeResult).toEqual([]);

    await step(1); // T_result
    await step(resultHold); // actions appear
    await step(60_000);
    observer.disconnect();

    // Every live region during the whole period: still exactly one, polite, with the announcement written once.
    expect(liveRegions()).toHaveLength(1);
    expect(liveRegions()[0]).toBe(region);
    expect(region).toHaveTextContent("You win. You played Scissors; the computer played Paper.");
    const distinct = writes.map((write) => write.text).filter((text, i, all) => i === 0 || text !== all[i - 1]);
    const withResult = distinct.filter((text) => /played/.test(text));
    expect(withResult).toHaveLength(1);
    expect(writes.find((write) => /played/.test(write.text))?.at).toBe(T_RESULT);
    expect(container.querySelector("[aria-live='assertive']")).toBeNull();
  });
});

describe("RPS-011 V2.0 Quick Play — boundaries", () => {
  it("QP-AC-18: leaving before T_actions leaves no pending timer", async () => {
    const user = setupWithFakeTimers();
    const { unmount } = render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "rock", "rock");
    advance(1000);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("multi-round matches use the Quick Play view with a match bar (PO: Best of 3 / 5 and Endless)", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("radio", { name: /best of 3/i }));
    await user.click(screen.getByRole("button", { name: /start game/i }));

    expect(quickPlay()).toHaveAttribute("data-mode", "best_of_3");
    expect(screen.getByTestId("match-format")).toHaveTextContent("Best of 3 · Normal");
    expect(screen.getByRole("region", { name: "Match score" })).toBeInTheDocument();
    expect(document.querySelector(".game-badge")).toBeNull(); // the legacy gameplay view is no longer used
    expect(screen.queryByRole("button", { name: /abandon match/i })).toBeNull();
  });
});

describe("AI Session Memory lifecycle (PO: only Reset Session clears it)", () => {
  /** Plays one Quick Play round and waits until the actions are available. */
  async function playQuickRound(user: ReturnType<typeof setupWithFakeTimers>, move: Move) {
    await playMove(user, move);
    advance(T_RESULT + resultHold);
  }

  it("PLAY AGAIN, Back to Home and Landing → PLAY VS COMPUTER keep the memory", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playQuickRound(user, "rock");

    await user.click(playAgain()!); // PLAY AGAIN
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await playQuickRound(user, "paper");

    await user.click(backToHome()!); // Back to Home after the result
    expect(landingHeading()).toBeInTheDocument();
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await startQuickPlay(user); // Landing → PLAY VS COMPUTER
    await playQuickRound(user, "scissors");

    expect(aiMemorySeen.lengths).toEqual([0, 1, 2]);
    expect(observed.calls).not.toContain("resetSession");
    expect(aiMemorySeen.resets).toBe(0);
  });

  it("Back to Home before a move (abandon) keeps the memory", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playQuickRound(user, "rock");
    await user.click(playAgain()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);

    await user.click(backToHome()!); // leaves S1 before a move
    expect(landingHeading()).toBeInTheDocument();
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await startQuickPlay(user);
    await playQuickRound(user, "paper");

    expect(aiMemorySeen.lengths).toEqual([0, 1]);
    expect(aiMemorySeen.resets).toBe(0);
  });

  it("changing the Game Mode in Game Options, and returning from Game Options to Landing, keep the memory", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playQuickRound(user, "rock");
    await user.click(backToHome()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);

    // Game Options → Back to Home → Game Options: memory is untouched by the navigation.
    await user.click(screen.getByRole("button", { name: /game options/i }));
    await user.click(screen.getByRole("button", { name: /back to home/i }));
    expect(landingHeading()).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /game options/i }));

    await user.click(screen.getByRole("radio", { name: /best of 3/i })); // Change Game Mode
    await user.click(screen.getByRole("button", { name: /start game/i })); // Start New Match
    expect(observed.latest?.match?.mode).toBe("best_of_3");
    await user.click(moveButton("paper"));

    expect(aiMemorySeen.lengths).toEqual([0, 1]);
    expect(observed.calls).not.toContain("resetSession");
    expect(aiMemorySeen.resets).toBe(0);
  });

  it("Reset Session clears the memory exactly once; the new session's first decision sees empty memory", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playQuickRound(user, "rock");
    await user.click(playAgain()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await playQuickRound(user, "paper");
    expect(aiMemorySeen.lengths).toEqual([0, 1]);

    expect(aiMemorySeen.resets).toBe(0);
    act(() => observed.latest!.resetSession());
    expect(aiMemorySeen.resets).toBe(1);

    await user.click(playAgain()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await playQuickRound(user, "scissors");
    await user.click(playAgain()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await playQuickRound(user, "rock");

    expect(aiMemorySeen.lengths).toEqual([0, 1, 0, 1]); // fresh session, then learning resumes
    expect(aiMemorySeen.resets).toBe(1); // exactly once
  });
});

describe("AI Session Memory is internal (PO: invisible to players)", () => {
  it("Game Options shows only Game Mode, Difficulty, Start game and Back to Home: no memory UI or reset control", async () => {
    const user = setupWithFakeTimers();
    render(<GameScreen />);
    await user.click(screen.getByRole("button", { name: /game options/i }));
    expect(screen.getByRole("heading", { level: 1, name: "Game Options" })).toBeInTheDocument();
    expect(screen.queryByText(/memory|learns from your moves/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /reset/i })).toBeNull();
    expect(screen.getAllByRole("group").map((group) => group.querySelector("legend")?.textContent)).toEqual(["Game mode", "Difficulty"]);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Start game", "Back to Home"]);
  });

  it("a new guest session (reload: a new Game screen) starts with empty memory", async () => {
    const user = setupWithFakeTimers();
    const first = render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "rock");
    advance(T_RESULT + resultHold);
    await user.click(playAgain()!);
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await playMove(user, "paper");
    first.unmount();

    render(<GameScreen />); // a reload creates a new controller and a new guest store
    await startQuickPlay(user);
    await playMove(user, "scissors");
    expect(aiMemorySeen.lengths).toEqual([0, 1, 0]);
    expect(aiMemorySeen.resets).toBe(0);
  });
});

describe("Quick Play — pointer and touch input", () => {
  it("touch: a tapped move plays a round, PLAY AGAIN works by touch, and the next round plays", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);

    await user.pointer({ keys: "[TouchA]", target: moveButton("scissors") });
    expect(observed.latest?.latestRound?.playerMove).toBe("scissors");
    advance(T_RESULT + resultHold);
    expect(playAgain()).toHaveFocus(); // focus never stays on the disabled move control
    await user.pointer({ keys: "[TouchA]", target: playAgain()! });
    advance(PLAY_NOW_INPUT_GUARD_MS + 1);
    await user.pointer({ keys: "[TouchA]", target: moveButton("rock") });
    expect(observed.latest?.latestRound?.playerMove).toBe("rock");
    expect(observed.calls.filter((name) => name === "submitMove")).toHaveLength(2);
  });

  it("mouse: a clicked move ends with PLAY AGAIN focused and usable", async () => {
    const user = setupWithFakeTimers();
    const observed = observeController();
    render(<GameScreen />);
    await startQuickPlay(user);
    await playMove(user, "paper");
    advance(T_RESULT + resultHold);
    expect(playAgain()).toHaveFocus();
    await user.click(playAgain()!);
    expect(observed.latest?.latestRound).toBeNull();
    expect(quickPlay()).toHaveAttribute("data-stage", "choose");
  });
});
