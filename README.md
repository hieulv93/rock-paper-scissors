# RPS ARENA

Hybrid Rock Paper Scissors web game: **Computer Mode + Online 1-vs-1 (Private Room and Quick Match) + Global Leaderboard**.

## Current status
- The existing Computer experience has Engine, AI, controller, React UI and tests in the repository.
- Online is in Production: Google sign-in, Private Room with Best of 3 and Best of 5, rematch, the shared match clock (Online MVP Phase 1), the Private Room lifecycle (Phase 2) and Quick Match (Phase 3). The switches `match_clock` and `room_lifecycle` are on (reported by the PO).
- Details and open items: [Project Status and Roadmap](docs/PROJECT_STATUS_AND_ROADMAP.md). Test results: [Test Record](docs/TEST_RECORD.md). The public launch is not ready yet.
- The approved Online MVP has two modes: Private Room (play with a friend) and Quick Match (automatic pairing). Both are implemented.

## Stack
Next.js 16.5.0 · React 19.3.1 · TypeScript · Tailwind CSS 4 · Vitest · Playwright.

## Local development
```bash
npm ci
npm run dev
```
Open http://localhost:3000.

Computer Mode needs no configuration. Online Mode needs `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; the file is not in Git. Local, Preview and Production use the same Supabase project, so local Online tests act on Production data.

## Checks
```bash
npm run lint
npm run test
npm run build
```

## Documentation
Start at [docs/README.md](docs/README.md). Follow [AGENTS.md](AGENTS.md) and [docs/AI_WORKING_RULES.md](docs/AI_WORKING_RULES.md).

**Important:** Product requirements, proposed architecture and implemented code are different evidence categories. Check the source and the status documents before you assume that a feature is implemented or configured. Facebook authentication is not implemented.
