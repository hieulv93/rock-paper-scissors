# RPS ARENA — Architecture and Delivery Status

**Reconciled:** 2026-12-14  
**Repository:** `hieulv93/rock-paper-scissors`  
**Latest main merge:** PR #9, `9824375848438c0446264a46cafe51dc4d24d095`

## Current implementation facts

- Next.js App Router, React and TypeScript.
- Computer Mode remains Guest-accessible and independent of Online services.
- Online authentication foundation: Google sign-in.
- Private Room: create/join for exactly two authenticated players.
- WS-03A: match and participant foundation, lifecycle and state retrieval.
- WS-03B: hidden, immutable move submission.
- WS-03C: atomic server-side match resolution.
- WS-03D: Online gameplay UI, polling and persisted-state recovery.
- Verified Online match on `main` is **Single Round**. Rematch, timeout/forfeit, presence, Quick Match, leaderboard and sharing are not part of this implementation.
- **WS-04 Best of 3 / Best of 5 — merged to `main` (`4f213b0`); Tie-break update on `feat/online-tiebreak` (not merged)** (status 2026-12-11):
  - Rules (PD-01, Tie-break approved 2026-12-11): Best of 3 at most 3 Main Rounds / first to 2; Best of 5 at most 5 Main Rounds / first to 3; a Draw consumes a Main Round without a win; reaching the target ends the match at once. Otherwise Tie-break: no round limit, a Tie-break Draw continues, the first Tie-break round win decides. No Match Draw for Best of 3 / Best of 5. Single Round behaviour unchanged.
  - Tie-break database (forward-only migration `20261211010000_ws04_tiebreak.sql`, created, **not applied**): `rps_matches.phase` (`main` / `tiebreak`) and `tiebreak_draws`; `rps_match_rounds.round_type` (`main` / `tiebreak`) with a numbering consistency check. Round numbers stay one sequence per match (Best of 3 Tie-break rounds are 4, 5, …), so the stale-round guard and idempotent retries are unchanged; `current_round` and both `round_number` columns become `bigint` (no round limit) and `rps_submit_move` takes a `bigint` round (same logic, authenticated only). Main Round score columns keep their meaning; the Tie-break winner is the match winner. Existing rounds become Main Rounds; Best of 3 / Best of 5 matches that already ended as a Match Draw stay as historical records. Room functions and other privileges are unchanged.
  - The room creator chooses the format at room creation; the match inherits it; format is immutable.
  - Database (migration `20261211000000_ws04_best_of_matches.sql`): `rps_match_rounds` (one row per resolved round), round-numbered immutable moves (one per participant per round), match format/current round/score columns. Each round resolves exactly once in the same transaction and match-row lock as the second move. `rps_submit_move` takes an optional round number so retries cannot land in a later round. Opponent moves for the unresolved round are never returned. RPC-only access and RLS unchanged.
  - Local evidence: unit tests 331/331, ESLint, TypeScript and production build pass; end-to-end regression (Landing, Computer Mode, Online entry) passes.
  - `20261211000000_ws04_best_of_matches.sql` applied and verified on `rps-arena-dev` (PO report, 2026-12-11). **Not done for the Tie-break update:** `20261211010000_ws04_tiebreak.sql` has not been executed on any Supabase project; the updated `supabase/tests/ws04_verification.sql` (15 checks) has only been run against a local in-memory PostgreSQL stand-in; real two-player Tie-break testing has not been performed. Production migration status is not confirmed.
  - After WS-04, `supabase/tests/ws03c_verification.sql` no longer matches the replaced `rps_submit_move` signature; use `ws04_verification.sql`.
- **WS-05 Online Rematch — on `feat/online-rematch`, PR #11 (not merged)** (status 2026-12-11): per `docs/implementation/active/WS-05-Online-Rematch-Specification.md`. Forward-only migration `20261212000000_ws05_rematch.sql`, applied on `rps-arena-dev` (PO report, 2026-12-11): `rps_match_rematches` (one pending and one accepted request per source match, enforced by unique indexes; decided requests immutable) and the authenticated-only RPCs `rps_get_rematch_state`, `rps_request_rematch`, `rps_accept_rematch`, `rps_decline_rematch`, `rps_cancel_rematch`. Accepting creates the new match (same room, seats and format; clean state) in the same transaction and source-match lock; the source match is never changed. `rps_start_match` now returns the room's latest match of any status, so a new match after completion needs the other player's acceptance. PO-reported results on `rps-arena-dev` (2026-12-11): `ws05_verification.sql` 7/7 and `ws04_verification.sql` 15/15 passed; real two-device testing passed for Best of 3, Tie-break, rematch request / accept / decline / cancel, refresh recovery, and both players opening the same new match. Not merged or deployed.
- **WS-08 Leaderboard Technical Design V1.0 — PO APPROVED 2026-12-14:** official design baseline recorded at `docs/implementation/active/WS-08-Leaderboard-Technical-Design-V1.0.md`. Ranking is Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only; 10 eligible completed Online matches qualify, including all-Draw records. Competition ranking and all-time period. The design includes server-side aggregation, safe RPC output, authenticated current-avatar access prerequisite, batch signed URLs and local/remote verification gates. **No WS-08 implementation is authorized by design approval.** Shared avatar Storage migration/policy changes and remote SQL verification retain separate explicit approval gates.
- **WS-06 Room Lifecycle and Player Departure — on `feat/online-room-lifecycle` (not merged)** (status 2026-12-11): PO-approved voluntary departure. "Leave room" (explicit action with confirmation; Host and Guest alike) closes the room for good; an active match ends at once by forfeit: the remaining player wins (`winner_seat`), the leaver loses, the score so far is kept, `end_reason = 'forfeit'` and `forfeited_seat` record it, and the unresolved round's moves stay hidden. The remaining player sees "<Host (P1) | Guest (P2)> left the room. You win by forfeit!". Leaving after a result keeps that result and cancels a pending rematch; a closed room cannot be joined, started or rematched. Processed once under the room → match lock order; triggers keep closed rooms and completed results final. Forward-only migration `20261213000000_ws06_room_lifecycle.sql` (created, **not applied** to any Supabase project) and `supabase/tests/ws06_verification.sql` (run only against a local in-memory PostgreSQL stand-in). Unexpected disconnection, refresh and navigation are not departures: no timeout or automatic forfeit (PD-03 room expiry and PD-04 disconnect outcome remain open). No statistics or leaderboard component exists yet; forfeits are ordinary completed matches with a winner.
- Supabase WS-03A/03B/03C migrations were executed on `rps-arena-dev`; WS-03C verification passed 13/13.
- Real two-device match completed; refresh/re-entry recovery worked; tested unauthenticated and non-participant access attempts were rejected.
- Major milestone test evidence: Online 108/108 and Computer regression 91/91; typecheck, lint and production build had passed at the major implementation checkpoint. Minor subsequent visual changes were not retested.

