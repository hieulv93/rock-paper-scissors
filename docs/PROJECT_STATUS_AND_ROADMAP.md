# RPS ARENA — Project Status & Product Roadmap

**Last reconciled:** 2026-12-14; Online MVP scope decisions, Phase 1 Production release and Phase 2 readiness added 2026-12-16  
**Repository:** `hieulv93/rock-paper-scissors`  
**Product direction:** Hybrid — Computer Mode + Online Multiplayer  
**Current milestone:** Online MVP Phase 1 (shared match clock) released to Production; Phase 2 implemented on a feature branch, not released

## 1. Current project status

### Confirmed completed

| Area | Status | Evidence / notes |
|---|---|---|
| Product direction | Complete | Hybrid Computer + Online Multiplayer retained. |
| Computer Mode | Complete | Guest play against Computer; existing engine and AI remain independent from Online. |
| Landing / core UI | Complete | Landing V3 and approved visual direction implemented; PO visual acceptance recorded. |
| Authentication foundation | Complete for current MVP | Google sign-in is implemented. Facebook sign-in is a future provider expansion; do not describe it as live. |
| Private Room | Complete for current MVP | Authenticated users can create/join a private room with two seats. |
| Online match foundation | Complete | WS-03A database foundation and match lifecycle implemented. |
| Hidden move submission | Complete | WS-03B; one immutable move per player, opponent move hidden until both submit. |
| Server-side resolution | Complete | WS-03C; database resolves the RPS result and persists the completed match. |
| Online gameplay UI | Complete | WS-03D; players can play a real one-round match, see the result, and recover state after refresh/re-entry. |
| Access control | Verified for tested cases | Non-member and unauthenticated access attempts were rejected. |
| Integration / regression checks | Passed at major milestone | Online tests 108/108, Computer Mode regression 91/91; prior typecheck, lint and production build passed. Later minor visual changes were intentionally not retested. |
| Git integration | Complete | PR #9 merged into `main`; merge commit `9824375848438c0446264a46cafe51dc4d24d095`. |
| Supabase WS-03 migrations | Complete | WS-03A, WS-03B and WS-03C migrations executed on `rps-arena-dev`; WS-03C verification passed 13/13. |
| Real two-player test | Passed | Two separate devices completed a match; both saw consistent results and refresh restored the completed match. |
| WS-08 Leaderboard Technical Design V1.0 | PO approved | Approved 2026-12-14 and recorded as the official WS-08 technical design baseline; ranking is Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only. |\n| WS-08 Leaderboard Implementation Plan V1.0 | PO approved; WP-00 authorized only | Approved 2026-12-14. WP-00 is limited to read-only repository inspection/reporting; no implementation, migration, database, Storage, merge, or deployment changes are authorized. |

### Not yet confirmed / not complete

- **Local repository:** the user was given `git switch main` and `git pull origin main`; completion of the local pull has not been confirmed.
- **Production deployment:** commit `04ca9ba` on `main` is deployed to Vercel Production, status Ready (2026-12-16). A push to `main` deploys automatically.
- **Facebook Login:** not implemented. Google is the current Online sign-in provider.
- **Global Leaderboard:** not implemented. WS-08 Technical Design V1.0 and Implementation Plan V1.0 are PO-approved. Only WP-00 read-only inspection is authorized; all implementation and database/security operations remain gated.
- **Facebook Sharing:** not implemented.
- **Quick Match:** in the approved Online MVP scope (PO 2026-12-16); not implemented.
- **Move Timeout, disconnect handling, Private Room expiration and completed-room retention:** approved by the PO 2026-12-16; not implemented, except Move Timeout (next item).
- **Online MVP Phase 1, shared match clock (Get Ready, Next Round, Move Timeout, cancelled match):** **IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS)**, 2026-12-16. Merged into `main` with merge commit `04ca9ba`; the Vercel Production deployment of that commit is Ready. The migration is applied on Supabase, `match_clock` is on, and the one-minute background sweep job is active. Verified on Supabase and in manual two-device tests, first on Preview (including timeouts) and then on Production (one Best of 3 match). Domain and DNS integration is deferred. Evidence: [Phase 1 Runbook, Section 8](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16).
- **Online MVP Phase 2 – Private Room Lifecycle:** **IMPLEMENTED ON A FEATURE BRANCH – NOT RELEASED**. PO authorized 2026-12-16; branch `feat/online-mvp-phase2-room-lifecycle`. Tested only on a local database; the migration is on the shared Supabase project and the switch `room_lifecycle` is off. See [Phase 2 Implementation](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md) and the checklist in Section 4, roadmap Phase 3.
- **Best of 3, rematch, voluntary forfeit and presence:** not part of the single-round milestone above; delivered in later work packages (see [Architecture Status](ARCHITECTURE_STATUS.md)).

