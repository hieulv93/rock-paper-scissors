import { expect, test, type Page } from "@playwright/test";
import { battle } from "./presentation-helpers";
import {
  collectPageErrors,
  DIFFICULTIES,
  EASY_VALUE,
  expectBadges,
  expectFinalResult,
  INVALID_RANDOM_FAULT,
  MODES,
  type Move,
  type Outcome,
  playCheckedRound,
  playerMoveFor,
  queueRandom,
  readScore,
  type Score,
  startConfiguredMatch,
  TARGET_WINS,
} from "./integration-helpers";

// RPS-012 Computer Mode Integration & QA: end-to-end coverage of the readiness-audit gaps (brief §3.3).
// Time is stepped with page.clock (RPS-011 §18 A-3). Computer moves are scripted only where a scenario needs
// them (Easy + the test-only random seam); otherwise the real AI plays and results are checked against the
// S1.1 rules oracle in integration-helpers.ts.

const ZERO: Score = { playerWins: 0, computerWins: 0, draws: 0 };
const PLAYER_CYCLE: Move[] = ["rock", "paper", "scissors", "rock", "scissors", "paper"];

/** Plays scripted outcomes with Easy (computer move fixed per round). Returns the score after the last round. */
async function playScript(page: Page, outcomes: Outcome[], options: { lastIsFinal: boolean }) {
  let score = ZERO;
  const computers: Move[] = ["rock", "paper", "scissors"];
  for (const [index, outcome] of outcomes.entries()) {
    const computer = computers[index % 3];
    const round = await playCheckedRound(page, playerMoveFor(outcome, computer), score, computer);
    expect(round.outcome).toBe(outcome);
    expect(round.final, `round ${index + 1} final?`).toBe(options.lastIsFinal && index === outcomes.length - 1);
    score = round.score;
  }
  return score;
}

test.describe("RPS-012 AC-12-01 / AC-12-03: every mode × difficulty plays to a terminal result", () => {
  for (const mode of MODES) {
    for (const difficulty of DIFFICULTIES) {
      test(`${mode} / ${difficulty}`, async ({ page }) => {
        // Long matches (Best of 5 with draws) play many fully checked rounds; allow for parallel workers.
        test.setTimeout(90_000);
        const errors = collectPageErrors(page);
        await startConfiguredMatch(page, mode, difficulty);
        const target = TARGET_WINS[mode];
        let score = ZERO;
        let final = false;
        // Real AI. Finite modes end when a side reaches the target; Endless is ended after three rounds.
        for (let round = 0; !final && round < (target ? 40 : 3); round += 1) {
          ({ score, final } = await playCheckedRound(page, PLAYER_CYCLE[round % PLAYER_CYCLE.length], score));
        }
        if (mode === "Single Round") {
          // S1.1 §8.2 / INV-06: exactly one round, regardless of the result.
          expect(final).toBe(true);
          expect(score.playerWins + score.computerWins + score.draws).toBe(1);
        } else if (target) {
          expect(final, "finite match reached a terminal result").toBe(true);
          expect(Math.max(score.playerWins, score.computerWins)).toBe(target);
          expect(Math.min(score.playerWins, score.computerWins)).toBeLessThan(target);
        } else {
          expect(final).toBe(false);
          await page.getByRole("button", { name: "End match" }).click();
        }
        await expectFinalResult(page, score, mode, difficulty);
        expect(errors).toEqual([]);
      });
    }
  }
});

