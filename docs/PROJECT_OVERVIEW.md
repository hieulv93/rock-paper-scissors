# RPS ARENA — Project Overview

**Product direction:** Hybrid — Computer + Online Multiplayer  
**Current milestone:** Online MVP Phase 1 (shared match clock) released to Production, 2026-12-16  
**Latest merge:** Online MVP Phase 1, commit `04ca9bac3b76d23956773af52adaf577c944435f`  
**Current implementation stack:** Next.js, React, TypeScript, Supabase and Vercel

## Product and modes

- **Computer Mode:** Guest-accessible play against the Computer. Its existing rules, engine, AI and lifecycle remain independent from Online services.
- **Online Private Room MVP (first delivered milestone):** Exactly two authenticated human players, one round per match, hidden moves until both submit, server-authoritative resolution, and persisted state recovery after refresh/re-entry.
- **Current authentication:** Google sign-in. Facebook Login is part of the intended future provider set, not yet implemented.
- **Identity:** Online accounts required; explicit account linking only; no automatic account merge.
- **Online MVP entry modes (PO approved 2026-12-16):** Play with Friend and Quick Match; see below. Quick Match is not implemented yet.
- **Future product features:** Global Leaderboard by approved Win Rate semantics and user-initiated Facebook sharing (Match Result / public Gamer Profile).
- **Monetization:** Deferred; no monetization feature or revenue model is currently approved.

## Approved Online MVP scope

PO approved 2026-12-16; full rules in the [Product Decision Register](PRODUCT_DECISION_REGISTER.md) (PO-ON-01 to PO-ON-13).

| | Play with Friend (Private Room) | Quick Match |
|---|---|---|
| Purpose | Play with a specific person | Play with any available player |
| How to start | Create a room, then share its Room Code or invitation link | Ask for a match; no Room Code and no room creation |
| Opponent | The friend who joins | Paired automatically by the server from a separate queue |
| Formats | Best of 3, Best of 5 (the existing Single Round option is unchanged) | Best of 3 only |
| Waiting limit | 3 minutes from room creation; then a new room with a new Room Code | 3 minutes per search; Search Again creates a new request |
| Disconnect before the match | 15-second wait; then the player is removed and the room stays open for its remaining time. A removed Host is replaced by the remaining player | 15-second wait; then the connected player continues searching |
| After a match | Result and rematch available for 3 minutes, then the room closes | No rematch; start a new search |
| Status | Create/join by Room Code and rematch, and the time limits above, implemented; invitation link not implemented | Not implemented |

Both modes use one shared Online Match system: the same game rules, 10-second Move Timeout per round, server-side results, W/D/L and leaderboard rules. Disconnecting during a match adds no time. If both players time out twice in the same round, the match is cancelled and counts for nobody. Computer Mode is not affected.

## Current delivery status

WS-03A through WS-03D are implemented. The Supabase migrations for match foundation, hidden move submission and server-side resolution were executed on `rps-arena-dev`. The 2-player flow was exercised on two devices, refresh recovery was verified, and tested unauthenticated/non-member access was rejected.

PR #9 was merged to `main` at `9824375848438c0446264a46cafe51dc4d24d095`. Online MVP Phase 1 was merged and deployed to Production at `04ca9ba` and verified on 2026-12-16. Phase 2, the Private Room lifecycle, was merged and deployed at `7feae06` on the same day and is switched on.

## WS-04 Online Best of 3 / Best of 5 — Main Rounds + Tie-break

Status as of 2026-12-11: WS-04 merged to `main` (`4f213b0`); migration `20261211000000_ws04_best_of_matches.sql` applied and verified on `rps-arena-dev` (PO report). The Tie-break update is on branch `feat/online-tiebreak` (not merged); its migration `20261211010000_ws04_tiebreak.sql` is created but **not applied** anywhere. Production migration status is not confirmed.

- **Rules (PD-01, Tie-break approved 2026-12-11):** Single Round — one round decides; a Draw round is a Match Draw (unchanged). Best of 3 — at most 3 Main Rounds, first to 2 round wins. Best of 5 — at most 5 Main Rounds, first to 3 round wins. A Draw consumes a Main Round but awards no win; reaching the target ends the match immediately. If the Main Rounds end without the target, Tie-break: no round limit, a Tie-break Draw is followed by another Tie-break round, and the first Tie-break round win wins the match. No Match Draw for Best of 3 / Best of 5.
- **Format choice:** the room creator chooses Single Round, Best of 3 or Best of 5 when creating the Private Room; the match inherits it and it cannot change.
- **Local evidence:** unit tests, ESLint, TypeScript and production build pass; end-to-end regression for Landing, Computer Mode and Online entry passes.
- **Pending for the Tie-break update:** review and merge `feat/online-tiebreak`, execute `20261211010000_ws04_tiebreak.sql` on `rps-arena-dev`, run the updated `supabase/tests/ws04_verification.sql` (15 checks), and complete real two-player testing (Main Round wins, Draws into Tie-break, consecutive Tie-break Draws, refresh/re-entry during Tie-break, concurrent and duplicate submissions). Production requires its own confirmed migration.

## Online MVP exclusions

Move Timeout (Online MVP Phase 1) and room expiration (Phase 2) are implemented. Quick Match and the invitation link are in the approved Online MVP scope but not implemented. Facebook sharing, spectators, chat, virtual currency, purchases and subscriptions are outside the MVP. For what is implemented, see [Architecture and Delivery Status](ARCHITECTURE_STATUS.md) and the source.

## Compatibility rule

Computer Mode must remain usable without authentication, network, database or realtime services. Do not refactor its frozen engine or lifecycle solely to force Online reuse.

## Roadmap and status

See [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) for the reconciled milestone status, deferred product direction, phases and immediate next actions.

Detailed approved decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md). Active implementation contracts remain in `docs/implementation/active/`.
