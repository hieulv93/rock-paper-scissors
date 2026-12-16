# RPS ARENA — Online API / State Contract

**Document ID:** RPS-API-001 | **Version:** 1.2  
**Status:** Controlled P2 review candidate; Architecture Owner / Engineering Lead sign-off pending.

## Scope and invariants
- Exactly two authenticated human participants in an Online match, whether it starts from a Private Room or Quick Match.
- Online Match, Round, Submission and Outcome are separate concepts from Computer Engine structures.
- Match: Created → Active → Completed (normal gameplay). Exceptional outcomes follow PD-04 (decided 2026-12-16: timeout loss and cancelled match, PO-ON-03 and PO-ON-04 in the [Product Decision Register](PRODUCT_DECISION_REGISTER.md)).
- Round: PendingSubmissions → Resolved, by two valid submissions or by one player's timeout. A mutual timeout does not resolve the round: it is retried once, and a second mutual timeout cancels the match.
- One immutable accepted submission per participant per round.
- First accepted move remains hidden from opponent until both valid submissions.
- Actor identity comes from validated server session; never trust client-supplied user/player identity.
- Server is authoritative for match state, move validation, resolution, winner, score and timestamps.
- Realtime is notification only; persisted server state is source of truth.

## Online Best of 3
At most three Main Rounds; first participant to two round wins wins immediately. A Draw round consumes one round but awards no round win. If neither participant reaches two wins after round three, Tie-break rounds follow until one is won (PD-01, approved 2026-12-11; supersedes the earlier rule that the Match Outcome is then DRAW). Computer Best of 3 remains unchanged under frozen S1.1 v1.0.1.

## Canonical outcome
- Canonical Match Outcome: WIN or DRAW.
- WIN identifies winnerParticipantId.
- DRAW has no winner participant ID (null). It applies to Single Round, not to Best of 3 or Best of 5 (PD-01).
- A cancelled match has no outcome and is not a DRAW.
- Final score is keyed by Match Participant ID.
- Participant-relative WIN/LOSS/DRAW is derived from canonical outcome and participant identity.

## Logical operations
GetRoomState, JoinPrivateRoom, SetReady, StartOnlineMatch, GetMatchState, SubmitMove and GetMatchHistory. SetReady is superseded: there is no Ready step, and the match starts automatically when both players are active (PO-ON-05). Exact HTTP routes are implementation choices, not frozen by this logical contract.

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
Technical design of the PD-03 room expiry and PD-04 reconnect/timeout/disconnect rules, which were decided 2026-12-16 (see the Product Decision Register); database vendor/schema/RLS syntax; provider/broker selection; leaderboard implementation; PD-14 public share fields; invitation-token implementation; Computer Engine refactor.

This logical contract does not select a provider, approve a production schema, authorize POC execution or authorize implementation.
