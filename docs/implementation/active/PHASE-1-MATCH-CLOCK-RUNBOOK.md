# Online MVP Phase 1 — Match Clock Runbook

For the PO, who runs every step here by hand. Design: [Technical Design V1.0](ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md).

**Status 2026-12-16: IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS).** The evidence is in Section 8.

- The implementation is complete and merged into `main` with merge commit `04ca9ba`. Its Vercel Production deployment is Ready. Before that, commit `734fa72` was verified on Preview.
- On Supabase, the migration is applied, `match_clock` is on and the background sweep job is active. The database verification passed.
- The manual gameplay tests with two devices passed on Preview and on Production.
- Online MVP Phase 2 is in Production since 2026-12-16 (`7feae06`) and switched on; see [Phase 2 Implementation](PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md). Domain and DNS integration is deferred.
- **Do not redeploy an application version older than `734fa72`.** It does not understand timed matches. While `room_lifecycle` is on, the limit is `7feae06`. If there is a problem, switch the clock off (Section 4).

Sections 1 to 5 are done and stay here for reference.

| File | Use |
|---|---|
| `supabase/migrations/20261220000000_online_mvp_phase1_match_clock.sql` | The only Phase 1 migration. Adds everything with the clock **off** |
| `supabase/tests/phase1_match_clock_verification.sql` | Database checks. Always rolls itself back |
| `supabase/operations/phase1_sweep_schedule.sql` | Creates the one-minute background job (Section 5) |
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

## 5. Background sweep, once a minute

Ends matches when no browser is open. Decision: PO-ON-19. Run each block on its own, in this order, in the SQL Editor with the role `postgres`.

### A. Pre-checks (change nothing)

**A1.** Expected: `sweep_exists`, `may_run_sweep` and `match_clock` are `true`. `pg_cron_available` must show a version; if it is empty, stop. If `pg_cron_installed` shows a version, skip step B; if it is empty, skip A2.

```sql
select current_setting('server_version') as postgres, current_user as role,
       (select default_version from pg_available_extensions where name = 'pg_cron') as pg_cron_available,
       (select extversion from pg_extension where extname = 'pg_cron')              as pg_cron_installed,
       to_regprocedure('public.rps_sweep_games(integer)') is not null               as sweep_exists,
       has_function_privilege(to_regprocedure('public.rps_sweep_games(integer)'), 'execute') as may_run_sweep,
       (select match_clock from public.rps_online_settings where id = 1)            as match_clock;
```

**A2.** Only if `pg_cron` is installed. Expected on the first setup: no rows. A row with another name means that a second sweep job exists; stop and report it.

```sql
select jobid, jobname, schedule, command, active, username from cron.job
where jobname = 'rps-arena-phase1-match-sweep' or command ilike '%rps_sweep_games%';
```

**A3.** Overdue matches that the first runs will settle by the normal rules. `moves = 1` gives the missing player a round loss, which can end the match and **count in W/D/L**. `moves = 0` leads to a replay and then a cancellation without W/D/L. No rows means nothing is waiting.

```sql
select x.moves, x.match_format, count(*) as matches
from (select m.match_format, (select count(*) from public.rps_match_moves mm
                              where mm.match_id = m.id and mm.round_number = m.current_round) as moves
      from public.rps_matches m
      where m.clock_managed and m.status = 'in_progress' and m.round_deadline_at < now()) x
group by 1, 2 order by 1, 2;
```

### B. Enable `pg_cron` (only if A1 shows it is not installed)

**This changes the database infrastructure:** it installs an extension and the schema `cron`. It creates no job. It can also be done under Integrations → Cron in the dashboard.

```sql
create extension pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;
```

Expected: `Success. No rows returned`. Then run A1 and A2 again.

### C. Create or repair the job

Run the complete file `supabase/operations/phase1_sweep_schedule.sql`. Expected: one row with `rps-arena-phase1-match-sweep`, `* * * * *`, `select public.rps_sweep_games();` and `active = true`. Running it again replaces only this job. If it reports an error, nothing was changed.

### D. Verify, after 3 minutes

**D1. The job.** Run A2 again. Expected: exactly one row, as in step C.

**D2. The runs.** Expected: one row per minute with `succeeded`. A failed run has `failed` and the reason in `return_message`.

```sql
select d.start_time, d.end_time, d.status, d.return_message
from cron.job_run_details d join cron.job j on j.jobid = d.jobid
where j.jobname = 'rps-arena-phase1-match-sweep'
order by d.start_time desc limit 10;
```

