import { expect, test, type Page } from "@playwright/test";
import { boxOf, landing, openLanding, right } from "./landing-helpers";
import { finishRoundPresentation, installPresentationClock, pausePresentationClock, quickPlay } from "./presentation-helpers";

// Best of 3, Best of 5 and Endless (S1.1 §8.3 – §8.5) in the Quick Play view, under both Playwright projects
// (desktop 1280 × 720, mobile 390 × 844). The real AI chooses the Computer's moves, so each test plays until the
// Engine ends the match and checks that what is shown agrees with the score and the mode rules.

const matchBar = {
  format: (page: Page) => page.getByTestId("match-format"),
  score: (page: Page) => page.getByTestId("match-score"),
  progress: (page: Page) => page.getByTestId("match-progress"),
};
const nextRound = (page: Page) => page.getByRole("button", { name: /^next round$/i });
const endGame = (page: Page) => page.getByRole("button", { name: /^end game$/i });
const matchLabel = (page: Page) => page.getByRole("heading", { level: 2, name: /^MATCH (WON|LOST|TIED)$/ });

async function startMode(page: Page, mode: string, difficulty?: string) {
  await installPresentationClock(page);
  await openLanding(page);
  await landing.gameOptions(page).click();
  await page.locator("label.option-card").filter({ hasText: mode }).click();
  if (difficulty) await page.locator("label.option-card").filter({ hasText: difficulty }).click();
  await page.getByRole("button", { name: /start game/i }).click();
  await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
  await pausePresentationClock(page);
}

async function readScore(page: Page) {
  const score = matchBar.score(page);
  return { player: Number(await score.getAttribute("data-player")), computer: Number(await score.getAttribute("data-computer")) };
}

