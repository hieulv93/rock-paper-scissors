# RPS ARENA – WS-03 Technical Specification V1.0

**Work Package:** WS-03 – Core Online Match  
**Status:** READY FOR IMPLEMENTATION  
**Version:** 1.0  
**Target branch:** `feat/poc-ws01-ws02-auth-private-room`  
**Prerequisites:** WS-01 Authentication and WS-02 Private Room

> This specification records the agreed MVP scope and implementation contract. Keep implementation focused on a playable two-person Online match. Do not create additional review/documentation cycles unless an actual blocking ambiguity or security issue is found.

> **Amendment 2026-12-16 (PO decisions PO-ON-01 to PO-ON-13).** The statements below about unlimited waiting and no timeout (Sections 2, 6, 11, 13 and 15) describe the original WS-03 delivery and are superseded for the approved Online MVP. The approved Online MVP now includes a 10-second Move Timeout that also applies to a player who disconnects during a match, pre-match disconnect handling, Private Room waiting expiration, completed-room retention and Quick Match. These are later work, not implemented by WS-03; see the [Product Decision Register](../../PRODUCT_DECISION_REGISTER.md).

## 1. Objective

Implement the first playable Online Multiplayer flow: two authenticated human players enter a match from an existing full Private Room, each submits one Rock/Paper/Scissors move, moves remain hidden until both have submitted, and the server/database resolves and reveals the result.

The Match model must be independent of Private Room so future Quick Match and Direct Challenge flows can reuse it.

## 2. Agreed Product Scope

### In scope
- Start/retrieve an active match from a full WS-02 Private Room.
- Exactly two authenticated human participants.
- Single Round only.
- Each participant submits exactly one move: `rock`, `paper`, or `scissors`.
- Submitted moves remain secret until both submissions are persisted.
- Server-authoritative result calculation.
- Refresh/reconnect recovery from persisted state.
- Unlimited waiting: no timeout, automatic forfeit, or disconnect-based loss.
- Preserve existing Computer Mode behavior.

### Out of scope
Quick Match, Presence/Online Players List, Direct Challenge/invitations, Best of 3/5, Endless, rematch, leaderboard/ranking, Top 10 avatar badges, spectators, timeout/forfeit, production deployment.

### Future compatibility
Match source values are designed for `private_room`, `quick_match`, and `direct_challenge`. WS-03 accepts only `private_room`. No matchmaking, presence, invitation, or ranking implementation is included.

## 3. Existing Baseline and Integration Rules

WS-01/WS-02 currently provide identity resolution, Google authentication, private room creation/join, two room seats, membership checks, and room-state RPCs.

The inspected Supabase project currently has four tables: `rps_users`, `rps_user_identities`, `rps_rooms`, and `rps_room_members`. It has the existing room/identity RPCs. No match or move tables were present in the inspected schema.

Observed security baseline:
- RLS enabled on all four existing `rps_*` tables.
- No direct SELECT/INSERT grants for `anon` or `authenticated` on those tables.
- No policies on those four tables.
- Client-facing RPCs use `SECURITY DEFINER` and `search_path=""`.
- Internal helper functions are not executable by `authenticated`.
- No inspected RPC grants EXECUTE to `anon`.

This is the observed baseline, not a complete audit of all roles/privileges. Preserve the RPC-only access model and verify all relevant privileges for new objects.

### Existing Game Engine
The current domain uses `Move`, `RoundResult`, `GameMode`, `OpponentType`, and a match/round shape that represents player versus computer. The rules module exposes `getRoundResult()` and move validation.

Reuse the existing move validation and RPS rules. Add a small Online adapter that maps Seat 1/Seat 2 to the result calculation. Do not change Computer Mode semantics or refactor its engine for WS-03.

## 4. Target Architecture

A Room is a way for players to meet; a Match is the gameplay session. Match must not depend on a Room for its identity or participant model.

WS-03 flow:

`Landing → Online Lobby → Private Room → Match Ready → Online Gameplay → Result`

Logical components:
1. Online UI collects the caller's move and renders state.
2. Server API uses the existing server-side Supabase session.
3. Online service is a thin RPC wrapper.
4. PostgreSQL RPC validates identity, participant, state transition, and atomic submission/resolution.
5. Database is the source of truth.

## 5. Database Design

Create three tables.

### 5.1 `rps_matches`

