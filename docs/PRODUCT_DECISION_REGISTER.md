# RPS ARENA — Product Decision Register

**Product baseline:** Product Scope Revision v1.3 — PO-approved; PD-11 and PD-12 synchronized.  
**Decision sync:** 2026-12-16 (Online MVP scope, Move Timeout and room lifecycle); 30-second room expiry, Quick Match status and PO-ON-25 to PO-ON-28 added 2026-12-17; Ranked Mode Leaderboard (Quick Match only) amended 2026-12-21.  
**Detailed P2 version register:** [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md).

## Approved product decisions
| ID | Decision | Approved rule |
|---|---|---|
| PD-01 | Initial Online mode | Online Private Room Best of 3; max 3 Main Rounds; first to 2 round wins wins; a Draw consumes a Main Round without a win; if neither reaches 2 after 3 Main Rounds, Tie-break: no round limit, a Tie-break Draw is followed by another Tie-break round, the first Tie-break round win wins the match. No Match Draw for Best of 3 / Best of 5 (Best of 5: max 5 Main Rounds, first to 3). Tie-break approved by the PO on 2026-12-11, replacing the earlier Match Draw rule. |
| PD-02 | Private Room capacity | Exactly 2 authenticated human players. |
| PD-05 | Win Rate | Wins / (Wins + Losses) × 100%; Draws excluded from denominator. |
| PD-06 | Eligibility | At least 10 eligible completed **Ranked Quick Matches** for an official rank; completed Draws count toward threshold. Amended 2026-12-21 (Ranked Mode, PO approved): only Quick Match is Ranked; Private Room matches (Casual) and Direct Challenge matches never count, including their W/D/L and eligibility. A qualified all-Draw player is ranked; Win Rate is undefined and displayed as `—`. |
| PD-07 | Ranking order | Wins DESC → Draws DESC → Losses ASC. Win Rate is display-only and is not a ranking or tie-break criterion (PO-WS08-08, approved 2026-12-14). |
| PD-08 | Leaderboard period | All-time initially. |
| PD-09 | Rematch | Both players consent; rematch creates a new match record. Applies to Private Room, within the 30-second retention after a match (PO-ON-13, PO-ON-25). Quick Match has no rematch in the MVP (PO-ON-12). |
| PD-03 | Private Room expiration | Decided by PO 2026-12-16; previously open. Waiting room: 30 seconds (PO-ON-06 to PO-ON-08, as changed by PO-ON-26 to PO-ON-28). Completed room: 30 seconds after match completion (PO-ON-13). Both were 3 minutes at first; changed by PO-ON-25. Implemented. |
| PD-04 | Move Timeout and disconnect | Decided by PO 2026-12-16; previously open. 10-second Move Timeout and disconnect during a match (PO-ON-03), cancelled match (PO-ON-04), 15-second pre-match reconnect (PO-ON-05, PO-ON-11) and Host transfer (PO-ON-09). Implemented. |
| PD-10 | Quick Match | Changed by PO 2026-12-16: included in the Online MVP (PO-ON-01, PO-ON-02, PO-ON-10 to PO-ON-12). Supersedes "Deferred to Post-MVP, excluded from Hybrid MVP". Implemented and in Production. |
| PD-11 | Login providers | Facebook and Google are approved Online login providers at MVP launch. Computer Mode remains Guest. Facebook Login and Facebook Sharing are separate integrations. |
| PD-12 | Account linking | Explicit account linking only; no automatic merge. Stable internal RPS User ID; provider + subject identity is unique. Matching email does not auto-link. Collision rejects without reassignment/merge. No account merge in MVP. Unlink only if at least one valid provider remains; unlink does not delete match history/statistics. |
| PD-13 | Sharing | User-initiated sharing. Approved share types are Match Result and public Gamer Profile; public fields remain subject to PD-14. |

## Online MVP scope, timeout and room lifecycle decisions — PO approved 2026-12-16