## Git and release status

- PR #9 merged into `main`.
- Merge commit: `9824375848438c0446264a46cafe51dc4d24d095`.
- Local `git pull origin main` completion is not confirmed.
- Vercel deployment status for the merge commit must be checked; merge is not proof of deployment.
- Production deployment has not been authorized or confirmed.

## Product and architecture boundaries

- Product direction remains Hybrid: Computer + Online Multiplayer.
- Computer Mode must work without authentication, network, database or realtime services. Do not refactor its engine to force Online reuse.
- Online MVP requires authentication and uses a private-room-first flow.
- Google is implemented; Facebook is an intended additional provider, not yet implemented.
- Account linking is explicit only; no automatic merge.
- Server/database is authoritative for participant authorization, hidden moves and match results.
- Global Leaderboard design V1.0 is PO-approved; implementation is not authorized or complete. Ranking uses Wins → Draws → Losses; Win Rate is display-only.
- Facebook Sharing is user-initiated and separate from Login; public fields/privacy boundary must be settled before implementation.
- Quick Match is deferred. Monetization is later-stage and no monetization scope is approved.

## Forward compatibility: analytics and cross-platform data

Constraints for current and upcoming Online designs, so that possible future cross-platform reporting and native mobile clients are not blocked. They are design constraints only, not roadmap items: reporting, an admin dashboard and mobile clients are not scheduled and need a separate PO decision. **No analytics pipeline, event store or admin dashboard is authorized.** No event tracking exists in the current implementation.

1. **Event tracking:** designs must allow important events to be recorded later, such as account creation (first sign-in), sign-in, match started and match completed.
2. **Platform identification:** each such event can identify its source platform (Web today; iOS and Android if native clients are approved).
3. **Traffic attribution:** acquisition source (for example Direct, Search, Facebook, Referral) is preserved where available.
4. **Consistent identity:** after authentication, the stable RPS User ID (PD-12) is the key for cross-platform aggregation, never an email address or provider subject.
5. **Operational metrics:** active users, visits, open Private Rooms and in-progress matches are distinct measures.
6. **Analytics separation:** operational game data (identity, rooms, matches, rounds) stays conceptually separate from analytics and reporting data. Reporting must not read hidden moves or other protected state, and analytics must not become a source of truth for gameplay. Gameplay-derived statistics such as the WS-08 Leaderboard are computed from the authoritative match records, not from analytics data.

## Next technical priorities

1. Confirm local main sync and inspect the current Vercel deployment state.
2. Run a focused smoke test in the intended environment before any release decision.
3. Keep the current Private Room MVP stable.
   - WS-04 Best of 3 / Best of 5: execute its migration and verification on `rps-arena-dev`, then complete real two-player testing before merge.
   - WS-05 Rematch: migration, verification and real two-player testing reported passed on `rps-arena-dev`; merge of PR #11 and deployment await PO authorization.
   - WS-06 Room lifecycle: after approval and a backup, execute its migration and verification on `rps-arena-dev`, then complete real two-player departure testing before merge.
4. For the next product phase, evaluate Facebook provider integration and identity-linking UX as a bounded feature.
5. Define room cleanup and reconnect/disconnect policies before implementing lifecycle extensions.
6. WS-08 design baseline is approved; begin implementation only after separate authorization, and preserve the shared avatar Storage and remote SQL approval gates. Facebook sharing remains a later phase.

## Controlled documents

- [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) is the concise status/roadmap snapshot.
- [Project Overview](PROJECT_OVERVIEW.md) describes current product scope.
- [Product Decision Register](PRODUCT_DECISION_REGISTER.md) records approved and open decisions.
- [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md) remains the historical P2 decision/document register; do not treat its old pre-implementation status as current implementation evidence.
- Active implementation specifications are under `docs/implementation/active/`.

## Working rules

- Prefer product progress over additional documentation/review loops.
- Keep tests/build for major feature completion rather than every small visual change.
- Migrations, production configuration changes, Git merge and deployment are separate authorization gates.
- Distinguish implemented, tested, merged and deployed states.