## 2. Current MVP boundary

### Computer Mode
- Guest-accessible play against the Computer.
- Keep the existing Computer game engine, rules, AI and lifecycle independent.
- No account, network or database dependency for Computer Mode.

### Online Private Room MVP — first delivered milestone
- Exactly two authenticated human players.
- Private Room is the entry point.
- One round per match: each player submits one Rock/Paper/Scissors move.
- Moves remain hidden until both players submit.
- Server/database is authoritative for result calculation and completion.
- Refresh/re-entry restores the persisted match state.
- No timeout, automatic forfeit, presence system, rematch, leaderboard or public matchmaking in this milestone.

### Approved Online MVP scope (PO 2026-12-16)
- Two ways to play: Play with Friend (Private Room) and Quick Match.
- Both share one Online Match system; only entry and opponent matching differ. Private Room supports Best of 3 and Best of 5; Quick Match is Best of 3 only, without rematch.
- Time limits: 10-second Move Timeout, 15-second pre-match reconnect, 3-minute Private Room waiting period, 3-minute Quick Match search and 3-minute completed-room retention.
- Rules: [Product Decision Register](PRODUCT_DECISION_REGISTER.md), PO-ON-01 to PO-ON-13.

The original broader Online product direction remains valid, but the implemented first playable slice is deliberately narrower than the earlier Best-of-3 proposal. Do not silently treat deferred features as implemented.

## 3. Product decisions to preserve

- Product direction: Hybrid — Computer + Online Multiplayer.
- Online accounts are required; Computer Mode remains Guest.
- Facebook and Google are the intended Online login providers; Google is currently implemented. Facebook remains a future integration.
- Account linking must be explicit; no automatic account merge.
- Online MVP supports both Private Room and Quick Match (PO 2026-12-16; supersedes the earlier private-room-first deferral of Quick Match).
- Global Leaderboard display metric: Win Rate = Wins / (Wins + Losses) × 100%; Draws are excluded from the denominator and Win Rate is display-only.
- WS-08 PO-approved ranking: Wins DESC → Draws DESC → Losses ASC; at least 10 eligible completed Online matches for an official rank; qualified all-Draw players are ranked. Competition ranking; all-time period.
- Facebook sharing is user-initiated and separate from Facebook Login. Planned share types: Match Result and public Gamer Profile; public fields/privacy boundary must be defined before implementation.
- Monetization is a later-stage concern; no monetization feature or revenue model is part of the current MVP.

## 4. Roadmap

### Phase 1 — Computer Mode

<badge>Completed</badge>

- Landing V3 and approved visual experience.
- Core RPS engine and AI difficulty strategies.
- Quick Play Computer Mode gameplay, result presentation and replay flow.
- Preserve Guest access and independence from Online services.

### Phase 2 — Online Multiplayer: Private Room MVP

<badge>Completed — merged to main</badge>

- Google authentication foundation.
- Private Room create/join for two authenticated players.
- Match and participant persistence.
- Hidden move submission.
- Server-authoritative result resolution.
- Online gameplay UI and refresh/re-entry recovery.
- Security checks for unauthenticated users and non-participants.
- PR #9 merged to `main`.

**Release gate still open:** local sync and production deployment/verification are separate steps. Do not deploy without explicit authorization.

### Phase 3 — Online account expansion and match experience

<badge color="info">Next product phase</badge>

- Add Facebook Login alongside Google, following the approved provider-independent internal RPS identity model.
- Complete explicit account-linking UX and collision handling; never auto-merge accounts.
- Best of 3, Best of 5 and mutual-consent rematch are decided (PD-01, PD-09); this supersedes the earlier item to review whether to introduce them. For delivery status, see [Architecture Status](ARCHITECTURE_STATUS.md).
- Keep Private Room as the stable baseline while completing the Online MVP.

