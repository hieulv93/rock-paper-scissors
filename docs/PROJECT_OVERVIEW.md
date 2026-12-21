# RPS ARENA — Project Overview

**Product direction:** Hybrid — Computer + Online Multiplayer  
**Current milestone:** Online MVP Phases 1 to 3 (match clock, Private Room lifecycle, Quick Match) in Production; public launch not ready  
**Latest major release:** web security baseline, commit `f77a225`, 2026-12-17  
**Current implementation stack:** Next.js, React, TypeScript, Supabase and Vercel

## Product and modes

- **Computer Mode:** Guest-accessible play against the Computer. Its existing rules, engine, AI and lifecycle remain independent from Online services.
- **Online Private Room MVP (first delivered milestone):** Exactly two authenticated human players, one round per match, hidden moves until both submit, server-authoritative resolution, and persisted state recovery after refresh/re-entry.
- **Current authentication:** Google sign-in. Facebook Login is part of the intended future provider set, not yet implemented.
- **Identity:** Online accounts required; explicit account linking only; no automatic account merge.
- **Online MVP entry modes (PO approved 2026-12-16):** Play with Friend and Quick Match; see below. Both are implemented.
- **Global Leaderboard:** implemented; ranking rules are PD-05 to PD-08 and the WS-08 decisions. Ranked Mode (PO 2026-12-21): only Quick Match results count; Private Room is Casual and never counts.
- **Future product features:** user-initiated Facebook sharing (Match Result / public Gamer Profile).
- **Monetization:** Deferred; no monetization feature or revenue model is currently approved.

## Approved Online MVP scope

PO approved 2026-12-16; full rules in the [Product Decision Register](PRODUCT_DECISION_REGISTER.md) (PO-ON-01 to PO-ON-13 and PO-ON-25 to PO-ON-28).

| | Play with Friend (Private Room) | Quick Match |
|---|---|---|
| Purpose | Play with a specific person | Play with any available player |
| How to start | Create a room, then share its Room Code or invitation link | Ask for a match; no Room Code and no room creation |
| Opponent | The friend who joins | Paired automatically by the server from a separate queue |
| Formats | Best of 3, Best of 5 (the existing Single Round option is unchanged) | Best of 3 only |
| Waiting limit | 30 seconds from room creation; then a new room with a new Room Code | 3 minutes per search; Search Again creates a new request |
| Disconnect before the match | 15-second wait; then the player is removed and the other player gets a new 30 seconds of waiting time. A removed Host is replaced by the remaining player | 15-second wait; then the connected player continues searching |
| After a match | Result and rematch available for 30 seconds, then the room closes | No rematch; start a new search |
| Status | Create/join by Room Code and rematch, and the time limits above, implemented; invitation link not implemented | Implemented |

Both modes use one shared Online Match system: the same game rules, 10-second Move Timeout per round, server-side results and W/D/L. Only Quick Match counts toward the Leaderboard (Ranked Mode, 2026-12-21); Private Room is Casual. Disconnecting during a match adds no time. If both players time out twice in the same round, the match is cancelled and counts for nobody. Computer Mode is not affected.

## Current delivery status

WS-03A through WS-03D are implemented. The Supabase migrations for match foundation, hidden move submission and server-side resolution were executed on `rps-arena-dev`. The 2-player flow was exercised on two devices, refresh recovery was verified, and tested unauthenticated/non-member access was rejected.

PR #9 was merged to `main` at `9824375848438c0446264a46cafe51dc4d24d095`. Online MVP Phase 1 was merged and deployed to Production at `04ca9ba` and verified on 2026-12-16. Phase 2, the Private Room lifecycle, was merged and deployed at `7feae06` on the same day and is switched on. Phase 3, Quick Match, and the web security baseline followed on 2026-12-17. What has been tested, and where, is in the [Test Record](TEST_RECORD.md).

## WS-04 Online Best of 3 / Best of 5 — Main Rounds + Tie-break

Status as of 2026-12-11: WS-04 merged to `main` (`4f213b0`); migration `20261211000000_ws04_best_of_matches.sql` applied and verified on `rps-arena-dev` (PO report). The Tie-break update was merged with PR #10 on the same day; its migration `20261211010000_ws04_tiebreak.sql` is applied on `rps-arena-dev`, the project that Production also uses.

- **Rules (PD-01, Tie-break approved 2026-12-11):** Single Round — one round decides; a Draw round is a Match Draw (unchanged). Best of 3 — at most 3 Main Rounds, first to 2 round wins. Best of 5 — at most 5 Main Rounds, first to 3 round wins. A Draw consumes a Main Round but awards no win; reaching the target ends the match immediately. If the Main Rounds end without the target, Tie-break: no round limit, a Tie-break Draw is followed by another Tie-break round, and the first Tie-break round win wins the match. No Match Draw for Best of 3 / Best of 5.
- **Format choice:** the room creator chooses Single Round, Best of 3 or Best of 5 when creating the Private Room; the match inherits it and it cannot change.
- **Local evidence:** unit tests, ESLint, TypeScript and production build pass; end-to-end regression for Landing, Computer Mode and Online entry passes.
- **Tie-break update, done 2026-12-11:** migration applied, 15/15 database checks and real two-player testing passed ([Test Record](TEST_RECORD.md), DB-06 and DV-03).

## Online MVP exclusions

Move Timeout (Online MVP Phase 1), room expiration (Phase 2) and Quick Match (Phase 3) are implemented. The invitation link is in the approved Online MVP scope but not implemented. Facebook sharing, spectators, chat, virtual currency, purchases and subscriptions are outside the MVP. For what is implemented, see [Architecture and Delivery Status](ARCHITECTURE_STATUS.md) and the source.

## Compatibility rule

Computer Mode must remain usable without authentication, network, database or realtime services. Do not refactor its frozen engine or lifecycle solely to force Online reuse.

## Roadmap and status

See [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) for the reconciled milestone status, deferred product direction, phases and immediate next actions.

Detailed approved decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md). Active implementation contracts remain in `docs/implementation/active/`.
