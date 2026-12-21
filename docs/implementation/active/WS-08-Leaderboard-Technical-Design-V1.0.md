# WS-08 – Leaderboard
## Technical Design V1.0

**Workstream:** WS-08 – Leaderboard  
**Document type:** Technical Design  
**Version:** 1.0  
**Status:** PO APPROVED — Official Technical Design Baseline  
**Date:** 2026-12-14  
**Target:** Online players only  
**Amended:** 2026-12-15 — avatar object names (Sections 8.3–8.5, 9.1, 9.4, 9.5, 12, 13, 16 and 17); 2026-12-21 — Ranked Mode, Quick Match only (Sections 2.2, 3, 5.1–5.3 and 17)

> **Amendment 2026-12-21 (PO decision, Ranked Mode / F-01). This changes the eligibility rule approved on 2026-12-14.**
>
> | | Approved 2026-12-14 | Now |
> |---|---|---|
> | Matches counted by both Leaderboard RPCs | Every completed Online match (any `source_type`) | Completed Quick Matches only (`source_type = 'quick_match'`) |
> | Private Room | Counted | Casual: never counted (W/D/L, eligibility, rank), rematches included |
> | Direct Challenge | Counted | Not counted |
>
> Unchanged: the 10-match threshold, Draws as valid results, competition ranking, the order Wins DESC → Draws DESC → Losses ASC (equivalent to Wins → Draws → Wins − Losses), all-time period, response contracts, avatar keys, pagination and access. Implemented by `20261227000000_ranked_quick_match_leaderboard.sql`; the database follows it once the PO applies that migration.

> **Amendment 2026-12-15 (PO decision, WS-09 security fix). This changes the design approved on 2026-12-14.**
>
> | | Approved 2026-12-14 | Now |
> |---|---|---|
> | Another player's avatar in `rps_get_online_leaderboard` | Storage object name, accepted as visible to clients | Opaque avatar key; the object name is never returned |
> | Service-role key | Not allowed | Allowed on the server for one purpose: resolving avatar keys to object names |
>
> Unchanged: ranking, pagination, `currentPlayer` and all other fields; signing with the caller's session; the 15-minute TTL; the private bucket; owner-only upload, replacement and deletion; the caller's own object names in the profile and upload RPCs; default avatars for guests.
>
> The amendment takes precedence over the same rules in the WS-08 Implementation Plan V1.0 (WP-03 and execution rule 8) and in Technical Design V1.1, which is not on `main`. The database follows it once `20261219000000_ws09_online_presence.sql` is applied; until then the RPC still returns the object name.

---

## 1. Purpose

WS-08 introduces an all-time Leaderboard for RPS ARENA Online players. It ranks players using their completed Online match outcomes (since the 2026-12-21 amendment: completed Quick Matches only) and exposes personal statistics to authenticated Online players.

The implementation must reuse the existing Online identity, match, profile, and Supabase architecture. Computer Mode remains independent of authentication, network services, and the database.

This document defines the product rules already confirmed by the PO and the technical contract required for implementation.

## 2. Scope

### 2.1 In scope

- All-time Online Leaderboard.
- Ranking by Wins, Draws, and Losses, in that priority order.
- Minimum of 10 eligible completed Online matches for an official rank (since 2026-12-21: Quick Matches only).
- Personal statistics for players below the threshold.
- Personal rank displayed even when outside the current page.
- Competition ranking.
- Pagination.
- Display Name and avatar.
- Legacy Match Draw compatibility.
- Forfeit result handling.
- Server-side aggregation and authorization.

### 2.2 Out of scope

- Computer Mode statistics.
- Quick Match or public matchmaking. *(Superseded 2026-12-21: Quick Match now exists and is the only Ranked mode; matchmaking itself remains outside WS-08.)*
- Private Room and Direct Challenge statistics on the Leaderboard (Casual / not ranked, amendment 2026-12-21).
- Weekly, monthly, seasonal, regional, or friends-only Leaderboards.
- Spectators, chat, and social features.
- One-person-one-account verification.
- Anti-farming controls beyond the PO-approved V1 policy.
- Rewards, monetization, or profile search.

Computer Mode does not write Online match records and must not be coupled to this workstream.

## 3. Confirmed PO Decisions