test.describe("RPS-012 AC-12-02: completion rules with draws and every Endless outcome", () => {
  // S1.1 §8.2 / INV-06: Single Round completes after exactly one round, regardless of the result.
  for (const [outcome, score] of [
    ["win", { playerWins: 1, computerWins: 0, draws: 0 }],
    ["lose", { playerWins: 0, computerWins: 1, draws: 0 }],
    ["draw", { playerWins: 0, computerWins: 0, draws: 1 }],
  ] as [Outcome, Score][]) {
    test(`Single Round completes after one round (${outcome})`, async ({ page }) => {
      await startConfiguredMatch(page, "Single Round", "Easy");
      expect(await playScript(page, [outcome], { lastIsFinal: true })).toEqual(score);
      await expectFinalResult(page, score, "Single Round", "Easy");
    });
  }

  test("Best of 3 completes exactly at 2 wins with intermediate draws", async ({ page }) => {
    await startConfiguredMatch(page, "Best of 3", "Easy");
    const score = await playScript(page, ["draw", "win", "draw", "lose", "win"], { lastIsFinal: true });
    expect(score).toEqual({ playerWins: 2, computerWins: 1, draws: 2 });
    await expectFinalResult(page, score, "Best of 3", "Easy");
  });

  test("Best of 5 completes exactly at 3 player wins with draws and losses", async ({ page }) => {
    await startConfiguredMatch(page, "Best of 5", "Easy");
    const score = await playScript(page, ["win", "draw", "lose", "win", "draw", "lose", "win"], { lastIsFinal: true });
    expect(score).toEqual({ playerWins: 3, computerWins: 2, draws: 2 });
    await expectFinalResult(page, score, "Best of 5", "Easy");
  });

  test("Best of 5 completes exactly at 3 computer wins", async ({ page }) => {
    await startConfiguredMatch(page, "Best of 5", "Easy");
    const score = await playScript(page, ["lose", "draw", "lose", "win", "lose"], { lastIsFinal: true });
    expect(score).toEqual({ playerWins: 1, computerWins: 3, draws: 1 });
    await expectFinalResult(page, score, "Best of 5", "Easy");
  });

  const endless: [string, Outcome[], string][] = [
    ["player ahead", ["win", "lose", "win", "draw"], "You won the match"],
    ["computer ahead", ["lose", "draw", "lose", "win"], "Computer won the match"],
    ["level", ["win", "draw", "lose"], "The match ended in a draw"],
  ];
  for (const [name, outcomes, title] of endless) {
    test(`Endless ended with the ${name}`, async ({ page }) => {
      await startConfiguredMatch(page, "Endless", "Easy");
      const score = await playScript(page, outcomes, { lastIsFinal: false });
      await page.getByRole("button", { name: "End match" }).click();
      await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
      await expectFinalResult(page, score, "Endless", "Easy");
    });
  }
});

/** After a cancel, running the clock well past 3.7 s must not change the view (no pending presentation timer). */
async function expectNoLatePresentation(page: Page) {
  const before = await page.locator("main").innerHTML();
  await page.clock.runFor(10_000);
  expect(await page.locator("main").innerHTML(), "view unchanged after 10 s").toBe(before);
  await expect(battle.countdown(page)).toHaveCount(0);
  await expect(battle.effect(page)).toHaveCount(0);
}

