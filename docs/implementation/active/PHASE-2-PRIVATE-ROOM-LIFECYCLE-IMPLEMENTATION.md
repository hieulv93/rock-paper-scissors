# Online MVP Phase 2 – Private Room Lifecycle: Implementation

**Implementation:** authorized by the PO on 2026-12-16; on branch `feat/online-mvp-phase2-room-lifecycle`, not merged  
**Released:** no. The migration is on the shared Supabase project (seen 2026-12-16), and the switch `room_lifecycle` is off  
**Details and reasons:** [Technical Design](ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md), Sections 4, 7, 8, 9 and 12

## Scope

Private Room only: waiting expiry, reconnect, removal and Host transfer, re-entry, one activity per player, retention after a match, rematch conditions, and the sweep for rooms. Quick Match (Phase 3) and the invitation link (Phase 4) are not included.

## Approved rules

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

## Old records (PO-Q10, still open)

- Rooms created before the migration are marked `lifecycle_managed = false` and have no expiry. The new code never expires, empties or cancels them. No expiry is invented for them.
- **While the switch is on they still count as an activity.** Their players cannot create or join another room until they return to or leave the old one. Leaving a running match is a forfeit and counts as a loss.
- `select public.rps_online_health();` reports them as `legacyActiveMatches` and `legacyOpenRooms`.
- **Before activation on the shared project:** run `supabase/operations/phase2_legacy_inventory.sql`, then end the confirmed test records with `phase2_legacy_cleanup.sql`.

## Acceptance criteria and tests

| Scenario | Where |
|---|---|
| Every rule above, including ties, late requests, old records, and the switch off and on | `supabase/tests/phase2_room_lifecycle_verification.sql` (rolled back) |
| Concurrent joins, starts, expiry, removal, rematch and sweeps | `supabase/tests/local/phase2_local.sh` (disposable local PostgreSQL only) |
| Phase 1 unchanged with this migration applied | `supabase/tests/local/phase1_local.sh` |
| Screens and routes | `tests/unit/online-room-lifecycle.test.tsx`, `tests/unit/online-room-lifecycle-api.test.ts` |

**Two-client test, 2026-12-16: passed, locally only.** Two browsers used the production build with a local database and a stand-in for Supabase sign-in and API. It covered automatic start, reconnect, removal, Host transfer, Rejoin, both expiries in real time, both browsers closed, rematch while the inviter is away, and Return or Leave in the Lobby. Not covered: real Google sign-in, Realtime, `pg_cron` itself, and real phones.

## Environment

Preview and Production use the same Supabase project. **Do not turn `room_lifecycle` on there to test:** it would apply to all players at once. A playable online test needs a separate Supabase project with its own Google sign-in settings, and a deployment that points to it.

**Order for any project:** 1. migration → 2. verification script → 3. application → 4. `select public.rps_set_online_switch('room_lifecycle', true);`

**Way back:** the same call with `false`. The application must not be older than this version while the switch is on: old pages do not send the room sync, so their players would be removed.
