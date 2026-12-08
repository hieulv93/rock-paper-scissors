# RPS-012 — Computer Mode Integration & QA: Implementation Status

**Version:** 1.2 (2026-12-08, persistent live region for the final match result)
**Status:** IMPLEMENTED, uncommitted, awaiting PO review. AC-12-10 is NOT VERIFIED (see §6).
**Authority:** `docs/RPS-012-PO-Authorization-Implementation-Brief-V1.0.md` (PO APPROVED; implementation authorized), the PO G-1 review result (2026-12-08) the PO "Final Accessibility & Responsive Hardening" authorization, and the PO "Final Match Live-Region Fix" authorization and confirmation (2026-12-08). The RPS-012-specific missing-document waiver applies (brief §2.1).
**Baseline:** branch `feat/rps-010-landing-v3`, HEAD `a379d068417722e1088de9c9bd5c2918c98a36a3`
**Git:** commit, push, merge, rebase and amend are not authorized.

## 1. Scope delivered

| Item | Change | Files |
|---|---|---|
| D-01 (overflow at 320 CSS px) | CSS size containers: the play area stacks You / centre / Computer when its content does not fit; hands are capped to their column. The large hand / centre sizes move from a viewport ≥ 640 px media query to a container ≥ 24rem query, which gives the same result at 100 % text. | `src/app/globals.css`, `play-area.tsx` (wrapper and classes only) |
| D-02 (overflow at 200 % text) | The same container rules are measured in rem, so enlarged text triggers reflow. The scoreboard and the move buttons stack to one column when their labels no longer fit. | `globals.css`, `game-screen.tsx`, `scoreboard.tsx`, `move-selection.tsx` (class names only) |
| D-03 (backward system clock) | The browser runtime clock is now non-decreasing: `createMonotonicClock(Date.now)`. `createGameController`, its contract and Engine validation are unchanged. | `controllers/monotonic-clock.ts` (new), `use-game-controller.ts` (`createBrowserDependencies` only) |
| Error presentation | A failure is titled by the action that failed (move, Abandon, End, Play again, start). The message is neutral and user-facing, and the raw technical message is no longer shown (the alert carries `data-error-code`). **Retry move** is offered only after a move failure. | `components/error-messages.ts` (new), `game-screen.tsx`, `game-actions.tsx` |
| Integration and regression tests | 60 new E2E cases (30 × 2 projects), 20 responsive E2E cases (10 × 2), and 10 new unit cases | see §3 |
| Hardening B: 320 CSS px + 200 % text, and the result box | Shell size container: below 9rem of shell width (only 320 px at 200 % text) the card, play-area and move-button horizontal padding is reduced. Below 9rem of gameplay width (390 px and 320 px at 200 % text) the result-box padding is reduced and the result heading is capped at 1.25rem (1.125rem below 7rem) so that "Computer won the match" fits. | `globals.css` (CSS only) |
| Hardening A: round live region | `RoundFeedback` renders one polite `role="status"` region (`aria-atomic`) that stays mounted for the whole match; only its content changes. Before this, round 1 replaced the region element. | `round-feedback.tsx` |
| Final-result live region | The same region stays mounted through the switch from gameplay to result. It is placed at a fixed position in `GameScreen` and keyed by match id. It announces the final result as visually hidden text, and turns assertive as soon as the match has actually finished. `MatchResult` is no longer a live region (only `role="status"`, `aria-live="assertive"` and `aria-atomic="true"` were removed) and looks the same. | `game-screen.tsx`, `round-feedback.tsx`, `match-result.tsx` |
| Documentation | Codebase guide, architecture status, this record, README index row | `docs/` |

**Unchanged** (verified by `git diff` and SHA-256 on 2026-12-08):
- Engine, AI and domain types.
- `use-round-presentation.ts`, including `PRESENTATION_TIMING`: reveal at 3.0 s, result at 3.7 s.
- The battle components and effects, keyframes and durations.
- The six RPS-011 SVGs.
- Playwright and Vitest configuration, package files and `.gitattributes`.

