import { expect, type Locator, type Page } from "@playwright/test";

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, "element has a layout box").not.toBeNull();
  return box!;
}

export const right = (b: Box) => b.x + b.width;
export const bottom = (b: Box) => b.y + b.height;
export const centreX = (b: Box) => b.x + b.width / 2;

export function intersects(a: Box, b: Box): boolean {
  return a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y;
}

export const landing = {
  heading: (page: Page) => page.getByRole("heading", { level: 1, name: "Rock Paper Scissors" }),
  help: (page: Page) => page.getByRole("button", { name: "Help" }),
  playNow: (page: Page) => page.getByRole("button", { name: /play now/i }),
  gameOptions: (page: Page) => page.getByRole("button", { name: /game options/i }),
  playOnline: (page: Page) => page.getByRole("link", { name: /play online/i }),
  leaderboard: (page: Page) => page.getByRole("link", { name: /rps ranking/i }),
  /** The trophy of the top navigation: the same page, at every size (in portrait the only Ranking entry). */
  ranking: (page: Page) => page.getByRole("link", { name: "Ranking", exact: true }),
  settings: (page: Page) => page.getByRole("button", { name: "Settings" }),
  brand: (page: Page) => page.getByRole("img", { name: "RPS ARENA" }),
  logo: (page: Page) => page.locator(".landing-logo"),
  playerHand: (page: Page) => page.getByTestId("player-hand"),
  computerHand: (page: Page) => page.getByTestId("computer-hand"),
  strip: (page: Page) => page.getByTestId("mode-strip"),
  /** Decorative layers that sit near the controls (A-09). The full-bleed A-01 background is behind everything by design. */
  decorative: (page: Page) => page.locator(".landing-decor img:visible"),
};

export async function openLanding(page: Page) {
  await page.goto("/");
  await expect(landing.heading(page)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

export async function scrollMetrics(page: Page) {
  return page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    scrollWidth: document.documentElement.scrollWidth,
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
  }));
}

/** UX-07, AC-18, D-08 / AC-17: controls fully in the viewport, >= 44 × 44, clear of decoration and not obscured. */
export async function expectLandingControlsClear(page: Page) {
  const viewport = page.viewportSize()!;
  const controls = [
    landing.ranking(page),
    landing.help(page),
    landing.settings(page),
    landing.playNow(page),
    landing.playOnline(page),
    landing.gameOptions(page),
  ];
  const decorations = await landing.decorative(page).all();
  expect(decorations.length).toBeGreaterThanOrEqual(2);

  for (const control of controls) {
    const box = await boxOf(control);
    expect(box.width, "control width >= 44").toBeGreaterThanOrEqual(44);
    expect(box.height, "control height >= 44").toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(right(box)).toBeLessThanOrEqual(viewport.width);
    expect(bottom(box)).toBeLessThanOrEqual(viewport.height);

    for (const decoration of decorations) {
      const decorationBox = await boxOf(decoration);
      expect(intersects(box, decorationBox), "decorative element intersects a control").toBe(false);
    }

    // The topmost element at the control's centre belongs to the control (not hidden by a decorative layer).
    const unobscured = await control.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return hit !== null && element.contains(hit);
    });
    expect(unobscured, "control is not obscured").toBe(true);
  }
}

/** UX-01: one activation of PLAY NOW starts Single Round / Normal with no intermediate step. */
export async function expectOneClickStart(page: Page) {
  await landing.playNow(page).click();
  await expect(page.getByRole("button", { name: /play rock/i })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // RPS-011 V2.0 (QP-06, OP-QP-14): a Single Round / Normal match opens the Quick Play view, which has no badges.
  const quickPlay = page.getByTestId("quick-play");
  await expect(quickPlay).toHaveAttribute("data-mode", "single");
  await expect(quickPlay).toHaveAttribute("data-difficulty", "normal");
  await expect(quickPlay).toHaveAttribute("data-stage", "choose");
  await expect(page.locator(".game-badge")).toHaveCount(0);
}

/** AC-17(a): tablet-portrait / mobile vertical stacking. */
export async function expectPortraitStacking(page: Page) {
  const logo = await boxOf(landing.logo(page));
  const player = await boxOf(landing.playerHand(page));
  const computer = await boxOf(landing.computerHand(page));
  const play = await boxOf(landing.playNow(page));
  const options = await boxOf(landing.gameOptions(page));
  const strip = await boxOf(landing.strip(page));

  expect(bottom(logo)).toBeLessThanOrEqual(play.y);
  // The characters stand between the title and PLAY NOW; their arms may reach behind the button's ends.
  for (const hand of [player, computer]) {
    expect(hand.y + hand.height / 2).toBeGreaterThan(bottom(logo));
    expect(hand.y + hand.height / 2).toBeLessThan(play.y);
  }
  expect(centreX(player)).toBeLessThan(centreX(computer));
  expect(bottom(play)).toBeLessThanOrEqual(options.y);
  expect(bottom(options)).toBeLessThanOrEqual(strip.y);
  return { logo, play, options, strip };
}

/** AC-02 / AC-17(b): desktop composition — characters on both sides of the title; order title → PLAY NOW → GAME OPTIONS → strip. */
export async function expectDesktopComposition(page: Page) {
  const logo = await boxOf(landing.logo(page));
  const player = await boxOf(landing.playerHand(page));
  const computer = await boxOf(landing.computerHand(page));
  const play = await boxOf(landing.playNow(page));
  const options = await boxOf(landing.gameOptions(page));
  const strip = await boxOf(landing.strip(page));

  expect(centreX(player)).toBeLessThan(logo.x);
  expect(centreX(computer)).toBeGreaterThan(right(logo));
  expect(bottom(logo)).toBeLessThanOrEqual(play.y);
  expect(bottom(play)).toBeLessThanOrEqual(options.y);
  expect(bottom(options)).toBeLessThanOrEqual(strip.y);

  const metrics = await scrollMetrics(page);
  expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}