These are product decisions. On their own they do not authorize implementation, migrations, merge or deployment. They are implemented, except the invitation link; delivery status is in the [Roadmap](PROJECT_STATUS_AND_ROADMAP.md).

| ID | Decision | Approved rule |
|---|---|---|
| PO-ON-01 | Two ways to play Online | The Online MVP supports both **Play with Friend (Private Room)** and **Quick Match**. Private Room: a player creates a room, the system generates a Room Code, and a specific friend joins with the Room Code or an invitation link; Best of 3 and Best of 5 are supported. The existing Single Round option is not changed by this decision. Quick Match: the server automatically pairs two available players from a separate matchmaking queue; Best of 3 only in the MVP; no Room Code, manual room creation or code exchange. A player must never be matched into more than one match at a time. |
| PO-ON-02 | Shared Online Match system | After pairing, both modes use the same game rules and Online rules engine, server-authoritative round and match resolution, Move Timeout, match lifecycle, result calculation and W/D/L recording. No second game engine or duplicated rules. **Amended 2026-12-21 (Ranked Mode, PO approved):** only Quick Match is Ranked and counts toward the Leaderboard (statistics, eligibility, ranking); Private Room is Casual and never counts, rematches included. Entry and opponent matching stay separate. Computer Mode and its frozen engine are not affected. |
| PO-ON-03 | Move Timeout | **10 seconds** per round, for Single Round, Best of 3 and Best of 5. Replaces the 15 seconds discussed earlier.<br>**Start:** when the server opens the round and both players are able to submit; never while the previous result is still shown or a player still has to press Next Round. The server sets one authoritative deadline for both players; client clocks are display-only.<br>**One player has no valid move in time:** that player loses the round. The same player times out in two consecutive resolved rounds: that player loses the match.<br>**Both players time out:** the same round is retried once. Both time out again in that retry: the match is cancelled (PO-ON-04). A mutual timeout is not an individual timeout for either player; it neither increases nor resets an individual streak. The streak counts consecutive resolved rounds, not attempts within one round.<br>**Example:** A times out alone in round 1; both time out in round 2; A times out alone in the retry of round 2. A has timed out in two consecutive resolved rounds and loses the match.<br>**Disconnect during a match:** the player has only the time left in the current round. No grace period is added, and the deadline is neither paused nor extended. Without a valid move before the deadline, the rules above apply. |
| PO-ON-04 | Cancelled match | Happens only when both players time out again in the retry of the same round. No winner or loser; no effect on W/D/L, Win Rate or leaderboard eligibility; no rematch. A Private Room is closed immediately. |
| PO-ON-05 | Pre-match disconnect (Private Room) | If a player disconnects before the match starts, wait up to **15 seconds**. Reconnected in time: revalidate both players and start automatically when both are active. Not reconnected: create no match, remove the disconnected player and release that slot, keep the connected player in the waiting room, and let another player join with the Room Code. There is no Ready step. Presence alone is not authoritative proof of connection. If the Host is removed, see PO-ON-09. |
| PO-ON-06 | Private Room waiting expiration | **30 seconds** (PO-ON-25; originally 3 minutes), counted from room creation. An unmatched room is then closed/expired; no match or W/D/L is recorded, and the waiting player is told that the session expired and a new room is required. Polling, heartbeat, automated status checks and automatic reconnect never extend the time. |
| PO-ON-07 | Retry after expiration | Continuing creates a **new Private Room with a new Room Code**. The expired room is not reset and its Room Code is never reused. **Superseded in part by PO-ON-28 (2026-12-17): Room Code reuse.** |
| PO-ON-08 | Waiting expiration and pre-match reconnect | The earlier deadline applies. Match starts before the 3 minutes end: the waiting expiration no longer applies. Room expires first: close the room, end the reconnect wait and create no match. The 15 seconds end first: remove the disconnected player; the room keeps only the rest of its original 3 minutes. Both end at exactly the same time: **room expiration takes priority**. Reconnecting never extends the room expiration. **Superseded in part (2026-12-17) by PO-ON-25 (30 seconds), PO-ON-26 (time after a removal) and PO-ON-27 (no expiry while two players are in the room).** |
| PO-ON-09 | Host disconnect before the match | If the Host is removed after the 15-second wait, the remaining connected player becomes Host. The room and its Room Code stay the same if the room has not expired, and the new Host keeps waiting for another player. A Host change alone never creates a new room. |
| PO-ON-10 | Quick Match search timeout | **3 minutes** for each matchmaking request. No opponent found: the request expires, with no match and no W/D/L. The player may choose Search Again, which creates a new request; an expired request is never reused. No Room Code is generated. |
| PO-ON-11 | Pre-match disconnect (Quick Match) | If an opponent disconnects before the match starts, wait up to **15 seconds**. Not reconnected: create no match, record no W/D/L and remove the unavailable player from the pairing; the connected player remains in matchmaking and continues searching. Never use a Room Code or a Private Room as a workaround. |
| PO-ON-12 | Quick Match rematch | Not supported in the MVP. After a completed match, players return to the appropriate post-match or Online screen, and either may start a new matchmaking request. The previous pairing is never reused. Private Room rematch behaviour is unchanged. |
| PO-ON-13 | Completed Private Room retention | **30 seconds** (PO-ON-25; originally 3 minutes) from the server-recorded `completed_at`. Both players can view the result during this time, and a rematch can start only if both agree within it. A match started by an accepted rematch stops the retention. Otherwise the room is closed when the time ends. Polling, viewing the result or reloading never extends it. |