test.describe("RPS-012 AC-12-04: Abandon, End, Replay and Back to Home", () => {
  test("End match during a presentation shows the final result at once and leaves no pending presentation", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startConfiguredMatch(page, "Endless", "Easy");
    await queueRandom(page, [EASY_VALUE.scissors]);
    await battle.move(page, "rock").click();
    await page.clock.runFor(1500);
    await page.getByRole("button", { name: "End match" }).click();
    // The resolved round counts (Engine state); the presentation is cancelled.
    await expectFinalResult(page, { playerWins: 1, computerWins: 0, draws: 0 }, "Endless", "Easy");
    await expectNoLatePresentation(page);
    expect(errors).toEqual([]);
  });

  test("Abandon during a presentation, then Play again after abandon, then Back to Home", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startConfiguredMatch(page, "Best of 3", "Easy");
    await queueRandom(page, [EASY_VALUE.paper]);
    await battle.move(page, "rock").click();
    await page.clock.runFor(3200);
    await page.getByRole("button", { name: "Abandon match" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Match abandoned" })).toBeVisible();
    await expectBadges(page, "Best of 3", "Easy", "Match abandoned");
    await expectNoLatePresentation(page);

    await page.getByRole("button", { name: "Play again" }).click();
    await expectBadges(page, "Best of 3", "Easy", "Match in progress");
    expect(await readScore(page)).toEqual(ZERO);
    await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
    await expect(battle.move(page, "rock")).toBeEnabled();
    // The replayed match plays normally.
    const round = await playCheckedRound(page, "paper", ZERO, "rock");
    expect(round.outcome).toBe("win");

    await page.getByRole("button", { name: "Abandon match" }).click();
    await page.getByRole("button", { name: "Back to Home" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Rock Paper Scissors" })).toBeVisible();
    await expect(page.getByRole("button", { name: /play now/i })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Play again after a completed match starts a fresh match with the same setup", async ({ page }) => {
    await startConfiguredMatch(page, "Single Round", "Easy");
    const score = await playScript(page, ["win"], { lastIsFinal: true });
    await expectFinalResult(page, score, "Single Round", "Easy");
    await page.getByRole("button", { name: "Play again" }).click();
    await expectBadges(page, "Single Round", "Easy", "Match in progress");
    expect(await readScore(page)).toEqual(ZERO);
    await expect(battle.feedback(page)).toHaveText("Choose Rock, Paper, or Scissors to play.");
  });
});

test.describe("RPS-012 AC-12-05: duplicate activation", () => {
  test("double activation of a move, End match, Play again and Abandon never acts twice or errors", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startConfiguredMatch(page, "Endless", "Easy");
    await queueRandom(page, [EASY_VALUE.scissors, EASY_VALUE.scissors]);
    await battle.move(page, "rock").dblclick();
    await page.clock.runFor(3700);
    await expect(battle.feedback(page)).toContainText("Round 1: You played rock; the computer played scissors.");
    expect(await readScore(page)).toEqual({ playerWins: 1, computerWins: 0, draws: 0 });
    // The second queued value was not consumed by a second submission.
    expect(await page.evaluate(() => (window as unknown as { __rpsRandomQueue: number[] }).__rpsRandomQueue.length)).toBe(1);

    await page.getByRole("button", { name: "End match" }).dblclick();
    await expectFinalResult(page, { playerWins: 1, computerWins: 0, draws: 0 }, "Endless", "Easy");

    await page.getByRole("button", { name: "Play again" }).dblclick();
    await expectBadges(page, "Endless", "Easy", "Match in progress");
    expect(await readScore(page)).toEqual(ZERO);

    await page.getByRole("button", { name: "Abandon match" }).dblclick();
    await expect(page.getByRole("heading", { level: 2, name: "Match abandoned" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe("RPS-012 AC-12-06: Retry and the backward clock (D-03)", () => {
  test("Move error -> Retry move succeeds through the real Controller (test-only fault injection)", async ({ page }) => {
    await startConfiguredMatch(page, "Best of 3", "Easy");
    // TEST-ONLY FAULT INJECTION: 1.5 is outside the RandomSource contract [0, 1); the real AI rejects it, so the
    // real Controller reports a move failure. This simulates a fault; it is not a production AI failure mode.
    await queueRandom(page, [INVALID_RANDOM_FAULT, EASY_VALUE.scissors]);
    await battle.move(page, "rock").click();
    const alert = page.locator("main").getByRole("alert").filter({ hasText: "That move could not be completed" });
    await expect(alert).toBeVisible();
    await expect(alert).toContainText("Your move was not played and the score has not changed.");
    await expect(alert).not.toContainText("RandomSource");
    await expect(battle.move(page, "paper")).toBeDisabled();
    expect(await readScore(page)).toEqual(ZERO);

    await page.getByRole("button", { name: "Retry move" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    await page.clock.runFor(3700);
    await expect(battle.feedback(page)).toContainText("Round 1: You played rock; the computer played scissors.");
    expect(await readScore(page)).toEqual({ playerWins: 1, computerWins: 0, draws: 0 });
  });

  test("after the system clock steps back 10 minutes the player can keep playing and then abandon", async ({ page }) => {
    const errors = collectPageErrors(page);
    await startConfiguredMatch(page, "Best of 5", "Easy");
    let score = (await playCheckedRound(page, "rock", ZERO, "scissors")).score;
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now - 10 * 60 * 1000);
    expect(await page.evaluate(() => Date.now())).toBeLessThan(now);

    score = (await playCheckedRound(page, "paper", score, "rock")).score;
    expect(score).toEqual({ playerWins: 2, computerWins: 0, draws: 0 });
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);

    await page.getByRole("button", { name: "Abandon match" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "Match abandoned" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("after the system clock steps back the player can end an Endless match", async ({ page }) => {
    await startConfiguredMatch(page, "Endless", "Easy");
    const score = (await playCheckedRound(page, "rock", ZERO, "scissors")).score;
    const now = await page.evaluate(() => Date.now());
    await page.clock.setSystemTime(now - 10 * 60 * 1000);
    await page.getByRole("button", { name: "End match" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    await expectFinalResult(page, score, "Endless", "Easy");
  });
});

test.describe("RPS-012 AC-12-08 / AC-12-09: keyboard-only and Reduced Motion full matches", () => {
  async function tabTo(page: Page, name: RegExp) {
    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.press("Tab");
      const label = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el) return "";
        const label = el instanceof HTMLInputElement ? el.labels?.[0]?.textContent : null;
        return label ?? el.getAttribute("aria-label") ?? el.textContent ?? "";
      });
      if (name.test(label.trim())) return;
    }
    throw new Error(`could not reach ${name} with Tab`);
  }

  /** With a radio focused, moves the selection with ArrowDown until the focused radio's label matches. */
  async function arrowTo(page: Page, name: RegExp) {
    for (let i = 0; i < 6; i += 1) {
      const label = await page.evaluate(() => (document.activeElement as HTMLInputElement).labels?.[0]?.textContent ?? "");
      if (name.test(label)) return;
      await page.keyboard.press("ArrowDown");
    }
    throw new Error(`could not select ${name} with the arrow keys`);
  }

  test("a complete Best of 3 match is playable with the keyboard alone; focus follows RPS-011 A-5", async ({ page }) => {
    test.setTimeout(90_000);
    const errors = collectPageErrors(page);
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Rock Paper Scissors" })).toBeVisible();
    // Game Options -> Best of 3 / Normal -> Start, keyboard only.
    await tabTo(page, /game options/i);
    await page.keyboard.press("Enter");
    await tabTo(page, /single round|best of|endless/i);
    await arrowTo(page, /best of 3/i);
    await tabTo(page, /^(easy|normal|hard)/i);
    await arrowTo(page, /normal/i);
    await tabTo(page, /start game/i);
    await page.keyboard.press("Enter");
    await expectBadges(page, "Best of 3", "Normal", "Match in progress");
    await page.clock.pauseAt(new Date("2026-01-01T00:00:05Z"));

    await tabTo(page, /^Play Rock$/);
    let final = false;
    let rounds = 0;
    for (; !final && rounds < 30; rounds += 1) {
      await page.keyboard.press("Enter");
      await page.clock.runFor(3700);
      final = (await page.getByRole("button", { name: "Play again" }).count()) > 0;
      // A-5: after a non-final round focus returns to the move used, so Enter plays it again.
      if (!final) await expect(battle.move(page, "rock")).toBeFocused();
    }
    expect(final, "Best of 3 reached a result with the keyboard").toBe(true);
    expect(rounds, "a multi-round match").toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("heading", { level: 2, name: /won the match/ })).toBeVisible();

    // After the final round, the next Tab reaches the post-match actions (existing behaviour, RPS-011 §8).
    await tabTo(page, /^Play again$/);
    await page.keyboard.press("Enter");
    await expectBadges(page, "Best of 3", "Normal", "Match in progress");
    await tabTo(page, /^Abandon match$/);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 2, name: "Match abandoned" })).toBeVisible();
    await tabTo(page, /^Back to Home$/);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Rock Paper Scissors" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Reduced Motion: a full Best of 3 keeps the 3.0 s / 3.7 s timing with no hand movement", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await startConfiguredMatch(page, "Best of 3", "Easy");
    let score = ZERO;
    for (const [player, computer] of [["rock", "scissors"], ["rock", "rock"], ["paper", "rock"]] as [Move, Move][]) {
      await queueRandom(page, [EASY_VALUE[computer]]);
      await battle.move(page, player).click();
      // Ready (100 ms), rhythm (1000 ms, 2900 ms): no hand animation at any point.
      let elapsed = 0;
      for (const at of [100, 1000, 2900]) {
        await page.clock.runFor(at - elapsed);
        elapsed = at;
        for (const side of ["player", "computer"] as const) {
          expect(await battle.hand(page, side).evaluate((el) => getComputedStyle(el).animationName), `${side} hand at ${at} ms`).toBe("none");
        }
      }
      await page.clock.runFor(99);
      await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", "fist");
      await page.clock.runFor(1);
      await expect(battle.hand(page, "player")).toHaveAttribute("data-pose", player);
      expect(await battle.hand(page, "player").evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
      await page.clock.runFor(699);
      expect(await readScore(page)).toEqual(score);
      await page.clock.runFor(1);
      score = {
        playerWins: score.playerWins + (player !== computer ? 1 : 0),
        computerWins: score.computerWins,
        draws: score.draws + (player === computer ? 1 : 0),
      };
    }
    await expectFinalResult(page, { playerWins: 2, computerWins: 0, draws: 1 }, "Best of 3", "Easy");
  });
});

// RPS-012 AC-12-10, automated live-region evidence in Chromium. NOT a screen-reader result: AC-12-10 stays
// NOT VERIFIED until NVDA / VoiceOver are tested. A MutationObserver logs every change inside, insertion and
// removal of a live region in <main>, with the (fake) time of the change.
test.describe("RPS-012 AC-12-10 round result live region (automated evidence only)", () => {
  test("round results update one stable polite region exactly once at 3.7 s and never during the countdown", async ({ page }) => {
    await page.addInitScript(() => {
      const log: { t: number; event: string; text: string }[] = [];
      (window as unknown as { __liveLog: typeof log }).__liveLog = log;
      new MutationObserver((records) => {
        for (const record of records) {
          const nodes = [...record.addedNodes, ...record.removedNodes].filter((n): n is Element => n.nodeType === 1);
          for (const node of nodes) {
            for (const el of [node, ...node.querySelectorAll("[aria-live]")]) {
              if (el.matches("[aria-live]")) log.push({ t: performance.now(), event: record.addedNodes.length && [...record.addedNodes].includes(node) ? "region inserted" : "region removed", text: el.textContent ?? "" });
            }
          }
          const target = record.target.nodeType === 1 ? (record.target as Element) : record.target.parentElement;
          const host = target?.closest("main [aria-live]");
          if (host) log.push({ t: performance.now(), event: "content changed", text: host.textContent ?? "" });
        }
      }).observe(document, { subtree: true, childList: true, characterData: true });
    });
    await startConfiguredMatch(page, "Best of 3", "Easy");
    const regions = page.locator("main [aria-live]");
    await expect(regions).toHaveCount(1);
    await expect(regions).toHaveAttribute("aria-live", "polite");
    await expect(regions).toHaveText("Choose Rock, Paper, or Scissors to play.");
    // Tag the element so the same node can be recognised after each round.
    await regions.evaluate((el) => el.setAttribute("data-probe-id", "stable"));
    const takeLog = () => page.evaluate(() => (window as unknown as { __liveLog: { t: number; event: string; text: string }[] }).__liveLog.splice(0));
    await takeLog();

    for (const [round, move, computer, title] of [
      [1, "rock", "rock", "This round was a draw"],
      [2, "paper", "rock", "You won this round"],
    ] as const) {
      await queueRandom(page, [EASY_VALUE[computer]]);
      await battle.move(page, move).click();
      await page.clock.runFor(3699);
      expect(await takeLog(), `round ${round}: nothing announced during ready, countdown, reveal and effect`).toEqual([]);
      await page.clock.runFor(1);
      await expect(page.locator("main [aria-live][data-probe-id='stable']")).toContainText(title);
      const log = await takeLog();
      expect(log.length, `round ${round}: updated`).toBeGreaterThan(0);
      expect(new Set(log.map((entry) => entry.event)), `round ${round}: content change only (no region swap)`).toEqual(new Set(["content changed"]));
      expect(new Set(log.map((entry) => Math.round(entry.t))).size, `round ${round}: a single update`).toBe(1);
      expect(log.at(-1)!.text).toContain(`Round ${round}: You played ${move}; the computer played ${computer}.`);
      await expect(page.locator("main [aria-live]")).toHaveCount(1);
      await page.clock.runFor(5000);
      expect(await takeLog(), `round ${round}: no duplicate update`).toEqual([]);
    }
  });
});

// RPS-012 AC-12-10 persistent region (PO-approved): automated Chromium evidence only, NOT a screen-reader result.
test.describe("RPS-012 AC-12-10 final result live region (automated evidence only)", () => {
  type Entry = { t: number; event: "inserted" | "removed" | "content" | "politeness"; text: string; live: string | null };

  /** Logs live-region insertions, removals, content changes and aria-live changes in <main>, with (fake) time. */
  async function installLiveLog(page: Page) {
    await page.addInitScript(() => {
      const log: Entry[] = [];
      (window as unknown as { __liveLog: Entry[] }).__liveLog = log;
      const push = (event: Entry["event"], el: Element) => log.push({ t: performance.now(), event, text: el.textContent ?? "", live: el.getAttribute("aria-live") });
      new MutationObserver((records) => {
        for (const record of records) {
          if (record.type === "attributes") {
            const el = record.target as Element;
            if (el.closest("main")) push("politeness", el);
            continue;
          }
          for (const [nodes, event] of [[record.addedNodes, "inserted"], [record.removedNodes, "removed"]] as const) {
            for (const node of nodes) {
              if (node.nodeType !== 1) continue;
              for (const el of [node as Element, ...(node as Element).querySelectorAll("[aria-live]")]) if (el.matches("[aria-live]")) push(event, el);
            }
          }
          const target = record.target.nodeType === 1 ? (record.target as Element) : record.target.parentElement;
          const host = target?.closest("main [aria-live]");
          if (host) push("content", host);
        }
      }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-live"] });
    });
  }
  const takeLog = (page: Page) => page.evaluate(() => (window as unknown as { __liveLog: Entry[] }).__liveLog.splice(0));

  async function tagRegion(page: Page) {
    const region = page.locator("main [aria-live]");
    await expect(region).toHaveCount(1);
    await region.evaluate((el) => el.setAttribute("data-probe-id", "stable"));
    return page.locator("main [aria-live][data-probe-id='stable']");
  }

  test("final round: assertive before the text, final result written once at 3.7 s into the same region", async ({ page }) => {
    await installLiveLog(page);
    await startConfiguredMatch(page, "Best of 3", "Easy");
    const region = await tagRegion(page);
    await expect(region).toHaveAttribute("aria-live", "polite");
    await queueRandom(page, [EASY_VALUE.rock]);
    await battle.move(page, "paper").click();
    await page.clock.runFor(3700);
    await expect(region).toContainText("You won this round");
    await expect(region).toHaveAttribute("aria-live", "polite");
    await takeLog(page);

    // Final move: priority changes at once, the text does not.
    await queueRandom(page, [EASY_VALUE.rock]);
    await battle.move(page, "paper").click();
    await expect(region).toHaveAttribute("aria-live", "assertive");
    await page.clock.runFor(3699);
    const before = await takeLog(page);
    expect(before.map((entry) => entry.event), "only the priority changed before 3.7 s").toEqual(["politeness"]);
    expect(before[0].live).toBe("assertive");
    expect(before[0].text).toContain("Round 1: You played paper");

    await page.clock.runFor(1);
    await expect(region).toHaveText("You won the match. Final score: You 2, Draws 0, Computer 0.");
    const final = await takeLog(page);
    expect(new Set(final.map((entry) => entry.event)), "content change only, no region insertion").toEqual(new Set(["content"]));
    expect(new Set(final.map((entry) => Math.round(entry.t))).size, "a single update").toBe(1);
    expect(final.every((entry) => entry.live === "assertive")).toBe(true);
    expect(final.at(-1)!.t - before[0].t, "priority changed ≥ 3.7 s before the result text").toBeGreaterThanOrEqual(3700);
    await expect(page.locator("main [aria-live]")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "You won the match" })).toBeVisible();

    await page.clock.runFor(5000);
    expect(await takeLog(page), "no duplicate final announcement").toEqual([]);
  });

  for (const [action, text] of [
    ["End match", "You won the match. Final score: You 1, Draws 0, Computer 0."],
    ["Abandon match", "Match abandoned. Final score: You 1, Draws 0, Computer 0."],
  ] as const) {
    test(`${action}: the same region announces the final result once, assertive`, async ({ page }) => {
      await installLiveLog(page);
      await startConfiguredMatch(page, "Endless", "Easy");
      const region = await tagRegion(page);
      await queueRandom(page, [EASY_VALUE.rock]);
      await battle.move(page, "paper").click();
      await page.clock.runFor(3700);
      await takeLog(page);
      await page.getByRole("button", { name: action }).click();
      await expect(region).toHaveText(text);
      await expect(region).toHaveAttribute("aria-live", "assertive");
      const log = await takeLog(page);
      expect(log.some((entry) => entry.event === "inserted" || entry.event === "removed"), "no region swap").toBe(false);
      expect(log.filter((entry) => entry.event === "content").at(-1)!.live).toBe("assertive");
      await expect(page.locator("main [aria-live]")).toHaveCount(1);
      await page.clock.runFor(5000);
      expect(await takeLog(page), "no duplicate final announcement").toEqual([]);
    });
  }
});