**D3. The work.** `succeeded` only means that the function ran. A match that could not be settled is counted in `settlementFailures24h`. Expected: 0, and `overdueMatches` 0.

```sql
select public.rps_online_health();
```

**D4. Both browsers closed (needed for acceptance).** Start a new match with two test accounts and close **both** browsers within 10 seconds, without playing. Wait 3 minutes. Run this **before** opening the match again. It shows the newest timed match, so check that `created_at` is your test.

```sql
select m.created_at, m.status, m.cancel_reason, m.winner_seat, m.cancelled_at,
       (select string_agg(e.event || ' (' || e.source || ')', ', ' order by e.id)
        from public.rps_lifecycle_events e where e.object_id = m.id) as events
from public.rps_matches m where m.clock_managed order by m.created_at desc limit 1;
```

Expected: `cancelled`, `mutual_timeout`, no winner, and events `match_created (request), round_retried (sweep), match_cancelled (sweep)`. The word `sweep` proves that no browser did it. The match does not count in W/D/L.

### E. Stop the job

```sql
select cron.unschedule('rps-arena-phase1-match-sweep');
```

Expected: `true`. If the job does not exist, it reports an error and changes nothing. This stops future sweeps only: settled matches stay as they are, and open pages still settle their own matches. Do not drop the extension; that deletes every job in the project.

### Troubleshooting

| Problem | Do this |
|---|---|
| D2 shows no rows | Wait 2 minutes. Check `active` in D1. If the job is active and still has no runs, check in the dashboard that `pg_cron` is running |
| `failed` | Read `return_message`. `permission denied`: run step C as `postgres`. A lock timeout: the next run tries again |
| `settlementFailures24h` above 0 | Copy the warnings of `rps_sweep_games` from the Postgres logs and report them. Other matches are not affected |
| Old run history | `pg_cron` does not delete it: about 1,440 small rows a day. Remove it by hand if needed: `delete from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'rps-arena-phase1-match-sweep') and end_time < now() - interval '7 days';` |

## 6. Acceptance test with two devices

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

Health check: `select public.rps_online_health();` The values `overdueMatches`, `playersInTwoActiveMatches` and `settlementFailures24h` should be 0. Old unfinished matches can make the second value higher. `overdueMatches` can be above 0 for a moment just before a sweep; check again after a minute.

## 7. Known limitations

- **Both browsers closed:** the background sweep settles an overdue round up to about one minute after its deadline. An abandoned match is therefore cancelled about 1 to 2.5 minutes after its current round opened, not at once. With a page open, rounds are settled at the deadline as before.
- **8 seconds after the result:** both players share one opening time. It counts from the first response that shows the result to a player. The other player learns of the result up to about one second later and sees correspondingly less than 8 seconds. A slow or lost response shortens the visible time further.
- **Move buttons close about 0.3 seconds before the deadline,** to leave time for the request. The server's deadline is exactly 10 seconds. A move that reaches the server later does not count, even if the player pressed in time.
- **Matches created before activation** never get a clock.

## 8. Verification record, 2026-12-16

The PO ran all steps on Supabase, Preview and Production by hand and reported these results. What was verified where:

| Verification | Where | Result |
|---|---|---|
| Automated unit tests, and database tests on a disposable local database | Local, before the merge | Passed |
| Database verification script and background sweep | The shared Supabase project, during the Preview stage | Passed |
| Manual gameplay, two devices | Preview | Passed |
| Manual gameplay, two devices | Production | Passed |

There are no automated end-to-end tests on Production.

### Database

| Item | Result |
|---|---|
| Migration `20261220000000_online_mvp_phase1_match_clock.sql` | Success |
| Verification script | `ALL PHASE 1 DATABASE CHECKS PASSED (15 checks)` |
| `match_clock` | `true`; `match_clock_resumed_at` = `2026-12-16T05:56:07.094598+00:00` |
| Versions | PostgreSQL 17.12, `pg_cron` 1.6.4 |

### Background sweep, steps D1 to D4 of Section 5

| Step | Result | Evidence |
|---|---|---|
| D1 Job | PASS | Job ID 1, `rps-arena-phase1-match-sweep`, `* * * * *`, `select public.rps_sweep_games();`, active, username `postgres` |
| D2 Runs | PASS, first run observed | Start `2026-12-16 07:22:00.111186+00`, end `2026-12-16 07:22:00.118404+00`, `succeeded`, `1 row`. At least one successful run was observed; a series of consecutive runs was not recorded |
| D3 Health | PASS for the critical indicators | See below |
| D4 Both browsers closed | PASS | See below |