| ID | Decision | Confirmed value |
|---|---|---|
| PO-WS08-01 | Who can view the Leaderboard? | Signed-in Online players only. Changed by PO 2026-12-15: guests may view the ranked list through the separate anon-only `rps_get_public_leaderboard`; Sections 8.2 and 9 still apply to `rps_get_online_leaderboard` and avatars |
| PO-WS08-02 | Players per page | 25 by default; maximum 50 |
| PO-WS08-03 | Personal statistics below 10 matches | Visible, but no official rank |
| PO-WS08-04 | Show personal position outside current page | Yes |
| PO-WS08-05 | Tie handling | Competition ranking |
| PO-WS08-06 | Legacy Match Draw records | Count as Draw. Since 2026-12-21 they are not on the Leaderboard: they are Private Room matches (Section 5.3) |
| PO-WS08-07 | Ranking farming risk | Accept the V1 risk; monitor after launch |
| PO-WS08-08 | Ranking criteria | Wins DESC, Draws DESC, Losses ASC |

PO-WS08-08 supersedes the earlier proposal to rank by Win Rate. Win Rate is a display-only statistic and is not a ranking criterion.

## 4. Existing Architecture and Schema

The design reuses the current Online schema. The following facts were checked against the current `main` branch and the Claude Code review.

### 4.1 `public.rps_matches`

Relevant fields include:

- `id`
- `status`
- `winner_seat`
- `end_reason`
- `forfeited_seat`
- `started_at`
- `completed_at`

Current status values are:

- `ready`
- `in_progress`
- `completed`

There is no `cancelled` status. Leaderboard eligibility is based on `status = 'completed'`; ready and in-progress matches are excluded.

### 4.2 `public.rps_match_players`

Relevant fields:

- `match_id`
- `rps_user_id`
- `seat`

This table does not store a player outcome. The outcome is derived by comparing the participant's `seat` with `rps_matches.winner_seat`.

Existing constraints include:

- Primary key: `(match_id, rps_user_id)`
- Unique constraint: `(match_id, seat)`

These prevent duplicate participant entries and one user occupying both seats in a match. They do not guarantee that every match has exactly two participant rows. The Leaderboard aggregation must explicitly require exactly two participant rows.

### 4.3 Outcome derivation

`rps_matches.winner_seat` has the following meaning:

- `1`: Seat 1 wins.
- `2`: Seat 2 wins.
- `NULL`: Draw.

For each participant:

| Condition | Player outcome |
|---|---|
| `winner_seat = participant.seat` | Win |
| `winner_seat IS NULL` | Draw |
| `winner_seat != participant.seat` | Loss |

Do not add or depend on a separate outcome column in `rps_match_players`.

### 4.4 Forfeit behavior

A completed forfeit is a completed match and contributes one result to each participant's statistics.

The existing schema enforces:

`winner_seat = 3 - forfeited_seat`

A forfeit can complete a match that was still in `ready`; the existing flow fills `started_at` when needed. Therefore, eligibility must depend on the final completed status and valid two-player participation, not on whether the match previously entered `in_progress`.

Do not introduce timeout or inactivity forfeits as part of WS-08.

**Note 2026-12-16 (PO-ON-03, PO-ON-04):** Move Timeout and cancelled matches are approved for later work. A match lost through timeouts counts as a normal Win and Loss. A cancelled match must never count in W/D/L, Win Rate or eligibility. The ranking rules in this document are unchanged and also apply to Quick Match.

## 5. Match Eligibility and Aggregation

### 5.1 Eligible match conditions

A match contributes to the Leaderboard only if all of the following are true:

1. `rps_matches.status = 'completed'` and `rps_matches.source_type = 'quick_match'` (Ranked Mode, amendment 2026-12-21).
2. Exactly two rows exist in `rps_match_players` for the match.
3. The two participant rows represent distinct RPS users.
4. `winner_seat` is either `1`, `2`, or `NULL`.
5. The player being aggregated is one of the two participants.

The aggregation must not infer that two participants exist merely from the unique seat constraint; it must count and verify the rows.

### 5.2 Excluded records

Exclude:

- Matches in `ready` state.
- Matches in `in_progress` state.
- Cancelled matches (PO-ON-04).
- Private Room matches (`source_type = 'private_room'`), including rematches: Casual (amendment 2026-12-21).
- Direct Challenge matches (`source_type = 'direct_challenge'`): not ranked (amendment 2026-12-21).
- Matches with fewer or more than two participant rows.
- Invalid or incomplete match results.
- Computer Mode games, which do not write Online match records.

### 5.3 Legacy Match Draws

Previously completed Best of 3 or Best of 5 matches that ended in Match Draw before the Tie-break rule was introduced remain valid historical records.

Count those records as Draws. Do not rewrite or delete historical results.

*Amendment 2026-12-21:* every legacy Match Draw is a Private Room match (Quick Match did not exist before the Tie-break rule), so none of them reaches the Ranked Leaderboard any more. The records stay unchanged, and Draws remain valid results for Quick Matches.

New Best of 3 and Best of 5 matches use the Tie-break rule and do not end in Match Draw after Tie-break resolution.

## 6. Statistics and Ranking

### 6.1 Player statistics

For each player, calculate:

- `wins`
- `draws`
- `losses`
- `eligible_matches`
- `win_rate` (display-only)

`eligible_matches = wins + draws + losses`

Win Rate is:

`wins / (wins + losses) × 100%`

Draws are excluded from the Win Rate denominator. Win Rate is never used to sort, rank, qualify, or break ties.

Display Win Rate to one decimal place. When `wins + losses = 0` (for example, a player whose eligible matches are all Draws), display `—` because the ratio is undefined. A player with no eligible matches also sees `—`, not `0.0%`.

### 6.2 Qualification threshold

A player must have at least 10 eligible completed Online matches to receive an official rank. Since the 2026-12-21 amendment these are completed Quick Matches only (Section 5.1).

| Eligible matches | Personal statistics | Official rank |
|---:|---|---|
| 0–9 | Visible to the signed-in player | Not ranked |
| 10 or more | Visible | Ranked |

A player with 10 or more eligible matches consisting entirely of Draws is qualified and ranked. The Win Rate display for that player is `—`; the ranking is determined by the three outcome counts.

### 6.3 Ranking priority

Rank players using exactly these three criteria, in order:

1. Higher Wins first.
2. If Wins are equal, higher Draws first.
3. If Wins and Draws are equal, fewer Losses first.

Equivalent SQL ordering:

```sql
ORDER BY
  wins DESC,
  draws DESC,
  losses ASC
```

Eligible match count is not an additional ranking criterion. Since it is the sum of Wins, Draws, and Losses, it is already implied by the three counts and must not be used as a separate tie-breaker.

### 6.4 Competition ranking

Two players receive the same rank only when all three ranking values are identical:

- Wins equal.
- Draws equal.
- Losses equal.

Use PostgreSQL `rank()` with the three ranking expressions. Example:

| Player | Wins | Draws | Losses | Rank |
|---|---:|---:|---:|---:|
| A | 20 | 5 | 3 | 1 |
| B | 20 | 4 | 2 | 2 |
| C | 20 | 4 | 2 | 2 |
| D | 18 | 8 | 1 | 4 |

The next rank skips the number of tied positions (1, 2, 2, 4).

### 6.5 Stable pagination

The displayed competition rank is calculated only from Wins, Draws, and Losses.

For deterministic pagination, the query may append a stable internal unique key after the three ranking fields. That key:

- Must not be included in the `rank()` window ordering.
- Must not change rank equality.
- Must never be returned by the RPC or API.

The client-visible ordering among players tied on all three values may be stable but is not a fourth ranking criterion.

## 7. Ranking Farming Risk

The PO explicitly accepts the risk of ranking manipulation through repeated rematches and multiple Google accounts for V1.

V1 will not add:

- A minimum number of distinct opponents.
- A per-opponent match cap.
- Account identity verification.
- Ranking penalties based on opponent concentration.

All counted results must still come from existing server-authoritative Online match completion and the eligibility rules in Section 5.

After launch, monitor:

- Repeated matches between the same accounts.
- Unusually high match volume.
- Concentrated results among a small group of accounts.
- Unusual outcome distributions.

Any anti-farming controls are future scope and require a separate product decision.

## 8. Backend and RPC Design

### 8.1 General architecture

Perform aggregation, qualification, ranking, and pagination in PostgreSQL. The browser must not fetch raw match history and independently calculate official ranking.

