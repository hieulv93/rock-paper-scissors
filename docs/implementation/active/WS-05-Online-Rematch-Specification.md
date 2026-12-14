# WS-05 -- Online Rematch

**Product / Engineering Specification -- Draft for Implementation**\
**Project:** RPS ARENA\
**Scope:** Online Best of 1 (existing Single Round), Best of 3, Best of
5\
**Baseline:** `main` after WS-04 Tie-break merge (`801ecc1`)\
**Status:** Implementation-ready behavior specification

## 1. Objective

Implement Rematch for completed Online matches. The same two players can
agree to play another match without manually creating or joining another
room.

A rematch MUST create a new match record. It must never reset or
overwrite the completed source match. Computer Mode is out of scope and
must remain unchanged.

## 2. Product rules

### 2.1 Eligibility and consent

-   Rematch is available only when the current Online match is
    `completed`.
-   Either original participant may initiate a rematch.
-   The other original participant must explicitly accept.
-   The requester sees `Waiting for opponent...` and may cancel while
    pending.
-   The other player sees `Opponent wants a rematch` with `ACCEPT` and
    `DECLINE`.
-   Decline or cancellation returns both players to the completed result
    screen. Either may initiate a new request afterward.
-   No new match is created until the other player accepts.
-   Repeated clicks, retries, and refreshes must be safe and must not
    create duplicates.

### 2.2 Match continuity

The new match inherits: - The same room. - The same two participants and
their seats. - The same format: existing Single Round / Best of 1, Best
of 3, or Best of 5.

Use the exact existing format enum and validation. Do not add a second
`best_of_1` representation if the codebase already stores this as Single
Round.

The new match receives a new match ID and starts clean: - Initial active
status. - Round 1. - Main-round score 0--0. - No moves or round
history. - Phase `main`. - Tie-break draw counter 0. - No winner or
completion timestamp.

The previous match and its result remain immutable and available for
recovery/history.

## 3. Preserve WS-04 rules exactly

**Best of 1 / Single Round** - One round decides the match. - Win or
Draw completes the match, following existing behavior.

**Best of 3** - Maximum 3 Main Rounds; first to 2 round wins wins
immediately. - A Draw consumes a Main Round but awards no win. - If all
3 Main Rounds finish without either player reaching 2 wins, enter
Tie-break. - Tie-break has no fixed round limit. A Tie-break Draw
consumes that round but awards no win. Continue until a player wins a
Tie-break round.

**Best of 5** - Maximum 5 Main Rounds; first to 3 round wins wins
immediately. - A Draw consumes a Main Round but awards no win. - If all
5 Main Rounds finish without either player reaching 3 wins, enter
Tie-break. - Tie-break has no fixed round limit. A Tie-break Draw
consumes that round but awards no win. Continue until a player wins a
Tie-break round.

A rematch of a Tie-break-decided match starts again at Main Round 1. No
score, move, round, or Tie-break counter is carried over.

## 4. UX behavior

On the completed result screen, both players see `REMATCH` and the
existing return-to-lobby action.

  -----------------------------------------------------------------------
  State                   Requester               Other participant
  ----------------------- ----------------------- -----------------------
  No request              REMATCH                 REMATCH

  Pending                 Waiting for opponent... Opponent wants a
                          / CANCEL                rematch / ACCEPT /
                                                  DECLINE

  Declined                Rematch declined /      Completed result /
                          REMATCH                 REMATCH

  Cancelled               Completed result /      Completed result /
                          REMATCH                 REMATCH

  Accepted / creating     Starting rematch...     Starting rematch...

  Created                 Navigate to new match   Navigate to same new
                                                  match
  -----------------------------------------------------------------------

Keep the existing RPS ARENA visual language and uncluttered result
screen. Do not redesign the overall layout.

## 5. Refresh and recovery

-   Requester refresh while pending: restore waiting state.
-   Other player refresh while pending: restore Accept / Decline state.
-   Either player refresh after decline/cancel: restore completed
    result.
-   Either player refresh after acceptance: recover into the same new
    match ID.
-   Refresh must never create a request or match by itself.
-   Both clients must observe state changes using the existing Online
    polling/recovery approach.
-   Do not expose hidden opponent moves through rematch state.

## 6. Backend and security requirements

All rematch transitions and new-match creation must be
server-authoritative.

-   Preserve the existing RLS / RPC-only model.
-   No direct browser writes to match, room, player, or rematch tables.
-   Authenticate and authorize the caller against the two participants
    of the source match on every operation.
-   Source match must be completed.
-   Only the requester may cancel.
-   Only the other original participant may accept or decline.
-   Non-participants and unauthenticated users must be rejected.
-   The new match must use the source match's room, participants, seats,
    and format.

### Idempotency and concurrency

Enforce in the database transaction / constraints, not by client timing:

-   At most one pending rematch request for a source match.
-   At most one new match created from a source match.
-   Concurrent request attempts converge on one pending request.
-   Concurrent accept attempts create exactly one new match.
-   Retried acceptance after a timeout returns the already-created new
    match rather than creating another.
-   Stale accept after cancellation/decline returns a stable error.
-   Request state transition and new match creation are atomic.

### Suggested persistence shape

Inspect the existing WS-01--WS-04 schema first. If no existing mechanism
is suitable, add a small rematch-request table with logical fields: -
`id` - `source_match_id` - `requested_by` - `status` (`pending`,
`accepted`, `declined`, `cancelled`) - `new_match_id` (set after
creation) - `created_at`, `updated_at`

Retain request history for recovery. Add participant-only read access
and RPC-only mutation. Enforce one resulting match per source match.
Avoid duplicate tables or redundant state if the current schema already
supports these invariants.

### Server operations

Implement equivalents using current naming conventions: 1. Request
rematch for a completed source match. 2. Accept or decline a pending
request. 3. Cancel a pending request by its requester. 4. Read rematch
state for either original participant.

Do not create redundant routes if existing API patterns can safely host
these operations.

## 7. Stable error handling

Use stable machine-readable codes consistent with the existing Online
API, covering: - Source match not completed. - Caller not a
participant. - Request not found or no longer pending. - Caller is not
requester / not the other participant. - Request cancelled or
declined. - Rematch already created.

Return concise user-facing messages; never expose database exception
text.

## 8. Acceptance criteria

### Functional

-   [ ] Rematch works after Best of 1, Best of 3, and Best of 5.
-   [ ] Either player can initiate; the other must explicitly accept.
-   [ ] Decline and requester cancellation create no new match.
-   [ ] New match retains same room, two players, seats, and format.
-   [ ] New match has a new ID, round 1, score 0--0, empty
    moves/history, and reset Tie-break state.
-   [ ] Previous completed match remains unchanged.
-   [ ] Best of 3 / Best of 5 Tie-break rules remain exactly as in
    WS-04.
-   [ ] Single Round Draw behavior remains unchanged.

### Reliability and security

-   [ ] Pending request state survives refresh for both players.
-   [ ] Acceptance survives refresh and both clients reach the same new
    match.
-   [ ] Duplicate requests and acceptance are idempotent.
-   [ ] Concurrent accept attempts create exactly one new match.
-   [ ] Non-participants and unauthenticated users cannot read or mutate
    rematch state.
-   [ ] Existing RLS / RPC-only restrictions remain intact.

### Regression

-   [ ] Existing Online Single Round remains unchanged.
-   [ ] Best of 3 / Best of 5 and Tie-break remain unchanged.
-   [ ] Computer Mode source and behavior remain untouched.

## 9. Test plan

Automated tests: - Request, accept, decline, cancel, retry, and
authorization. - Format inheritance and new-match initialization. -
Source match immutability. - Rematch after normal Best of 3 / Best of 5
wins. - Rematch after Tie-break completion; confirm reset to Main
Round 1. - Concurrent requests and concurrent acceptance. - RLS /
RPC-only access and stable error codes.

Database verification: - Verify only original participants can
read/request/respond. - Verify one pending request and one resulting
match per source match. - Verify concurrent acceptance serializes
safely. - Use rollback-based fixtures and ensure existing player/match
data is untouched.

Real two-player tests: 1. Best of 1: complete → request → accept → new
Single Round. 2. Best of 3: complete by reaching 2 wins → rematch →
clean 0--0. 3. Best of 3: complete through Tie-break → rematch → Main
Round 1. 4. Best of 5: complete by reaching 3 wins → rematch → clean
0--0. 5. Refresh requester and opponent while request is pending. 6.
Decline and cancel paths. 7. Both clients accept/retry nearly
simultaneously; exactly one new match. 8. Refresh both clients after
creation; both recover same new match ID.

## 10. Implementation and delivery boundaries

-   Start from latest `origin/main` containing WS-04 merge `801ecc1`.
-   Use one focused branch: `feat/online-rematch`.
-   Inspect current schema, RPCs, APIs, and match-creation code before
    choosing physical schema/function names.
-   Keep Computer Mode untouched.
-   Do not alter WS-04 rules.
-   Do not merge, deploy, or apply SQL without explicit authorization.
-   The user's only Supabase project is `rps-arena-dev`, used as the
    official database. Treat every migration as a production-impacting
    change: prepare backup/rollback plan and obtain explicit approval
    before applying.
-   Run one consolidated automated test pass when implementation is
    complete, not the full suite after every minor visual tweak.
-   Report changed files, migration status, automated test results,
    manual test status, and deployment status.

**This specification authorizes design/implementation planning only. It
does not authorize source changes, database migration execution, merge,
or deployment.**
