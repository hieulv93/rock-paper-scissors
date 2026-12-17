# Online MVP Phase 2 – Private Room Lifecycle: Implementation

**Implementation:** authorized by the PO on 2026-12-16; merged into `main` with merge commit `7feae06`  
**Released:** yes, 2026-12-16. Production runs `7feae06`. `room_lifecycle` and `match_clock` are on (switch state reported by the PO)  
**Details and reasons:** [Technical Design](ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md), Sections 4, 7, 8, 9 and 12

## Scope

Private Room only: waiting expiry, reconnect, removal and Host transfer, re-entry, one activity per player, retention after a match, rematch conditions, and the sweep for rooms. Quick Match (Phase 3) and the invitation link (Phase 4) are not included.

## Approved rules

**The 3-minute times below are the rules as released on 2026-12-16. Since [PO-ON-25](../../PRODUCT_DECISION_REGISTER.md) both are 30 seconds.** PO-ON-26 to PO-ON-28 in the same register replace parts of PO-ON-07, 08 and 21: a new 30 seconds after a removal, no expiry while two players are in the room, and Room Codes that can be reused after one hour. Because of the reuse, Rejoin now names its room (below).

| Rule | Decision |
|---|---|
| A room closes 3 minutes after its creation. Nothing extends this | PO-ON-06, 07, 08 |
| The match starts by itself when both players are connected | PO-ON-05 |
| A player without contact for 15 seconds loses the seat. The time never starts before the second player joined | PO-ON-05, 20 |
| A removed Host is replaced by the remaining player. Code and expiry stay the same | PO-ON-09 |
| Both absent: only the first to run out is removed; the other keeps the room until its original expiry | PO-ON-21 |
| One Online activity per player; a second one is blocked, with Return or Leave | PO-ON-01, 22 |
| A removed player may join again if the room is open, has a free seat, and the player is in nothing else | PO-ON-23 |
| A completed room closes 3 minutes after `completed_at`. An accepted rematch stops this | PO-ON-13 |
| A rematch cannot be accepted while the inviter is disconnected | PO-ON-24 |

**Technical values, not product decisions:** "connected" means a request from that player in the last 5 seconds. It decides when a match can start, when a rematch can be accepted, and when "reconnecting" is shown. Only the 15 seconds remove a player.

## Room states

| From | Event | To |
|---|---|---|
| – | Create | Waiting, expiry = creation + 3 min |
| Waiting | Second player joins | Two players; the reconnect time can start |
| Two players | Both connected | Match running, no expiry |
| Two players | One player 15 s without contact | Waiting, same expiry |
| Waiting or two players | Expiry (checked first, wins ties) | Closed, `waiting_expired` |
| Match running | Match completed | Retention, expiry = `completed_at` + 3 min |
| Match running | Match cancelled | Closed, `match_cancelled` (Phase 1) |
| Retention | Rematch accepted | Match running, no expiry |
| Retention | Expiry | Closed, `retention_expired`; a pending rematch is cancelled |
| Any open state | A player leaves | Closed, `left` (unchanged) |

## Components

| Part | Content |
|---|---|
| Migration | `20261221000000_online_mvp_phase2_room_lifecycle.sql`. Additive |
| New client functions | `rps_sync_room`, `rps_get_my_activity` |
| Extended functions | Create, join, start, match sync, rematch request and accept, room and rematch state, sweep, health, switch. The match clock functions are not changed |
| API | New `POST /api/online/rooms/[roomId]/sync` and `GET /api/online/activity` |
| Screens | Room (countdown, reconnecting, removed with Rejoin, expired), result page (retention, inviter away), Lobby (Return or Leave) |

Players' requests settle overdue rooms at once; the existing one-minute job does it when no browser is open. The job itself does not change: it already calls `rps_sweep_games()`.

## Old records (PO-Q10, done)

