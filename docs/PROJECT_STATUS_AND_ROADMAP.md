# RPS ARENA — Project Status & Product Roadmap

**Last reconciled:** 2026-12-14; Online MVP scope decisions, Phase 1 and Phase 2 Production releases added 2026-12-16; Quick Match, rate limits, test status and launch readiness added 2026-12-17  
**Repository:** `hieulv93/rock-paper-scissors`  
**Product direction:** Hybrid — Computer Mode + Online Multiplayer  
**Current milestone:** Online MVP Phases 1 to 3 (match clock, Private Room lifecycle, Quick Match) and the web security baseline are in Production. **Public launch: NOT READY**, see [Public launch readiness](#public-launch-readiness). Test results: [Test Record](TEST_RECORD.md)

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
- **Production deployment:** the web security baseline, commit `f77a225`, is deployed to Vercel Production (2026-12-17). A push to `main` deploys automatically, also when only documents change.
- **Facebook Login:** not implemented. Google is the current Online sign-in provider.
- **Global Leaderboard:** implemented (WS-08); the ranking page loads on Production. Since F-01 (PO 2026-12-21, migration `20261227000000`) it is Ranked Mode: only completed Quick Matches count; Private Room is Casual and Direct Challenge is excluded. Whether the ranking changes correctly after a real Production match is not tested yet (RK-01).
- **Facebook Sharing:** not implemented.
- **Quick Match:** implemented and in use on Production. Its rate limit passed on Production; cancel, timeout, leaving and reconnect are not tested there yet (QM-04 to QM-07).
- **Rate limits for room codes, new rooms and avatar uploads:** the PO approved the migration and ran it by hand on the shared Supabase project; its verification passed. It is not in `supabase/migrations/`, so a new database built from there lacks these limits. Room codes and new rooms also passed on Production (SEC-01, SEC-02). Avatar uploads are the next test (SEC-03).
- **Move Timeout, disconnect handling, Private Room expiration and completed-room retention:** approved by the PO 2026-12-16 and implemented for Private Rooms (next two items).
- **Online MVP Phase 1, shared match clock (Get Ready, Next Round, Move Timeout, cancelled match):** **IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS)**, 2026-12-16. Merged into `main` with merge commit `04ca9ba`; the Vercel Production deployment of that commit is Ready. The migration is applied on Supabase, `match_clock` is on, and the one-minute background sweep job is active. Verified on Supabase and in manual two-device tests, first on Preview (including timeouts) and then on Production (one Best of 3 match). Domain and DNS integration is deferred. Evidence: [Phase 1 Runbook, Section 8](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16).
- **Online MVP Phase 2 – Private Room Lifecycle:** **IMPLEMENTED – DEPLOYED TO PRODUCTION – SWITCHED ON**, 2026-12-16. Merged into `main` with merge commit `7feae06`. `room_lifecycle` is on and the old test records are cleaned up (both reported by the PO). A two-player test on Production with the switch on is not recorded yet. Its database verification passed on Supabase (2026-12-16, DB-09). The PO shortened the waiting time of a room and the time it stays open after a match from 3 minutes to 30 seconds (PO-ON-25). See [Phase 2 Implementation](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md).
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
- Time limits: 10-second Move Timeout, 15-second pre-match reconnect, 30-second Private Room waiting period, 3-minute Quick Match search and 30-second completed-room retention (room times: PO-ON-25, originally 3 minutes).
- Rules: [Product Decision Register](PRODUCT_DECISION_REGISTER.md), PO-ON-01 to PO-ON-13 and PO-ON-25 to PO-ON-28.

The original broader Online product direction remains valid, but the implemented first playable slice is deliberately narrower than the earlier Best-of-3 proposal. Do not silently treat deferred features as implemented.

## 3. Product decisions to preserve

- Product direction: Hybrid — Computer + Online Multiplayer.
- Online accounts are required; Computer Mode remains Guest.
- Facebook and Google are the intended Online login providers; Google is currently implemented. Facebook remains a future integration.
- Account linking must be explicit; no automatic account merge.
- Online MVP supports both Private Room and Quick Match (PO 2026-12-16; supersedes the earlier private-room-first deferral of Quick Match).
- Global Leaderboard display metric: Win Rate = Wins / (Wins + Losses) × 100%; Draws are excluded from the denominator and Win Rate is display-only.
- WS-08 PO-approved ranking: Wins DESC → Draws DESC → Losses ASC (equal to Wins → Draws → Wins − Losses); at least 10 eligible completed Quick Matches for an official rank (F-01, 2026-12-21: Private Room and Direct Challenge never count); qualified all-Draw players are ranked. Competition ranking; all-time period.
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

**Online MVP completion (scope approved 2026-12-16; items 1 to 3 are in Production).** Proposed order, by dependency:

