import { expect, type Page } from "@playwright/test";

/** RPS-011 §3 / §18 A-1 timeline in ms (mirrors PRESENTATION_TIMING in use-round-presentation.ts). */
export const PRESENTATION = { reveal: 3000, battleEffect: 700, result: 3700 } as const;

// Fixed fake start time; pauseAt moves a little past it once the page has loaded.
const CLOCK_START = new Date("2026-01-01T00:00:00Z");
const CLOCK_PAUSE = new Date("2026-01-01T00:00:05Z");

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

/** Runs the rest of a round presentation (3.7 s) so its Result stage is shown. */
export async function finishRoundPresentation(page: Page) {
  await page.clock.runFor(PRESENTATION.result);
}

export const battle = {
  hand: (page: Page, side: "player" | "computer") => page.getByTestId(`battle-hand-${side}`),
  countdown: (page: Page) => page.getByTestId("countdown"),
  effect: (page: Page) => page.getByTestId("battle-effect"),
  scoreboard: (page: Page) => page.getByRole("region", { name: "Scoreboard" }),
  feedback: (page: Page) => page.getByRole("status"),
  move: (page: Page, move: "rock" | "paper" | "scissors") => page.getByRole("button", { name: new RegExp(`play ${move}`, "i") }),
};

export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow, "no horizontal overflow").toBe(false);
}
