# RPS ARENA — Codebase Guide

**Repository:** `hieulv93/rock-paper-scissors`  
**Branch inspected:** `feat/rps-010-landing-v3` (commit `a379d06` plus the uncommitted RPS-012 working tree)
**Inspection date:** 2026-12-08 (RPS-012). Verify again before each implementation task.

## Stack and commands
Current package metadata: Next.js 16.5.0, React/React DOM 19.3.1, TypeScript, Tailwind CSS 4.3.3, Vitest 4.1.12, Playwright 1.65.2 and Testing Library.

| Command | Purpose |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Production server |
| `npm run lint` | ESLint |
| `npm run test` | Vitest |
| `npx playwright test` | Playwright E2E (no package script; the config starts `npm run dev` on port 3000 or reuses a running server) |

## Source tree
```text
src/
├── app/
│   ├── globals.css              # Tailwind v4 theme; Landing (RPS-010), gameplay animation (RPS-011) and
│   │                            # responsive gameplay container rules (RPS-012)
│   ├── layout.tsx, page.tsx     # App Router; page renders GameScreen
│   └── fonts/                   # Bangers display font (OFL)
└── features/game/
    ├── ai/                      # Computer move selection: easy / normal / hard strategies, random source validation
    ├── components/
    │   ├── game-screen.tsx      # Top-level flow: Landing → Game Options → gameplay → result
    │   ├── landing/             # RPS-010 Landing V3 (hero, PLAY NOW, Game Options, Help dialog, artwork)
    │   ├── battle/              # RPS-011 battle hands (approved SVG gestures) and move-pair battle effect
    │   ├── play-area.tsx        # You | stage indicator | Computer (stacks when narrow, RPS-012)
    │   ├── scoreboard.tsx, move-selection.tsx, round-feedback.tsx, match-result.tsx,
    │   │   game-header.tsx, game-actions.tsx, match-setup.tsx
    │   └── error-messages.ts    # RPS-012 user-facing error copy per failed action
    ├── controllers/
    │   ├── use-game-controller.ts  # Game flow orchestration (AI + Engine) and React adapter
    │   └── monotonic-clock.ts      # RPS-012 D-03 non-decreasing runtime clock
    ├── engine/                  # Pure rules, validation, scoring, lifecycle (S1.1)
    ├── hooks/
    │   └── use-round-presentation.ts  # RPS-011 presentation timeline (reveal 3.0 s, result 3.7 s)
    └── types/domain.ts          # Current Computer domain types

public/images/                   # Approved artwork (rps-010 Landing, rps-011 gestures; byte-identical copies)

tests/
├── e2e/                         # Playwright browser tests (see below)
├── unit/                        # Engine, AI, controller, UI, Landing and presentation tests
└── setup.ts                     # jest-dom matchers for Vitest
```

## Responsibilities and key contracts
- `src/app/page.tsx` renders `GameScreen`.
- `src/features/game/types/domain.ts` defines current `Move`, `RoundResult`, `GameMode`, `Difficulty`, `OpponentType`, `MatchStatus`, `MatchWinner`, `MatchConfig`, `Round`, `Match` and inputs.
- `src/features/game/engine/index.ts` is the Engine public barrel. The Engine validates that timestamps never decrease.
- `src/features/game/ai/index.ts` is the AI public barrel. Easy is random; Normal counters the player's most frequent move; Hard predicts from move transitions and frequency. RPS-012 accepted this behaviour as the baseline.
- `src/features/game/controllers/use-game-controller.ts`:
  - `createGameController(dependencies)` orchestrates UI → AI → Engine with injected `createId`, `now` and `random`. Injected dependencies are used exactly as given.
  - `createBrowserDependencies()` is the browser runtime. Its `now` is `createMonotonicClock(Date.now)`, so a backward system-clock step cannot block a match (RPS-012 D-03). `random` is `Math.random`, captured when the controller is created.
  - `useGameController()` is the React adapter.
- `src/features/game/hooks/use-round-presentation.ts` holds the presentation of a resolved round:
  - Score, round and status stay at their previous values until the 3.7 s result.
  - Input stays locked during the presentation.
  - `cancel()` is called before End, Abandon, Play again and Back to Home.