**Online MVP completion (scope approved 2026-12-16; item 1 is complete; item 2 is implemented on a feature branch; item 3 is not authorized for implementation).** Proposed order, by dependency:

| Order | Delivery item | Depends on |
|---|---|---|
| 1 | Shared match lifecycle: 10-second Move Timeout, round retry, timeout loss, cancelled match | Technical design of the round start and server deadlines |
| 2 | Private Room lifecycle: 3-minute waiting expiration, 15-second pre-match reconnect, Host transfer, 3-minute completed-room retention, new room and Room Code on retry | Item 1 for closing the room of a cancelled match |
| 3 | Quick Match: matchmaking queue, 3-minute search, server-side pairing, 15-second pre-match reconnect, then the shared match lifecycle (Best of 3, no rematch) | Item 1 |

The product rules for these items are decided, and the technical design is approved (PO-ON-14). The PO decisions for developing item 2 are made (PO-ON-20 to PO-ON-24); item 3 still needs those that the design leaves open. Item 2 was authorized on 2026-12-16; item 3 needs its own implementation authorization. The Private Room invitation link also needs the AD-16–18 token design.

#### Online MVP status, 2026-12-16

| Phase | Status |
|---|---|
| **Phase 1 – Shared Match Clock** (item 1) | **IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS)** |
| **Phase 2 – Private Room Lifecycle** (item 2) | **IMPLEMENTED ON A FEATURE BRANCH – NOT RELEASED**; activation on the shared project **BLOCKED** (see below) |

These are the phases of the [Online MVP Technical Design](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md), Section 15.4. They are not the roadmap phases with the same numbers in this document.

#### Phase 2 – Private Room Lifecycle: release readiness

**Scope** (PO-ON-05 to PO-ON-09 and PO-ON-13; design Sections 4.1, 4.4, 7 and 8): 3-minute room expiry, server-side connection evidence, 15-second reconnect before the match, removal and Host transfer, automatic start, 3-minute retention after a match, one activity at a time, and "Return" in the Lobby. Quick Match (Phase 3) and the invitation link (Phase 4) are not included.

**Readiness to activate, 2026-12-16: BLOCKED.** The implementation is done and tested locally. What is missing is the PO-Q10 inventory and decision, proof of a recoverable backup, a separate place to test with real sign-in, and the release approval.

**PO decisions.** Full text in the [Product Decision Register](PRODUCT_DECISION_REGISTER.md).

| ID | Question | Status |
|---|---|---|
| PO-Q3 | When the 15 seconds start; a phone with the browser in the background counts as disconnected | **APPROVED** (PO-ON-20) |
| PO-Q4 | Both players absent before the match (Private Room part) | **APPROVED** (PO-ON-21) |
| PO-Q6 | One Online activity at a time: block a second one, offer Return or Leave | **APPROVED** (PO-ON-22) |
| PO-Q7 | A removed player may join again while the room is open and a seat is free | **APPROVED** (PO-ON-23) |
| PO-Q9 | No rematch acceptance while the inviter is disconnected | **APPROVED** (PO-ON-24) |
| PO-Q10 | Old unfinished matches and open rooms. They would block their players under the one-activity rule | **OPEN – inventory BLOCKED / NOT VERIFIED.** Needed before activation |
| Sweep scope | PO-ON-19 covers only the Phase 1 match sweep. The design uses the same function, `rps_sweep_games()`, also to expire rooms, so the running job would start closing rooms | **AUTHORIZED** with the Phase 2 implementation, 2026-12-16. The job closes rooms only while `room_lifecycle` is on |

**Checklist**

- [x] Phase 1 is live, including the settings switch, the event log, the checked Leave, the shared match creation and the sweep that Phase 2 builds on.
- [x] PostgreSQL 17.12 and `pg_cron` 1.6.4 are confirmed, with a one-minute job.
- [x] Preview and Production use the same Supabase project, and a push to `main` deploys automatically.
- [x] PO decided PO-Q3, Q4, Q6, Q7 and Q9 (2026-12-16).
- [ ] Run the PO-Q10 inventory (below).
- [ ] Confirm that a Supabase backup exists and can be restored (below).
- [ ] Decide where to test. With one shared database, Phase 2 tests on Preview act on Production data. The design recommends a separate test project (R-7), which needs approval.
- [x] PO authorized the Phase 2 implementation, including the sweep for rooms (2026-12-16).
- [ ] Before activation: PO decides PO-Q10.
- [ ] PO approves the merge, the migration on Supabase and the activation.