The authenticated identity must be derived from the verified Supabase session and the existing RPS identity mapping. Do not accept a caller-supplied RPS User ID to select whose personal statistics are returned.

### 8.2 RPC name

Use:

`public.rps_get_online_leaderboard`

This follows the existing `rps_` function naming convention.

Grant execution only to `authenticated`. Do not grant execution to `anon`. The function must fail closed when the caller is unauthenticated or has no valid RPS identity mapping.

### 8.3 RPC output is client-visible

**Security rule:** Treat every field returned by `rps_get_online_leaderboard` as directly visible to the browser.

The application already has a browser Supabase client and authenticated users can invoke functions granted to the `authenticated` role directly. The Next.js API is not a security boundary for concealing RPC fields.

Therefore:

- The RPC must return only data that an authenticated Online player is permitted to see.
- Never return `rps_user_id`, Supabase Auth user IDs, provider identity IDs, or another internal identity key.
- Never return the internal stable pagination key.
- Do not return email, OAuth identity data, or private account fields.
- Never return another player's Storage object name. The RPC returns an opaque avatar key instead (Section 9.4).
- Do not return match IDs or other internal database identifiers.

The Next.js API may enrich the safe RPC rows with signed avatar URLs, but it must not be relied upon to redact sensitive RPC output.

### 8.4 Proposed response contract

The RPC response should contain only client-visible fields.

**Leaderboard metadata**
- `page`
- `page_size`
- `total_ranked_players`
- `total_pages`

**Ranked entries**
- `rank`
- `display_name`
- `avatar_key` (JSON `avatarKey`; nullable opaque key, not a Storage object name; see Section 9.4)
- `wins`
- `draws`
- `losses`
- `eligible_matches`
- `win_rate` (nullable when undefined; presentation uses one decimal place otherwise)

**Current player's statistics**
- `wins`
- `draws`
- `losses`
- `eligible_matches`
- `win_rate`
- `rank` (nullable below qualification threshold)

Return the current player's statistics independently of the requested page so the UI can show their rank even when they are not in the current page. Do not duplicate their row in the page if they are already present there.

The RPC must not accept an arbitrary user ID for the personal-statistics section; it derives the current player from the caller's authenticated identity.

### 8.5 Server-side avatar URL enrichment

The Next.js server resolves the avatar keys returned by the RPC to object names (Section 9.4), then batch-signs those names with the request-scoped Supabase client and the caller's authenticated session.

Use Supabase Storage `createSignedUrls` (batch signing), not one signing request per row.

The route may return the resulting short-lived signed URLs to the browser. It must not add internal RPS User IDs to the response.

## 9. Avatar Access – Shared Prerequisite

### 9.1 Current blocker

The existing `rps-avatars` bucket is private.

The WS-07A.2 Storage policy `rps_avatars_select_own` currently permits a player to read only their own eligible avatar objects. A signed-in player therefore cannot currently sign another player's avatar under the existing policy.

This restriction is solved by the shared read policy in Section 9.2. Do not use the service-role key to bypass it: signing always runs with the caller's session. The only approved use of that key is the avatar key lookup in Section 9.4.

### 9.2 Shared prerequisite

Create a shared authenticated avatar-read capability for:

- WS-08 Leaderboard.
- WS-07A.4 Online profile/room/match views that need to display another player's avatar.

A requester must be authenticated and have a valid RPS identity mapping. The policy/helper must permit reading only another player's **current** avatar object. It must not permit reading retired, deleted, pending, abandoned, or otherwise non-current objects.

The implementation must verify the target object against the avatar ownership/state records and current profile reference, using the existing WS-07A.2 ownership model. Do not weaken upload, replacement, or deletion restrictions.

### 9.3 Migration and approval boundary

The shared read capability requires a new forward-only Supabase migration and Storage policy/helper changes.

This is a shared prerequisite, not a silent modification to the existing WS-07A.2 migration. Coordinate it with WS-07A.4 to avoid duplicate policy work.

Creating or editing the migration, applying it, or changing remote Storage policies requires explicit approval. This document does not authorize any of those actions.

### 9.4 Avatar keys and private object names

The current WS-07A.2 design reserves random object names in the form:

`v1/<random uuid>`

