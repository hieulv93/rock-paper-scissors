# RPS ARENA — Online API / State Contract

**Document ID:** RPS-API-001 | **Version:** 1.2  
**Status:** Controlled P2 review candidate; Architecture Owner / Engineering Lead sign-off pending.

## Scope and invariants
- Exactly two authenticated human participants in an Online Private Room.
- Online Match, Round, Submission and Outcome are separate concepts from Computer Engine structures.
- Match: Created → Active → Completed (normal gameplay). Exceptional disconnect outcomes remain subject to PD-04.
- Round: PendingSubmissions → Resolved.
- One immutable accepted submission per participant per round.
- First accepted move remains hidden from opponent until both valid submissions.
- Actor identity comes from validated server session; never trust client-supplied user/player identity.
- Server is authoritative for match state, move validation, resolution, winner, score and timestamps.
- Realtime is notification only; persisted server state is source of truth.

## Online Best of 3
At most three rounds; first participant to two round wins wins immediately. A Draw round consumes one round but awards no round win. If neither participant reaches two wins after round three, canonical Match Outcome is DRAW. Computer Best of 3 remains unchanged under frozen S1.1 v1.0.1.

## Canonical outcome
- Canonical Match Outcome: WIN or DRAW.
- WIN identifies winnerParticipantId.
- DRAW has no winner participant ID (null).
- Final score is keyed by Match Participant ID.
- Participant-relative WIN/LOSS/DRAW is derived from canonical outcome and participant identity.

## Logical operations
GetRoomState, JoinPrivateRoom, SetReady, StartOnlineMatch, GetMatchState, SubmitMove and GetMatchHistory. Exact HTTP routes are implementation choices, not frozen by this logical contract.

## SubmitMove and idempotency
- Request contains round identity, move and idempotency key; actor is derived from session.
- Same idempotency key + same payload replays the original accepted response.
- Same key + different payload returns IDEMPOTENCY_KEY_REUSE.
- A different key after an accepted move returns ALREADY_SUBMITTED; accepted move cannot be overwritten.
- A retry after uncertain outcome reuses the same idempotency key.
- Concurrent second submissions must result in one authoritative resolution only.

## Shared stateVersion rule
The first private submission acknowledgement does not advance shared Match stateVersion. It must not create an opponent-visible state change, event or read-model signal revealing the move. After the second valid submission commits and resolves the round, shared state advances once to the new authoritative version. This corrects the v1.1 sample response contradiction.

## Resolution and recovery
Second valid submission triggers atomic resolution. Persist round result and match score/state exactly once. Realtime broadcast occurs only after successful commit. Duplicate, delayed or out-of-order notifications are ignored using authoritative version/state. If notification fails after commit, clients fetch current server state. Stale mutations return deterministic conflict and safe refresh path.

## Security and privacy
Membership is required for every protected read and mutation. Hidden move is not exposed through API, DB read paths, realtime, logs or public URLs before resolution. Removed/non-member participants lose subsequent protected access; active subscription revocation behavior must be measured. No provider IDs/tokens or secrets in public identifiers/evidence.

## Deferred
PD-03 room expiry; PD-04 reconnect/timeout/disconnect outcomes; database vendor/schema/RLS syntax; provider/broker selection; leaderboard implementation; PD-14 public share fields; invitation-token implementation; Computer Engine refactor.

This logical contract does not select a provider, approve a production schema, authorize POC execution or authorize implementation.
