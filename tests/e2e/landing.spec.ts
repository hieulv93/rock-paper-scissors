import { expect, test } from "@playwright/test";
import {
  boxOf,
  bottom,
  expectDesktopComposition,
  expectLandingControlsClear,
  expectOneClickStart,
  expectPortraitStacking,
  landing,
  openLanding,
  right,
  scrollMetrics,
} from "./landing-helpers";
import { RESULT_ANNOUNCEMENT, finishRoundPresentation, installPresentationClock, pausePresentationClock, quickPlay } from "./presentation-helpers";

// RPS-010 Landing V3 under the existing Playwright projects: desktop 1280 × 720 and mobile 390 × 844.

test.describe("RPS-010 Landing", () => {
  test("AC-01: opens on Landing with the brand and the top navigation", async ({ page }) => {
    await openLanding(page);

    await expect(page).toHaveTitle("RPS ARENA");
    await expect(landing.brand(page)).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button")).toHaveCount(2);
    await expect(landing.help(page)).toBeVisible();
    await expect(landing.settings(page)).toBeVisible();
    await expect(landing.ranking(page)).toHaveAttribute("href", "/online/leaderboard");
    await expect(page.getByRole("button", { name: /statistic|stats/i })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("UX-01 / UX-06: one PLAY NOW activation starts a Single Round / Normal match", async ({ page }) => {
    await openLanding(page);
    await expectOneClickStart(page);
  });

  test("D-03: centre stack DOM order is title → PLAY NOW → GAME OPTIONS → mode strip", async ({ page }) => {
    await openLanding(page);
    const ordered = await page.evaluate(() => {
      const nodes = [".landing-logo", ".landing-play", ".landing-options", ".landing-strip"].map((s) => document.querySelector(s)!);
      return nodes.every((node, i) => i === 0 || (nodes[i - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    });
    expect(ordered).toBe(true);
  });

  test("AC-02 / AC-03: composition geometry for the project viewport", async ({ page }) => {
    await openLanding(page);
    const viewport = page.viewportSize()!;

    if (viewport.width >= 768 && viewport.width > viewport.height) {
      // AC-02 — desktop 1280 × 720.
      await expectDesktopComposition(page);
      const brand = await boxOf(landing.brand(page));
      const help = await boxOf(landing.help(page));
      expect(brand.x).toBeLessThan(viewport.width / 2);
      expect(help.x).toBeGreaterThan(viewport.width / 2);
    } else {
      // AC-03 — mobile 390 × 844.
      await expectPortraitStacking(page);
      const metrics = await scrollMetrics(page);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
      const play = await boxOf(landing.playNow(page));
      expect(play.y).toBeGreaterThanOrEqual(0);
      expect(bottom(play)).toBeLessThanOrEqual(viewport.height);
      expect(right(play)).toBeLessThanOrEqual(viewport.width);
      // M-05: PLAY NOW about 82 %, GAME OPTIONS, beside PLAY ONLINE, about 41 % of the width.
      const options = await boxOf(landing.gameOptions(page));
      expect(play.width / viewport.width).toBeGreaterThan(0.75);
      expect(play.width / viewport.width).toBeLessThanOrEqual(0.85);
      expect(options.width / viewport.width).toBeGreaterThan(0.38);
      expect(options.width / viewport.width).toBeLessThanOrEqual(0.45);
    }
  });

  test("UX-07 / AC-18: controls are >= 44 × 44, in the viewport and clear of decoration", async ({ page }) => {
    await openLanding(page);
    await expectLandingControlsClear(page);
  });

  test("AC-07: the mode strip is not focusable and has no interactive role", async ({ page }) => {
    await openLanding(page);
    const strip = landing.strip(page);
    await expect(strip.getByRole("listitem")).toHaveCount(4);
    await expect(strip.getByRole("button")).toHaveCount(0);
    await expect(strip.getByRole("radio")).toHaveCount(0);
    await expect(strip.locator("[tabindex]")).toHaveCount(0);
  });

  test("AX-05 / AC-10: keyboard order top navigation → PLAY NOW → PLAY ONLINE → RPS RANKING (desktop) → GAME OPTIONS, and Enter on PLAY NOW starts a match", async ({ page }) => {
    // RPS-011 V2.0: the Quick Play result follows a 5.5 s presentation, stepped with page.clock (A-3).
    await installPresentationClock(page);
    await openLanding(page);
    await expect(page.locator(":focus")).toHaveCount(0);

    const desktop = page.viewportSize()!.width >= 768;
    await page.keyboard.press("Tab");
    await expect(landing.ranking(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(landing.help(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(landing.settings(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(landing.playNow(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: /play online/i })).toBeFocused();
    if (desktop) {
      await page.keyboard.press("Tab");
      await expect(landing.leaderboard(page)).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(landing.gameOptions(page)).toBeFocused();

    for (let i = 0; i < (desktop ? 3 : 2); i += 1) await page.keyboard.press("Shift+Tab");
    await expect(landing.playNow(page)).toBeFocused();
    await page.keyboard.press("Enter");

    const rock = page.getByRole("button", { name: /play rock/i });
    await expect(rock).toBeVisible();
    await pausePresentationClock(page);
    await rock.focus();
    await page.keyboard.press("Enter");
    await finishRoundPresentation(page);
    await expect(page.getByRole("status")).toHaveText(RESULT_ANNOUNCEMENT);
  });

  test("AC-10: keyboard path Landing → GAME OPTIONS → Start game → play a move", async ({ page }) => {
    await installPresentationClock(page);
    await openLanding(page);
    await landing.gameOptions(page).focus();
    await page.keyboard.press("Enter");

    await expect(page.getByRole("heading", { level: 1, name: "Game Options" })).toBeVisible();
    await page.getByRole("button", { name: /start game/i }).focus();
    await page.keyboard.press("Enter");

    const paper = page.getByRole("button", { name: /play paper/i });
    await expect(paper).toBeVisible();
    await pausePresentationClock(page);
    await paper.focus();
    await page.keyboard.press("Enter");
    await finishRoundPresentation(page);
    await expect(page.getByRole("status")).toHaveText(RESULT_ANNOUNCEMENT);
  });

  test("AX-06: focused Landing controls show a visible focus indicator", async ({ page }) => {
    await openLanding(page);
    for (const control of [landing.help(page), landing.playNow(page), landing.gameOptions(page)]) {
      await control.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const outline = await control.evaluate((element) => {
        const style = getComputedStyle(element);
        const ring = getComputedStyle(element, "::after");
        return { outlineStyle: style.outlineStyle, outlineWidth: parseFloat(style.outlineWidth), ringBorder: parseFloat(ring.borderTopWidth) };
      });
      expect(outline.outlineStyle).toBe("solid");
      expect(outline.outlineWidth).toBeGreaterThanOrEqual(2);
      expect(outline.ringBorder).toBeGreaterThanOrEqual(2);
    }
  });

  test("AC-19: the upright display font is loaded locally and no italic or skew is applied", async ({ page }) => {
    await openLanding(page);

    const result = await page.evaluate(() => {
      const faces = Array.from(document.fonts).filter((face) => /barlowCondensed/i.test(face.family));
      const styles = [".landing-play", ".landing-options", ".landing-strip__label"].map((selector) => {
        const style = getComputedStyle(document.querySelector(selector)!);
        return { family: style.fontFamily, fontStyle: style.fontStyle, transform: style.transform };
      });
      return { loaded: faces.some((face) => face.status === "loaded"), styles };
    });

    expect(result.loaded).toBe(true);
    for (const style of result.styles) {
      expect(style.family).toMatch(/barlowCondensed/i);
      expect(style.fontStyle).toBe("normal");
      expect(style.transform).toBe("none");
    }
  });
});

test.describe("RPS-010 Help dialog", () => {
  test("AC-16 / AX-20 – AX-24: opens as a modal dialog; Tab stays inside; Escape closes and focus returns to Help", async ({ page }) => {
    await openLanding(page);

    await landing.help(page).focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Help" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.locator("a")).toHaveCount(0);
    await expect(dialog).toContainText("Rock beats Scissors. Scissors beats Paper. Paper beats Rock. Same move is a draw.");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

    // Background is inert: PLAY NOW cannot take focus or be activated.
    await expect(page.locator(".landing")).toHaveAttribute("inert", "");
    for (let i = 0; i < 4; i += 1) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Shift+Tab");
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

    const close = dialog.getByRole("button", { name: "Close" });
    const closeBox = await boxOf(close);
    expect(closeBox.width).toBeGreaterThanOrEqual(44);
    expect(closeBox.height).toBeGreaterThanOrEqual(44);

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(landing.help(page)).toBeFocused();
    await expect(landing.heading(page)).toBeVisible();
  });

  test("FR-22 / UX-05: Close returns to an unchanged Landing; PLAY NOW still starts in one activation", async ({ page }) => {
    await openLanding(page);

    await landing.help(page).click();
    const dialog = page.getByRole("dialog", { name: "Help" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();

    await expect(dialog).toHaveCount(0);
    await expect(landing.help(page)).toBeFocused();
    await expectOneClickStart(page);
  });

  test("AX-23: the dialog fits the viewport and Close stays reachable", async ({ page }) => {
    await openLanding(page);
    await landing.help(page).click();
    const dialog = page.getByRole("dialog", { name: "Help" });
    const box = await boxOf(dialog);
    const viewport = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(right(box)).toBeLessThanOrEqual(viewport.width);
    expect(bottom(box)).toBeLessThanOrEqual(viewport.height);
    await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
  });
});

test.describe("RPS-010 Game Options and Back to Home", () => {
  test("UX-03 / AC-06: Game Options view shows defaults preselected and Start game enabled", async ({ page }) => {
    await openLanding(page);
    await landing.gameOptions(page).click();

    await expect(page.getByRole("heading", { level: 1, name: "Game Options" })).toBeVisible();
    await expect(landing.heading(page)).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("radio", { name: /single round/i })).toBeChecked();
    await expect(page.getByRole("radio", { name: /normal/i })).toBeChecked();
    await expect(page.getByRole("button", { name: /start game/i })).toBeEnabled();

    const metrics = await scrollMetrics(page);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

    const h1Style = await page.getByRole("heading", { level: 1, name: "Game Options" }).evaluate((element) => {
      const style = getComputedStyle(element);
      return { family: style.fontFamily, fontStyle: style.fontStyle };
    });
    expect(h1Style.family).toMatch(/barlowCondensed/i);
    expect(h1Style.fontStyle).toBe("normal");
  });

  test("AC-18: Game Options controls are >= 44 × 44", async ({ page }) => {
    await openLanding(page);
    await landing.gameOptions(page).click();

    const controls = [
      ...(await page.locator("label.option-card").all()),
      page.getByRole("button", { name: /start game/i }),
      page.getByRole("button", { name: /back to home/i }),
    ];
    expect(controls.length).toBe(9);
    // AI Session Memory is internal: Game Options has no memory UI or reset control.
    await expect(page.getByText(/memory|learns from your moves/i)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /reset/i })).toHaveCount(0);
    for (const control of controls) {
      const box = await boxOf(control);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });

  test("UX-04 / AC-15: Options Back to Home keeps the selection; PLAY NOW uses it; result Back to Home shows Landing", async ({ page }) => {
    await openLanding(page);
    await landing.gameOptions(page).click();
    await page.locator("label.option-card").filter({ hasText: "Best of 5" }).click();
    await page.locator("label.option-card").filter({ hasText: "Hard" }).click();
    await page.getByRole("button", { name: /back to home/i }).click();

    await expect(landing.heading(page)).toBeVisible();
    await landing.playNow(page).click();

    const format = page.getByTestId("match-format");
    await expect(format).toHaveText("Best of 5 · Hard");

    // Back to Home leaves the match in progress (abandon + return in one step).
    await page.getByRole("button", { name: /back to home/i }).click();
    await expect(landing.heading(page)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Game Options" })).toHaveCount(0);

    await page.waitForTimeout(600); // past the Back to Home double-tap guard
    await landing.playNow(page).click();
    await expect(format).toHaveText("Best of 5 · Hard");
  });

  test("AX-08 regression measurement: existing gameplay and result controls (report only)", async ({ page }, testInfo) => {
    await installPresentationClock(page);
    await openLanding(page);
    await landing.gameOptions(page).click();
    await page.locator("label.option-card").filter({ hasText: "Endless" }).click();
    await page.getByRole("button", { name: /start game/i }).click();
    await pausePresentationClock(page);
    await page.clock.runFor(600);

    const measure = async (name: RegExp) => {
      const box = await boxOf(page.getByRole("button", { name }));
      return `${name.source}: ${Math.round(box.width)} × ${Math.round(box.height)}`;
    };
    const sizes = [
      await measure(/play rock/i),
      await measure(/play paper/i),
      await measure(/play scissors/i),
      await measure(/back to home/i),
    ];
    await page.getByRole("button", { name: /play rock/i }).click();
    await finishRoundPresentation(page);
    sizes.push(await measure(/^next round$/i), await measure(/end game/i));
    await page.getByRole("button", { name: /end game/i }).click();
    sizes.push(await measure(/play again/i), await measure(/back to home/i));

    testInfo.annotations.push({ type: "AX-08 gameplay control sizes", description: sizes.join("; ") });
    console.log(`[${testInfo.project.name}] AX-08 ${sizes.join("; ")}`);
  });
});

// PLAY NOW double-tap (release audit P1): on phones where the gameplay view renders Play Paper under PLAY NOW, the
// second tap of a double-tap used to play an unintended move. Found at 390 × 844; after the RPS-016 control spacing
// the reproduction viewport was 430 × 932. With the RPS-011 V2.0 Quick Play view, PLAY NOW's centre is inside Play
// Paper again at 390 × 844 (and at 320 – 393 px wide), so that was the reproduction viewport (OP-QP-14). With
// the Landing V3 homepage, PLAY NOW's lower part is over Play Paper at 390 × 844, so the taps land there. Both
// projects run this at that viewport. The guard itself does not depend on the position.
test.describe("PLAY NOW double-tap", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  for (const input of ["touch", "mouse"] as const) {
    test(`${input}: two taps ~120 ms apart start one match and play no move; gameplay input then works`, async ({ page }) => {
      await openLanding(page);
      const box = await boxOf(landing.playNow(page));
      const x = box.x + box.width / 2;
      const y = box.y + box.height * 0.9;

      for (let tap = 0; tap < 2; tap++) {
        if (input === "touch") await page.touchscreen.tap(x, y);
        else await page.mouse.click(x, y);
        if (tap === 0) await page.waitForTimeout(120);
      }

      // The second tap really reached a gameplay move control...
      const underTap = await page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("button")?.getAttribute("aria-label"), [x, y]);
      expect(underTap).toBe("Play Paper");
      // ...and played nothing: still idle, controls enabled, no round presented.
      await page.waitForTimeout(800);
      await expect(page.getByText("Choose Rock, Paper, or Scissors to play.")).toBeVisible();
      for (const move of ["rock", "paper", "scissors"]) await expect(page.getByRole("button", { name: `Play ${move}`, exact: false })).toBeEnabled();
      // RPS-011 V2.0 (OP-QP-14): Quick Play shows the round result instead of a "Match complete" badge.
      await expect(quickPlay.root(page)).toHaveAttribute("data-stage", "choose");
      await expect(quickPlay.result(page)).toHaveCount(0);

      // Normal gameplay: a deliberate move resolves the Single Round match (result after the 5.5 s presentation).
      await page.getByRole("button", { name: /play rock/i }).click();
      await expect(quickPlay.result(page)).toBeVisible({ timeout: 10_000 });
    });
  }
});
