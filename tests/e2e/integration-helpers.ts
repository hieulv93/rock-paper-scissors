import { expect, type Page } from "@playwright/test";
import { battle, finishRoundPresentation, installPresentationClock, pausePresentationClock } from "./presentation-helpers";

// RPS-012 Computer Mode integration helpers (test-only; production code is not changed by any of this).

export type Move = "rock" | "paper" | "scissors";
export type ModeLabel = "Single Round" | "Best of 3" | "Best of 5" | "Endless";
export type DifficultyLabel = "Easy" | "Normal" | "Hard";
export type Outcome = "win" | "lose" | "draw";

export const MODES: ModeLabel[] = ["Single Round", "Best of 3", "Best of 5", "Endless"];
export const DIFFICULTIES: DifficultyLabel[] = ["Easy", "Normal", "Hard"];
export const TARGET_WINS: Record<ModeLabel, number | null> = { "Single Round": 1, "Best of 3": 2, "Best of 5": 3, Endless: null };

const beats: Record<Move, Move> = { rock: "scissors", paper: "rock", scissors: "paper" };

/** Test-side oracle of the S1.1 rules (the Engine stays the authority in production). */
export function outcomeOf(player: Move, computer: Move): Outcome {
  if (player === computer) return "draw";
  return beats[player] === computer ? "win" : "lose";
}

/** The player move that produces `outcome` against `computer`. */
export function playerMoveFor(outcome: Outcome, computer: Move): Move {
  if (outcome === "draw") return computer;
  const moves: Move[] = ["rock", "paper", "scissors"];
  return moves.find((move) => outcomeOf(move, computer) === outcome)!;
}

/**
 * TEST-ONLY deterministic random seam (RPS-012 brief §3.3, permitted test-only override).
 *
 * The browser runtime captures `Math.random` when the game controller is created, so the override must exist
 * before the page scripts run. It wraps the real `Math.random` and returns queued values only while a test has
 * queued them; framework code and unqueued calls keep the real generator (a constant override stalls Next.js).
 * Production AI code and behaviour are unchanged.
 */
export async function installScriptedRandom(page: Page) {
  await page.addInitScript(() => {
    const real = Math.random.bind(Math);
    const queue: number[] = [];
    (window as unknown as { __rpsRandomQueue: number[] }).__rpsRandomQueue = queue;
    Math.random = () => (queue.length > 0 ? queue.shift()! : real());
  });
}

/** Queues raw values for the next `Math.random` calls. */
export async function queueRandom(page: Page, values: number[]) {
  await page.evaluate((next) => {
    (window as unknown as { __rpsRandomQueue: number[] }).__rpsRandomQueue.push(...next);
  }, values);
}

/** Easy AI maps one random value in [0, 1) to a move: [0, 1/3) Rock, [1/3, 2/3) Paper, [2/3, 1) Scissors. */
export const EASY_VALUE: Record<Move, number> = { rock: 0.1, paper: 0.5, scissors: 0.9 };

/**
 * TEST-ONLY FAULT INJECTION: 1.5 is outside the RandomSource contract [0, 1), so the real AI rejects it and the
 * real Controller reports a move failure. This simulates an AI/runtime fault; it is not a production AI failure
 * mode (Math.random never returns 1.5).
 */
export const INVALID_RANDOM_FAULT = 1.5;

/** Opens Game Options, selects mode and difficulty, starts, and freezes the presentation clock. */
export async function startConfiguredMatch(page: Page, mode: ModeLabel, difficulty: DifficultyLabel, options: { scriptedRandom?: boolean } = {}) {
  if (options.scriptedRandom !== false) await installScriptedRandom(page);
  await installPresentationClock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /game options/i }).click();
  await page.locator("label.choice-card").filter({ hasText: mode }).click();
  await page.locator("label.choice-card").filter({ hasText: difficulty }).click();
  await page.getByRole("button", { name: /start game/i }).click();
  await expect(battle.move(page, "rock")).toBeEnabled();
  await pausePresentationClock(page);
  await expectBadges(page, mode, difficulty, "Match in progress");
}

export async function expectBadges(page: Page, mode: ModeLabel, difficulty: DifficultyLabel, status: string) {
  const badges = page.locator(".game-badge");
  await expect(badges.nth(0)).toHaveText(mode);
  await expect(badges.nth(1)).toHaveText(difficulty);
  await expect(badges.nth(2)).toHaveText(status);
}

/** Reads the round just resolved from the polite feedback region (available after the 3.7 s result). */
export async function readRoundFeedback(page: Page) {
  const text = (await battle.feedback(page).textContent()) ?? "";
  const match = /Round (\d+): You played (rock|paper|scissors); the computer played (rock|paper|scissors)\./.exec(text);
  expect(match, `round feedback "${text}"`).not.toBeNull();
  return { roundNumber: Number(match![1]), player: match![2] as Move, computer: match![3] as Move, text };
}

