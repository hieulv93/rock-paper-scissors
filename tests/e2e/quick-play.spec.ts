import { expect, test, type Page } from "@playwright/test";
import { landing, openLanding } from "./landing-helpers";
import {
  PRESENTATION,
  RESULT_ANNOUNCEMENT,
  expectNoHorizontalOverflow,
  finishResultHold,
  finishRoundPresentation,
  installPresentationClock,
  pausePresentationClock,
  quickPlay,
} from "./presentation-helpers";

// RPS-011 V2.0 Quick Play – Computer Mode, under the existing desktop (1280 × 720) and mobile (390 × 844) projects.
// Presentation time is stepped with page.clock (A-3); the Computer move comes from the real AI strategy.

/** Landing → PLAY VS COMPUTER → S1, with the clock paused so T0 is the next move. */
async function startQuickPlay(page: Page) {
  await installPresentationClock(page);
  await openLanding(page);
  await landing.playComputer(page).click();
  await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
  await pausePresentationClock(page);
}

async function poses(page: Page) {
  return [await quickPlay.hand(page, "player").getAttribute("data-pose"), await quickPlay.hand(page, "computer").getAttribute("data-pose")];
}

const LABEL = { "You win.": "WIN", "You lose.": "LOSE", "Draw.": "DRAW" } as const;

/** Live regions rendered by the app (light DOM). */
const appLiveRegionCount = (page: Page) =>
  page.evaluate(() => document.querySelectorAll("[aria-live], [role='status'], [role='alert']").length);
/**
 * Next.js renders its own route announcer (an assertive live region in the shadow root of <next-route-announcer>).
 * It is outside the app; Quick Play must never write into it.
 */
const routeAnnouncerText = (page: Page) =>
  page.evaluate(() => document.querySelector("next-route-announcer")?.shadowRoot?.querySelector("[aria-live]")?.textContent ?? "");