Unchanged: PD-01 Best of 3 / Best of 5 and Tie-break rules, PD-05 to PD-08 ranking rules, how both players consent to a Private Room rematch (PD-09), and voluntary departure (WS-06: leaving an active match is a forfeit; leaving closes the room).

## Online MVP Technical Design approval — PO approved 2026-12-16

| Field | Value |
|---|---|
| ID | PO-ON-14 |
| Decision | PO approval of Online MVP Technical Design V1.0 |
| Document revision | Revision 3 |
| Decision date | 2026-12-16 |
| Status | PO APPROVED — DESIGN BASELINE |
| Scope | Online MVP technical design |
| Implementation authorization | NOT AUTHORIZED |
| Reference | [`docs/implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md`](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md) |

This approval accepts the document as the design baseline only:

- PO-Q1 to PO-Q13 in the document remain undecided, and its technical questions T-1 to T-7 remain open. Its recommendations are not approved product rules.
- It does not change PO-ON-01 to PO-ON-13 or any other approved decision.
- It does not authorize SQL migrations, database changes, scheduler activation, configuration changes, source-code implementation, testing, deployment or production release. Each of the five implementation phases still needs its own authorization.

## Online MVP Technical Design questions — PO decided 2026-12-16

These records answer PO-Q1, PO-Q2, PO-Q13 and PO-Q12a of the approved design baseline (PO-ON-14), which were undecided when the baseline was approved.

| ID | Question | Status | Decision |
|---|---|---|---|
| PO-ON-15 | PO-Q1 Next Round | APPROVED | Keep the Next Round button. If both players press it, the next round opens after 2 seconds. Otherwise it opens automatically after a maximum of 8 seconds from the result display. The safeguards and the protection against stale requests in Technical Design Section 6.1 stay as they are. 2 and 8 seconds are values to validate during Phase 1. |
| PO-ON-16 | PO-Q2 Match start | APPROVED | A 3-second "Get Ready" countdown before Round 1, including rematches. |
| PO-ON-17 | PO-Q13 Timeout consequence | APPROVED | One timeout in a Tie-break round or in Single Round loses the match. This confirms PO-ON-03 and PD-01; it adds no exception and changes no other rule. |
| PO-ON-18 | PO-Q12a Read-only verification | AUTHORIZED, read-only | Scope and limits below. |
| PO-ON-19 | PO-Q12b Background sweep, Phase 1 | APPROVED | `public.rps_sweep_games()` runs once every minute with Supabase `pg_cron`. The PO enables the extension and creates the job by hand. This decides PO-Q12b, listed as open below, for the Phase 1 match sweep only. |