The object name does not contain an RPS User ID, Supabase Auth user ID, or other identity value.

For Leaderboard reads:

- No RPC that a client role (`anon` or `authenticated`) can execute may return another player's object name. Authenticated users can call such RPCs directly, so hiding the name in the HTTP API is not enough.
- `rps_get_online_leaderboard` and the WS-09 RPC `rps_get_online_players` return an avatar key, or null when no custom avatar exists. The key is derived one-way from the RPS User ID, not from the object name, and gives a client no access to anything.
- `rps_get_avatar_object_names` resolves keys to current object names. Only `service_role` may execute it.
- The application server calls it in one server-only module with `SUPABASE_SERVICE_ROLE_KEY`. The key must never have a `NEXT_PUBLIC_` prefix, reach the browser, or be used for anything else.
- The caller is authenticated first: the server runs the RPC with the caller's session, and looks up only the keys that this RPC returned. Keys are never taken from request input. Guests and unmapped accounts never cause a lookup.
- Do not return the avatar key, owner ID, avatar ownership row ID, or internal storage metadata from the HTTP API.
- Keep the bucket private.
- Use a shared default application asset when the key is null, `SUPABASE_SERVICE_ROLE_KEY` is missing, or the lookup, signing or loading fails.

The rule covers **other players'** object names. The profile and upload RPCs (`rps_get_my_profile`, `rps_update_my_profile`, `rps_begin_avatar_upload`, `rps_commit_avatar_upload`, `rps_remove_my_avatar`, `rps_cleanup_my_avatars`) may still return the caller's **own** object names.

### 9.5 Signed URL requirements

- Use `createSignedUrls` to batch-sign the current page's avatar object names (and any separately needed personal avatar).
- Keep the bucket private.
- Use `AVATAR_URL_TTL_SECONDS = 900` (15 minutes), consistent with WS-07A.2.
- Sign with the caller's request-scoped session, never with the service-role key.
- A signed URL contains the Storage path of its object. This is accepted: it grants read access to that one object for 15 minutes. An image proxy is not required.
- Do not create anonymous Storage read access.
- Do not sign retired, deleted, pending, or non-current objects.
- Handle missing/invalid/expired objects gracefully with the default avatar.
- Refresh signed URLs when they expire or when the displayed profile changes.

The RPC returns only the avatar key; the server route replaces it with a signed URL. Both RPC and HTTP responses must avoid internal user identifiers.

## 10. Pagination and Query Behavior

### 10.1 Page size

- Default page size: 25.
- Maximum page size: 50.
- Invalid page size is rejected by the HTTP API with **HTTP 400**.
- The RPC must also validate its inputs so direct browser invocation cannot bypass bounds.
- Page number must be a positive integer; invalid page values are rejected with HTTP 400 by the API and validated by the RPC.

### 10.2 Pagination ordering

Use the ranking order from Section 6.3, followed by a private deterministic key for stable pagination.

The private key must not affect `rank()` and must not be returned to the caller.

### 10.3 Personal rank

Retrieve the authenticated player's statistics and rank independently of the requested page.

- If the player has at least 10 eligible matches, return their rank.
- If the player has fewer than 10 eligible matches, return personal statistics with `rank = NULL`.
- A qualified all-Draw player is ranked based on Wins, Draws, and Losses; Win Rate remains undefined and displays as `—`.

### 10.4 Query efficiency and indexes

Perform aggregation and pagination in PostgreSQL. Do not load all raw matches into the application server.

Reuse the existing `rps_match_players_user_idx` where appropriate.

A partial index on completed matches may be considered only if query-plan analysis demonstrates a benefit. Do not add redundant indexes speculatively.

Before finalizing index changes, inspect `EXPLAIN (ANALYZE, BUFFERS)` using representative data. Any remote query execution against the Supabase project requires separate authorization if it is an operational database action.

## 11. Frontend UI

### 11.1 Leaderboard entries

Each ranked entry displays:

- Competition rank.
- Avatar.
- Display Name.
- Wins.
- Draws.
- Losses.
- Eligible completed matches.
- Win Rate as a secondary statistic, formatted to one decimal place or `—` when undefined.

Win Rate must not be visually or behaviorally presented as a ranking criterion.