## 2. D-03 root cause and fix
- **Root cause:** `createBrowserDependencies` used `now: () => Date.now()`. The wall clock can step backwards (manual change, NTP correction, sleep or resume). The Engine correctly rejects timestamps that precede earlier match timestamps (`engine/validation.ts`). After a backward step, every move, Retry, Abandon and End therefore failed until the clock caught up.
- **Fix:** `createMonotonicClock(read)` returns `max(last, read())`. A non-finite value is passed through so that the Engine still rejects it.
- **Scope of the fix:** only the browser runtime uses the new clock. Dependencies injected into `createGameController` are used exactly as given, so the existing tests that inject invalid timestamps still reach Engine validation.
- **Evidence:**
  - Seven unit cases in `game-controller.test.ts`. Four of them show that a player can play, abandon, end and retry after a 10-minute backward step; one shows that an injected backward clock is still rejected by the Engine.
  - Two E2E cases use `page.clock.setSystemTime` to step the clock back.
  - With the fix temporarily reverted, four unit cases and both E2E cases failed; with the fix restored, all pass.

## 3. Acceptance criteria

| AC | Evidence | Status |
|---|---|---|
| AC-12-01 | `computer-mode-integration.spec.ts`: 12 mode × difficulty tests, real AI, each played to a terminal result. Heading, score, badges and the S1.1 rules oracle are checked every round. | PASS |
| AC-12-02 | Scripted Easy: Single Round completes after one round for each of win, lose and draw (S1.1 §8.2, INV-06). Best of 3 reaches 2–1 with two draws. Best of 5 reaches 3–2 with two draws, and 1–3 when the computer wins. Endless is ended with the player ahead, the computer ahead, and level. | PASS |
| AC-12-03 | Every checked round, in every mode and including the final round: fists at 2999 ms and both hands revealed at 3000 ms; score, "Match in progress" and no post-match actions at 3699 ms; result at 3700 ms. The existing RPS-011 suites also pass. | PASS |
| AC-12-04 | End during a presentation; Abandon during a presentation, then Play again after abandon, then Back to Home; Play again after completion. After each cancel, running the clock 10 s does not change the view. Unit timer-count tests (RPS-011) pass. | PASS |
| AC-12-05 | Double activation of a move, End match, Play again and Abandon. One round is submitted (the second scripted random value is not consumed), and no page errors or alerts occur. Controller re-entrancy unit test passes. | PASS |
| AC-12-06 | Move error → Retry move through the real Controller, in a unit test and an E2E test, using the test-only fault injection in §5. Action-specific titles and neutral messages for move, Abandon and End failures, with no raw message (unit). D-03 is fixed and verified (§2). | PASS |
| AC-12-07 | `responsive-gameplay.spec.ts`: 320, 360, 390, 768, 820, 1024 and 1280 px, plus 390 px and 320 px at 200 % text. Checked in the idle, rhythm, battle, round-result and match-result states: no horizontal scrolling, and no text, hand or control outside its box or the card. Layout assertions: stacked at 320 px; side by side from 360 px at 100 % text. Hardening adds a dedicated 320 px + 200 % test: labels stay inside their content boxes, and buttons are at least 44 px and inside the viewport. The longest result heading, "Computer won the match", is checked at every width and at both 200 % cases. | PASS |
| AC-12-08 | A Best of 3 played with the keyboard only: Landing → Game Options (arrow keys) → Start → moves with Enter (focus returns to the move used, RPS-011 A-5) → Play again → Abandon → Back to Home. | PASS |
| AC-12-09 | Reduced Motion Best of 3. `animation-name: none` on both hands at 100, 1000 and 2900 ms and at the reveal; reveal at 3000 ms; result at 3700 ms. | PASS |
| AC-12-10 | Manual NVDA and VoiceOver verification could not be performed (§6). Round results and the final match result now go through one persistent region: polite for rounds, assertive for the final result. Automated DOM tests cover this (§6). Automated evidence is not a screen-reader result. | **NOT VERIFIED** |
| AC-12-11 | 2026-12-08, after the final live-region change, RPS-012 working tree: `npm run lint` exit 0; `npm run test` 197/197 (6 files); `npm run build` exit 0; `npx playwright test` 190/190, none skipped or flaky. Protected areas and the RPS-011 tests are unchanged except the authorized Controller change (§1). | PASS |
| AC-12-12 | `docs/CODEBASE_GUIDE.md` and `docs/ARCHITECTURE_STATUS.md` updated to match the source; this record. | PASS |

**Test counts.**
- Unit tests went from 181 to 197: 7 D-03 controller cases, 3 error-presentation cases and 6 live-region cases.
- Playwright went from 82 to 190: 68 integration cases, including 8 live-region cases, and 40 responsive cases.

