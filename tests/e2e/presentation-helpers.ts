import { expect, type Page } from "@playwright/test";

/**
 * RPS-011 V2.0 §6 timeline in ms (literals; the specs fail if the implementation drifts). PO change: no Result
 * Hold; the actions appear at T_result (resultHold 0, actions 5,500).
 */
export const PRESENTATION = { reveal: 3000, battleEffect: 2500, result: 5500, resultHold: 0, actions: 5500 } as const;

// Fixed fake start time; pauseAt jumps past it once the page is ready. The clock runs in real time until then and pauseAt
// cannot go back, so the gap must exceed the 30 s test timeout: a slow machine then never reaches it first.
const CLOCK_START = new Date("2026-01-01T00:00:00Z");
const CLOCK_PAUSE = new Date("2026-01-01T00:01:00Z");

/**
 * RPS-011 §18 A-3: presentation time is controlled with Playwright `page.clock` (no config change).
 * Call before `page.goto`. The clock runs naturally until `pausePresentationClock`.
 */
export async function installPresentationClock(page: Page) {
  await page.clock.install({ time: CLOCK_START });
}

/** Freezes time so a presentation started afterwards can be stepped exactly with `page.clock.runFor`. */
export async function pausePresentationClock(page: Page) {
  await page.clock.pauseAt(CLOCK_PAUSE);
}

/** Runs a presentation started at T0 up to its Result stage, T_result (5.5 s). */
export async function finishRoundPresentation(page: Page) {
  await page.clock.runFor(PRESENTATION.result);
}

/** From T_result to T_actions (no Result Hold: zero time), so PLAY AGAIN and Back to Home are available. */
export async function finishResultHold(page: Page) {
  await page.clock.runFor(PRESENTATION.resultHold);
}

export const quickPlay = {
  root: (page: Page) => page.getByTestId("quick-play"),
  hand: (page: Page, side: "player" | "computer") => page.getByTestId(`battle-hand-${side}`),
  effect: (page: Page) => page.getByTestId("battle-effect"),
  move: (page: Page, move: "rock" | "paper" | "scissors") => page.getByRole("button", { name: new RegExp(`^play ${move}$`, "i") }),
  result: (page: Page) => page.getByRole("heading", { level: 2, name: /^(WIN|LOSE|DRAW)$/ }),
  announcement: (page: Page) => page.getByTestId("quick-play-announcement"),
  playAgain: (page: Page) => page.getByRole("button", { name: /^play again$/i }),
  backToHome: (page: Page) => page.getByRole("button", { name: /^back to home$/i }),
  actions: (page: Page) => page.getByTestId("quick-play-actions"),
};

/** RPS-011 V2.0 OP-QP-11 announcement. */
export const RESULT_ANNOUNCEMENT = /^(You win\.|You lose\.|Draw\.) You played (Rock|Paper|Scissors); the computer played (Rock|Paper|Scissors)\.$/;

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, "no horizontal overflow").toBe(false);
}