The first three positions may receive visual emphasis consistent with the RPS ARENA comic visual language.

### 11.2 Current player's statistics

Show a distinct personal-statistics area containing:

- Personal rank, when qualified.
- Wins, Draws, Losses.
- Eligible completed matches.
- Win Rate (one decimal place, or `—` when undefined).

For players below 10 eligible matches, show the statistics and a clear not-yet-ranked state.

If the player is ranked but outside the current page, show their rank separately without duplicating them in the page list.

### 11.3 Access and states

Provide:
- Loading state.
- Empty Leaderboard state.
- Unranked personal-statistics state.
- Missing-avatar fallback.
- Network/RPC/Storage error state.
- Pagination loading state.

Do not display fabricated or stale ranking data as if a failed request succeeded.

Anonymous users must be directed to sign in. Backend authorization remains mandatory.

## 12. Security Requirements

1. Only authenticated users with a valid RPS identity mapping may access the Leaderboard.
2. Enforce authorization in the RPC and server-side route; UI hiding is not security.
3. Treat RPC output as client-visible.
4. Never return RPS User IDs, Supabase Auth user IDs, provider identity IDs, or internal pagination keys.
5. Never return another player's Storage object name from a client-callable RPC; return the avatar key (Section 9.4).
6. Never return email or OAuth identity data.
7. Do not accept arbitrary user IDs for personal-stat lookup.
8. Use the service-role key only on the server and only for the avatar key lookup (Section 9.4), after the caller has been authenticated. Never expose it to the browser.
9. Keep the avatar bucket private; no anonymous Storage policy.
10. Permit only current avatar objects under the separately approved shared read policy.
11. Preserve existing owner-only upload/replacement/deletion behavior.
12. Keep Computer Mode independent of all Online Leaderboard services.

## 13. Error Handling

Handle:

- Unauthenticated requests.
- Authenticated but unmapped identities.
- Invalid page and page-size values.
- Empty Leaderboard.
- Players below the qualification threshold.
- Missing or invalid avatar object names, a missing service-role key, and failed avatar key lookups.
- Expired signed URLs.
- RPC failures.
- Batch Storage signing failures.
- Incomplete or invalid historical match records.

Avatar signing/loading failure must not prevent valid ranking statistics from being displayed.

## 14. Testing and Verification

### 14.1 Local automated tests

Local unit/integration tests may mock the RPC and Storage client. They can verify:

- Outcome aggregation mapping.
- Ranking order and competition-rank behavior.
- Qualification threshold.
- Win Rate display rules.
- Pagination validation and HTTP 400 behavior.
- Personal rank outside the current page.
- Safe response shape and absence of internal IDs.
- Batch signing orchestration and fallback handling.
- UI loading, empty, unranked, and error states.

Mocked tests do not prove the correctness of PostgreSQL aggregation, grants, RLS, or Storage policies.

### 14.2 Supabase SQL verification

The following require SQL verification scripts executed against the target Supabase database, following the pattern of existing `supabase/tests/ws07a*_verification.sql` tests:

- Exactly-two-participant eligibility.
- Exclusion of ready and in-progress matches.
- Legacy Match Draw aggregation.
- Tie-break-resolved Bo3/Bo5 results.
- Forfeit wins and losses.
- All-Draw qualified players.
- Ranking equality and competition rank.
- RPC grants and direct authenticated invocation output.
- Absence of internal IDs and pagination keys in the RPC result.
- Shared Storage read policy: authenticated mapped player can read another player's current avatar; cannot read retired/deleted/pending objects; anonymous access is denied.

These checks can only be proven against the actual database and Storage policy environment. Local tests that mock the function are not substitutes.

**Remote execution gate:** Running verification SQL against Supabase is a remote database action. It requires explicit authorization, separately from approval to create a migration or change Storage policies. Do not execute these scripts without that authorization.

### 14.3 Regression tests

Verify:

- Existing Online match creation, completion, Tie-break, and forfeit behavior remains unchanged.
- Existing authentication and profile flows remain unchanged.
- Existing avatar upload/replacement/deletion behavior remains valid.
- WS-07A.4 can reuse the shared avatar read capability.
- Computer Mode remains fully functional without login, network, or Supabase.

## 15. Implementation Breakdown

Implementation begins only after PO approval and the relevant implementation authorization.

