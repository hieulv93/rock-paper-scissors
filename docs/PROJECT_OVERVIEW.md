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

## Current Online MVP exclusions

Single Round only. No Best of 3/5, rematch, timeout/forfeit, presence, Quick Match, leaderboard, Facebook sharing, spectators, chat, virtual currency, purchases or subscriptions in the current MVP.

## Compatibility rule

Computer Mode must remain usable without authentication, network, database or realtime services. Do not refactor its frozen engine or lifecycle solely to force Online reuse.

## Roadmap and status

See [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) for the reconciled milestone status, deferred product direction, phases and immediate next actions.

Detailed approved decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md). Active implementation contracts remain in `docs/implementation/active/`.