async function expectFitsViewport(page: Page) {
  const viewport = page.viewportSize()!;
  const overflow = await page.evaluate(() => ({
    x: document.documentElement.scrollWidth - window.innerWidth,
    y: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(overflow.x).toBeLessThanOrEqual(0);
  expect(overflow.y).toBeLessThanOrEqual(0);
  for (const control of await page.locator(".quick-play button:visible").all()) {
    const box = await boxOf(control);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(right(box)).toBeLessThanOrEqual(viewport.width);
  }
}

/** Plays rounds (Rock, then Paper, then Scissors, …) until the match ends; checks the bar after every round. */
async function playBestOf(page: Page, target: number) {
  const moves = ["rock", "paper", "scissors"] as const;
  let previous = { player: 0, computer: 0 };
  for (let round = 1; round <= 40; round++) {
    await expect(matchBar.progress(page)).toContainText(`Round ${round} · First to ${target} wins`);
    await quickPlay.move(page, moves[(round - 1) % 3]).click();
    await page.clock.runFor(5499);
    expect(await readScore(page)).toEqual(previous); // the score is not revealed before T_result
    await page.clock.runFor(1);
    const score = await readScore(page);
    // Exactly one side scored, or nobody (a draw): never both, never more than one point.
    expect(score.player + score.computer - previous.player - previous.computer).toBeLessThanOrEqual(1);
    const ended = Math.max(score.player, score.computer) === target;
    await expect(quickPlay.root(page)).toHaveAttribute("data-match", ended ? "over" : "in-progress");
    if (ended) return { score, rounds: round };
    await expect(quickPlay.result(page)).toHaveText(/^(WIN|LOSE|DRAW)$/); // a round result, not a match result
    await expect(page.getByRole("button", { name: /play again/i })).toHaveCount(0);
    await nextRound(page).click();
    await page.clock.runFor(600); // past the double-tap guard
    previous = score;
  }
  throw new Error("the match did not end");
}

test.describe("Best of 3 / Best of 5", () => {
  for (const { mode, target } of [{ mode: "Best of 3", target: 2 }, { mode: "Best of 5", target: 3 }]) {
    test(`${mode}: plays to ${target} wins, shows the match winner, and Play again starts a fresh match`, async ({ page }) => {
      await startMode(page, mode, "Hard");
      await expect(matchBar.format(page)).toHaveText(`${mode} · Hard`);
      await expect(matchBar.score(page)).toHaveAttribute("data-player", "0");
      await expectFitsViewport(page);

      const { score, rounds } = await playBestOf(page, target);
      await expect(matchLabel(page)).toHaveText(score.player === target ? "MATCH WON" : "MATCH LOST");
      await expect(page.getByText(`Final score ${score.player}–${score.computer} · ${rounds} ${rounds === 1 ? "round" : "rounds"}`)).toBeVisible();
      await expect(nextRound(page)).toHaveCount(0);
      await expect(quickPlay.playAgain(page)).toBeFocused();
      await expect(page.getByTestId("session-stats").locator("[data-stat='played']")).toHaveText(String(rounds));
      await expectFitsViewport(page);

      await quickPlay.playAgain(page).click();
      await page.clock.runFor(600);
      await expect(quickPlay.root(page)).toHaveAttribute("data-match", "in-progress");
      await expect(matchBar.score(page)).toHaveAttribute("data-player", "0");
      await expect(matchBar.score(page)).toHaveAttribute("data-computer", "0");
      await expect(matchBar.progress(page)).toContainText("Round 1");
      // Round statistics continue across matches in the same view.
      await expect(page.getByTestId("session-stats").locator("[data-stat='played']")).toHaveText(String(rounds));
    });
  }

  test("keyboard: a whole Best of 3 match is playable with Tab and Enter", async ({ page }) => {
    await startMode(page, "Best of 3");
    for (let round = 1; round <= 40; round++) {
      await expect(quickPlay.move(page, "rock")).toBeFocused();
      await page.keyboard.press("Enter");
      await finishRoundPresentation(page);
      if ((await quickPlay.root(page).getAttribute("data-match")) === "over") break;
      await expect(nextRound(page)).toBeFocused();
      await page.keyboard.press("Enter");
    }
    await expect(matchLabel(page)).toBeVisible();
    await expect(quickPlay.playAgain(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(quickPlay.backToHome(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(landing.heading(page)).toBeVisible();
  });

  test("Back to Home between rounds returns to Landing; PLAY VS COMPUTER starts the same mode again", async ({ page }) => {
    await startMode(page, "Best of 5");
    await quickPlay.move(page, "paper").click();
    await finishRoundPresentation(page);
    await page.getByRole("button", { name: /back to home/i }).click();
    await expect(landing.heading(page)).toBeVisible();
    await page.clock.runFor(600);
    await landing.playComputer(page).click();
    await expect(matchBar.format(page)).toHaveText("Best of 5 · Normal");
    await expect(matchBar.progress(page)).toContainText("Round 1");
  });
});

test.describe("Endless", () => {
  test("continues past 5 rounds with running totals; End game shows the result; Back to Home exits", async ({ page }) => {
    await startMode(page, "Endless", "Easy");
    await expect(matchBar.format(page)).toHaveText("Endless · Easy");
    await expect(endGame(page)).toHaveCount(0);

    for (let round = 1; round <= 6; round++) {
      await expect(matchBar.progress(page)).toContainText(`Round ${round}`);
      await quickPlay.move(page, "scissors").click();
      await finishRoundPresentation(page);
      await expect(quickPlay.root(page)).toHaveAttribute("data-match", "in-progress");
      const { player, computer } = await readScore(page);
      const draws = Number((await matchBar.progress(page).textContent())!.match(/Draws (\d+)/)![1]);
      expect(player + computer + draws).toBe(round);
      if (round === 3) await expectFitsViewport(page);
      if (round < 6) {
        await nextRound(page).click();
        await page.clock.runFor(600);
      }
    }
    const final = await readScore(page);
    await endGame(page).click();
    await expect(quickPlay.root(page)).toHaveAttribute("data-match", "over");
    const expected = final.player > final.computer ? "MATCH WON" : final.player < final.computer ? "MATCH LOST" : "MATCH TIED";
    await expect(matchLabel(page)).toHaveText(expected);
    await expect(page.getByText(`Final score ${final.player}–${final.computer} · 6 rounds`)).toBeVisible();
    await expect(quickPlay.playAgain(page)).toBeFocused();
    await expectFitsViewport(page);

    await page.clock.runFor(600);
    await quickPlay.backToHome(page).click();
    await expect(landing.heading(page)).toBeVisible();
  });

  test("End game from Choose Move ends the match", async ({ page }) => {
    await startMode(page, "Endless");
    await quickPlay.move(page, "rock").click();
    await finishRoundPresentation(page);
    await nextRound(page).click();
    await page.clock.runFor(600);
    await endGame(page).click();
    await expect(matchLabel(page)).toBeVisible();
    await expect(endGame(page)).toHaveCount(0);
  });
});

test.describe("touch", () => {
  test.use({ hasTouch: true });

  test("Best of 3 by tap: moves, Next round and Play again", async ({ page }) => {
    await startMode(page, "Best of 3");
    for (let round = 1; round <= 40; round++) {
      await quickPlay.move(page, "rock").tap();
      await finishRoundPresentation(page);
      if ((await quickPlay.root(page).getAttribute("data-match")) === "over") break;
      await nextRound(page).tap();
      await page.clock.runFor(600);
    }
    await expect(matchLabel(page)).toBeVisible();
    await quickPlay.playAgain(page).tap();
    await expect(quickPlay.root(page)).toHaveAttribute("data-match", "in-progress");
  });
});
