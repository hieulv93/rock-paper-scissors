import { expect, test, type Page } from "@playwright/test";
import {
  battle,
  expectNoHorizontalOverflow,
  finishRoundPresentation,
  installPresentationClock,
  pausePresentationClock,
  PRESENTATION,
} from "./presentation-helpers";

// RPS-011 Gameplay Animation under the existing desktop (1280 × 720) and mobile (390 × 844) projects,
// plus the RPS-010 tablet viewports. Time is stepped with page.clock (§18 A-3).

type Move = "rock" | "paper" | "scissors";

// Test-side expectation of the §5 move-pair table.
function expectedEffect(a: Move, b: Move) {
  if (a === b) return "clash";
  const pair = [a, b].sort().join("+");
  return { "rock+scissors": "crush", "paper+scissors": "slash", "paper+rock": "wrap" }[pair];
}

async function startMatch(page: Page, mode: "Single Round" | "Best of 3" | "Endless") {
  await installPresentationClock(page);
  await page.goto("/");
  await page.getByRole("button", { name: /game options/i }).click();
  await page.locator("label.choice-card").filter({ hasText: mode }).click();
  await page.getByRole("button", { name: /start game/i }).click();
  await expect(battle.move(page, "rock")).toBeEnabled();
  await pausePresentationClock(page);
}

function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