export interface Score {
  playerWins: number;
  computerWins: number;
  draws: number;
}

export async function readScore(page: Page, scope = page.locator("main")): Promise<Score> {
  const numbers = await scope.getByRole("region", { name: "Scoreboard" }).first().locator("p.text-3xl").allTextContents();
  // Scoreboard order: You, Draws, Computer.
  return { playerWins: Number(numbers[0]), draws: Number(numbers[1]), computerWins: Number(numbers[2]) };
}

export function addOutcome(score: Score, outcome: Outcome): Score {
  return {
    playerWins: score.playerWins + (outcome === "win" ? 1 : 0),
    computerWins: score.computerWins + (outcome === "lose" ? 1 : 0),
    draws: score.draws + (outcome === "draw" ? 1 : 0),
  };
}

/**
 * Plays one round and checks it against the rules oracle: the RPS-011 hold (score unchanged until 3.7 s),
 * the reveal, then the settled score. Returns the new expected score.
 * When `computer` is given (Easy only) the computer move is scripted; otherwise the real AI chooses.
 */
export async function playCheckedRound(page: Page, player: Move, expected: Score, computer?: Move): Promise<{ score: Score; outcome: Outcome; final: boolean }> {
  if (computer) await queueRandom(page, [EASY_VALUE[computer]]);
  await battle.move(page, player).click();
  // AC-12-03 / RPS-011 §3: closed fists until 3.0 s, both hands revealed at exactly 3.0 s.
  await page.clock.runFor(2999);
  await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
  await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", "fist");
  await page.clock.runFor(1);
  await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", player);
  await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", computer ?? /^(rock|paper|scissors)$/);
  await page.clock.runFor(699);
  // Held values until the 3.7 s result (RPS-011 §6, A-2): pre-round score, in-progress status, no MatchResult.
  expect(await readScore(page)).toEqual(expected);
  await expect(page.locator(".game-badge").nth(2)).toHaveText("Match in progress");
  await expect(page.getByRole("button", { name: "Play again" })).toHaveCount(0);
  await page.clock.runFor(1);
  const resultHeading = page.getByRole("heading", { level: 2, name: /won the match|ended in a draw/ });
  const final = (await resultHeading.count()) > 0;
  if (final) {
    // The final round's feedback is replaced by MatchResult; the scoreboard there is the final score.
    // The visible MatchResult is a region named by its heading (it is not a live region since RPS-012 AC-12-10).
    const score = await readScore(page, page.locator("section[aria-labelledby='result-heading']"));
    const outcome = diffOutcome(expected, score);
    expect(score, "final score is the held score plus exactly one round").toEqual(addOutcome(expected, outcome));
    if (computer) expect(outcome).toBe(outcomeOf(player, computer));
    return { score, outcome, final };
  }
  const round = await readRoundFeedback(page);
  expect(round.player).toBe(player);
  if (computer) expect(round.computer).toBe(computer);
  const outcome = outcomeOf(round.player, round.computer);
  const score = addOutcome(expected, outcome);
  expect(await readScore(page)).toEqual(score);
  return { score, outcome, final };
}

function diffOutcome(before: Score, after: Score): Outcome {
  if (after.playerWins > before.playerWins) return "win";
  if (after.computerWins > before.computerWins) return "lose";
  return "draw";
}

export function expectedTitle(score: Score) {
  if (score.playerWins > score.computerWins) return "You won the match";
  if (score.computerWins > score.playerWins) return "Computer won the match";
  return "The match ended in a draw";
}

export async function expectFinalResult(page: Page, score: Score, mode: ModeLabel, difficulty: DifficultyLabel) {
  const result = page.getByRole("region", { name: expectedTitle(score) });
  await expect(result).toBeVisible();
  expect(await readScore(page, result)).toEqual(score);
  await expectBadges(page, mode, difficulty, "Match complete");
  // The single live region announces the same final result (assertive).
  const live = page.locator("main [aria-live]");
  await expect(live).toHaveCount(1);
  await expect(live).toHaveAttribute("aria-live", "assertive");
  await expect(live).toHaveText(
    `${expectedTitle(score)}. Final score: You ${score.playerWins}, Draws ${score.draws}, Computer ${score.computerWins}.`,
  );
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to Home" })).toBeVisible();
}

/** Runs the rest of a presentation and returns. Re-exported for specs that only need the result stage. */
export { finishRoundPresentation };

/** Page errors and console errors collected for a test (an unexpected error fails AC-12-05). */
export function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}