- Rooms created before the migration are marked `lifecycle_managed = false` and have no expiry. The new code never expires, empties or cancels them. No expiry is invented for them.
- **While the switch is on they still count as an activity.** Their players cannot create or join another room until they return to or leave the old one. Leaving a running match is a forfeit and counts as a loss.
- `select public.rps_online_health();` reports them as `legacyActiveMatches` and `legacyOpenRooms`.
- **Cleanup on the shared project, 2026-12-16 (completion reported by the PO):** 8 old rooms closed and 2 old matches cancelled, all test data of the PO. No row was deleted, and a cancelled match counts for nobody. The earlier rows are copied to `rps_backup.legacy_cleanup`.
- The rooms of the 2 cancelled matches were not part of the approval and stay as they were. They do not block their players.
- The scripts are `supabase/operations/phase2_legacy_inventory.sql` (read only) and `phase2_legacy_cleanup.sql`, a template without the real IDs. Never commit a version with real IDs or account names: the repository is public.

## Acceptance criteria and tests

| Scenario | Where |
|---|---|
| Every rule above, including ties, late requests, old records, and the switch off and on | `supabase/tests/phase2_room_lifecycle_verification.sql` (rolled back) |
| Concurrent joins, starts, expiry, removal, rematch and sweeps | `supabase/tests/local/phase2_local.sh` (disposable local PostgreSQL only) |
| Phase 1 unchanged with this migration applied | `supabase/tests/local/phase1_local.sh` |
| Screens and routes | `tests/unit/online-room-lifecycle.test.tsx`, `tests/unit/online-room-lifecycle-api.test.ts` |

**Two-client test, 2026-12-16: passed, locally only.** Two browsers used the production build with a local database and a stand-in for Supabase sign-in and API. It covered automatic start, reconnect, removal, Host transfer, Rejoin, both expiries in real time, both browsers closed, rematch while the inviter is away, and Return or Leave in the Lobby. Not covered: real Google sign-in, Realtime, `pg_cron` itself, real phones, and a Guest who loses the seat and rejoins.

**Before the merge, 2026-12-16: passed.** Unit 896/896, end-to-end 128/128, lint, type check and production build.

**Production, 2026-12-16, switch still off:** the new version is live (`/api/online/activity` answers 401 without sign-in; it was 404 before). Computer Mode and the guest access checks passed (70 automated tests), and sign-in opens the Google page.

**Not recorded yet:** a two-player test on Production with `room_lifecycle` on: create, join, automatic start, Host transfer, Rejoin, both expiries, rematch, Return and Leave. Status: [Test Record](../../TEST_RECORD.md), PR-01 to PR-07 and GP-02.

## Rejoin only into the original room (PR-07)

**Status, 2026-12-17:** implemented and tested locally. Migration not applied, not tested on Production.

- **Request:** `POST /api/online/rooms/join` with `code` and `roomId`. With a `roomId` the server never joins by the code alone; an invalid one is refused.
- **Check in the database:** `rps_rejoin_private_room` accepts only a player who has or had a seat in this room (else `ROOM_NOT_FOUND`), and only while it is open with this code (else `ROOM_CLOSED`). Then the normal join runs with all its rules and limits. If it led to another room, it is undone.
- **Why a migration:** losing a seat deletes the membership, so nothing said who had been in a room. The table `rps_room_former_members` keeps that.
- **Order:** 1. `20261226000000_room_rejoin_identity.sql` → 2. `supabase/tests/room_rejoin_verification.sql`, expected `ALL ROOM REJOIN CHECKS PASSED (7 checks) — rolled back intentionally` → 3. application. The application running now works with the migration. The new one without it refuses every Rejoin, but everything else works.
- **Way back:** `supabase/operations/room_rejoin_rollback.sql`.

## Environment

Preview and Production use the same Supabase project, so a switch applies to both at once. The PO decided on 2026-12-16 to keep one project. A test on Preview therefore acts on Production data.

**Order for any project:** 1. migration → 2. verification script → 3. application → 4. `select public.rps_set_online_switch('room_lifecycle', true);`

**Way back:** the same call with `false`; the Phase 1 rules apply at once. Closed rooms do not reopen. **Switch off first, then go back to an older application if needed:** while the switch is on, the application must not be older than `7feae06`, because old pages do not send the room sync and their players would be removed.

**Known limit:** in a tab opened before the release, a rematch can only be accepted for about 5 seconds. Reloading the page fixes it.
