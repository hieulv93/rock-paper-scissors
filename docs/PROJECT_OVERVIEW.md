# RPS ARENA — Project Overview

**Product direction:** Hybrid — Computer + Online Multiplayer  
**Current milestone:** Online Private Room MVP implemented and merged into `main`  
**Latest merge:** PR #9, commit `9824375848438c0446264a46cafe51dc4d24d095`  
**Current implementation stack:** Next.js, React, TypeScript, Supabase and Vercel

## Product and modes

- **Computer Mode:** Guest-accessible play against the Computer. Its existing rules, engine, AI and lifecycle remain independent from Online services.
- **Online Private Room MVP:** Exactly two authenticated human players, one round per match, hidden moves until both submit, server-authoritative resolution, and persisted state recovery after refresh/re-entry.
- **Current authentication:** Google sign-in. Facebook Login is part of the intended future provider set, not yet implemented.
- **Identity:** Online accounts required; explicit account linking only; no automatic account merge.
- **Matchmaking:** Private-room-first. Quick Match/public matchmaking is deferred.
- **Future product features:** Global Leaderboard by approved Win Rate semantics and user-initiated Facebook sharing (Match Result / public Gamer Profile).
- **Monetization:** Deferred; no monetization feature or revenue model is currently approved.

## Current delivery status

WS-03A through WS-03D are implemented. The Supabase migrations for match foundation, hidden move submission and server-side resolution were executed on `rps-arena-dev`. The 2-player flow was exercised on two devices, refresh recovery was verified, and tested unauthenticated/non-member access was rejected.

PR #9 was merged to `main` at `9824375848438c0446264a46cafe51dc4d24d095`. Local pull completion and Vercel deployment status are not confirmed. No production deployment is authorized by this status update.

## WS-04 Online Best of 3 / Best of 5 — implemented, not yet verified

Status as of 2026-12-11: implemented on the feature branch `feat/online-best-of-3-5` (not merged). **Not a verified or released capability yet.**

- **Rules (PD-01, unchanged):** Single Round — one round decides; a Draw round is a Match Draw. Best of 3 — at most 3 rounds, first to 2 round wins. Best of 5 — at most 5 rounds, first to 3 round wins. A Draw round uses up a round but awards no win; if nobody reaches the target by the last round, the match is a Match Draw.
- **Format choice:** the room creator chooses Single Round, Best of 3 or Best of 5 when creating the Private Room; the match inherits it and it cannot change.
- **Local evidence:** unit tests, ESLint, TypeScript and production build pass; end-to-end regression for Landing, Computer Mode and Online entry passes.
- **Pending before WS-04 can be reported complete:** execute migration `20261211000000_ws04_best_of_matches.sql` on `rps-arena-dev`, run `supabase/tests/ws04_verification.sql` (11 checks), and complete real two-player testing (Single Round regression, Best of 3, Best of 5, Draw rounds and Match Draw, refresh/re-entry, consistent results, concurrent and duplicate submissions).

## Current Online MVP exclusions

The verified Online MVP is Single Round only; Best of 3/5 is implemented on an unmerged branch and not yet verified (see above). No rematch, timeout/forfeit, presence, Quick Match, leaderboard, Facebook sharing, spectators, chat, virtual currency, purchases or subscriptions in the current MVP.

## Compatibility rule

Computer Mode must remain usable without authentication, network, database or realtime services. Do not refactor its frozen engine or lifecycle solely to force Online reuse.

## Roadmap and status

See [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) for the reconciled milestone status, deferred product direction, phases and immediate next actions.

Detailed approved decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md). Active implementation contracts remain in `docs/implementation/active/`.