**Existing assertions changed (not weakened).**
- In `game-ui-components.test.tsx` and `landing-screen.test.tsx`, two assertions required the raw message ("Simulated move failure.", "Simulated start failure.") to be shown. The approved change removes raw messages, so each now asserts the user-facing title and message *and* that the raw text is absent.
- `game-ui-components.test.tsx` now calls `cleanup()` after each test. Without Vitest globals, DOM leaked between tests.

## 4. Responsive design notes (D-01 / D-02)
- **Measurements:** the play area needs about 15.5rem to show two "Scissors" labels beside the centre indicator. The move buttons need about 15rem, and the scoreboard about 14.5rem.
- **Before the fix:** scrollWidth was 327 at 320 px, and 651 at 390 px with 200 % text.
- **After the fix:** 320 and 390 respectively.
- **100 % text:** geometry at 768–1280 px is identical to before (columns 242/96/242 and 266/96/266 px, hands 128 px). At 360 and 390 px the play area stays side by side.
- **Hardening at 320 px with 200 % text** (PO-approved):
  - **Before:** the stacked play-area column was 121 px wide, so "Scissors" (167 px) spilled into its padding. On a "Computer won the match" result, the page scrolled to 384 px.
  - **After:** the column is 204 px wide and the page is 320 px.
- **Newly found and fixed:** at 390 px with 200 % text, the result box for "Computer won the match" was wider than the card. The 48 px word "Computer" needs 227 px, and the box had 160 px. The page didn't scroll, so the earlier draw-only tests missed it. The heading is now capped at 1.25rem (40 px) in that narrow container.
- **Unchanged:** geometry at 100 % text (320–1280 px) and play-area geometry at 390 px with 150 % and 200 % text.

## 5. Test-only techniques (not production behaviour)
- **Scripted random:** `tests/e2e/integration-helpers.ts` wraps `Math.random` through an init script. It returns queued values only while a test has queued them, and otherwise uses the real generator. Production AI code is unchanged.
- **Fault injection:** `INVALID_RANDOM_FAULT = 1.5` is a **test-only fault injection**. The value is outside the RandomSource contract [0, 1), so the real AI rejects it and the real Controller reports a move failure. `Math.random` never returns 1.5, so this simulates a fault and is **not** a naturally occurring production AI failure. The unit test uses the same technique through `vi.spyOn(Math, "random")`.

## 6. Manual accessibility verification (AC-12-10)

| Check | Result |
|---|---|
| NVDA (Windows) | **NOT VERIFIED.** NVDA is not installed in the implementation environment, and installing software was not authorized. |
| VoiceOver (macOS / iOS) | **NOT VERIFIED.** It requires Apple hardware, which the implementation environment (Windows) does not have. |
| Round result and match result announced exactly once | **NOT VERIFIED** with a screen reader. See the automated evidence below. |
| Keyboard navigation and focus | Verified automatically (AC-12-08). |
| Reduced Motion | Verified automatically (AC-12-09). |

**Implemented live-region change (round results).** `RoundFeedback` renders one polite region (`role="status"`, `aria-atomic="true"`). It is mounted, holding the hint, before any result exists, and only its content changes when a round settles at 3.7 s.

**Automated tests (supporting evidence only).**
- **Unit, jsdom** (`game-ui-components.test.tsx`, real Controller, scripted Easy moves, MutationObserver):
  - The region exists before result content is inserted, and it is the only live region.
  - During ready, countdown, reveal and battle effect, nothing changes inside it.
  - At 3.7 s the same element is updated for round 1 and for round 2.
  - There is no further change for 5 s afterwards, or after focus moves.
  - Against the previous component, both tests fail.
- **E2E, Chromium** (`computer-mode-integration.spec.ts`, both projects): the same checks in a real browser, using the fake clock. Each round produces one content-change batch at one timestamp and no region insertions or removals.