| Step | Work item | Dependency |
|---|---|---|
| 1 | Shared authenticated current-avatar read capability | Separate migration/Storage approval; coordinate WS-07A.4 |
| 2 | `rps_get_online_leaderboard` aggregation RPC | Confirmed schema and ranking rules |
| 3 | Server-side batch avatar signing | Step 1; 15-minute signed URLs |
| 4 | Leaderboard API/service integration | Steps 2–3 |
| 5 | Leaderboard UI and pagination | Step 4 |
| 6 | Personal statistics and off-page rank display | Step 4 |
| 7 | Local automated tests and regression checks | Steps 1–6 |
| 8 | Supabase SQL verification | Separate explicit remote execution approval |

Do not duplicate the shared avatar policy for WS-08 if WS-07A.4 is implementing the same prerequisite.

## 16. Dependencies and Risks

| ID | Dependency / risk | Impact | Handling |
|---|---|---|---|
| D-01 | Current avatar Storage policy is owner-only | Other players' avatars cannot be signed | Shared authenticated current-avatar read prerequisite |
| D-02 | Legacy Bo3/Bo5 Match Draws | Historical statistics may be understated if excluded | Count as Draw |
| D-03 | Repeated rematches and alternate accounts | Ranking manipulation | PO accepts V1 risk; monitor after launch |
| D-04 | Incomplete participant rows | Incorrect aggregation | Require exactly two participants |
| D-05 | Large match history | Query performance | SQL aggregation and query-plan verification |
| D-06 | Signed URL expiration | Avatar may fail to load | 15-minute TTL and default fallback |
| D-07 | RPC directly callable by authenticated browser clients | Internal fields could leak if returned | RPC output is client-visible; return only safe fields |

## 17. Acceptance Criteria

WS-08 is ready for release validation when:

1. Only authenticated Online players with valid RPS identity mappings can access the Leaderboard.
2. Only completed Online matches with exactly two valid participants are counted; since 2026-12-21, only completed Quick Matches (Private Room and Direct Challenge never count).
3. Wins, Draws, and Losses are derived from the existing match winner seat.
4. Forfeit results are counted correctly.
5. Legacy Match Draws count as Draws.
6. Players with fewer than 10 eligible matches see personal statistics but have no rank.
7. Players with at least 10 eligible matches, including all-Draw records, receive a rank.
8. Ranking order is Wins DESC, Draws DESC, Losses ASC.
9. Competition ranking is correct; identical three-stat records share rank and subsequent ranks skip positions.
10. Win Rate is display-only, formatted to one decimal place, and shown as `—` when undefined.
11. Pagination defaults to 25, allows at most 50, and invalid values return HTTP 400.
12. The current player's rank is available when outside the current page.
13. The RPC output is safe for direct browser visibility and contains no internal identity or pagination keys.
14. No client-callable RPC returns another player's avatar object name; ranked entries carry an avatar key.
15. Other players' current avatars can be securely batch-signed after the shared Storage prerequisite is approved and implemented.
16. No anonymous avatar access is introduced, and the service-role key is used only for the server-side avatar key lookup.
17. Computer Mode remains unaffected.
18. Required local tests, remote SQL verification (after separate approval), and regression validation pass.

## 18. Approval and Authorization Boundaries

The Product Owner approved WS-08 Technical Design V1.0 on 2026-12-14. This version is the official technical design baseline for WS-08.

PO approval of this design does not automatically authorize:

- Source-code implementation.
- Supabase migration creation or execution.
- Storage policy modification.
- Remote Supabase SQL verification.
- Production database or configuration changes.
- Commit or push beyond the documentation save described by the current task.
- Pull request creation or merge.
- Vercel deployment.

The shared avatar read capability, migration execution, and remote SQL verification each retain separate approval gates.

**Approval record:** PO APPROVED — 2026-12-14. Version 1.0 is the official WS-08 technical design baseline.  
**Amendment record:** PO decision — 2026-12-15. Avatar object names and service-role use, as stated at the top of this document.  
**Authorization boundary:** This approval does not authorize feature implementation, migration creation or execution, Storage policy changes, remote SQL verification, merge, or deployment. Each retains its separate approval gate.

---

**End of WS-08 Technical Design V1.0**