**PO-ON-18 allows only reading:**

- which Supabase projects Production and Preview use, comparing project IDs only;
- the PostgreSQL version, whether `pg_cron` is available or enabled, and the existing job list;
- the Supabase and Vercel plans, usage and available backups;
- the four inventory queries of Technical Design Section 15.3, as aggregate counts only;
- which migrations are applied, and whether a push or merge to `main` deploys automatically and to which environment (T-3).

**PO-ON-18 does not allow:** showing keys, secrets or personal or game records; enabling `pg_cron`; creating, changing or running jobs, including a test job; migrations; any change to data, schema, functions, policies, settings, plans or environment variables; cancelling matches or closing rooms; creating a test database; or any deployment.

**Still open when these records were made** (current list in the next section)**:** PO-Q3 to PO-Q11 and PO-Q12b. PO-Q12b (enabling `pg_cron` and creating jobs) needs its own PO approval. Collecting the PO-Q10 inventory does not authorize any cleanup. Implementation remains NOT AUTHORIZED, and each of the five phases needs separate authorization.

## Online MVP Phase 2 questions — PO decided 2026-12-16

These records answer PO-Q3, PO-Q4, PO-Q6, PO-Q7 and PO-Q9. The PO approved the proposals of the [Technical Design](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md) (Section 18).

| ID | Question | Status | Decision | Rationale | Design reference |
|---|---|---|---|---|---|
| PO-ON-20 | PO-Q3 Reconnection timeout | APPROVED | The 15-second window starts from the player's last successful contact. A player whose mobile browser is in the background and sends no more requests counts as disconnected. The 15-second rule of PO-ON-05 applies unchanged. | The server only trusts the player's own signed-in requests; it cannot tell a paused browser from a lost connection. | Sections 4.4 and 7 |
| PO-ON-21 | PO-Q4 Both players absent before the match | APPROVED (Private Room) | The player whose 15 seconds end first is removed. The remaining player keeps the room until its original expiry, which is never extended. **Superseded in part by PO-ON-26 (2026-12-17): the remaining player gets a new 30 seconds.** | Two friends with a shared network problem do not need a new room. | Section 8.1, Q1 |
| PO-ON-22 | PO-Q6 One Online activity at a time | APPROVED | A player has at most one Online activity. Joining a second room or match is blocked, and the player is offered Return or Leave. PO-ON-01 stays in force. | Two waiting activities could start two matches, and the player would lose one by timeout. Leaving the first one automatically could close a friend's room or forfeit a match by accident. | Section 8.1, Q3 |
| PO-ON-23 | PO-Q7 Re-entry after removal | APPROVED | A removed player may join again while the room is open and a seat is free. Not if the room is closed, expired or full, or the player is not eligible under the other approved rules. | A short interruption should not end the game with a friend. The fixed expiry prevents keeping a room alive by rejoining. | Section 7, "Rejoining after removal" |
| PO-ON-24 | PO-Q9 Rematch while the inviter is disconnected | APPROVED | Accepting is refused while the inviter is disconnected and possible again after they reconnect. The retention and rematch rules of PO-ON-13 stay as they are. | Otherwise the inviter would enter a match they do not see and lose it by timeout. | Section 8.2 |

Details from the design that the approval does not repeat:

- **PO-Q3:** the 15 seconds never start before the second player joined (Section 4.4). Without this, a Host who is sharing the Room Code would be removed the moment the friend joins.
- **PO-Q4:** the approval is about rooms. The Quick Match part of the proposal (both searches end) belongs to Phase 3 and is not recorded as decided.

