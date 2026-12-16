# Online MVP Phase 1 — Match Clock Runbook

For the PO, who runs every step here by hand. Design: [Technical Design V1.0](ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md).

**Status 2026-12-16:** code implemented and migration prepared. **Not run on any Supabase project. Phase 1 is not accepted.**

| File | Use |
|---|---|
| `supabase/migrations/20261220000000_online_mvp_phase1_match_clock.sql` | The only Phase 1 migration. Adds everything with the clock **off** |
| `supabase/tests/phase1_match_clock_verification.sql` | Database checks. Always rolls itself back |
| `supabase/operations/phase1_rollback.sql` | Removes the migration. Works only while the clock has never been switched on |

Run SQL in the Supabase SQL Editor with its default role (`postgres`), one complete file at a time.

## 1. Before the migration

1. **Identify the project.** Check which Supabase project the Production and Preview deployments use, and whether merging to `main` deploys. If there is a separate test project, do steps 2 to 5 there first.
2. **Back up.** Check that a recent backup exists and can be restored. If your plan has no backups, make one with `pg_dump` and keep it outside the repository.
3. **Check the starting point** (changes nothing):

   ```sql
   select to_regprocedure('public.rps_submit_move(uuid,text,bigint)') is not null as submit_move_ok,        -- true
          to_regprocedure('public.rps_get_online_players(uuid[])') is not null     as ws09_ok,              -- true
          to_regclass('public.rps_online_settings') is null                        as phase1_not_applied;   -- true

   -- Save this result. The totals must be the same after the migration if nobody finished a match meanwhile.
   select count(*) as completed, count(*) filter (where winner_seat is null) as draws,
          count(*) filter (where winner_seat is not null) as decided
   from public.rps_matches where status = 'completed';
   ```

   Stop if one of the first three values is not `true`.

## 2. Run the migration

1. Choose a quiet time. The migration briefly locks the rooms and matches tables.
2. Run `20261220000000_online_mvp_phase1_match_clock.sql`. It is one transaction: on any error nothing is changed. If it reports a lock timeout, run it again.
3. Run `phase1_match_clock_verification.sql`. The editor shows an error in both cases; read its text:
   - Passed: `ALL PHASE 1 DATABASE CHECKS PASSED (15 checks) — rolled back intentionally`
   - Failed: `FAIL <test>: <reason>`. Do not continue.
4. Check that there is one move function, with the right permissions, and that the clock is off:

   ```sql
   select p.oid::regprocedure as fn, has_function_privilege('authenticated', p.oid, 'execute') as signed_in,  -- true
          has_function_privilege('anon', p.oid, 'execute') as anonymous                                       -- false
   from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'rps_submit_move';            -- one row
   select match_clock, match_clock_activated_at from public.rps_online_settings;                              -- false, null
   ```

5. Repeat the totals query from step 1.3 and compare.
6. Play one match with the **currently deployed** application. It must work as before. This also proves that the Supabase API has loaded the new functions. If moves fail with a server error, run `notify pgrst, 'reload schema';` and try again.

**Going back:** run `phase1_rollback.sql`.

## 3. Deploy the application

Deploying needs its own authorization. The new application also works on a database without the migration. Play one match with the clock still off: there must be no countdown, and play must work as before.

## 4. Switch on the clock

Do this only when the new application is live everywhere that uses this database.

```sql
select public.rps_set_online_switch('match_clock', true);
```

Only matches created from now on are timed. Running matches continue without a clock. Pages opened before the deployment must be reloaded.

**Switching off:** `select public.rps_set_online_switch('match_clock', false);` Running matches continue without deadlines.

After the first activation, do not run the rollback script and do not deploy an older application version: the old application does not know cancelled matches and timeouts.

## 5. Acceptance test with two devices

| Test | Expected |
|---|---|
| Start a match; then a rematch | Both see Get Ready for 3 seconds and can play at the same moment |
| Both press Next Round | The round opens 2 seconds after the second press |
| Nobody presses Next Round | The round opens by itself, at most 8 seconds after the result appears |
| One player does not move for 10 seconds | That player loses the round |
| The same player misses the next resolved round too | That player loses the match |
| Nobody moves | The round is replayed once; if nobody moves again, the match is cancelled |
| After a cancelled match | W/D/L and the leaderboard are unchanged; the room is closed |
| Refresh during a round, and after its deadline | The remaining time, or the settled result; never a new 10 seconds |
| Computer Mode | Unchanged |

Also note whether the 2-second lead is enough for both phones to show the countdown before the round opens (design question T-7).

Health check: `select public.rps_online_health();` The values `overdueMatches`, `playersInTwoActiveMatches` and `settlementFailures24h` should be 0. Old unfinished matches can make the second value higher.

## 6. Known limitations

- **Both browsers closed:** a match is settled only when a player's page contacts the server. The background job `rps_sweep_games` exists but is **not scheduled**, because PO-Q12b is open. Until then, run `select public.rps_sweep_games();` by hand if needed. The acceptance point "two closed browsers end in a cancelled match" stays open until PO-Q12b or an approved alternative.
- **8 seconds after the result:** both players share one opening time. It counts from the first response that shows the result to a player. The other player learns of the result up to about one second later and sees correspondingly less than 8 seconds. A slow or lost response shortens the visible time further.
- **Move buttons close about 0.3 seconds before the deadline,** to leave time for the request. The server's deadline is exactly 10 seconds. A move that reaches the server later does not count, even if the player pressed in time.
- **Matches created before activation** never get a clock.