**PO-Q10 inventory: BLOCKED / NOT VERIFIED**

On 2026-12-16 a read request to `rps_rooms` and `rps_matches` with the configured public key was refused (`42501 permission denied`), as the security design intends. No other database access was available, so there are no current counts. To unblock it, run the query in [Technical Design Section 15.3](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md), "Record-level inventory", in the Supabase SQL Editor. It only reads.

Known from the Phase 1 evidence of the same day, not checked again:

| Match | State at that time | Proposal for PO review |
|---|---|---|
| `d71c0971-dde7-4eed-ad6b-e117841679c2` | `in_progress`, legacy (`clock_managed = false`), no deadline | Cancel without W/D/L and close its room, if the inventory confirms that it is old and inactive. Otherwise it blocks its players in Phase 2, and leaving it counts as a loss |
| `98b18504-1d69-42c6-bdf2-4828cc873b04` | Same | Same |

- These two were found because their players are in more than one active match. Legacy matches of other players would not have shown up, so the total can be higher.
- No room has a stored expiry: the column arrives with Phase 2. The query calculates one from the approved 3 minutes.

**Supabase backup and restore: NOT VERIFIED**

Checked 2026-12-16 from the repository and the Supabase documentation. The project dashboard was not accessible. General documentation shows what a plan offers, not what this project has.

| # | Item | Status | Evidence, or what is missing |
|---|---|---|---|
| 1 | Project and plan | Project: VERIFIED. Plan: NOT VERIFIED | The local configuration points to `nrcslouxviqpziryrzkh`. The plan is not recorded anywhere |
| 2 | Backup exists, frequency | NOT VERIFIED | Supabase makes daily backups on Pro, Team and Enterprise. It advises Free projects to export their data themselves |
| 3 | Latest backup time | NOT VERIFIED | Dashboard needed. The Phase 1 Runbook asks for a backup before the migration, but no result was recorded |
| 4 | Retention | NOT VERIFIED | Depends on the plan: Pro 7 days, Team 14, Enterprise up to 30 |
| 5 | Backup contains everything needed | NOT VERIFIED | Needed: schemas `public` and `auth`, Storage metadata, functions, rights and triggers, and the `pg_cron` job. A dump of `public` alone is not enough: players are linked to `auth` |
| 6 | Storage files need their own backup | VERIFIED: yes | Database backups contain only metadata of Storage files. Player avatars are files in the bucket `rps-avatars`. No backup of them is recorded |
| 7 | Point-in-Time Recovery | NOT VERIFIED | A paid add-on for Pro, Team and Enterprise. Whether it is on is not known |
| 8 | Who can back up and restore | NOT VERIFIED | By default Owner, Admin and Developer can restore. The members of this organization are not recorded |
| 9 | Restore test done | NOT VERIFIED | No evidence of any restore test |
| 10 | Recovery procedure and evidence | NOT VERIFIED | Only the instruction to back up, in the Phase 1 Runbook, Section 2. No restore procedure |