**Original automated live-region evidence (before the hardening change; Chromium; not a screen-reader result).**
- **Method:** a MutationObserver recorded every live-region insertion, removal and content change during a scripted Best of 3 (draw, win, win).
- **Timing:** round results reach a live region only at the 3.7 s result, never during the countdown. The presentation does not reveal the outcome early.
- **Round 1:** the polite `<p role="status">` hint is *removed* and a new `<section role="status" aria-live="polite" aria-atomic="true">` holding the result is *inserted*. Some screen readers do not announce content of a newly inserted live region, so the round 1 result may be missed (audit risk R-03).
- **Round 2 onward:** the same section is updated in place in one render. A single announcement is expected.
- **Final round:** the polite region is removed, and a new `<section role="status" aria-live="assertive">` (MatchResult) is inserted with the final result. Some screen readers may not announce it, and `role="status"` combined with `aria-live="assertive"` is an unusual mix (audit risk R-03).
- **Assessment at that time:** the structure carried a real risk that announcements would be missed. The PO later approved changes to `round-feedback.tsx` and `match-result.tsx`. The round part is done (above); the final-result part is §6.1.

### 6.1 Final match result (implemented after PO approval)
**Implemented design.**
- `GameScreen` renders `RoundFeedback` at a fixed child position, keyed by match id, so the region stays mounted from the gameplay view into the result view. Play again starts a new region for the new match.
- In the result view the region holds the final result as visually hidden text, for example "You won the match. Final score: You 2, Draws 0, Computer 0." The visible `MatchResult` is unchanged.
- The region's `aria-live` follows the Controller's actual match status. On a final round the match has finished as soon as the move is played, so the region turns assertive at the move, 3.7 s before the result text is written at 3.7 s. Only the attribute changes then, not the text.
- For End match and Abandon there is no presentation, so the priority and the text change in the same update. Browsers determine a region's priority after an update, but this case is less certain and is covered only by the pending manual check.
- Round results stay polite.

**Automated evidence (DOM only).**
- Unit tests (`game-ui-components.test.tsx`) cover:
  - the final round: only the priority changes at the move; nothing changes during the countdown; one content update at 3.7 s in the same, already assertive region; no change in the next 5 s or after focus moves;
  - End match and Abandon: the same region becomes assertive with the final text, with no later change;
  - Play again: a new polite region.
- The same scenarios run as E2E tests in Chromium, where the priority changes at least 3.7 s before the final text.
- Two deliberate sabotages fail these tests: restoring the old `MatchResult`, and never switching to assertive.
- RPS-011 AC-16 and all earlier tests pass unchanged.

**Background (why the fix needed three files):**
- **Current behaviour:** at the final round's 3.7 s result, `game-screen.tsx` replaces the gameplay view, including the polite round region, with `MatchResult`. That inserts a new assertive region already holding the result, so some screen readers may not announce it.
- **Why it can't be fixed in `match-result.tsx` alone:**
  - A region for the final result would have to exist before 3.7 s. During gameplay, `MatchResult` isn't mounted.
  - The RPS-011 accessibility test (`round-presentation.test.tsx` AC-16) requires exactly one live region during gameplay.
  - Three existing tests require a `role="status"` element holding the match result at exactly 3.7 s, so delaying the content isn't an option either.
- **Fix as proposed and then approved:** keep the round live region mounted through the gameplay → result switch, and write the final-result text into it. `MatchResult` then stays visually identical but is no longer a separate live region. The PO also needs to decide whether that one update is polite or assertive.

## 7. Outstanding issues and risks
1. **AC-12-10 is NOT VERIFIED.** It needs an NVDA pass on Windows and a VoiceOver pass on macOS/iOS. These passes should confirm the polite round announcements and the assertive final announcement, including End match and Abandon, where the priority and the text change together (§6.1).
2. **Cross-browser:** automation remains Chromium-only. WebKit and Firefox expansion was not authorized (brief §3.4).
3. **Focus after the final round** falls to `<body>`; the next Tab reaches Play again. This is the existing behaviour (RPS-011 §8) and is unchanged.
4. **Background tabs:** browsers throttle timers in hidden tabs, so a result can appear late after switching tabs. This has no correctness impact.
5. **Pending README rows:** the two RPS-010 status rows in `docs/README.md` remain a separate uncommitted change and are not part of RPS-012.

## 8. Change log

| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-12-08 | Implementation status recorded after RPS-012 implementation and full regression. |
| 1.1 | 2026-12-08 | Final hardening: stable round live region; 320 px + 200 % text and result-box reflow; final-result scope decision recorded; regression 193 unit / 184 E2E. |
| 1.2 | 2026-12-08 | Persistent live region for the final match result (polite rounds, assertive final); regression 197 unit / 190 E2E. |
