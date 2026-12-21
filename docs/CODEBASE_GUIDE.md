# RPS ARENA — Codebase Guide

**Repository:** `hieulv93/rock-paper-scissors`  
**Branch inspected:** `main`  
**Inspection date:** 2026-12-07. Verify again before each implementation task.

## Stack and commands
Current package metadata: Next.js 16.5.0, React/React DOM 19.3.1, TypeScript, Tailwind CSS 4.3.3, Vitest 4.1.12, Playwright 1.65.2 and Testing Library.

| Command | Purpose |
|---|---|
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Production server |
| `npm run lint` | ESLint |
| `npm run test` | Vitest |

Playwright config exists in `playwright.config.ts`; package.json has no dedicated Playwright script. Inspect the local CLI/environment before running E2E.

## Source tree
```text
src/
├── app/                         # App Router: layout, page, global styles
└── features/game/
    ├── ai/                      # Computer move selection and strategies
    ├── components/              # React game UI
    ├── controllers/             # Game flow orchestration
    ├── engine/                  # Pure rules, validation, scoring, lifecycle
    └── types/                   # Current Computer domain types

tests/
├── e2e/                         # Playwright browser tests
├── unit/                        # Engine, AI, controller and UI tests
└── setup.ts                     # Test setup
```

## Responsibilities and key contracts
- `src/app/page.tsx` renders `GameScreen`.
- `src/features/game/types/domain.ts` defines current `Move`, `RoundResult`, `GameMode`, `Difficulty`, `OpponentType`, `MatchStatus`, `MatchWinner`, `MatchConfig`, `Round`, `Match` and inputs.
- `src/features/game/engine/index.ts` is the Engine public barrel.
- `src/features/game/ai/index.ts` is the AI public barrel.
- `src/features/game/controllers/use-game-controller.ts` orchestrates UI/AI/Engine flow.
- Current `Round` records `playerMove` and `computerMove`; current winner type is `player | computer | null`. These are Computer implementation contracts, not an approved generalized Online model.

## Test configuration
- Vitest: `tests/unit/**/*.test.ts` in Node and `tests/unit/**/*.test.tsx` in jsdom, configured in `vitest.config.ts`.
- Playwright: `tests/e2e/`, Chromium desktop 1280×720 and mobile 390×844.
- Do not claim tests pass based on old reports. Run `npm ci`, `npm run lint`, `npm run test`, `npm run build` and relevant E2E tests in the current worktree.

## Not found in inspected source
Online authentication, Supabase integration, private rooms, Online APIs, Realtime subscriptions, leaderboard persistence and Facebook sharing were not found. These remain product requirements/planned work, not current capabilities.

*Note 2026-12-21:* the statement above describes the 2026-12-07 inspection only; Online code has since been added under `src/features/online/`, `src/app/online/` and `src/app/api/online/`.

## Leaderboard (checked 2026-12-21)
- Ranking is computed in the database only, by `rps_get_online_leaderboard` (signed-in players, `currentPlayer`, `avatarKey`) and `rps_get_public_leaderboard` (guests). Their latest definitions are in `supabase/migrations/20261227000000_ranked_quick_match_leaderboard.sql`.
- Ranked Mode (F-01, PO 2026-12-21): only completed Quick Matches (`source_type = 'quick_match'`) with two distinct players count. Private Room (Casual) and Direct Challenge matches never count. Threshold 10 matches; order Wins DESC → Draws DESC → Losses ASC; competition ranking.
- `src/features/online/server-api.ts` calls the RPCs; `src/features/online/components/leaderboard.tsx` renders the page (`/online/leaderboard`, API `src/app/api/online/leaderboard/route.ts`).
- Tests: `tests/unit/online-leaderboard-*.test.ts(x)`; database checks: `supabase/tests/ws08_verification.sql`, `supabase/tests/ranking_result_verification.sql`.