| Order | Delivery item | Depends on |
|---|---|---|
| 1 | Shared match lifecycle: 10-second Move Timeout, round retry, timeout loss, cancelled match | Technical design of the round start and server deadlines |
| 2 | Private Room lifecycle: 30-second waiting expiration, 15-second pre-match reconnect, Host transfer, 30-second completed-room retention, new room and Room Code on retry | Item 1 for closing the room of a cancelled match |
| 3 | Quick Match: matchmaking queue, 3-minute search, server-side pairing, 15-second pre-match reconnect, then the shared match lifecycle (Best of 3, no rematch) | Item 1 |

The product rules for these items are decided, and the technical design is approved (PO-ON-14). The PO decisions for developing item 2 are made (PO-ON-20 to PO-ON-24). Items 2 and 3 are implemented. The Private Room invitation link also needs the AD-16–18 token design.

#### Online MVP status, 2026-12-17

| Phase | Implemented | Merged to `main` | Deployed to Production | Tested on Production |
|---|---|---|---|---|
| **Phase 1 – Shared Match Clock** (item 1) | Yes | `04ca9ba` | Yes, switched on | **PASS** for one Best of 3 match (GP-01); timeouts on Preview only |
| **Phase 2 – Private Room Lifecycle** (item 2) | Yes | `7feae06`; 30-second times and 5-digit codes later | Yes, switched on | Rate limits only (SEC-01, SEC-02); lifecycle **not tested** (PR-01 to PR-07) |
| **Phase 3 – Quick Match** (item 3) | Yes | `f5eff10`, rate limit `fe7accd` | Yes, in use | Rate limit only (QM-01 to QM-03); the rest **not tested** (QM-04 to QM-07) |
| **Phase 4 – Invitation link** | No | – | – | – |

These are the phases of the [Online MVP Technical Design](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md), Section 15.4. They are not the roadmap phases with the same numbers in this document.

#### Phase 2 – Private Room Lifecycle: release record

**Scope** (PO-ON-05 to PO-ON-09 and PO-ON-13; design Sections 4.1, 4.4, 7 and 8), as released; the 3-minute times are 30 seconds since PO-ON-25: 3-minute room expiry, server-side connection evidence, 15-second reconnect before the match, removal and Host transfer, automatic start, 3-minute retention after a match, one activity at a time, and "Return" in the Lobby. Quick Match (Phase 3) and the invitation link (Phase 4) are not included.

**Released and switched on, 2026-12-16.** Open: the two-player test on Production and proof of a recoverable backup.

**PO decisions.** Full text in the [Product Decision Register](PRODUCT_DECISION_REGISTER.md).

| ID | Question | Status |
|---|---|---|
| PO-Q3 | When the 15 seconds start; a phone with the browser in the background counts as disconnected | **APPROVED** (PO-ON-20) |
| PO-Q4 | Both players absent before the match (Private Room part) | **APPROVED** (PO-ON-21) |
| PO-Q6 | One Online activity at a time: block a second one, offer Return or Leave | **APPROVED** (PO-ON-22) |
| PO-Q7 | A removed player may join again while the room is open and a seat is free | **APPROVED** (PO-ON-23) |
| PO-Q9 | No rematch acceptance while the inviter is disconnected | **APPROVED** (PO-ON-24) |
| PO-Q10 | Old unfinished matches and open rooms. They would block their players under the one-activity rule | **DECIDED AND DONE** 2026-12-16: 8 rooms closed, 2 matches cancelled |
| Sweep scope | PO-ON-19 covers only the Phase 1 match sweep. The design uses the same function, `rps_sweep_games()`, also to expire rooms, so the running job would start closing rooms | **AUTHORIZED** with the Phase 2 implementation, 2026-12-16. The job closes rooms only while `room_lifecycle` is on |

**Checklist**

- [x] Phase 1 is live, including the settings switch, the event log, the checked Leave, the shared match creation and the sweep that Phase 2 builds on.
- [x] PostgreSQL 17.12 and `pg_cron` 1.6.4 are confirmed, with a one-minute job.
- [x] Preview and Production use the same Supabase project, and a push to `main` deploys automatically.
- [x] PO decided PO-Q3, Q4, Q6, Q7 and Q9 (2026-12-16).
- [x] PO-Q10 inventory, decision and cleanup (below).
- [ ] Confirm that a Supabase backup exists and can be restored (below).
- [x] PO decided to keep one Supabase project (2026-12-16). Phase 2 tests on Preview act on Production data.
- [x] PO authorized the Phase 2 implementation, including the sweep for rooms (2026-12-16).
- [x] PO approved the merge and the Production deployment; full test passed before the merge (2026-12-16).
- [x] `room_lifecycle` switched on (reported by the PO).
- [ ] Two-player test on Production with the switch on, on two devices with real sign-in ([Test Record](TEST_RECORD.md): PR-01 to PR-06, GP-02).

**PO-Q10 cleanup: DONE, 2026-12-16 (completion reported by the PO)**

The PO confirmed that the 8 open rooms and 2 unfinished matches from before the lifecycle were their own test data, and approved ending exactly these. The rooms were closed and the matches cancelled without W/D/L; no row was deleted. Details: [Phase 2 Implementation](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md), "Old records".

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