Sources: Supabase documentation on [backups](https://supabase.com/docs/guides/platform/backups), [access control](https://supabase.com/docs/guides/platform/access-control) and [restoring to a new project](https://supabase.com/docs/guides/platform/clone-project).

*To close items 1 to 4, 7 and 8,* the PO reads in the dashboard and records here: the organization's plan, Database → Backups (latest backup, how far back, Point-in-Time Recovery on or off), and the organization members' roles.

*Recommended restore test.* Needs separate approval, because it creates a project and can cost money:

1. Restore into a new, isolated Supabase project, never into the shared one. Restoring in place makes the project unavailable and replaces its data. "Restore to a new project" needs a paid plan with physical backups; on the Free plan, use a dump made with the Supabase CLI.
2. Know what is not copied: Storage files, sign-in settings and API keys. Google sign-in must be set up again for the test. The `pg_cron` job starts in the copy as soon as the restore is finished; it only acts on the copy.
3. Check the tables, functions and rights, the number of rows and the leaderboard totals, then connect a local application, sign in and open the Lobby.
4. Record the date, the source backup and its time, the target project, the duration and the result. Only then is item 9 VERIFIED.

**Code that Phase 2 will probably change**

| Area | Today |
|---|---|
| Tables | `rps_rooms` (no expiry time; `close_reason` allows only `left` and `match_cancelled`), `rps_room_members` (no last contact), `rps_online_settings` (only `match_clock`) |
| Room functions | `rps_create_private_room`, `rps_join_private_room`, `rps_start_match`, `rps_room_state`, `rps_leave_room`, `rps_leave_room_checked`, `rps_close_room_locked` |
| Match and rematch functions | `rps_create_match`, `rps_record_round_locked`, `rps_sync_match`, `rps_request_rematch`, `rps_accept_rematch` |
| Operation | `rps_sweep_games`, `rps_set_online_switch`, `rps_online_health` |
| Application | `room-view.tsx`, `room-lobby.tsx`, `room-screen.tsx`, `rematch-panel.tsx`, `server-api.ts`, `errors.ts`, the routes under `api/online/rooms/`, and new room `sync` and `activity` routes |
| Tests | `ws01_ws02`, `ws05`, `ws06` and `phase1_match_clock` verification scripts, `supabase/tests/local/phase1_local.sh`, `online-auth-rooms.test.ts`, `online-match.test.tsx`, `online-match-clock.test.tsx` |

Highest risks: a Host on a phone loses the seat while sharing the Room Code in another app (PO-Q3), and changes to functions that live matches use. As in Phase 1, the release adds everything switched off and activates it separately, with the switch `room_lifecycle`.

### Phase 4 — Global Leaderboard

- **Design baseline:** WS-08 Leaderboard Technical Design V1.0 — PO APPROVED 2026-12-14.
- Implement persistent player statistics from eligible completed Online matches only after separate implementation authorization.
- Apply ranking order Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only.
- Require 10 eligible completed Online matches for an official rank; count Draws toward eligibility and rank qualified all-Draw players.
- Preserve the approved server-side aggregation, privacy, avatar-access and verification gates in the WS-08 design.

### Phase 5 — Facebook Sharing

- Implement user-initiated sharing, separate from Login.
- Support the approved share concepts: Match Result and public Gamer Profile.
- Define public fields and privacy/OG metadata boundaries before implementation.
- Never expose private room state, room codes, hidden moves, provider tokens or private match data in public URLs/metadata.

### Phase 6 — Hardening, public release and future growth

- Production security and privacy review.
- Cross-device/browser QA, accessibility, performance and operational monitoring.
- Confirm deployment environment, database backups/recovery and cost limits before release.
- Public release only after explicit approval.
- Consider monetization only after the core game has usage and retention evidence; no monetization scope is approved yet.

## 5. Immediate next actions

1. Confirm local `main` is synchronized with merge commit `9824375`.
2. Check the current Vercel status for the merge commit; distinguish Preview from Production.
3. Perform a focused smoke test against the intended environment: landing → Google sign-in → create/join room → two-player match → refresh/re-entry → access-control checks.
4. Done 2026-12-16: Online MVP Phase 1 is deployed to Production and verified.
5. For WS-08, execute only WP-00 read-only repository inspection and review its report before authorizing any implementation work package.
6. Online MVP Phase 2 – Private Room Lifecycle: PO-Q3, Q4, Q6, Q7 and Q9 are decided. The implementation is on a feature branch. Next: choose where to play-test it, run the PO-Q10 inventory, confirm the Supabase backup, then decide on the release. See the readiness checklist in Section 4, roadmap Phase 3.

## 6. Working rules

- Prefer a working product over additional process documents.
- Do not refactor the Computer Mode engine to force Online reuse.
- Do not expand scope into Quick Match, leaderboard, sharing or monetization during unrelated fixes.
- Run full tests/build at major feature completion, not after every small visual adjustment.
- Migrations, production configuration changes, merge and deployment remain separate authorization gates.
- Treat implementation, successful tests, Git merge and deployment as distinct statuses.

## 7. Source of truth

This document is the concise status/roadmap snapshot. Detailed product decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md), and implementation contracts remain in the active specifications. If this snapshot and live implementation differ, verify the current source and latest execution evidence before changing status.