test.describe("RPS-011 round presentation", () => {
  test("AC-01 – AC-09 / AC-16: fists, exact 3.0 s reveal, 700 ms effect, held score and focus restoration", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startMatch(page, "Endless");

    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", "fist");
    const scoreBefore = await battle.scoreboard(page).textContent();

    await battle.move(page, "rock").click();

    // Ready / rhythm: closed fists, 3-2-1 indicator, nothing revealed, input locked.
    await expect(battle.countdown(page)).toHaveText("Ready");
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", "fist");
    await expect(battle.move(page, "paper")).toBeDisabled();
    await page.clock.runFor(500);
    await expect(battle.countdown(page)).toHaveText("3");
    await page.clock.runFor(PRESENTATION.reveal - 1 - 500);
    await expect(battle.countdown(page)).toHaveText("1");
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", "fist");
    await expect(battle.effect(page)).toHaveCount(0);
    await expect(battle.scoreboard(page)).toHaveText(scoreBefore!);
    await expect(battle.feedback(page)).toContainText(/choose rock, paper, or scissors/i);

    // 3.0 s: both moves together, matching effect, Rock reveal flash.
    await page.clock.runFor(1);
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "rock");
    const computerMove = (await battle.hand(page, "computer").getAttribute("data-pose")) as Move;
    expect(["rock", "paper", "scissors"]).toContain(computerMove);
    await expect(battle.effect(page)).toHaveAttribute("data-effect", expectedEffect("rock", computerMove)!);
    await expect(battle.hand(page, "player")).toHaveAttribute("data-flash", "true");
    await expect(page.getByTestId("battle-flash-player")).toBeVisible();
    for (const side of ["player", "computer"] as const) {
      const loaded = await battle.hand(page, side).locator("img:not([hidden])").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
      expect(loaded, `${side} gesture image is loaded`).toBe(true);
    }
    await expect(battle.scoreboard(page)).toHaveText(scoreBefore!);
    await expect(battle.feedback(page)).toContainText(/choose rock, paper, or scissors/i);

    // 3,699 ms: still held.
    await page.clock.runFor(PRESENTATION.battleEffect - 1);
    await expect(battle.scoreboard(page)).toHaveText(scoreBefore!);

    // 3.7 s: Result stage.
    await page.clock.runFor(1);
    await expect(battle.effect(page)).toHaveCount(0);
    await expect(battle.feedback(page)).toContainText(`Round 1: You played rock; the computer played ${computerMove}.`);
    await expect(battle.scoreboard(page)).not.toHaveText(scoreBefore!);
    await expect(battle.move(page, "rock")).toBeEnabled();
    await expect(battle.move(page, "rock")).toBeFocused();
    expect(errors).toEqual([]);
  });

  test("AC-14: reduced motion keeps the timing, shows a static indicator and fades the effect", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startMatch(page, "Endless");

    await battle.move(page, "paper").click();
    await page.clock.runFor(1000);
    await expect(battle.countdown(page)).toHaveText("3");
    for (const side of ["player", "computer"] as const) {
      await expect(battle.hand(page, side)).toHaveCSS("animation-name", "none");
    }
    await expect(battle.countdown(page)).toHaveCSS("animation-name", "none");

    await page.clock.runFor(PRESENTATION.reveal - 1 - 1000);
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await page.clock.runFor(1);
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "paper");
    await expect(battle.hand(page, "computer")).not.toHaveAttribute("data-pose", "fist");
    await expect(battle.hand(page, "player")).toHaveCSS("animation-name", "none");
    await expect(battle.effect(page)).toHaveCSS("animation-name", "rps-effect-fade");

    await page.clock.runFor(PRESENTATION.battleEffect - 1);
    await expect(battle.feedback(page)).toContainText(/choose rock, paper, or scissors/i);
    await page.clock.runFor(1);
    await expect(battle.feedback(page)).toContainText("Round 1");
  });

  test("§9: with normal motion the hands move synchronously through the rhythm", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await startMatch(page, "Endless");

    await battle.move(page, "scissors").click();
    await page.clock.runFor(1000);
    for (const side of ["player", "computer"] as const) {
      await expect(battle.hand(page, side)).toHaveCSS("animation-name", "rps-hand-pump");
      await expect(battle.hand(page, side)).toHaveCSS("animation-duration", "0.833333s");
    }
    await page.clock.runFor(PRESENTATION.reveal - 1000);
    await expect(battle.effect(page)).toHaveCSS("animation-name", "rps-effect-burst");
  });

  test("AC-11: a second move cannot be submitted during the presentation", async ({ page }) => {
    await startMatch(page, "Endless");

    await battle.move(page, "rock").click();
    for (const move of ["rock", "paper", "scissors"] as const) await expect(battle.move(page, move)).toBeDisabled();
    await battle.move(page, "paper").click({ force: true });
    await finishRoundPresentation(page);
    await expect(battle.feedback(page)).toContainText("Round 1: You played rock");
    await page.clock.runFor(PRESENTATION.result);
    await expect(battle.feedback(page)).toContainText("Round 1");
  });

  test("AC-16 / §18 A-5: focus the user moves to End match during the presentation is kept", async ({ page }) => {
    await startMatch(page, "Endless");

    await battle.move(page, "paper").focus();
    await page.keyboard.press("Enter");
    await page.clock.runFor(1000);
    await page.keyboard.press("Tab");
    const endMatch = page.getByRole("button", { name: /end match/i });
    await expect(endMatch).toBeFocused();

    await page.clock.runFor(PRESENTATION.result - 1000);
    await expect(battle.feedback(page)).toContainText("Round 1: You played paper");
    await expect(battle.move(page, "paper")).toBeEnabled();
    await expect(endMatch).toBeFocused();
  });

  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    test(`AC-06: the Rock halo stays inside the hand and clear of caption and label (${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await startMatch(page, "Endless");

      await battle.move(page, "rock").click();
      await page.clock.runFor(PRESENTATION.reveal);
      const flash = page.getByTestId("battle-flash-player");
      await expect(flash).toBeVisible();
      // Let the real-time CSS burst (600 ms) and hand pop (300 ms) finish before measuring.
      await page.waitForTimeout(800);

      const hand = battle.hand(page, "player");
      const [flashBox, handBox] = [await flash.boundingBox(), await hand.boundingBox()];
      const caption = await hand.locator("xpath=preceding-sibling::p[1]").boundingBox();
      const label = await hand.locator("xpath=following-sibling::p[1]").boundingBox();
      expect(caption && label && flashBox && handBox).toBeTruthy();
      const ring = 2; // box-shadow ring outside the border box
      expect(flashBox!.x - ring).toBeGreaterThanOrEqual(handBox!.x - 0.5);
      expect(flashBox!.y - ring).toBeGreaterThanOrEqual(handBox!.y - 0.5);
      expect(flashBox!.x + flashBox!.width + ring).toBeLessThanOrEqual(handBox!.x + handBox!.width + 0.5);
      expect(flashBox!.y + flashBox!.height + ring).toBeLessThanOrEqual(handBox!.y + handBox!.height + 0.5);
      expect(flashBox!.y - ring, "clear of the caption").toBeGreaterThanOrEqual(caption!.y + caption!.height);
      expect(flashBox!.y + flashBox!.height + ring, "clear of the label").toBeLessThanOrEqual(label!.y);
    });
  }

  test("AC-12: Abandon during the presentation cancels it and shows the result immediately", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startMatch(page, "Endless");

    await battle.move(page, "rock").click();
    await page.clock.runFor(1000);
    await page.getByRole("button", { name: /abandon match/i }).click();
    await expect(page.getByRole("heading", { name: "Match abandoned" })).toBeVisible();
    await expect(battle.hand(page, "player")).toHaveCount(0);

    await page.clock.runFor(PRESENTATION.result);
    await expect(page.getByRole("heading", { name: "Match abandoned" })).toBeVisible();
    await expect(page.getByRole("button", { name: /play again/i })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("AC-10: a final round holds MatchResult, status and post-match actions until the presentation completes", async ({ page }) => {
    await startMatch(page, "Single Round");

    await battle.move(page, "scissors").click();
    await page.clock.runFor(PRESENTATION.result - 1);
    await expect(page.locator(".game-badge").nth(2)).toHaveText("Match in progress");
    await expect(page.getByRole("button", { name: /play again/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /back to home/i })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /won the match|ended in a draw/i })).toHaveCount(0);

    await page.clock.runFor(1);
    await expect(page.getByRole("heading", { name: /won the match|ended in a draw/i })).toBeVisible();
    await expect(page.locator(".game-badge").nth(2)).toHaveText("Match complete");
    await expect(page.getByRole("button", { name: /play again/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /back to home/i })).toBeVisible();
  });

  test("multi-round match and replay stay within the viewport", async ({ page }) => {
    await startMatch(page, "Best of 3");

    const matchOver = page.getByRole("heading", { name: /won the match/i });
    for (let round = 1; round <= 12 && !(await matchOver.isVisible()); round += 1) {
      await battle.move(page, (["rock", "paper", "scissors"] as const)[round % 3]).click();
      await page.clock.runFor(1500);
      await expectNoHorizontalOverflow(page);
      await page.clock.runFor(PRESENTATION.reveal - 1500);
      await expectNoHorizontalOverflow(page);
      await page.clock.runFor(PRESENTATION.battleEffect);
      await expectNoHorizontalOverflow(page);
    }
    await expect(matchOver).toBeVisible();

    await page.getByRole("button", { name: /play again/i }).click();
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await expect(battle.scoreboard(page)).toHaveText("You0Draws0Computer0");
    await battle.move(page, "paper").click();
    await page.clock.runFor(PRESENTATION.reveal);
    await expectNoHorizontalOverflow(page);
    await page.clock.runFor(PRESENTATION.battleEffect);
    await expect(battle.feedback(page)).toContainText("Round 1: You played paper");
    await expectNoHorizontalOverflow(page);
  });
});

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
]) {
  test.describe(`RPS-011 tablet portrait ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("one round presents within the viewport", async ({ page }) => {
      await startMatch(page, "Endless");
      await battle.move(page, "rock").click();
      await page.clock.runFor(PRESENTATION.reveal);
      await expect(battle.effect(page)).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await page.clock.runFor(PRESENTATION.battleEffect);
      await expect(battle.feedback(page)).toContainText("Round 1");
      await expectNoHorizontalOverflow(page);
    });
  });
}