**Still open:** PO-Q5, PO-Q8 and PO-Q11, and PO-Q12b for everything beyond the Phase 1 match sweep (PO-ON-19) and the Phase 2 room sweep (authorized with the implementation, see below).

**PO-Q10 is DECIDED (2026-12-16).** The PO confirmed that the 8 open rooms and 2 unfinished matches from before the lifecycle were their own test data, and approved closing the rooms and cancelling the matches, without deleting rows and without W/D/L. The PO reported the cleanup as done.

**One Supabase project (2026-12-16).** The PO decided to keep the current project for Preview and Production and not to create a second one.

These decisions did not authorize the implementation. The PO authorized it separately on 2026-12-16, including the sweep for rooms. The PO approved the merge and the Production deployment on the same day (merge commit `7feae06`) and reported `room_lifecycle` as switched on. Phase 3 (Quick Match) was implemented later, on a separate PO task of 2026-12-17, and is in Production.

## Private Room expiry — PO decided 2026-12-16, confirmed 2026-12-17

| ID | Decision | Approved rule |
|---|---|---|
| PO-ON-25 | Private Room expiry | **30 seconds** instead of 3 minutes, both for a waiting room (PO-ON-06, PO-ON-08) and for a room after its match (PO-ON-13). The Quick Match search stays at 3 minutes (PO-ON-10). |

Implemented by `20261222000000_waiting_room_30_seconds.sql` and `20261223000000_room_expiry_30s_numeric_codes.sql`.

## Private Room lifecycle as implemented — PO approved 2026-12-17

The PO keeps the behaviour that is already running. These decisions supersede only the conflicting parts of PO-ON-07, PO-ON-08 and PO-ON-21; the original texts above stay as the historical record.

| ID | Decision | Approved rule | Supersedes | Evidence |
|---|---|---|---|---|
| PO-ON-26 | New waiting time after a removal | If one of two players loses the seat before the match, the remaining player gets a **new 30 seconds** of waiting time, never less than what was left. | PO-ON-08 and PO-ON-21: "only the rest of the original time" | `20261222000000_waiting_room_30_seconds.sql`, `rps_settle_room_locked`; checks P2-10 and P2-13 of `phase2_room_lifecycle_verification.sql` (passed locally, LR-18) |
| PO-ON-27 | No room expiry while two players are in the room | Once the second player has joined, the waiting time does not close the room, also while a player is reconnecting. The 15-second reconnect rule (PO-ON-05, PO-ON-20) still applies; after a removal, PO-ON-26 applies. | PO-ON-08: expiry during the reconnect wait, and its priority when both end together | Same file and function |
| PO-ON-28 | Room Code reuse | A 5-digit Room Code may be given out again **one hour** after its room closed. Never two open rooms with the same code. | PO-ON-07: "its Room Code is never reused". A new room after expiry still gets its own code | `20261223000000_room_expiry_30s_numeric_codes.sql`, `rps_new_join_code` and the unique index on open rooms |

Delivery: [Phase 2 Implementation](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md). Production tests are open: PR-01 to PR-03 and PR-07 in the [Test Record](TEST_RECORD.md).

**Consequence of PO-ON-26:** the reason given for PO-ON-23, that a fixed expiry prevents keeping a room alive by rejoining, no longer holds. Each removal gives a new 30 seconds. PO-ON-23 itself is unchanged.

### Security requirement for PO-ON-28

**An old room or session must never gain access to a newly created room merely because the 5-digit code is used again.**

**Status 2026-12-17: fixed in the code and tested locally (PR-07). The migration is not applied and the fix is not deployed, so Production still has the issue.**

*Found by code review:* the Rejoin button sent only the old code, as a normal join. With the code in use again, it could put a player into another player's open room. *Fix:* Rejoin sends the room ID and the code, and the database function `rps_rejoin_private_room` (`20261226000000_room_rejoin_identity.sql`) decides.

