# RPS ARENA — Test Record

**Last updated:** 2026-12-17  
**Purpose:** the one place for test results and launch test status. Other documents link here and do not repeat results.  
**Launch status:** NOT READY. See [Roadmap, Public launch readiness](PROJECT_STATUS_AND_ROADMAP.md#public-launch-readiness).  
**Next test:** SEC-03, Avatar Upload rate limit.

## 1. Summary

One row in Sections 2 to 6 is one test case, and each case is counted once, in the environment where it was run.

| Group | Executed | PASS | FAIL | PARTIAL | NOT TESTED |
|---|---|---|---|---|---|
| Production acceptance (Section 2) | 6 | 6 | 0 | 0 | 23 |
| Production smoke and security checks (Section 3) | 12 | 12 | 0 | 0 | 0 |
| Supabase SQL (Section 4) | 9 | 9 | 0 | 0 | 0 |
| Preview (Section 5) | 9 | 9 | 0 | 0 | 0 |
| Manual and SQL tests, environment not confirmed (Section 6) | 8 | 8 | 0 | 0 | 0 |
| **Total** | **44** | **44** | **0** | **0** | **23** |

Local automated runs (Section 7) are **not** in these totals: each run repeats most tests of the run before it. The latest full run is LR-19: 1006 unit tests and 128 end-to-end tests, all passed.

**Status words.** PASS, FAIL and PARTIAL need a recorded result. NOT TESTED means that no result is recorded; it does not mean that the test failed.

**Evidence words.** "PO report" means that the PO gave or confirmed the result and the repository holds no output or screenshot of it. Screenshots are kept by the PO, not in this public repository.

## 2. Production acceptance tests

Environment: Production, by hand, with real accounts.

### Executed

| ID | Test | Preconditions | Execution | Expected | Actual | Status | Evidence | Date | Notes |
|---|---|---|---|---|---|---|---|---|---|
| SEC-01 | Room Code rate limit | Signed-in test account; DB-04 applied | Entered a non-existent Room Code 11 times within 60 seconds | At most 10 attempts per player in 60 seconds; the next is refused | Further attempts refused with "Too many attempts in a short time. Wait a minute, then try again." The Lobby kept working | PASS | PO screenshot | 2026-12-17 | Covers the limit only; other code errors are PR-05 |
| SEC-02 | Create Private Room rate limit | Same account as SEC-01; DB-04 applied | Pressed CREATE ROOM 11 times within 60 seconds | At most 10 new rooms per player in 60 seconds; the next is refused | Excess attempts refused with the same message as SEC-01. The Lobby kept working | PASS | PO confirmation of 11 attempts, and PO screenshot | 2026-12-17 | – |
| QM-01 | Quick Match rate limit | Signed-in account; DB-03 applied | Started 11 new searches in a short time | At most 10 new searches per player in 60 seconds; the 11th is refused | The 11th was refused with "Too many searches in a short time. Wait a minute, then try again." | PASS | PO report | Date not confirmed | – |
| QM-02 | Private Room while Quick Match is limited | QM-01 limit active | Created a Private Room | The room is created | The room was created | PASS | PO report | Date not confirmed | – |
| QM-03 | Quick Match after the limit | QM-01 limit active | Waited 60 seconds and searched again | The search starts | The search started | PASS | PO report | Date not confirmed | – |
| GP-01 | Best of 3 match with two devices | Phase 1 release `04ca9ba`; `match_clock` on | Played one full match | Both players see a correct result | 2–1 win. Result screen, W/L/W history, Rematch, and Close Room & Back to Lobby shown correctly | PASS | [Phase 1 Runbook, Section 8](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16) | 2026-12-16 | Before the Phase 2 room rules and Quick Match. The current version is GP-02 |

### Not tested yet

No actual result and no evidence exist for these cases. Their date is open.

| ID | Test | Preconditions | Planned execution | Expected | Actual | Status | Notes |
|---|---|---|---|---|---|---|---|
| SEC-03 | Avatar Upload rate limit | Signed-in test account with no uploads in the last 60 minutes | Upload an avatar 11 times within 60 minutes | 10 uploads succeed and the 11th is refused | – | NOT TESTED | **Next test.** The database limit passed with synthetic users in DB-04 (check OL-6). That does not prove the Production screen |
| SEC-04 | Real Google sign-in and the complete Online flow | Two Google accounts | Sign in, play, open the ranking, sign out, sign in again | Every step works with a real session | – | NOT TESTED | Signed-in accounts were used in SEC-01, SEC-02 and GP-01, but the full flow was not recorded as a test |
| SEC-05 | Supabase Auth settings | Dashboard access | Review providers, redirect URLs, and session settings | Only intended providers and URLs are allowed | – | NOT TESTED | Settings review |
| SEC-06 | Realtime private-channel configuration | Dashboard access | Check the setting, then try to join without rights | Only authorized players can join | – | NOT TESTED | – |
| SEC-07 | Broader security testing | Agreed scope | To be defined | To be defined | – | NOT TESTED | Beyond Section 3 and LR-19 |
| QM-04 | Quick Match: cancel a search | Signed-in account | Start a search and cancel it | The search ends; a new one can start | – | NOT TESTED | – |
| QM-05 | Quick Match: 3-minute timeout | No other player searching | Search for 3 minutes | The search expires; no match and no W/D/L | – | NOT TESTED | – |
| QM-06 | Quick Match: leave during a match | Two accounts in a match | One player leaves | That player loses by forfeit; the other wins | – | NOT TESTED | – |
| QM-07 | Quick Match: refresh, reconnect, disconnect | Two accounts | Refresh and disconnect while searching, paired and playing | Search and match recover. A paired player who is away for 15 seconds is dropped. Missed moves follow the match clock | – | NOT TESTED | – |
| PR-01 | Private Room: Host transfer | Two accounts in a room before the match | The Host disconnects for 15 seconds | The other player becomes Host with a new 30 seconds (PO-ON-26); the code stays the same | – | NOT TESTED | Passed locally: LR-16 |
| PR-02 | Private Room: reconnect and rejoin | Two accounts in a room | Return within 15 seconds; then stay away longer and rejoin | The seat is kept; after removal, Rejoin works if a seat is free | – | NOT TESTED | Passed locally: LR-16 |
| PR-03 | Private Room: expiry | Signed-in accounts | Wait alone in a room; stay in the room after a match | The room closes after 30 seconds in both cases. With two players before the match it does not close (PO-ON-27) | – | NOT TESTED | LR-16 tested the earlier 3-minute rule |
| PR-04 | Private Room: leave | Two accounts | Leave before, during and after a match | The room closes; leaving a running match is a forfeit | – | NOT TESTED | – |
| PR-05 | Invalid Room Code, other than the limit | Signed-in account | Enter a malformed code, an unknown code, and the code of a full room | A clear message for each; no room is entered | – | NOT TESTED | – |
| PR-06 | Private Room: automatic start, rematch, Return or Leave | Two accounts | Join, finish a match, accept a rematch, open the Lobby during a room | The match starts by itself; the rematch starts; the Lobby offers Return or Leave | – | NOT TESTED | From the open Phase 2 test; rematch on Preview is PV-09 |
| PR-07 | Rejoin only into the original room (Room Code reuse) | The fix is deployed and migration `20261226000000` is applied | Lose a seat and press Rejoin while the room is open; then again after the room has closed | First: back in the same room. Then: "This room is closed." and no other room opens | – | NOT TESTED | Before the fix, a code review on 2026-12-17 found that Rejoin could enter another room with the same code. Fixed and passed **locally**: LR-20. Not applied, not deployed. Waiting for a code to be reused is not practical on Production, because codes are random |
| RK-01 | Ranking after a real match | Two accounts; note W/D/L before | Finish a Quick Match and open the ranking; then finish a Private Room match | Both players' W/D/L change by exactly the Quick Match; the Private Room match changes nothing (Ranked Mode, 2026-12-21) | – | NOT TESTED | Passed locally: LR-18 |
| GP-02 | Two accounts on the current version, and concurrency | Two accounts and devices | Play a Private Room and a Quick Match game; act at the same moment | Both players always see the same result | – | NOT TESTED | GP-01 covers one earlier match only |
| OPS-01 | Mobile devices | Real iOS and Android phones | Play the main flows | Layout and play work | – | NOT TESTED | Browser tests use a simulated phone size |
| OPS-02 | Load and performance | Agreed target; not on real player data | To be defined | To be defined | – | NOT TESTED | – |
| OPS-03 | Backup and restore | Plan and backups confirmed | Restore into a separate project | Data and functions are complete | – | NOT TESTED | Open items are in the [Roadmap](PROJECT_STATUS_AND_ROADMAP.md) |
| OPS-04 | Supabase and Vercel cost alerts and limits | Dashboard access | Review and set alerts | Alerts reach the PO | – | NOT TESTED | Settings review |
| OPS-05 | Vercel Firewall and IP rate limiting | Dashboard access | Check what the plan offers | A recorded decision | – | NOT TESTED | Feasibility review |

## 3. Production smoke and security checks

Environment: Production, **without signing in**. These are technical checks, not user acceptance tests; who ran them is not recorded. They are **not** end-to-end tests of Online play: real Google sign-in and every signed-in flow are outside them (SEC-04, GP-02).

Common to all rows: no account needed. Evidence: reported to the PO, no output in the repository. Date not recorded.

| ID | Test | Execution | Expected | Actual | Status | Notes |
|---|---|---|---|---|---|---|
| PS-01 | Home page | Open the page | It loads | Loaded | PASS | – |
| PS-02 | Computer Mode | Open the mode | It loads | Loaded | PASS | – |
| PS-03 | Online login page | Open the page | It loads | Loaded | PASS | – |
| PS-04 | Ranking page | Open the page | It loads | Loaded | PASS | Not a check of the numbers; see RK-01 |
| PS-05 | Protected pages | Open Profile, Room and Match signed out | Sign-in is required | Sign-in was required | PASS | – |
| PS-06 | Security headers and CSP | Read the response headers | Present | Present | PASS | – |
| PS-07 | Blocked resources and console errors | Watch the browser console | None | None | PASS | Only pages opened in this test |
| PS-08 | Google login button | Press the button | Google authentication opens | It opened | PASS | Sign-in was not completed; see SEC-04 |
| PS-09 | Authentication cookie | Read the cookie attributes | Includes `Secure` | Included | PASS | – |
| PS-10 | Write APIs signed out | Call 10 write APIs | 401 | 401 from all 10 | PASS | – |
| PS-11 | Write APIs with a foreign or missing Origin | Call 10 write APIs | 403 | 403 from all 10 | PASS | – |
| PS-12 | Oversized JSON | Send an oversized body | 400 | 400 | PASS | The limit is 16 KB |

Earlier release checks on 2026-12-16 also passed and are not counted again: [Phase 1](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16) and [Phase 2, 70 automated tests](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md).

## 4. Supabase SQL migrations and verification

Environment: the shared Supabase project `rps-arena-dev`. Preview and Production use the same project. The PO runs the SQL by hand.

The verification scripts use synthetic users and **always roll back their own test data**. "Rolled back intentionally" in a result means that. The migrations stay applied.

| ID | Test | Preconditions | Execution | Expected | Actual | Status | Evidence | Date | Notes |
|---|---|---|---|---|---|---|---|---|---|
| DB-01 | Phase 1 match clock | – | Migration `20261220000000`, then its verification | All checks pass | `ALL PHASE 1 DATABASE CHECKS PASSED (15 checks)` | PASS | [Phase 1 Runbook, Section 8](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16) | 2026-12-16 | – |
| DB-02 | Background sweep, steps D1 to D4 | DB-01 | Scheduled the job; closed both browsers during a match | The job ends the match without a browser | Job active, first run succeeded; match cancelled by the sweep | PASS | Same as DB-01 | 2026-12-16 | A series of runs was not recorded |
| DB-03 | Quick Match rate limit | Quick Match migration, approved by the PO | `20261225000000_quick_match_rate_limit.sql`, then its verification | 6 checks pass | `ALL QUICK MATCH RATE LIMIT CHECKS PASSED (6 checks) — rolled back intentionally`; values after it: true, true, true | PASS | PO report | Date not recorded | Applied by hand. Says nothing about the main Quick Match script, see below |
| DB-04 | Online rate limits: room codes, new rooms, avatar uploads | DB-03; approved by the PO | `supabase/proposals/online-rate-limits/1_migration.sql`, then `2_verification.sql` | 6 checks pass | `ALL ONLINE RATE LIMIT CHECKS PASSED (6 checks) — rolled back intentionally` | PASS | PO report | Date not recorded | Applied by hand. `3_rollback.sql` was **not** run. The file is not in `supabase/migrations/`, see below |
| DB-05 | WS-03C match resolution | WS-03A and WS-03B migrations | Migration, then verification | 13 checks pass | 13/13 | PASS | [Architecture Status](ARCHITECTURE_STATUS.md) | Date not recorded | WS-04 replaced the function it tests |
| DB-06 | WS-04 Best of 3, Best of 5 and Tie-break | WS-03C | Migrations, then verification | 15 checks pass | 15/15 | PASS | PR #10; [Architecture Status](ARCHITECTURE_STATUS.md) | 2026-12-11 | Run again after WS-05, same result |
| DB-07 | WS-05 rematch | DB-06 | Migration, then verification | 7 checks pass | 7/7 | PASS | [Architecture Status](ARCHITECTURE_STATUS.md) | 2026-12-11 | – |
| DB-08 | Public leaderboard | WS-08 | Migration `20261218000000`, then checks of function permissions and hashes | As designed | As designed | PASS | PR #19 | 2026-12-15 | – |
| DB-09 | Phase 2 room lifecycle | DB-01 | Migration `20261221000000`, then `phase2_room_lifecycle_verification.sql` | All checks pass | Verification OK | PASS | PO report | 2026-12-16 | The number of checks was not reported. Run with the 3-minute room times valid then |

**NOT CONFIRMED: the main Quick Match verification,** `quick_match_verification.sql`. There is not enough evidence that it was run on Supabase, so it is not verified and not counted. Quick Match is in use on Production, but neither that nor DB-03 proves this script's checks.

**Not in the standard migration path:** the limits of DB-04 exist on the shared project, but their file in `supabase/proposals/online-rate-limits/` is outside `supabase/migrations/`. A new database built from that directory would not have them. The Quick Match limit of DB-03 is in the directory.

**Not applied yet:** `20261226000000_room_rejoin_identity.sql` (PR-07). Its verification has passed locally only (LR-20).

**Reported, without enough detail to count:**

- Row level security is on for `rps_matches`, `rps_match_players` and `rps_match_moves`, and direct SELECT is denied for `anon` and `authenticated`. No run is recorded.
- WS-06 core objects verified. The repository records only the local run LR-08.
- `storage.allow_any_operation` and `allow_only_operation` exist, and `authenticated` may execute them. The shared avatar migration refuses to run without the first one.

These do not show that every Supabase security property was verified.

## 5. Preview tests

Environment: Vercel Preview with the shared Supabase project. By hand, two devices, 2026-12-16, before the Phase 1 release. Precondition for all: `match_clock` on. Evidence for all: [Phase 1 Runbook, Section 8](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md#8-verification-record-2026-12-16). Not repeated on Production.

| ID | Test | Execution | Expected | Actual | Status | Notes |
|---|---|---|---|---|---|---|
| PV-01 | Get Ready | Start a match | 3-second countdown for both | As expected | PASS | – |
| PV-02 | Next Round, both press | Both press | Opens after 2 seconds | As expected | PASS | – |
| PV-03 | Next Round, one or nobody presses | Wait | Opens by itself within 8 seconds | As expected | PASS | – |
| PV-04 | Refresh and reconnect in a match | Reload during play | Countdown and match recover | As expected | PASS | – |
| PV-05 | One player misses a move | Do not play one round | That player loses the round | As expected | PASS | Also confirmed in the database |
| PV-06 | The same player misses two in a row | Do not play two rounds | That player loses the match | As expected | PASS | Also confirmed in the database |
| PV-07 | Both miss a move | Nobody plays | The round is replayed | As expected | PASS | – |
| PV-08 | Both miss the replay too | Nobody plays again | Match cancelled; no winner, no W/D/L | As expected | PASS | – |
| PV-09 | Rematch | Accept a rematch | New match starts with Get Ready | As expected | PASS | – |

## 6. Manual and SQL tests, environment not confirmed

Environment: **Not confirmed** for every row. The results and numbers are as reported, but no evidence shows whether they were run locally, on Preview or on Production.

| ID | Test | Preconditions | Execution | Expected | Actual | Status | Evidence | Date | Notes |
|---|---|---|---|---|---|---|---|---|---|
| DV-01 | WS-03A match foundation | Two players and a third user | Started matches in full and incomplete rooms, twice, and as a third user | 409 for an incomplete room; same match on a repeated start; third user refused | 409; same match ID; 404 `MATCH_NOT_FOUND` | PASS | PO report | Date not recorded | Reported as "100%", without a number of checks |
| DV-02 | First real match, two devices | WS-03 | Played one match and refreshed | Same result for both; recovery after refresh | As expected | PASS | [Architecture Status](ARCHITECTURE_STATUS.md) | Date not recorded | Single Round |
| DV-03 | WS-04 match and Tie-break, two players | DB-06 | Cases TC01 to TC07, with refresh and simultaneous moves | All pass | All passed | PASS | PR #10 | 2026-12-11 | – |
| DV-04 | WS-05 rematch, two devices | DB-07 | Request, accept, decline, cancel, refresh | Both open the same new match | As expected | PASS | [Architecture Status](ARCHITECTURE_STATUS.md) | 2026-12-11 | – |
| DV-05 | Default avatar | Real account | Looked at the default avatar | The approved mark is shown | Shown | PASS | PR #23 | 2026-12-16 | Checked by the PO |
| DV-06 | WS-07A.2 avatar storage, SQL | – | `ws07a2_verification.sql` | 15 checks pass | 15/15 | PASS | PO report; the script has 15 checks | Date not recorded | PR #16 records "Gate B: PASS" |
| DV-07 | Shared avatar reading, SQL | DV-06 | `shared_avatar_read_verification.sql` | 11 checks pass | 11/11 | PASS | PO report; the script has 11 checks | Date not recorded | – |
| DV-08 | WS-08 leaderboard, SQL | DV-07 | `ws08_verification.sql` | 12 checks pass | 12/12 | PASS | PO report; the script has 12 checks | Date not recorded | After an approved one-line fix of the script |

## 7. Local automated runs

Environment: a developer machine, **not Production**. Databases were local and disposable; browser tests used a stand-in for sign-in. Every run below passed. They are historical and were not repeated for this document. Do not add the numbers together.

"Checks" means type check, lint and production build.

| ID | Work | Result | Date | Evidence | Limits |
|---|---|---|---|---|---|
| LR-01 | Landing V3 | Unit 145/145; end-to-end 62/62; lint and build | 2026-12-09 | PR #7 | – |
| LR-02 | Computer Mode v1.0 | Unit 197; end-to-end 108; lint and build | 2026-12-10 | PR #8 | The PO also accepted all four modes by hand |
| LR-03 | WS-03B hidden moves | Unit 69/69; type check and lint | Date not recorded | PO report | SQL and real simultaneous moves were not tested then; later covered by DB-05 and DV-03 |
| LR-04 | Online milestone (WS-03) | Online 108/108; Computer Mode 91/91; checks | Date not recorded | [Architecture Status](ARCHITECTURE_STATUS.md) | – |
| LR-05 | WS-04 Best of 3 and 5 | Unit 331/331; checks | 2026-12-11 | [Architecture Status](ARCHITECTURE_STATUS.md) | – |
| LR-06 | WS-04 Tie-break | Unit 343/343; end-to-end 122/122; checks | 2026-12-11 | PR #10 | – |
| LR-07 | WS-05 rematch | Unit 371/371; end-to-end 124/124; SQL 7/7 and WS-04 15/15; checks | 2026-12-11 | PR #11 | – |
| LR-08 | WS-06 leaving a room | Unit 397/397; end-to-end 126/126; SQL 6/6, WS-05 7/7, WS-04 15/15; checks | 2026-12-11 | PR #12 | – |
| LR-09 | Profile and brand | Unit 693/693; type check and lint | 2026-12-14 | PR #14, #15, #16 | Three runs with the same count; build recorded for #15 only |
| LR-10 | WS-08 API | Unit 741/741; checks | 2026-12-14 | PR #17 | Supabase was simulated |
| LR-11 | WS-08 ranking page | Unit 767/767; checks | 2026-12-15 | PR #18 | Supabase was simulated |
| LR-12 | Web validation (W2) | Unit 778/778; end-to-end 128/128, twice; checks | 2026-12-15 | PR #20 | Later fixes: 88/88 focused tests only |
| LR-13 | WS-09 presence and Lobby polish | Online unit 636/636, then 641/641; checks | 2026-12-15 | PR #21, #22 | Full suite not run |
| LR-14 | Default avatar | Unit 840; browser 76; checks | 2026-12-16 | PR #23 | Game browser tests not run |
| LR-15 | Phase 2 before the merge | Unit 896/896; end-to-end 128/128; checks | 2026-12-16 | [Phase 2 Implementation](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md) | – |
| LR-16 | Phase 2 with two browsers | Passed: start, reconnect, removal, Host transfer, Rejoin, expiry, rematch, Return or Leave | 2026-12-16 | Same as LR-15 | With the 3-minute room times valid then |
| LR-17 | Local migrations (PGlite) | 12/12 migrations applied | Date not recorded | PO report | The repository has 21 migrations now |
| LR-18 | Public Launch Readiness | Unit 966/966; one end-to-end file 20/20 after a fix; room lifecycle 16/16; ranking 8/8; checks | Date not recorded | PO report; commit `7c35fb6` (2026-12-17) | Also covered disconnect, reconnect, Host transfer, rejoin, expiry, forfeit and the match lifecycle with a local database and browsers |
| LR-19 | Web Security Baseline | Unit 1006/1006; end-to-end 128/128; browser security 32/32; checks | Date not recorded | PO report; commit `f77a225` (2026-12-17) | Browser security covered access to other players' data, forged results, framing and CSP. Its 32 browser tests are not in the repository |
| LR-20 | PR-07, Rejoin only into the original room | Unit, 5 targeted files: 183/183; type check; lint of the changed files. SQL: rejoin 7/7, Phase 2 room lifecycle 16/16, online rate limits 6/6; the rollback restores the schema | 2026-12-17 | `supabase/tests/room_rejoin_verification.sql`; `online-auth-rooms.test.ts`, `online-room-lifecycle.test.tsx` | SQL on PGlite (PostgreSQL 19), not on the PostgreSQL 17 of Supabase, and without parallel connections. Check RJ-6 first repeats the old request and gets into the other room, then shows that Rejoin is refused. Full suite, build and browser tests not run |

## 8. Keeping this record

- Record a result in its existing row: actual result, status, evidence and date. Then update Section 1.
- Add a row only for a new test case. A failed test that passes later keeps both dates in Notes.
- Write "Date not recorded" instead of guessing. Never record room codes of open rooms, account names or email addresses.