test.describe("RPS-011 V2.0 Quick Play", () => {
  test("QP-AC-01 / QP-AC-02: PLAY VS COMPUTER opens Quick Play with only Rock / Paper / Scissors", async ({ page }) => {
    await startQuickPlay(page);
    await expect(quickPlay.root(page)).toHaveAttribute("data-mode", "single");
    await expect(quickPlay.root(page)).toHaveAttribute("data-difficulty", "normal");
    const panel = page.getByRole("region", { name: "Quick Play" });
    await expect(panel.getByRole("button")).toHaveCount(3);
    for (const move of ["rock", "paper", "scissors"] as const) await expect(quickPlay.move(page, move)).toBeEnabled();
    await expect(page.locator(".game-badge")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Scoreboard" })).toHaveCount(0);
    await expect(page.getByText(/^Ready$/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /abandon match/i })).toHaveCount(0);
    await expect(quickPlay.backToHome(page)).toBeVisible();
    await expect(page.locator(".landing-bg img")).toHaveCount(1); // Landing V3 background reused
  });

  test("QP-AC-05 – QP-AC-10: reveal at 3,000 ms, result and actions together at 5,500 ms", async ({ page }) => {
    await startQuickPlay(page);
    await quickPlay.move(page, "rock").click(); // T0
    for (const move of ["rock", "paper", "scissors"] as const) await expect(quickPlay.move(page, move)).toBeDisabled();

    await page.clock.runFor(PRESENTATION.reveal - 1); // 2,999 ms
    expect(await poses(page)).toEqual(["fist", "fist"]);
    await expect(quickPlay.effect(page)).toHaveCount(0);
    await expect(quickPlay.result(page)).toHaveCount(0);
    await expect(quickPlay.announcement(page)).toHaveText("");

    await page.clock.runFor(1); // 3,000 ms
    await expect(quickPlay.hand(page, "player")).toHaveAttribute("data-pose", "rock");
    await expect(quickPlay.hand(page, "computer")).not.toHaveAttribute("data-pose", "fist");
    await expect(quickPlay.effect(page)).toBeVisible();
    const revealed = await poses(page);

    await page.clock.runFor(PRESENTATION.battleEffect - 1); // 5,499 ms
    await expect(quickPlay.result(page)).toHaveCount(0);
    await expect(quickPlay.announcement(page)).toHaveText("");
    await expect(quickPlay.playAgain(page)).toHaveCount(0); // no action before T_result
    await expect(quickPlay.backToHome(page)).toHaveCount(0);

    await page.clock.runFor(1); // 5,500 ms = T_result = T_actions (no Result Hold)
    await expect(quickPlay.result(page)).toBeVisible();
    await expect(quickPlay.announcement(page)).toHaveText(RESULT_ANNOUNCEMENT);
    const spoken = (await quickPlay.announcement(page).textContent())!;
    await expect(quickPlay.result(page)).toHaveText(LABEL[spoken.slice(0, spoken.indexOf(".") + 1) as keyof typeof LABEL]);
    await expect(quickPlay.move(page, "rock")).toHaveCount(0);
    await expect(quickPlay.playAgain(page)).toBeVisible();
    await expect(quickPlay.backToHome(page)).toBeVisible();
    await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "result");
    expect(await poses(page)).toEqual(revealed);
    await expect(quickPlay.effect(page)).toBeVisible();
    // OP-QP-04: the action zone keeps a usable height.
    expect((await quickPlay.actions(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Nothing changes after T_actions: gestures, effect, result and actions stay.
    await page.clock.runFor(2000);
    expect(await poses(page)).toEqual(revealed);
    await expect(quickPlay.effect(page)).toBeVisible();
    await expect(quickPlay.result(page)).toBeVisible();
    await expect(quickPlay.playAgain(page)).toBeVisible();
  });

  test("QP-AC-11: no automatic navigation, new round or hiding during 60 s after the result", async ({ page }) => {
    await startQuickPlay(page);
    await quickPlay.move(page, "paper").click();
    await finishRoundPresentation(page);
    await finishResultHold(page);
    const before = await quickPlay.announcement(page).textContent();

    await page.clock.runFor(60_000);
    await expect(quickPlay.result(page)).toBeVisible();
    await expect(quickPlay.announcement(page)).toHaveText(before!);
    await expect(quickPlay.playAgain(page)).toBeVisible();
    await expect(landing.heading(page)).toHaveCount(0);
    await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "result");
  });

  test("QP-AC-12 / QP-AC-13: PLAY AGAIN starts a new round; Back to Home returns to Landing", async ({ page }) => {
    await startQuickPlay(page);
    await quickPlay.move(page, "scissors").click();
    await finishRoundPresentation(page);
    await finishResultHold(page);

    await quickPlay.playAgain(page).click();
    await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
    await expect(quickPlay.result(page)).toHaveCount(0);
    await expect(quickPlay.announcement(page)).toHaveText("");
    expect(await poses(page)).toEqual(["fist", "fist"]);
    await page.clock.runFor(600); // past the double-tap guard window

    await quickPlay.move(page, "rock").click();
    await finishRoundPresentation(page);
    await expect(quickPlay.result(page)).toBeVisible();
    await finishResultHold(page);

    await quickPlay.backToHome(page).click();
    await expect(landing.heading(page)).toBeVisible();
    await expect(landing.playComputer(page)).toBeVisible();
  });

  test("QP-AC-14: Back to Home before a move returns to Landing without an abandoned-result screen", async ({ page }) => {
    await startQuickPlay(page);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __seen: string[] }).__seen = seen;
      new MutationObserver(() => seen.push(document.body.innerText)).observe(document.body, { childList: true, subtree: true, characterData: true });
    });

    await quickPlay.backToHome(page).dblclick();
    await expect(landing.heading(page)).toBeVisible();
    const seen = await page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
    expect(seen.length).toBeGreaterThan(0);
    for (const text of seen) expect(text).not.toMatch(/match abandoned|play again/i);
    expect(await page.evaluate(() => document.querySelectorAll("[role='alert']").length)).toBe(0); // no app alert
    expect(await routeAnnouncerText(page)).toBe("");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Landing still works: PLAY VS COMPUTER starts a new Quick Play match.
    await page.clock.runFor(600);
    await landing.playComputer(page).click();
    await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
  });

  test("QP-AC-21 / FC-05: keyboard-only round; focus goes to PLAY AGAIN at T_actions (= T_result)", async ({ page }) => {
    await startQuickPlay(page);
    await expect(quickPlay.move(page, "rock")).toBeFocused(); // focus moved to Choose Move when the view opened
    await page.keyboard.press("Tab");
    await expect(quickPlay.move(page, "paper")).toBeFocused();
    await page.keyboard.press("Enter"); // T0

    await page.clock.runFor(PRESENTATION.result - 1);
    await expect(quickPlay.playAgain(page)).toHaveCount(0);
    // Focus is never left on a disabled move control while the round is presented.
    expect(await page.evaluate(() => !(document.activeElement instanceof HTMLButtonElement && document.activeElement.disabled))).toBe(true);
    await page.clock.runFor(1); // T_result = T_actions
    await expect(quickPlay.playAgain(page)).toBeFocused();

    await page.keyboard.press("Tab");
    await expect(quickPlay.backToHome(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(landing.heading(page)).toBeVisible();
  });

  test("QP-AC-22: the result is written once, into one polite live region, at T_result", async ({ page }) => {
    await startQuickPlay(page);
    await page.evaluate(() => {
      const writes: string[] = [];
      (window as unknown as { __writes: string[] }).__writes = writes;
      const regions = () => [...document.querySelectorAll("[aria-live], [role='status'], [role='alert']")].map((n) => n.textContent ?? "").join(" | ");
      let last = regions();
      new MutationObserver(() => {
        const now = regions();
        if (now !== last) writes.push(now);
        last = now;
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
    expect(await appLiveRegionCount(page)).toBe(1);

    await quickPlay.move(page, "scissors").click();
    await page.clock.runFor(PRESENTATION.result - 1);
    expect(await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes)).toEqual([]);
    await page.clock.runFor(1);
    await expect(quickPlay.announcement(page)).toHaveText(RESULT_ANNOUNCEMENT);
    await finishResultHold(page);
    await expect(quickPlay.playAgain(page)).toBeVisible();
    await page.clock.runFor(60_000);

    const writes = await page.evaluate(() => (window as unknown as { __writes: string[] }).__writes);
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatch(RESULT_ANNOUNCEMENT);
    expect(await appLiveRegionCount(page)).toBe(1);
    await expect(quickPlay.announcement(page)).toHaveAttribute("aria-live", "polite");
    expect(await page.evaluate(() => document.querySelectorAll("[aria-live='assertive']").length)).toBe(0);
    // The only assertive region on the page is the Next.js route announcer, and it never received the result.
    expect(await routeAnnouncerText(page)).toBe("");
  });

  test("QP-AC-16: reduced motion keeps the same timeline without hand movement", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startQuickPlay(page);
    await quickPlay.move(page, "rock").click();

    await page.clock.runFor(1000); // rhythm stage
    const animation = await quickPlay.hand(page, "player").evaluate((node) => getComputedStyle(node).animationName);
    expect(animation).toBe("none");

    await page.clock.runFor(PRESENTATION.reveal - 1000 - 1);
    expect(await poses(page)).toEqual(["fist", "fist"]);
    await page.clock.runFor(1);
    await expect(quickPlay.hand(page, "player")).toHaveAttribute("data-pose", "rock");
    await page.clock.runFor(PRESENTATION.battleEffect - 1);
    await expect(quickPlay.result(page)).toHaveCount(0);
    await expect(quickPlay.playAgain(page)).toHaveCount(0);
    await page.clock.runFor(1); // T_result = T_actions: same timeline as with motion
    await expect(quickPlay.result(page)).toBeVisible();
    await expect(quickPlay.playAgain(page)).toBeFocused();
  });

  test("Normal motion animates the hands during the rhythm stage", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await startQuickPlay(page);
    await quickPlay.move(page, "rock").click();
    await page.clock.runFor(1000);
    const animation = await quickPlay.hand(page, "player").evaluate((node) => getComputedStyle(node).animationName);
    expect(animation).toBe("rps-hand-pump");
  });
});

test.describe("RPS-011 V2.0 Quick Play responsive layout", () => {
  const viewports = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ];
  for (const viewport of viewports) {
    test(`${viewport.width} × ${viewport.height}: no overflow; controls ≥ 44 × 44 and inside the viewport`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await startQuickPlay(page);
      await expectNoHorizontalOverflow(page);
      for (const control of [quickPlay.move(page, "rock"), quickPlay.move(page, "paper"), quickPlay.move(page, "scissors"), quickPlay.backToHome(page)]) {
        const box = (await control.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }

      await quickPlay.move(page, "paper").click();
      await finishRoundPresentation(page);
      await finishResultHold(page);
      await expectNoHorizontalOverflow(page);
      for (const control of [quickPlay.playAgain(page), quickPlay.backToHome(page)]) {
        const box = (await control.boundingBox())!;
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
        expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
      }
      await expect(quickPlay.result(page)).toBeInViewport();
    });
  }
});

test.describe("Quick Play — touch input", () => {
  test.use({ hasTouch: true });

  test("a tapped move plays a round; PLAY AGAIN by tap starts the next round", async ({ page }) => {
    await startQuickPlay(page);
    await quickPlay.move(page, "rock").tap(); // T0
    await finishRoundPresentation(page);
    await finishResultHold(page);
    await expect(quickPlay.result(page)).toBeVisible();
    await expect(quickPlay.playAgain(page)).toBeFocused();

    await quickPlay.playAgain(page).tap();
    await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
    await page.clock.runFor(600); // past the double-tap guard window
    await quickPlay.move(page, "paper").tap();
    await finishRoundPresentation(page);
    await expect(quickPlay.hand(page, "player")).toHaveAttribute("data-pose", "paper");
    await expect(quickPlay.playAgain(page)).toBeVisible();
  });
});