| Path | Behaviour with the fix | Evidence |
|---|---|---|
| **Rejoin** | Only for a player who has or had a seat in exactly this room. The room must be open and still have this code. Otherwise refused, and no other room changes | Local test RJ-1 to RJ-7 (LR-20) |
| Old room page, sync, room state, match, leaving | They use the room ID or match ID (UUID) and check that the caller belongs to it. The code plays no part | Code review |
| Closed rooms | Never opened again. A new room with the same code has a new ID and no members from before | Code review |
| One-hour wait | `rps_new_join_code` gives up after 50 tries and returns its last candidate, which can be a code released less than an hour ago. This becomes likely only when most of the 100,000 codes are in use or recently released. Two open rooms can still never share a code | Limit of the implementation, backlog |

Two limits remain. Entering an old code by hand in the Lobby is a normal join of whichever room has the code now; that follows from reusing codes and is not a retained right. A page opened before the fix is deployed still sends the old request until it is reloaded, and the server cannot tell it from a normal join.

## WS-08 Leaderboard decisions — PO approved 2026-12-14

| ID | Decision | Approved rule |
|---|---|---|
| PO-WS08-01 | Leaderboard access | Changed by PO 2026-12-15: guests may view the ranked list; personal statistics remain signed-in only. Guests see the default avatar, because no anonymous Storage access or service-role key is approved. Originally: signed-in Online players only. |
| PO-WS08-02 | Page size | 25 by default; maximum 50. |
| PO-WS08-03 | Below-threshold statistics | Personal statistics remain visible; no official rank below 10 eligible completed Ranked Quick Matches (amended 2026-12-21; originally Online matches). |
| PO-WS08-04 | Personal position | Show personal rank even when outside the current page. |
| PO-WS08-05 | Ties | Competition ranking; identical Wins, Draws and Losses share rank. |
| PO-WS08-06 | Legacy Match Draws | Count as Draw. Amended 2026-12-21: legacy Best of 3 Match Draws are Private Room matches, so they no longer reach the Leaderboard (Ranked Mode counts Quick Matches only). Draws stay valid in the schema and in the ranking logic. |
| PO-WS08-07 | Ranking farming | Accept V1 risk; monitor after launch. |
| PO-WS08-08 | Ranking criteria | Wins DESC, Draws DESC, Losses ASC; supersedes the earlier Win Rate-based ranking proposal. |

**Ranked Mode — PO approved 2026-12-21.** The Leaderboard counts only completed Quick Matches with exactly two distinct players in seats 1 and 2 and a winner seat 1, 2 or none (Draw). Private Room is Casual and never counts; Direct Challenge is not counted. Each match counts once; the period stays all-time (PD-08); the 10-match threshold (PD-06), competition ranking (PO-WS08-05) and order (PD-07, PO-WS08-08; equivalent to Wins DESC → Draws DESC → (Wins − Losses) DESC) are unchanged. Implemented by migration `20261227000000_ranked_quick_match_leaderboard.sql` (F-01), which must be applied by the PO.

The authoritative technical contract is [WS-08 Leaderboard Technical Design V1.0](implementation/active/WS-08-Leaderboard-Technical-Design-V1.0.md), PO APPROVED 2026-12-14. Its approval does not authorize implementation, migrations, Storage policy changes, remote SQL verification, merge or deployment.

## Admin Dashboard decisions — PO approved 2026-12-24