### Phase 4 — Global Leaderboard

- **Status:** implemented and in Production; the test after a real Production match is open (RK-01). The items below are the approved rules.
- **Design baseline:** WS-08 Leaderboard Technical Design V1.0 — PO APPROVED 2026-12-14.
- Implement persistent player statistics from eligible completed Online matches only after separate implementation authorization. Since F-01 (2026-12-21) only completed Quick Matches are eligible.
- Apply ranking order Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only.
- Require 10 eligible completed Quick Matches for an official rank (F-01, 2026-12-21; Private Room and Direct Challenge never count); count Draws toward eligibility and rank qualified all-Draw players.
- Preserve the approved server-side aggregation, privacy, avatar-access and verification gates in the WS-08 design.

### Phase 5 — Facebook Sharing

- Implement user-initiated sharing, separate from Login.
- Support the approved share concepts: Match Result and public Gamer Profile.
- Define public fields and privacy/OG metadata boundaries before implementation.
- Never expose private room state, room codes, hidden moves, provider tokens or private match data in public URLs/metadata.

### Phase 6 — Hardening, public release and future growth

#### Public launch readiness

**NOT READY, 2026-12-17.** Passed rate limit tests alone do not make the product ready. Results, evidence and all open cases are in the [Test Record](TEST_RECORD.md); the IDs below refer to it.

Completed:

- [x] Local automated tests: launch readiness and web security baseline (LR-18, LR-19).
- [x] Phase 2 and rate limit migrations with their verification on Supabase (DB-09, DB-03, DB-04).
- [x] Production smoke and security checks without sign-in (PS-01 to PS-12).
- [x] Production rate limits: room codes, new rooms, Quick Match (SEC-01, SEC-02, QM-01 to QM-03).

Open, Production acceptance:

- [ ] **Next:** avatar upload rate limit, 11th upload (SEC-03).
- [ ] Real Google sign-in and the complete Online flow (SEC-04).
- [ ] Two accounts on the current version, and concurrency (GP-02).
- [ ] Quick Match: cancel, 3-minute timeout, leave, reconnect (QM-04 to QM-07).
- [ ] Private Room: Host transfer, rejoin, expiry, leave, invalid codes, rematch (PR-01 to PR-06).
- [ ] Ranking after a real Quick Match; a Private Room match must change nothing (RK-01).
- [ ] Real mobile devices (OPS-01).

Open, infrastructure and security:

- [ ] **Room Code reuse (PR-07):** Rejoin on an old page could enter another player's new room. Fixed and tested locally (LR-20). Open: apply migration `20261226000000_room_rejoin_identity.sql` and run its verification, **then** deploy, then the Production test.
- [ ] Backup and restore (OPS-03).
- [ ] Main Quick Match verification on Supabase: not confirmed.
- [ ] Add the online rate limits to the standard migration path.
- [ ] Supabase Auth settings and Realtime private channels (SEC-05, SEC-06).
- [ ] Supabase and Vercel cost alerts and limits (OPS-04).
- [ ] Vercel Firewall and IP rate limiting, feasibility (OPS-05).
- [ ] Load and performance (OPS-02); broader security testing (SEC-07).
- [ ] PO approval of the public release.

#### Scope

- Production security and privacy review.
- Cross-device/browser QA, accessibility, performance and operational monitoring.
- Confirm deployment environment, database backups/recovery and cost limits before release.
- Public release only after explicit approval.
- Consider monetization only after the core game has usage and retention evidence; no monetization scope is approved yet.

## 5. Immediate next actions

1. On a new machine: pull `main`. Project work continues from there.
2. **Next test: SEC-03**, the avatar upload rate limit on Production. The 11th upload within 60 minutes must be refused.
3. Then test on Production with two real accounts: Google sign-in, Private Room, Quick Match and the ranking after a match (SEC-04, GP-02, PR-01 to PR-06, QM-04 to QM-07, RK-01).
4. Confirm the Supabase backup and a restore (OPS-03), then the Auth, Realtime, cost and firewall items (SEC-05, SEC-06, OPS-04, OPS-05).
5. Record each result in the [Test Record](TEST_RECORD.md), and tick it in [Public launch readiness](#public-launch-readiness).
6. Watch `select public.rps_online_health();`.

## 6. Working rules

- Prefer a working product over additional process documents.
- Do not refactor the Computer Mode engine to force Online reuse.
- Do not expand scope into Quick Match, leaderboard, sharing or monetization during unrelated fixes.
- Run full tests/build at major feature completion, not after every small visual adjustment.
- Migrations, production configuration changes, merge and deployment remain separate authorization gates.
- Treat implementation, successful tests, Git merge and deployment as distinct statuses.

## 7. Source of truth

This document is the concise status/roadmap snapshot. Test results are kept only in the [Test Record](TEST_RECORD.md). Detailed product decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md), and implementation contracts remain in the active specifications. If this snapshot and live implementation differ, verify the current source and latest execution evidence before changing status.