| Column | Type | Rules / purpose |
|---|---|---|
| `id` | uuid | Primary key |
| `source_type` | text | WS-03 allows only `private_room`; future values reserved: `quick_match`, `direct_challenge` |
| `source_room_id` | uuid nullable | FK to `rps_rooms.id` for private-room source |
| `status` | text | `ready`, `in_progress`, `completed` |
| `state_version` | integer | Positive, monotonically increasing |
| `winner_seat` | smallint nullable | 1, 2, or NULL for draw |
| `created_at` | timestamptz | Server-generated |
| `started_at` | timestamptz nullable | Server-generated |
| `completed_at` | timestamptz nullable | Server-generated |

Constraints:
- `winner_seat IS NULL OR winner_seat IN (1,2)`.
- A completed match must have exactly two valid moves.
- `completed_at` is set only when completed.
- Use a partial unique index on `source_room_id` for statuses `ready` and `in_progress`, preventing concurrent active matches in one room while allowing a later match after completion.
- A draw is represented by `status='completed'` and `winner_seat=NULL`; do not infer draw from a missing result.

### 5.2 `rps_match_players`

| Column | Type | Rules / purpose |
|---|---|---|
| `match_id` | uuid | FK to `rps_matches.id` |
| `rps_user_id` | uuid | FK to `rps_users.id` |
| `seat` | smallint | 1 or 2 |
| `joined_at` | timestamptz | Server-generated |

Constraints:
- Primary key `(match_id, rps_user_id)`.
- Unique `(match_id, seat)`.
- `seat IN (1,2)`.
- Exactly two distinct participants must be registered before transition to `in_progress`. Enforce in the start transaction/RPC; a normal row CHECK cannot enforce a cross-row count.

### 5.3 `rps_match_moves`

| Column | Type | Rules / purpose |
|---|---|---|
| `match_id` | uuid | FK to `rps_matches.id` |
| `rps_user_id` | uuid | FK to participant |
| `seat` | smallint | 1 or 2 |
| `move` | text | `rock`, `paper`, `scissors` |
| `submitted_at` | timestamptz | Server-generated |

Constraints:
- Primary key `(match_id, rps_user_id)`.
- Unique `(match_id, seat)`.
- Validate that participant and seat match `rps_match_players`.
- One immutable move per participant per match.
- No client update/delete path.

### 5.4 Security and privileges
- Enable RLS on all three tables.
- Keep direct client table access revoked for `anon` and `authenticated`; no permissive direct-access policies.
- Grant EXECUTE only on required client-facing RPCs to `authenticated`.
- Internal helpers must not be directly executable by client roles.
- Use `SECURITY DEFINER` only where required, with `SET search_path = ''` and schema-qualified object references.
- Review default privileges, table owner behavior, and function grants as part of migration verification.
- Do not expose service-role credentials to the browser.

## 6. Match Lifecycle

States:
- `ready`: match and two participants registered.
- `in_progress`: accepting moves.
- `completed`: both moves persisted and result resolved.

Allowed transitions: `ready → in_progress → completed`.

No timeout or disconnect transition is defined for this MVP. A disconnected player leaves the match persisted and active.

### Start/retrieve behavior
The start operation must:
1. Require an authenticated caller.
2. Resolve the caller's internal RPS User ID from the session; never trust a client-supplied user ID or seat.
3. Verify caller membership in the specified room.
4. Verify the room is full and has exactly two distinct members.
5. Create one match and register both room members in the same transaction.
6. Enforce at most one active match for the room.
7. Be idempotent: repeated requests return the existing active match rather than create duplicates.

## 7. Hidden Move Submission and Atomic Resolution

Each participant submits exactly one valid move. The server derives caller identity and seat from the authenticated session and participant table.

### Mandatory information-hiding rule
Before both moves are persisted:
- Neither participant can retrieve the opponent's move.
- The API response contains only the viewer's submission flag and the opponent's submission flag.
- Error messages, logs returned to clients, and UI states must not disclose the hidden move.
- Hiding data in the UI alone is insufficient.

Example waiting response:

```json
{
  "matchId": "...",
  "status": "in_progress",
  "viewer": { "seat": 1, "moveSubmitted": true },
  "opponent": { "moveSubmitted": false },
  "result": null,
  "stateVersion": 2
}
```

### Atomic submit transaction
Implement submission and resolution in one database transaction/RPC:
1. Authenticate and resolve current RPS User ID.
2. Lock the match row using `SELECT ... FOR UPDATE`.
3. Verify match is `in_progress`.
4. Verify caller is a registered participant and derive seat.
5. Validate move against the three allowed values.
6. Check whether caller already submitted.
7. Insert the move with server timestamp.
8. Count persisted moves.
9. If one move exists, increment state version and return viewer-specific waiting state.
10. If two moves exist, load both inside the transaction, calculate result, set winner seat or NULL for draw, set completed status/timestamp, increment state version, and return completed state.
11. Commit all changes together; otherwise roll back.

