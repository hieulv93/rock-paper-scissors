import { expect, test, type Page } from "@playwright/test";
import { battle } from "./presentation-helpers";
import { queueRandom, EASY_VALUE, startConfiguredMatch } from "./integration-helpers";

// RPS-012 D-01 / D-02, AC-12-07: no horizontal overflow and no content outside its box on the gameplay and
// result screens at every required width, and at 200 % text at 390 px. Viewports and text size are set inside
// the tests (no Playwright configuration change). Worst-case labels: Scissors vs Scissors (Clash).

const WIDTHS = [320, 360, 390, 768, 820, 1024, 1280];

interface Spill {
  text: string;
  reason: string;
}

/** Fails when the page scrolls sideways or any visible text, hand or control leaves its own box or the card. */
async function expectGameplayContained(page: Page, state: string) {
  const metrics = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
  expect(metrics.scrollWidth, `${state}: no horizontal scrolling`).toBeLessThanOrEqual(metrics.innerWidth);

  const spills = await page.evaluate(() => {
    const out: Spill[] = [];
    const card = document.querySelector(".game-card")!.getBoundingClientRect();
    const inside = (r: DOMRect, h: DOMRect) => r.left >= h.left - 0.5 && r.right <= h.right + 0.5;
    // Visible content only. The live region's final-result text is visually hidden (.sr-only: clipped to 1 px) by
    // design (RPS-012 AC-12-10); it is not drawn, so it cannot overflow. Everything visible is still checked.
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden" && !el.closest(".sr-only");
    };
    for (const el of document.querySelectorAll("main *")) {
      if (!visible(el)) continue;
      const ownText = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
      if (ownText) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        const host = el.closest("button, .game-badge, .battle-countdown, section, .game-card")!;
        const label = el.textContent!.trim().slice(0, 24);
        if (!inside(text, host.getBoundingClientRect())) out.push({ text: label, reason: "text outside its box" });
        if (!inside(text, card)) out.push({ text: label, reason: "text outside the card" });
      }
      if (el.matches("button, .battle-hand, [data-testid=battle-effect], section") && !inside(el.getBoundingClientRect(), card)) {
        out.push({ text: el.getAttribute("aria-label") ?? el.className.toString().slice(0, 24), reason: "box outside the card" });
      }
    }
    return out;
  });
  expect(spills, `${state}: content stays inside its box and the card`).toEqual([]);
}

async function checkEveryState(page: Page) {
  await expectGameplayContained(page, "idle");
  await queueRandom(page, [EASY_VALUE.scissors]);
  await battle.move(page, "scissors").click();
  await page.clock.runFor(1000);
  await expect(battle.countdown(page)).toHaveText("3");
  await expectGameplayContained(page, "rhythm");
  await page.clock.runFor(2000);
  await expect(battle.effect(page)).toHaveAttribute("data-effect", "clash");
  await expectGameplayContained(page, "battle");
  await page.clock.runFor(700);
  await expect(battle.feedback(page)).toContainText("This round was a draw");
  await expectGameplayContained(page, "round result");
  await page.getByRole("button", { name: "End match" }).click();
  await expect(page.getByRole("heading", { name: "The match ended in a draw" })).toBeVisible();
  await expectGameplayContained(page, "match result");
}

test.describe("RPS-012 AC-12-07 responsive gameplay (D-01)", () => {
  for (const width of WIDTHS) {
    test(`${width} px: no overflow in idle, rhythm, battle, round result and match result`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await startConfiguredMatch(page, "Endless", "Easy");
      await checkEveryState(page);
    });
  }

  test("320 px stacks the play area (You, centre, Computer) and keeps three move buttons in a row", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await startConfiguredMatch(page, "Endless", "Easy");
    const player = (await battle.hand(page, "player").boundingBox())!;
    const computer = (await battle.hand(page, "computer").boundingBox())!;
    expect(computer.y).toBeGreaterThan(player.y + player.height);
    const buttons = await Promise.all((["rock", "paper", "scissors"] as const).map(async (move) => (await battle.move(page, move).boundingBox())!));
    expect(new Set(buttons.map((box) => Math.round(box.y))).size).toBe(1);
  });

  test("360 px and wider keep the side-by-side play area at 100 % text", async ({ page }) => {
    for (const width of [360, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      if (width === 360) await startConfiguredMatch(page, "Endless", "Easy");
      const player = (await battle.hand(page, "player").boundingBox())!;
      const computer = (await battle.hand(page, "computer").boundingBox())!;
      expect(Math.abs(player.y - computer.y), `${width} px: hands on one row`).toBeLessThan(1);
      expect(computer.x).toBeGreaterThan(player.x + player.width);
    }
  });
});