- `src/features/game/components/game-screen.tsx` records the last gameplay action (move or Retry, Abandon, End, Play again). It uses it to title an error and to offer **Retry move** only after a move failure. Raw Controller messages are not shown; the alert carries `data-error-code`.
- Responsive gameplay (RPS-012 D-01/D-02 and hardening) uses CSS size containers measured in rem, so enlarged text counts:
  - `.game-shell` reduces horizontal padding below 9rem (320 px at 200 % text).
  - `.gameplay-body` stacks the scoreboard and the move buttons when narrow, and reflows the final-result box.
  - `.battle-area` stacks You / centre / Computer when narrow, and uses the large hand sizes from 24rem.
- `RoundFeedback` is the single live region of a match (`role="status"`, `aria-atomic`):
  - `GameScreen` keeps it mounted from the gameplay view into the result view, keyed by match id.
  - It is polite for round results, written when a round settles at 3.7 s.
  - It turns assertive once the match has finished, and then announces the final result as visually hidden text.
  - `MatchResult` is the visible result only, not a live region (RPS-012 status §6.1).
- The current `Round` records `playerMove` and `computerMove`; the current winner type is `player | computer | null`. These are Computer implementation contracts, not an approved generalized Online model.

## Test configuration and suites
- **Vitest:** `tests/unit/**/*.test.ts` run in Node, and `tests/unit/**/*.test.tsx` in jsdom (`vitest.config.ts`). There are no Vitest globals, so UI test files call `cleanup()` themselves.
- **Playwright** (`playwright.config.ts`):
  - Chromium only, in two projects: `desktop` (1280×720) and `mobile` (390×844, `isMobile`).
  - Other viewports and 200 % text are set inside the tests.
  - Presentation time is controlled with `page.clock`.

| Suite | Covers |
|---|---|
| `tests/unit/game-engine.test.ts` | S1.1 rules, lifecycle, validation |
| `tests/unit/ai-strategy.test.ts` | Easy / Normal / Hard strategies |
| `tests/unit/game-controller.test.ts` | Controller flow, Retry, duplicate protection, D-03 non-decreasing clock |
| `tests/unit/game-ui-components.test.tsx` | Game screen, error presentation, Retry through the real Controller, round live region |
| `tests/unit/landing-screen.test.tsx` | RPS-010 Landing, PLAY NOW, Game Options, Help, start-failure card |
| `tests/unit/round-presentation.test.tsx` | RPS-011 timeline, nine move pairs, lifecycle cancellation, focus (A-5) |
| `tests/e2e/landing*.spec.ts` | RPS-010 Landing layouts and keyboard paths |
| `tests/e2e/game-ui.spec.ts`, `gameplay-animation.spec.ts` | Gameplay and the RPS-011 animation |
| `tests/e2e/computer-mode-integration.spec.ts` | RPS-012: all 12 mode × difficulty combinations, completion rules, lifecycle, duplicate activation, Retry, backward clock, keyboard-only and Reduced Motion matches, round live region (automated evidence) |
| `tests/e2e/responsive-gameplay.spec.ts` | RPS-012: no overflow at 320–1280 px and at 200 % text at 390 and 320 px; labels inside their content boxes; longest result heading |

**E2E helpers:**
- `presentation-helpers.ts` provides clock control and locators.
- `landing-helpers.ts` provides Landing geometry checks.
- `integration-helpers.ts` provides:
  - the S1.1 rules oracle;
  - checked rounds;
  - a **test-only** scripted `Math.random` seam: queued values only, otherwise the real generator;
  - the documented **test-only fault injection** `INVALID_RANDOM_FAULT = 1.5`, a value outside the RandomSource contract and not a production failure mode.

Do not claim tests pass based on old reports. Run `npm ci`, `npm run lint`, `npm run test`, `npm run build` and the relevant E2E tests in the current worktree.

## Not found in inspected source
Online authentication, Supabase integration, private rooms, Online APIs, Realtime subscriptions, leaderboard persistence and Facebook sharing were not found. These remain product requirements or planned work, not current capabilities.
