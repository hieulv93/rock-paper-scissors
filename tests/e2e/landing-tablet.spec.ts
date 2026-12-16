import { expect, test } from "@playwright/test";
import {
  boxOf,
  expectDesktopComposition,
  expectLandingControlsClear,
  expectOneClickStart,
  expectPortraitStacking,
  landing,
  openLanding,
  right,
  scrollMetrics,
} from "./landing-helpers";

// RPS-010 AC-17 (OP-05, OP-06): tablet viewports applied at spec level. No Playwright project or config change;
// the per-describe viewport override gives identical results under the existing desktop and mobile projects.

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
]) {
  test.describe(`RPS-010 tablet portrait ${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });

    test("AC-17(a): tablet-portrait composition fits without scrolling", async ({ page }) => {
      await openLanding(page);

      const { play } = await expectPortraitStacking(page);

      // T-02: no vertical or horizontal scrolling.
      const metrics = await scrollMetrics(page);
      expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);

      // T-03: header spans the viewport — brand in the left 10 %, Settings, the last icon, in the right 10 %.
      const brand = await boxOf(landing.brand(page));
      const settings = await boxOf(landing.settings(page));
      expect(brand.x).toBeLessThanOrEqual(viewport.width * 0.1);
      expect(right(settings)).toBeGreaterThanOrEqual(viewport.width * 0.9);

      // T-05: PLAY NOW is not a full-width bar.
      expect(play.width).toBeLessThanOrEqual(viewport.width * 0.82);
    });

    test("AC-17 / UX-07 / AC-18: controls visible, unobscured and >= 44 × 44", async ({ page }) => {
      await openLanding(page);
      await expectLandingControlsClear(page);
    });

    test("AC-17 / UX-01: one-click PLAY NOW", async ({ page }) => {
      await openLanding(page);
      await expectOneClickStart(page);
    });
  });
}

test.describe("RPS-010 tablet landscape 1024 × 768 (desktop composition)", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("AC-17(b): desktop composition with hands flanking and no scrolling", async ({ page }) => {
    await openLanding(page);
    await expectDesktopComposition(page);
  });

  test("AC-17 / UX-07 / AC-18: controls visible, unobscured and >= 44 × 44", async ({ page }) => {
    await openLanding(page);
    await expectLandingControlsClear(page);
  });

  test("AC-17 / UX-01: one-click PLAY NOW", async ({ page }) => {
    await openLanding(page);
    await expectOneClickStart(page);
  });
});