test.describe("RPS-012 AC-12-07 200 % text (D-02)", () => {
  test("390 px at 200 % text: no overflow in any state; play area, scoreboard and moves reflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await startConfiguredMatch(page, "Endless", "Easy");
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("32px");
    const rock = (await battle.move(page, "rock").boundingBox())!;
    const paper = (await battle.move(page, "paper").boundingBox())!;
    expect(paper.y, "move buttons stack").toBeGreaterThan(rock.y + rock.height - 1);
    await checkEveryState(page);
  });
});

/**
 * Stricter than expectGameplayContained: the play-area labels, move-button labels and the result heading must
 * stay inside the *content box* (inside the padding) of their container, i.e. inside the stacked column.
 */
async function expectLabelsInsideContentBoxes(page: Page, state: string) {
  const spills = await page.evaluate(() => {
    const out: string[] = [];
    const contentBox = (el: Element) => {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      const left = r.left + parseFloat(cs.borderLeftWidth) + parseFloat(cs.paddingLeft);
      const right = r.right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight);
      return { left, right };
    };
    const textBox = (el: Element) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return range.getBoundingClientRect();
    };
    const check = (text: Element, host: Element, what: string) => {
      const t = textBox(text);
      const h = contentBox(host);
      if (t.width && (t.left < h.left - 0.5 || t.right > h.right + 0.5)) {
        out.push(`${what} "${text.textContent!.trim()}" ${Math.round(t.left)}-${Math.round(t.right)} outside ${Math.round(h.left)}-${Math.round(h.right)}`);
      }
    };
    const area = document.querySelector("section[aria-label='Moves played']");
    if (area) for (const p of area.querySelectorAll("p")) check(p, area, "play-area label");
    for (const button of document.querySelectorAll(".move-button")) check(button.lastElementChild!, button, "move label");
    const heading = document.querySelector("#result-heading");
    if (heading) check(heading, heading.closest("section")!, "result heading");
    return out;
  });
  expect(spills, `${state}: labels inside their content boxes`).toEqual([]);
}

test.describe("RPS-012 hardening: 320 px with 200 % text", () => {
  test("320 px at 200 % text: no overflow; Scissors labels fit the stacked column; all moves usable", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 900 });
    await startConfiguredMatch(page, "Endless", "Easy");
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe("32px");

    // Layout: play area stacked, move buttons stacked, each button at least 44 × 44 and fully visible.
    const player = (await battle.hand(page, "player").boundingBox())!;
    const computer = (await battle.hand(page, "computer").boundingBox())!;
    expect(computer.y).toBeGreaterThan(player.y + player.height);
    for (const move of ["rock", "paper", "scissors"] as const) {
      const box = (await battle.move(page, move).boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }
    await expectLabelsInsideContentBoxes(page, "idle");

    // Battle: Scissors vs Scissors (the longest labels).
    await queueRandom(page, [EASY_VALUE.scissors]);
    await battle.move(page, "scissors").click();
    await page.clock.runFor(3000);
    await expect(battle.hand(page, "computer")).toHaveAttribute("data-pose", "scissors");
    await expectGameplayContained(page, "battle");
    await expectLabelsInsideContentBoxes(page, "battle");
    await page.clock.runFor(700);
    await expectGameplayContained(page, "round result");
    await expectLabelsInsideContentBoxes(page, "round result");

    // Every move remains usable at this size.
    await queueRandom(page, [EASY_VALUE.paper]);
    await battle.move(page, "rock").click();
    await page.clock.runFor(3700);
    await expect(battle.feedback(page)).toContainText("Computer won this round");
    await expectGameplayContained(page, "computer round");
    await page.getByRole("button", { name: "End match" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Computer won the match" })).toBeVisible();
    await expectGameplayContained(page, "match result (computer)");
    await expectLabelsInsideContentBoxes(page, "match result (computer)");
  });

  // The longest result heading at every required width (100 % text) and at 200 % text at 320 and 390 px.
  const resultCases: [number, number][] = [...WIDTHS.map((width): [number, number] => [width, 100]), [320, 200], [390, 200]];
  for (const [width, text] of resultCases) {
    test(`${width} px at ${text} % text: "Computer won the match" result fits`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await startConfiguredMatch(page, "Single Round", "Easy");
      if (text !== 100) await page.addStyleTag({ content: `html { font-size: ${text}% !important; }` });
      await queueRandom(page, [EASY_VALUE.paper]);
      await battle.move(page, "rock").click();
      await page.clock.runFor(3700);
      await expect(page.getByRole("heading", { level: 2, name: "Computer won the match" })).toBeVisible();
      await expectGameplayContained(page, "match result (computer)");
      await expectLabelsInsideContentBoxes(page, "match result (computer)");
    });
  }
});
