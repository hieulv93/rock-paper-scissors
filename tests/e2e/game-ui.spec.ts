
import { expect, test } from "@playwright/test";
import { finishResultHold, finishRoundPresentation, installPresentationClock, pausePresentationClock } from "./presentation-helpers";

test("configures and plays a match with accessible controls", async ({ page }) => {
  // RPS-011 V2.0: a Single Round match is Quick Play; its result and actions follow the presentation (page.clock, A-3).
  await installPresentationClock(page);
  await page.goto("/");

  // RPS-010: the app opens on Landing; setup controls live in the Game Options view.
  await page.getByRole("button", { name: /game options/i }).click();

  // Select Game Mode through its visible choice card.
  await page.locator("label.option-card")
    .filter({ hasText: "Single Round" })
    .click();

  await expect(
    page.getByRole("radio", { name: /single round/i })
  ).toBeChecked();

  // Select Difficulty through its visible choice card.
  await page.locator("label.option-card")
    .filter({ hasText: "Easy" })
    .click();

  await expect(
    page.getByRole("radio", { name: /easy/i })
  ).toBeChecked();

  await expect(
    page.getByRole("button", { name: /start game/i })
  ).toBeEnabled();

  await page.getByRole("button", { name: /start game/i }).click();

  await expect(
    page.getByRole("button", { name: /play rock/i })
  ).toBeVisible();

  await pausePresentationClock(page);
  await page.getByRole("button", { name: /play rock/i }).click();
  await finishRoundPresentation(page);
  await finishResultHold(page);

  await expect(
    page.getByRole("button", { name: /back to home/i })
  ).toBeVisible();

  await page.getByRole("button", { name: /back to home/i }).click();

  await expect(
    page.getByRole("heading", { name: "Rock Paper Scissors" })
  ).toBeVisible();
});

test("remains within the mobile viewport across game states", async ({ page }) => {
  await installPresentationClock(page);
  await page.goto("/");

  const expectNoHorizontalOverflow = async () => {
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );

    expect(overflow).toBe(false);
  };

  // Landing
  await expectNoHorizontalOverflow();

  // Setup (Game Options view)
  await page.getByRole("button", { name: /game options/i }).click();
  await expect(
    page.getByRole("heading", { name: "Game Options" })
  ).toBeVisible();
  await expectNoHorizontalOverflow();

// Select Endless mode
await page.locator("label.option-card")
  .filter({ hasText: "Endless" })
  .click();

await expect(
  page.getByRole("radio", { name: /endless/i })
).toBeChecked();

// Select Normal difficulty
await page.locator("label.option-card")
  .filter({ hasText: "Normal" })
  .click();

await expect(
  page.getByRole("radio", { name: /normal/i })
).toBeChecked();
  await page.getByRole("button", { name: /start game/i }).click();

  // Active match
  await expect(
    page.getByRole("button", { name: /play rock/i })
  ).toBeVisible();

  await expectNoHorizontalOverflow();

  // A round result (Endless keeps going)
  await pausePresentationClock(page);
  await page.getByRole("button", { name: /play rock/i }).click();
  await finishRoundPresentation(page);
  await expect(page.getByRole("button", { name: /^next round$/i })).toBeVisible();
  await expectNoHorizontalOverflow();

  // Completed match: End game shows the match result
  await page.getByRole("button", { name: /end game/i }).click();
  await expect(page.getByRole("heading", { level: 2, name: /^MATCH (WON|LOST|TIED)$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /play again/i })).toBeVisible();

  await expectNoHorizontalOverflow();
});