**D3 values:** `matchClock` true, `overdueMatches` 0, `settlementFailures24h` 0, `timedOutRounds24h` 0, `activeTimedMatches` 0, `cancelledMatches24h` 1, `playersInTwoActiveMatches` 2.

- `playersInTwoActiveMatches`: two legacy matches were found, `d71c0971-dde7-4eed-ad6b-e117841679c2` and `98b18504-1d69-42c6-bdf2-4828cc873b04`. Both are `in_progress` with `clock_managed = false` and `round_deadline_at = NULL`, so the match clock does not manage them. They were not changed or deleted at that time; the Phase 2 cleanup cancelled them later (reported by the PO).
- `timedOutRounds24h`: this reading was taken before the individual timeout tests recorded below.
- `cancelledMatches24h`: match `e2097fc8-a117-4936-941c-8bfcefdd1e77`, `mutual_timeout`, events `match_created (request), round_retried (request), match_cancelled (request)`. Player requests cancelled it, **not** the background sweep.

**D4 test:** two test players started a match, made no move and closed both browsers. The database was read after the scheduled sweep.

| Match | `54f6ba10-5d68-4e99-ba78-657d549b8f09` |
|---|---|
| Created | `2026-12-16 07:26:34.067316+00` |
| Cancelled | `2026-12-16 07:28:00.047224+00` |
| Result | `cancelled`, `mutual_timeout`, `winner_seat` NULL |
| Events | `match_created (request), round_retried (sweep), match_cancelled (sweep)` |

This is the decisive evidence: the scheduled PostgreSQL job ended the match without either player opening the browser again.

### Gameplay on Preview

Manual tests with two devices. They are not automated end-to-end tests.

| Test | Result |
|---|---|
| Get Ready, 3 seconds, also for a rematch | PASS |
| Next Round, both press: opens after 2 seconds | PASS |
| Next Round, one or nobody presses: opens by itself within 8 seconds | PASS |
| Refresh and reconnect: countdown and match state recover | PASS |
| Individual timeout: the player without a move loses the round | **Manual Preview PASS – Database Verified** |
| Consecutive individual timeout: the second one in a row loses the match | **Manual Preview PASS – Database Verified** |
| First mutual timeout: the same round is replayed | PASS |
| Second mutual timeout: match cancelled, no winner, loser or W/D/L | PASS |
| Rematch: the new match starts with Get Ready | PASS |
| Win and loss final screens, W/D/L display | Checked |

### Individual timeout, database evidence

Both individual timeout tests were played in one match on Preview.

| Match | `7d6e38c1-dd7f-4bc0-bca0-1f67e638d1f8` |
|---|---|
| Created | `2026-12-16 07:52:10.33326+00` |
| Format | `best_of_3` |
| Result | `completed`, `end_reason` = `timeout`, `winner_seat` 1 |
| Round 1 | `timed_out_seat` = 2 |
| Round 2 | `timed_out_seat` = 2 |
| `timeout_events` | 2, shown on both round rows. The query counts the `round_timed_out` events of the whole match |

The Preview screenshots confirm the same result: the opponent locked in while P2 did not submit a move; after the first timeout P2 lost Round 1 (0–1); after the second one in a row P2 lost the match (0–2), with the correct message for two missed rounds.

### Production

| Item | Result |
|---|---|
| Merge | `feat/online-mvp-phase1-match-clock` into `main`, merge commit `04ca9bac3b76d23956773af52adaf577c944435f` |
| Vercel deployment | Environment Production, status Ready, branch `main`, commit `04ca9ba` |
| Website | Opened successfully; the homepage and `/online` returned HTTP 200 |
| Phase 1 in the deployed application | The `sync` and `ready` routes and the Get Ready UI were present (checked with read-only requests, without sign-in) |

Manual test of one Best of 3 match with two devices: **PASS**. Final result: You Win, 2–1.

| Round | Moves (viewer vs opponent) | Result |
|---|---|---|
| 1 | Paper vs Rock | Win |
| 2 | Paper vs Scissors | Loss |
| 3 | Paper vs Rock | Win |

The final result screen, the W/L/W history, Rematch, and Close Room & Back to Lobby were displayed correctly. Timeouts, cancellation and the background sweep were tested in the Preview stage and not repeated on Production.
