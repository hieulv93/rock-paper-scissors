# Admin Dashboard — Phase 1

**Status:** MERGED to `main` in PR #27 (merge commit `15ca64c`). The PO reports that migration `20261228000000_admin_dashboard.sql` has been applied on Supabase Hosted and the first Admin granted; that run was done by the PO, not by this branch. F-02 and F-03 are described in section 6.
**Authority:** PO decisions PO-AD-01 to PO-AD-09 (2026-12-24) in the [Product Decision Register](../../PRODUCT_DECISION_REGISTER.md#admin-dashboard-decisions--po-approved-2026-12-24).

## 1. Scope

| Area | Phase 1 |
|---|---|
| Admin access control | Implemented |
| Layout: sidebar, overview, KPI cards, time charts, filter Today / 7 Days / 30 Days / All Time, loading, empty and error states, desktop and tablet | Implemented |
| User Analytics | Implemented (see definitions) |
| Game Analytics (Online matches) | Implemented |
| Live Monitoring (from game records) | Implemented |
| Traffic, Computer Mode tracking | Deferred (PO-AD-08); listed on the page as "Not tracked yet" |
| Platform (iOS, Android), Geography | Not in Phase 1 (PO-AD-09) |

## 2. Security design

- **Admin role:** table `public.rps_admins (rps_user_id → rps_users.id, granted_at, note)`. It is keyed by the stable RPS User ID (PD-12), never by e-mail or provider. RLS is on with **no policy**. Every privilege of `public`, `anon` and `authenticated` is revoked, so no client can read or write it, through PostgREST or any other way.
- **Granting Admin:** only the PO, in the SQL Editor ([admin_bootstrap.sql](../../../supabase/operations/admin_bootstrap.sql)). There is no API, RPC, page or client code that grants or revokes Admin, and no Admin e-mail is in the code.
- **`rps_is_admin()`:** SECURITY DEFINER, `search_path = ''`, STABLE. It reuses `rps_current_user_id()`, so the WS-01 identity checks apply: an unmapped or broken identity is never Admin. No client role may EXECUTE it.
- **`rps_admin_dashboard(p_range)` and `rps_admin_live()`:** SECURITY DEFINER, `search_path = ''`, STABLE, read only.
  - **Admin check first:** the first statement checks Admin and raises `ADMIN_REQUIRED` before any row is read.
  - **EXECUTE:** granted to `authenticated` only. `anon` gets "permission denied", and `service_role` has no grant.
  - **What they return:** counts only. No names, e-mails, room codes, moves, presence keys or per-player rows.
- **App:**
  - **No service-role key:** `/admin` calls the two functions with the signed-in player's own session cookie.
  - **Signed out:** redirected to the Online sign-in with `next=/admin…`.
  - **Not an Admin:** a signed-in player who is not an Admin, or any visitor while the migration is not applied, gets Next.js "page not found". Nothing Admin-specific is rendered: the shared layout and the loading skeleton are blank.
  - **Status code:** because the page streams inside `<Suspense>` (Cache Components), "not found" keeps HTTP status 200 with a `noindex` tag. That is a Next.js limitation; the data is protected by the database either way.
- **Return path:** `safeNextPath` accepts `/admin`, `/admin/…` and `/admin?…` in addition to the Online area. All earlier checks stay (same origin, no `//`, no `\`, no control characters), and look-alikes such as `/administrator` are refused. Returning to `/admin` grants nothing.
- **Proxy:** `/admin/:path*` is added to the matcher so that the session refreshes there. Computer Mode routes are still not matched.
- **Not changed:**
  - Google and Facebook login, the identity guard and `rps_resolve_identity`;
  - every existing table, function, grant and policy;
  - the Landing page and Computer Mode.

## 3. KPI definitions and data source

Time zone **Asia/Ho_Chi_Minh** (PO-AD-06). Periods:
- **Today:** since local midnight.
- **7 Days and 30 Days:** the last 7 or 30 local calendar days, today included.
- **All Time:** everything.

Chart buckets are per hour (Today), per day (7 and 30 days), and for All Time per day, week or month, depending on the time since the first record. **No account is excluded** (PO-AD-07).

| KPI | Definition | Source |
|---|---|---|
| Registered Users | All RPS users, all time. An RPS user is created at the first successful Online sign-in | `rps_users` |
| New Registered Users | RPS users created in the period | `rps_users.created_at` |
| Players in Online matches | Distinct players seated in an Online match that was created in the period and has started | `rps_matches` + `rps_match_players` |
| Online matches / Completed / Cancelled / In progress | Online matches created in the period, by their current status. In progress = `ready` or `in_progress`; never counted as results | `rps_matches.status` |
| Completion rate | completed ÷ (completed + cancelled); a dash when no match has ended | `rps_matches` |
| Won by a player / Draws | Completed matches only: one with a winner gives 1 win and 1 loss, a draw gives 2 draw results | `winner_seat` |
| End reasons | Completed matches: played to the end / a player left / move timeouts | `end_reason` |
| By mode | Quick Match, Private Room | `source_type` |
| Match format | Single Round, Best of 3, Best of 5 (all matches in the period) | `match_format` |
| Players in rooms, matches or the queue (live) | Distinct players in an active room, in a live match or in an active Quick Match search. **Not presence**, and never called "online players" | see the next rows |
| Open Private Rooms (live) | Rooms that are `waiting` or `full` and whose expiry is still ahead or whose match is live | `rps_rooms` |
| Live matches (live) | `ready` or `in_progress` and managed by the match clock | `rps_matches` |
| Quick Match searches (live) | `searching` or `paired` with their expiry still ahead | `rps_matchmaking_requests` |
| Waiting for clean-up (live) | Rooms past their expiry that are not yet closed by the sweep, and old matches without the match clock. Shown apart, never counted as live | as above |

How the data is read:
- One aggregate call per section group (dashboard plus live, in parallel), computed in PostgreSQL. No rows reach the browser or the server.
- The migration adds indexes on `rps_users.created_at` and `rps_matches.created_at`.

### Not available, and why

| Metric | Reason | What it would need |
|---|---|---|
| Website visits, unique visitors, traffic sources, access times | No tracking exists. The Privacy Policy says no analytics trackers are used | A PO decision, a Privacy Policy change and an event table or a provider (PO-AD-08) |
| Computer Mode matches and game plays | Computer Mode is client-only and records nothing | Event tracking, against the offline-first rule (PO-AD-08) |
| Logins over time | Only the first sign-in is stored | A login event |
| Online presence | Realtime Presence is ephemeral | A presence sampler (new design) |
| Platform, geography | Everything is Web; no location data exists | A schema change, then mobile clients (PO-AD-09) |
| Quick Match search history over 7 days, lifecycle events over 30 days | Deleted by the sweep | A retention decision |

## 4. Files

| File | Purpose |
|---|---|
| `supabase/migrations/20261228000000_admin_dashboard.sql` | Table, functions, grants, indexes, postconditions |
| `supabase/operations/admin_dashboard_rollback.sql` | Removes exactly what the migration adds (and the Admin list) |
| `supabase/operations/admin_bootstrap.sql` | PO only: grant the first Admin; how to revoke or list Admins |
| `supabase/operations/admin_test_account_candidates.sql` | Read-only list of accounts that may be test accounts, for the PO to confirm |
| `supabase/tests/admin_dashboard_verification.sql` | Rolled-back verification: privileges, refusals, KPI changes, time zone, live |
| `supabase/tests/local/admin_dashboard_local.sh` | Runs everything above on a disposable local PostgreSQL |
| `src/app/admin/*`, `src/features/admin/*` | The page, data access (`server-only`), parsers, chart and styles |
| `src/features/online/redirect.ts`, `src/proxy.ts` | `/admin` return path and session refresh |

## 5. Rollout (each step needs PO approval)

*Completed: Phase 1 was merged in PR #27 (`15ca64c`) and is part of the Production baseline `b3a934f`; the PO applied the migration on Supabase Hosted and granted the first Admin. The steps are kept as the record of how it was rolled out.*

1. **Review** this branch, then commit and open a PR.
2. **Apply the migration** in the SQL Editor (as postgres). The migration's own postconditions must pass.
3. **Run the verification** `supabase/tests/admin_dashboard_verification.sql`. It must end with `ALL ADMIN DASHBOARD CHECKS PASSED` (rolled back). Run it at a quiet time: it briefly holds the Quick Match queue.
4. **Grant the first Admin** with `admin_bootstrap.sql` (Steps 1–3 in the file).
5. **Merge and deploy.** Until then, Production has no `/admin` route. Without the migration, `/admin` answers "page not found" to everybody.
6. **Check Production:**
   - signed out → sign-in → back on `/admin`;
   - the Admin sees the dashboard;
   - a second, non-Admin account gets "page not found".
7. **Review test accounts:** run `admin_test_account_candidates.sql` and decide which accounts are test accounts. Excluding them from KPIs would be a separate change.

The order of steps 2 and 5 is free: neither breaks the other.

Rollback: `admin_dashboard_rollback.sql`. It deletes the Admin list too, so record it first.

## 6. F-02 and F-03: the Admin's email and the user directory

**Status:** **in Production.** Merged in PR #28 (merge commit `b3a934f`, the Production baseline). Migration `20261229000000_admin_user_directory.sql` was first tested on a disposable local PostgreSQL, then applied on Supabase Hosted by the PO; the PO reports that the hosted verification UD-1 to UD-11 passed. (Before the merge this section said "on branch `feat/admin-user-directory`, not committed … NOT applied to Supabase Hosted"; that is no longer the case.)

- **F-02:** the sidebar of every Admin page shows "Signed in as <email>" above Sign out. The email is the Auth user's, from `auth.getUser()` on the server (`admin-session.ts`, `server-only`), trimmed; a missing or blank email shows "Email not available". Nothing else of the session reaches the page.
- **F-03:** `/admin/users`, read only: RPS User ID, email and registration time, newest first, 25 per page, with a search by email (case-insensitive "contains", trimmed; `%`, `_` and `\` are ordinary characters).
- **`rps_admin_list_users(p_search, p_limit, p_offset)`:** SECURITY DEFINER, `search_path = ''`, STABLE. It checks `rps_is_admin()` before reading any row (`ADMIN_REQUIRED` otherwise), refuses a page size outside 1–50, a negative offset and a search over 254 characters, and returns only `rpsUserId`, `email` and `registeredAt` per row. EXECUTE: `authenticated` only. No table privilege changes; the postconditions check that `anon` and `authenticated` cannot read `rps_admins`, `rps_user_identities` or `auth.users`.
- **Email rule:** the email shown is `auth.users.email` of the user's earliest linked identity that has one (`linked_at`, then provider name). The search covers the emails of all the user's identities. One row per RPS user; no email at all shows "No email".
- **Known exposure (accepted for this release):** the search uses GET (`/admin/users?q=…`), so a search text can appear in the browser history and in Vercel request logs. Only Admins can use the search, and the `strict-origin-when-cross-origin` Referrer-Policy sends other sites the origin only, never the path or query. The sign-in return path never carries the search. Vercel log settings are unchanged.
- **Rollout** (completed as described in the Status above):
  1. Apply the migration in the SQL Editor (as postgres); its postconditions must pass.
  2. Run `supabase/tests/admin_user_directory_verification.sql`; it must end with `ALL ADMIN USER DIRECTORY CHECKS PASSED` (rolled back).
  3. Then deploy. Before the migration, `/admin/users` answers "page not found" (and the server logs a warning); `/admin` is unaffected.
- **Rollback:** `supabase/operations/admin_user_directory_rollback.sql` removes only the function.

## 7. Platform perspectives: Overall | Web | Android (2026-12-25, not committed)

**Status:** Web UI only; no database, RLS, RPC or migration change. Not deployed.

- **Selector:** "Overall | Web | Android" at the top of `/admin`, before the period filter. The choice is in the URL (`?platform=web` or `?platform=android`; Overall is the default and is left out) and is kept when the period changes, and the other way round. Unknown values fall back to Overall (`admin-platform.ts`).
- **Authorization unchanged:** every perspective makes the same two Admin calls first; a refusal or a missing function is still "page not found", and a signed-out visitor is sent to the sign-in with the perspective in the return path.
- **Overall:** a "Key figures" row (Registered users, New users, Completed matches, Live matches) above the existing sections, which are unchanged. A figure whose answer failed shows "—" and "Not available", never 0. Overall counts every record once; nothing is excluded, split or guessed.
- **Sidebar:** Overall lists every section as before. Web and Android render none of those sections, so the sidebar shows only Overview and User directory (`AdminFrame sectionLinks={false}`); `/admin/users` keeps its full sidebar.
- **Web and Android:** no figures. No table or function records the platform of an account, a match seat, a room or a Quick Match search: Web and the Android app sign in to the same project and call the same functions with the player's session. The view says so, lists the metrics that cannot be segmented and links back to Overall.
- **What segmentation would need (separate PO approval):** a platform value recorded by the backend when an account, a match seat, a room and a Quick Match search are created, an agreed way for each client to declare it, and the Android app sending it. Records made before that stay "platform unknown" and count in Overall only.
- **Phones:** below 480 px the key figures stack, the platform hints are hidden and sections and table cells are narrower, so the "By mode" table no longer scrolls sideways.
- **Tests:** `tests/unit/admin-dashboard.test.tsx`, "Platform perspectives" block.

## 8. Visual layout of Overall (2026-12-25, not committed)

**Status:** Web UI only; same two Admin calls and the same fields; no database, RLS, RPC or migration change. Not deployed.

| Block | Content | Source field |
|---|---|---|
| Key metrics (4 cards, one row on desktop) | Registered users, New users, Completed matches, Live matches | `users.registeredTotal`, `users.newInPeriod`, `matches.completed`, live `matches.ready + inProgress` |
| User growth (left) | Columns per bucket of the period (hour for Today, day for 7 and 30 days, day/week/month for All Time) | `series[].newUsers` |
| Match activity (right) | Completed matches per bucket, grouped by the time each match was created | `series[].matchesCompleted` |
| Match mode distribution (left) | Donut of Quick Match (Ranked) and Private Room (Casual) with counts and shares, and the by-mode status table | `matches.bySource` |
| Online activity (right) | Players in rooms, matches or the queue; live matches by stage; open rooms; Quick Match searches; players in Online matches in the period | live answer; `users.matchParticipantsInPeriod` |
| Match details | Created / cancelled / in progress / completion rate; results and end reasons; formats | `matches.*` |
| Not tracked yet | Closed panel, opened on demand | — |

- Each figure appears once: the Users KPI cards and the "Players in Online matches" chart of the previous layout are removed (their figures are in Key metrics and Online activity); the series `matchParticipants`, `matchesCreated` and `matchesCancelled` stay in the answer and are not drawn.
- The donut is an SVG component (`donut-chart.tsx`); no chart dependency was added. Empty periods show the empty texts; a failed answer shows the section error or "—", never 0.
- Desktop: key metrics in one row and two panels per row; below 760 px the panels stack; below 480 px the key metrics stack too.

## 9. Simplified content and Vietnamese Admin UI (PO request 2026-12-25, not committed)

**Status:** Web UI only; same two Admin calls, same fields and KPI definitions; no database, RLS, RPC or migration change. Not deployed.

- **Kept:** the four key metrics; User growth (`newUsers`); Match activity, titled "Trận hoàn thành theo ngày tạo trận" (per hour for Today), with the note that matches are grouped by creation time, not completion time; the mode donut (`bySource` totals); Online activity: players in rooms, matches or the queue, open Private Rooms, Quick Match searches, and the players of the period; Match details: matches created, cancelled, completion rate and how completed matches ended (`endReasons`); "Chưa được theo dõi", closed by default.
- **Removed as low value or repeated:** the by-mode status table, the live-matches-by-stage split, the in-progress count, the results table (decided, draws, player results) and the match-format table. Their fields stay in the database answer.
- **Vietnamese:** every visible Admin text (sidebar, header, platform and period selectors, KPIs, charts, donut, tables, Online activity, details, loading, error, empty and unavailable states, Refresh, Sign out, the user directory and its search). Numbers use the Vietnamese style (1.234; 87,5%), dates dd/mm/yyyy. Kept in English: the RPS ARENA Admin brand, "Online", the in-game mode names Quick Match and Private Room in brackets next to the Vietnamese names, "Email" and "RPS User ID", and server log keywords.