The match-row lock serializes concurrent submissions. The second transaction to acquire the lock completes resolution after seeing both persisted moves. Resolution must occur exactly once.

### Retry behavior
- Same caller retrying the same move must not create another row; return a safe current viewer state.
- Retrying with a different move must be rejected.
- A retry must not disclose the opponent move before completion.
- Unique constraints are a second line of defense, not a replacement for transaction locking.

## 8. Result Calculation

Reuse the existing RPS rules through a small Online adapter. The adapter compares Seat 1 and Seat 2 moves and maps the outcome to a winner seat.

| Seat 1 | Seat 2 | Result |
|---|---|---|
| Rock | Scissors | Seat 1 wins |
| Rock | Paper | Seat 2 wins |
| Paper | Rock | Seat 1 wins |
| Paper | Scissors | Seat 2 wins |
| Scissors | Paper | Seat 1 wins |
| Scissors | Rock | Seat 2 wins |
| Same | Same | Draw |

The client must never submit winner, result, completion status, or opponent move.

After completion, both participants can receive both moves and the same result:

```json
{
  "matchId": "...",
  "status": "completed",
  "players": [
    { "seat": 1, "move": "rock" },
    { "seat": 2, "move": "scissors" }
  ],
  "result": { "winnerSeat": 1, "isDraw": false },
  "stateVersion": 3
}
```

## 9. RPC Contract

### `rps_start_match(p_room_id uuid)`
- Authenticated only.
- Caller must be a room member.
- Room must be full with exactly two distinct members.
- Creates/retrieves the active match and registers both participants atomically.
- Idempotent for repeated calls.

### `rps_submit_move(p_match_id uuid, p_move text)`
- Authenticated participant only.
- Derives RPS User ID and seat internally.
- Validates active state and move.
- Inserts one immutable move.
- Resolves atomically when both moves exist.
- Returns viewer-specific waiting state or completed state.

### `rps_get_match_state(p_match_id uuid)`
- Authenticated participant only.
- Returns viewer-specific state.
- While active, never returns the opponent's move.
- Once completed, returns both moves and final result.

Internal helpers may support identity resolution, participant validation, result calculation, and viewer-specific state construction. They must not be directly executable by `anon` or `authenticated`.

## 10. Server API and UI Integration

Follow the existing `src/features/online/server-api.ts` thin-wrapper pattern.

Proposed service wrappers:
- `startOnlineMatch(supabase, roomId)`
- `submitOnlineMove(supabase, matchId, move)`
- `getOnlineMatchState(supabase, matchId)`

Proposed routes (adapt to existing repository conventions):
- `POST /api/online/rooms/[roomId]/match`
- `POST /api/online/matches/[matchId]/moves`
- `GET /api/online/matches/[matchId]`

Routes must use existing server-side Supabase session handling. Database authorization remains inside RPCs.

### UI states
1. Match ready.
2. Choose a move.
3. Move submitted – waiting for opponent.
4. Opponent submitted – waiting for own move (if applicable).
5. Completed – reveal both moves and Win/Lose/Draw.

The existing Room UI must transition into the active match instead of showing the current placeholder that Online gameplay is not included.

Reuse approved RPS ARENA visual assets and visual language. No new design review is required unless an actual usability or accessibility blocker is discovered.

### Polling
- Poll match state every 2–3 seconds while active, following the existing WS-02 polling approach.
- Use `cache: "no-store"`.
- Ignore stale responses using `state_version`.
- Stop polling when completed or access is lost.
- Keep last valid state during transient network errors.
- Realtime subscriptions are not required for this MVP.

## 11. Recovery and Disconnect

Database state is authoritative.

On refresh:
1. Restore match ID from route/navigation context.
2. Request match state.
3. Verify participant membership server-side.
4. Render the current waiting or completed state.

On temporary disconnection:
- Persisted move remains stored.
- Match remains `in_progress`.
- Other player continues waiting.
- No automatic forfeit.
- Reconnected player resumes from persisted state.

There is no move-submission timeout.

## 12. Error Handling

Normalize database errors into stable application error codes. Minimum cases:

| Code | Meaning |
|---|---|
| `NOT_AUTHENTICATED` | No valid authenticated session |
| `ROOM_NOT_FOUND` | Room does not exist |
| `ROOM_NOT_FULL` | Room does not have two members |
| `NOT_ROOM_MEMBER` | Caller is not a room member |
| `MATCH_NOT_FOUND` | Match does not exist |
| `NOT_MATCH_PARTICIPANT` | Caller is not a participant |
| `MATCH_NOT_ACTIVE` | Match cannot accept a move |
| `INVALID_MOVE` | Move is not rock/paper/scissors |
| `MOVE_ALREADY_SUBMITTED` | Caller submitted a different move previously |
| `MATCH_ALREADY_COMPLETED` | Match is completed |
| `INTERNAL_ERROR` | Unexpected failure |

Do not expose SQL text, stack traces, hidden moves, or internal implementation details to clients.

## 13. Implementation Slices and Acceptance Criteria

### WS-03A – Match Foundation
Deliver: migration, constraints/indexes, RLS/grants, start-match RPC, get-state RPC, participant validation.

Accept when:
- Full room creates one active match.
- Exactly two participants are registered.
- Repeated start returns the active match.
- Non-members cannot start/read the match.
- Direct client table access remains denied.

### WS-03B – Hidden Move Submission
Deliver: submit RPC, validation, locking, duplicate protection, hidden response model.

Accept when:
- Each participant submits one valid move.
- Caller cannot submit for another user.
- Submitted move cannot be changed.
- Opponent move is not exposed before both submissions.
- Concurrent submissions do not corrupt state.

### WS-03C – Server Resolution
Deliver: Online result adapter and atomic result persistence.

Accept when:
- All nine move combinations resolve correctly.
- Draw has NULL winner seat.
- Both players see the same result.
- Resolution occurs exactly once.
- Client-supplied results are rejected/ignored.

### WS-03D – Online Gameplay UI
Deliver: match-ready, move selection, waiting, reveal, Private Room integration.

Accept when:
- Two authenticated users complete a real match.
- Both see correct viewer-specific states.
- Hidden move is not exposed.
- Both see the same final result.
- Computer Mode remains unchanged.

### WS-03E – Recovery
Deliver: refresh recovery, polling, state-version handling, transient network handling.

Accept when:
- Refresh does not lose a submitted move.
- Player can return to an active match.
- Completed result remains viewable.
- Stale responses do not overwrite newer state.
- Disconnect does not cause automatic loss.

## 14. Test Plan

Focus testing at major function completion; do not run the full test suite after every small change.

### Domain
- All nine move combinations.
- Both seat-win directions.
- Draw.
- Invalid move.

### Database/security
- Full-room and incomplete-room start.
- Non-member access rejection.
- Duplicate active match prevention.
- Duplicate submission and move immutability.
- Direct table access denial.
- Concurrent submission.
- Hidden move response before completion.
- Both moves visible after completion.
- Third-party match access rejection.

### End-to-end
1. Player 1 creates room; Player 2 joins; both start and complete a match.
2. Player 1 submits and refreshes; Player 2 submits; both see result.
3. Verify Player 2 cannot read Player 1's move before submitting.
4. Third authenticated user attempts to access match and is rejected.

Run relevant unit/database/E2E checks and production build at major function completion. Verify Computer Mode regression.

## 15. Definition of Done

WS-03 is complete when:
- Two authenticated users can play one Single Round match.
- Match is created from a full Private Room.
- Each player submits exactly one move.
- Moves are hidden until both are persisted.
- Server/database resolves the result correctly and exactly once.
- Both players see the same completed result.
- Unauthorized users cannot read match data.
- Direct client table access remains denied.
- Refresh and temporary disconnection are recoverable.
- No timeout/forfeit is introduced.
- Computer Mode remains unaffected.
- Relevant major tests and production build pass.
- Changes are committed to the feature branch.
- No production deployment occurs without separate authorization.

## 16. Execution Rules

- Implement WS-03A → WS-03E in order.
- Keep implementation focused on a playable MVP; do not expand WS-04/05/06.
- Do not refactor Computer Mode.
- Do not add Realtime unless polling proves insufficient.
- Do not create additional documentation/review cycles for stylistic refinements.
- If a genuine blocker is discovered, explain the concrete impact and propose the smallest decision needed.
- SQL migration execution, merge to `main`, and deployment require separate explicit authorization.

**Recommended execution:** Begin WS-03A immediately on the target feature branch, then continue through the slices with one consolidated review at the end of the major playable flow rather than repeated document-review cycles.
