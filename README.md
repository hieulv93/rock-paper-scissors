# RPS ARENA

Hybrid Rock Paper Scissors web game: **Computer Mode + Online 1-vs-1 Private Rooms + Global Leaderboard**.

## Current status
- The existing Computer experience has Engine, AI, controller, React UI and tests in the repository.
- Hybrid Online product scope is PO-approved with conditions; architecture is not approved for implementation yet.
- Online backend/authentication/rooms/realtime/leaderboard integration is not present in the inspected source tree.
- Quick Match is deferred to Post-MVP.

## Stack
Next.js 16.5.0 · React 19.3.1 · TypeScript · Tailwind CSS 4 · Vitest · Playwright.

## Local development
```bash
npm ci
npm run dev
```
Open http://localhost:3000.

## Checks
```bash
npm run lint
npm run test
npm run build
```

## Documentation
Start at [docs/README.md](docs/README.md). Follow [AGENTS.md](AGENTS.md) and [docs/AI_WORKING_RULES.md](docs/AI_WORKING_RULES.md).

**Important:** Product requirements, proposed architecture and implemented code are different evidence categories. Do not assume Supabase, Facebook authentication, Online rooms, Realtime or leaderboard backend are configured or implemented.