| ID | Decision | Approved rule |
|---|---|---|
| PO-AD-01 | Admin Dashboard | Approved as an official roadmap task (Phase 1: Admin access, layout, User and Game Analytics, Live Monitoring from reliable data). |
| PO-AD-02 | Admin role | Option A: table `rps_admins` keyed by `rps_user_id`. Granted by the PO in the SQL Editor only; no API or client mechanism grants Admin; no Admin e-mail in code. |
| PO-AD-03 | Branch | Implementation on its own branch `feat/admin-dashboard`. |
| PO-AD-04 | Scripts | Migration, rollback and verification scripts may be written on the local branch. |
| PO-AD-05 | Hosted Supabase | The migration is NOT applied to Supabase Hosted without a separate PO approval. |
| PO-AD-06 | Time zone | Statistics in Asia/Ho_Chi_Minh (UTC+7). |
| PO-AD-07 | Test accounts | No account is excluded automatically; suspected test accounts are listed for the PO to confirm first. |
| PO-AD-08 | Traffic and Computer Mode | Traffic Analytics and Computer Mode tracking are deferred; the Privacy Policy is not changed in this task. |
| PO-AD-09 | Mobile and geography | Mobile and Geographic Analytics are not in Phase 1. |

Metric names follow what is measured: "Players in rooms, matches or the queue" is not called "online players", because it is not presence. Implementation record: [Admin Dashboard Phase 1](implementation/active/ADMIN-DASHBOARD-PHASE-1.md). These decisions do not authorize commit, merge, deployment or the Hosted migration.

## Approved domain decisions — 2026-12-07
| Ref. | Decision | Compatibility boundary |
|---|---|---|
| PO-01 / DOM-OPEN-01 | Online Best of 3 is a distinct, versioned Online ruleset. | Preserve Computer Best of 3 exactly under frozen S1.1 v1.0.1. |
| DOM-OPEN-02 | Canonical Online Match Outcome is WIN or DRAW. | WIN identifies winning Match Participant ID; DRAW has no winner ID; final score keyed by participant ID; participant-relative outcome derived. A cancelled match (PO-ON-04) has no outcome and is not a DRAW. |
| DOM-OPEN-03 | Online Match, Round, Submission and Outcome are separate concepts/types. | Do not generalize/refactor Computer Engine solely to force type reuse. |

These domain decisions were closed by explicit Project Owner instruction recorded in Architecture Proposal v1.6 §24. They close the listed questions only; they do not approve the full P2 Architecture Baseline.

## Open decisions
| ID | Decision | Required gate |
|---|---|---|
| PD-14 | Exact public share result/profile fields and OG privacy boundary | Before P5 sharing implementation. |
| AD-01–04 | Technology/provider/runtime/database/realtime selection | P2 architecture decision. |
| AD-15 | Technical identity broker, provider mapping and account-linking design | Before P3 account/profile implementation. |
| AD-16–18 | Public sharing strategy and invitation token security. The Private Room invitation link is an approved capability (PO-ON-01); its token design is open. The technical design must evaluate: unpredictable tokens; validation and expiration; whether the link exposes the Room Code or uses a separate token; authorization and room membership checks; replay and abuse protection. A choice that materially changes product behaviour or security exposure needs separate PO review. | Before sharing/invitation implementation. |
| Online MVP design | Questions left by PO-ON-01 to PO-ON-13, listed under "Open design questions" in [Architecture Status](ARCHITECTURE_STATUS.md). They do not reopen the approved rules. | In the technical design, before implementation of the affected part. |

## Mandatory interpretation
1. Approved product/domain decisions do not prove implementation.
2. Do not infer open decision values from vendor defaults.
3. Do not add deferred features to MVP.
4. Facebook and Google Login do not grant permission for automatic timeline publishing.
5. Never expose provider identifiers/tokens as public gamer IDs.
6. Do not expose private room state, hidden moves, personal match data, room codes or reusable room identifiers in public URLs/metadata. The invitation link (PO-ON-01) must follow the AD-16–18 design once approved.
7. Computer Mode must remain usable without authentication, network, database or realtime services.
8. Online is server-authoritative. Client-supplied identity, score, winner and timestamps are not trusted.
9. POC approval, P2 Architecture Baseline approval, implementation authorization and production release are separate gates.
