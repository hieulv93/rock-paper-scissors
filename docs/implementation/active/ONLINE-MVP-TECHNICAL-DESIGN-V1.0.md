# RPS ARENA — Online MVP Technical Design V1.0

**Status:** PO APPROVED — DESIGN BASELINE (PO-ON-14)  
**Revision:** 3  
**Approval date:** 2026-12-16  
**Implementation status:** Phases 1 to 3 (match clock, Private Room lifecycle, Quick Match) are implemented, merged and deployed to Production. Phase 4 (invitation link) is not implemented and not authorized. Phase 5 (release readiness) is open. What is tested on Production is in the [Roadmap](../../PROJECT_STATUS_AND_ROADMAP.md) and the [Test Record](../../TEST_RECORD.md). The approval of this design does not authorize implementation, migrations, deployment or configuration changes.  
**Superseded since the baseline (2026-12-17):** this text keeps the approved design of 2026-12-16. For Private Rooms, the 3-minute times are 30 seconds (PO-ON-25); the remaining player gets a new 30 seconds after a removal (PO-ON-26); a room with two players does not expire while waiting (PO-ON-27); Room Codes have 5 digits and can be reused after one hour (PO-ON-28). This affects Sections 4, 7, 8, 12 and 15.  
**Decided after the baseline approval (2026-12-16):** PO-Q1, PO-Q2 and PO-Q13 approved; PO-Q12a authorized, read-only (PO-ON-15 to PO-ON-18). PO-Q12b approved for the Phase 1 match sweep only (PO-ON-19). PO-Q3, PO-Q4 (Private Room part), PO-Q6, PO-Q7 and PO-Q9 approved (PO-ON-20 to PO-ON-24).  
**Open items:** PO-Q11 remains undecided. PO-Q5 and PO-Q8 have no separate decision record; Quick Match was built on the PO task of 2026-12-17. Also open: PO-Q12b beyond the Phase 1 match sweep and the Phase 2 room sweep. PO-Q10 is decided and done (2026-12-16). T-1 to T-7 remain open.  
**Baseline inspected:** `main` at `0684a4d0f45a37c064c9c88c436afb5ee8e53cd1`  
**Product authority:** PO-ON-01 to PO-ON-13 and PO-ON-15 to PO-ON-28 in the [Product Decision Register](../../PRODUCT_DECISION_REGISTER.md). If this document conflicts with the register, the register wins.

**Labels**

| Label | Meaning |
|---|---|
| CONFIRMED | Already approved by the PO, or verified in the current code |
| PROPOSED | Technical recommendation, not approved |
| OPEN | Not enough evidence, or a decision is still needed |
| PO APPROVAL REQUIRED | Changes or clarifies what players experience. IDs `PO-Q1` to `PO-Q13` are collected in Section 18 |

Source paths are relative to the repository root. `M/…` means `supabase/migrations/…`.

---

## 1. Executive Summary and Design Recommendations

The current Online code is a sound base: every rule already runs in PostgreSQL functions, under row locks, using the signed-in session. What is missing is **time**. No deadline exists anywhere, so a room or match can stay open forever. The design adds server-side deadlines and a Quick Match entry to the same match system. It adds no new service, framework or npm dependency.

**Core idea.** Every deadline is a timestamp stored in the database. Two callers apply overdue deadlines through the same idempotent functions:

1. **Settle on request:** every player action and every regular sync request (POST, Section 11.4) first applies whatever is overdue for that room or match. Active players get exact results at once.
2. **Background sweep:** a database job applies overdue deadlines when no browser is open. If it runs late or twice, results stay correct.

**Recommendations for the six technical questions**

| # | Question | Recommendation | Label |
|---|---|---|---|
| 1 | A player never presses Next Round | The next round opens when both press it, or automatically 8 seconds after the result. The 10 seconds start only when the round opens | APPROVED (PO-Q1, PO-ON-15) |
| 2 | Proof of connection | Each player's own signed-in room or search request is the evidence. Realtime Presence stays display-only | APPROVED for the 15-second rule (PO-Q3, PO-ON-20) |
| 3 | Both players absent before a match | Private Room: the player whose 15 seconds end first is removed; the other keeps the room until its original expiry. Quick Match: both searches end | Private Room: APPROVED (PO-Q4, PO-ON-21). Quick Match: open |
| 4 | Does the 15-second wait count towards the 3-minute search? | Yes. The search deadline never moves and wins if it ends first | PO-Q5 |
| 5 | Private Room and Quick Match at the same time | Not allowed: one Online activity per player. The player must return to or leave the first one | APPROVED (PO-Q6, PO-ON-22) |
| 6 | Deadlines with no browser open | Settle on request, plus a background sweep. Preferred: `pg_cron` every 10 seconds, **if** the project supports it. Once a minute is enough for correct results (Section 9.2) | PROPOSED; PO-Q12 |

**Other main recommendations**

- A separate unguessable invitation token, carried in the URL fragment. The link never contains the Room Code (PO-Q11).
- A new `cancelled` match status. Reusing `completed` without a winner would be counted as a Draw by the leaderboard (Section 2.4).
- Delivery in five phases. The shared match clock comes first, because everything else depends on it (Section 15).
- Every phase is released in separate steps: expand the database with the feature switched off, deploy a compatible application, then activate (Section 15.1).

---

## 2. Existing Architecture and Evidence

### 2.1 How a request works today — CONFIRMED

```mermaid
flowchart LR
  B[Browser] -->|"poll 2.5 to 3 s, POST actions"| P["src/proxy.ts<br/>session refresh"]
  P --> A["src/app/api/online/**<br/>validation, same-origin check"]
  A --> S["src/features/online/server-api.ts"]
  S -->|"rpc() with the user's session"| F["SECURITY DEFINER functions<br/>rules, locks, authorization"]
  F --> T[("rps_* tables<br/>RLS, no client grants")]
  B <-->|"Presence, display only"| R[Supabase Realtime]
```

| Area | Evidence | What it means for this design |
|---|---|---|
| Identity | `rps_require_user()` derives the player from `auth.uid()` (`M/20261210000000_ws01_ws02_identity_private_room.sql`) | Reuse unchanged. No function accepts a player ID from the client |
| Table access | All `rps_*` tables have RLS, no policies and no client grants | Keep for every new table |
| Direct RPC calls | Client functions are granted to `authenticated`, so a signed-in browser can call them without going through Next.js | Rules **and rate limits** must live in the database. An API-only limit can be bypassed |
| Room start | `rps_start_match` locks the room, then creates one match. Any one member's browser triggers it (`room-view.tsx:74-130`) | Idempotent, but it does not check that the other player is there |
| Round resolution | `rps_submit_move` and `rps_resolve_match_locked` resolve the round in the same transaction as the second move (`M/20261211010000_ws04_tiebreak.sql`) | Reuse. Add timeouts beside it, not a second engine |
| Departure | `rps_leave_room` closes the room; an active match ends by forfeit (`M/20261213000000_ws06_room_lifecycle.sql`) | Same effect, but the request must name the match the player sees (Section 7) |
| Rematch | `rps_match_rematches` allows one pending and one accepted request per match (`M/20261212000000_ws05_rematch.sql`) | Reuse. Add the retention deadline |
| Lock order | Room, then match (`rps_lock_rematch_source`, `rps_leave_room`). Exception: `rps_submit_move` locks only the match | A timeout can close a room, so all match changes must lock the room first (Section 12) |
| Statistics | Leaderboard functions count only `status = 'completed'` matches, and count a missing winner as a Draw | See 2.4 |

### 2.2 Next Round today — CONFIRMED

- When a round resolves, the server **immediately** increments `current_round`. The next round already accepts moves.
- "Next round" is a local button. It calls `setSeenRounds` and sends nothing to the server (`online-match.tsx:205`, `:373-383`).
- A refresh counts all earlier results as seen, so it skips the result screen.

The server therefore cannot know whether a player is still looking at a result. Starting a clock at resolution would penalize players who are reading it, which PO-ON-03 forbids. Waiting for both presses without a limit would let one player block the match.

### 2.3 Presence today — CONFIRMED

`src/features/online/presence-client.ts` uses the private Realtime channel `rps-online-players`. The WS-09 migration documents a limit: Realtime cannot verify the presence key a client chooses, so a modified client could make another player appear connected. Nothing in the database reads Presence. This supports PO-ON-05: Presence alone is not proof.

### 2.4 Gaps against the approved scope — CONFIRMED

| Approved rule | Current state |
|---|---|
| 10-second Move Timeout (PO-ON-03) | No deadline column or job |
| Cancelled match (PO-ON-04) | `rps_matches.status` allows only `ready`, `in_progress`, `completed`. A `completed` match without a winner counts as a Draw |
| 15-second reconnect, Host transfer (PO-ON-05, 08, 09) | No connection evidence, and no way to remove a member |
| 3-minute room expiry (PO-ON-06) and retention (PO-ON-13) | No expiry. `rps_rooms_closed_check` requires `closed_by_seat`, so a room cannot close without a leaver |
| Quick Match (PO-ON-10 to 12) | Only the reserved value `source_type = 'quick_match'` exists. Its `source_room_id` must be null, which fits |
| One match at a time (PO-ON-01) | Not enforced. `rps_create_private_room` and `rps_join_private_room` never check other rooms or matches |
| Invitation link (PO-ON-01) | Not implemented. The only credential is the 8-character Room Code, sent in a POST body |

### 2.5 Deployment evidence

| Item | Finding | Label |
|---|---|---|
| Vercel configuration, CI | No `vercel.json` and no `.github` folder in the repository | CONFIRMED |
| Scheduler | No `pg_cron`, `pg_net` or cron use in migrations or source | CONFIRMED |
| Missing database functions | `callRpc` and `classifyRpcError` turn an unknown function into `SERVER_ERROR` (HTTP 500). Nothing detects an older database | CONFIRMED |
| Vercel and Supabase plans; enabled extensions; applied migrations | Not recorded in the repository and not queried | OPEN |
| Environments | Early migrations call `rps-arena-dev` non-production. From WS-05/06 on it is "the official database: treat as production-impacting" | CONFIRMED conflict; treat it as production |

### 2.6 Document inconsistencies found (not changed)

- **All-Draw players:** the task brief says a player with zero Wins + Losses is "not ranked by Win Rate". That is compatible with WS-08 only in the sense that nobody is ranked by Win Rate. Under PD-06/PD-07 a qualified all-Draw player **is ranked** by Wins → Draws → Losses. This design keeps WS-08 unchanged.
- **Delivery status:** `README.md` still says Online is not in the source tree. `ARCHITECTURE_STATUS.md` and `PROJECT_OVERVIEW.md` still describe WS-04 to WS-06 as unmerged, but their code is on `main`.
- **Missing file:** `ARCHITECTURE_STATUS.md` cites `WS-05-Online-Rematch-Specification.md`, which is not in `docs/implementation/active/`.

---

## 3. Proposed Overall Architecture

```mermaid
flowchart TB
  subgraph Entry["Entry: separate per mode"]
    PR["Private Room<br/>Room Code or invitation"]
    QM["Quick Match<br/>matchmaking queue"]
  end
  subgraph Shared["Shared Online Match system in PostgreSQL"]
    CM["Create match"]
    RC["Round clock<br/>open, deadline, retry"]
    RS["Resolution<br/>moves, timeouts, forfeit"]
  end
  PR --> CM
  QM --> CM
  CM --> RC --> RS
  RS --> RC
  RS --> LB["Leaderboard: completed matches only"]
  REQ["Player requests<br/>settle first, then act"] --> Shared
  REQ --> Entry
  SW["Background sweep<br/>scheduler to be verified"] --> Shared
  SW --> Entry
```

| ID | Decision | Detail |
|---|---|---|
| D-01 | **Deadlines are data** | Existing: none. Proposed: store each deadline as a timestamp and compare it with the database clock under the row lock. Rationale: correct whoever evaluates it, and when. Alternatives: in-memory timers (lost in serverless functions); one scheduled job per deadline (many jobs to create and cancel). Trade-off: every write path must settle first. PO approval: no |
| D-02 | **Keep rules in PostgreSQL** | Existing: all rules are already there. Proposed: extend those functions. Rationale: atomic with the data, and works without a browser. Alternative: a game server, which is a new service to run and pay for. Trade-off: SQL needs its own verification scripts, as today. PO approval: no |
| D-03 | **Keep polling for the MVP** | Existing: 2.5–3 s polling. Proposed: adaptive polling (Section 9.4). Rationale: proven, and self-healing after network loss. Alternative: Realtime broadcast as a hint plus slower polling; recommended later if load requires it. Trade-off: more requests (Section 17, R-1). PO approval: no, but see PO-Q12 for cost |

**Ownership.** The database owns every state change. Next.js validates input, checks the origin and maps errors. The browser displays state, sends actions and runs a display-only countdown.

---

## 4. State Machines and Lifecycle Diagrams

### 4.1 Private Room

```mermaid
stateDiagram-v2
  [*] --> waiting: create, expires in 3 min
  waiting --> full: second player joins
  full --> waiting: 15 s passed, member removed, Host transferred if needed
  full --> in_match: both active, match created, expiry cleared
  waiting --> closed: 3 min passed or a member leaves
  full --> closed: 3 min passed or a member leaves
  in_match --> retention: match completed, expires in 3 min
  in_match --> closed: match cancelled or a member leaves
  retention --> in_match: rematch accepted
  retention --> closed: 3 min passed or a member leaves
  closed --> [*]
```

Only `waiting`, `full` and `closed` are stored in `rps_rooms.status`, as today. `in_match` and `retention` are `full` rooms whose latest match is active or completed.

### 4.2 Quick Match request

```mermaid
stateDiagram-v2
  [*] --> searching: Find match, expires in 3 min
  searching --> paired: server reserves two active players
  paired --> matched: both confirmed active, match created
  paired --> searching: the other player dropped, original deadline kept
  paired --> dropped: this player absent for 15 s
  searching --> expired: 3 min passed
  paired --> expired: 3 min passed
  searching --> cancelled: player stops searching
  paired --> cancelled: player stops searching
  matched --> [*]
  dropped --> [*]
  expired --> [*]
  cancelled --> [*]
```

### 4.3 Match and round

```mermaid
stateDiagram-v2
  [*] --> in_progress: created with round 1 scheduled
  state in_progress {
    [*] --> scheduled
    scheduled --> open: opens_at reached
    open --> resolved: both moves, or exactly one player timed out
    open --> retry_scheduled: no moves, first attempt
    retry_scheduled --> retry_open: opens_at reached
    retry_open --> resolved: both moves, or exactly one player timed out
    resolved --> scheduled: match not decided
  }
  in_progress --> completed: target reached, Tie-break won, Single Round resolved, 2 timeouts in a row, or forfeit
  in_progress --> cancelled: no moves in the retry
  completed --> [*]
  cancelled --> [*]
```

`scheduled` and `open` are **not stored**. They follow from comparing the clock with `round_opens_at`, so no job is needed to open a round.

### 4.4 Player connection (pre-match only)

| State | Definition (PROPOSED) |
|---|---|
| Active | The server handled a room or search request from this player in the last 5 seconds |
| Reconnecting | No request in the last 5 seconds, and the 15-second deadline has not passed |
| Gone | Reconnect deadline passed (formula below) |

**Reconnect deadline, calculated separately for each player:**

| | Formula |
|---|---|
| Private Room | `greatest(last_seen_at, pair_formed_at, room_lifecycle.resumed_at) + 15 s` |
| Quick Match | `greatest(last_seen_at, pair_formed_at) + 15 s` |

`expires_at` is checked first and never moves, so the wait always ends at `expires_at` at the latest. `resumed_at` is the last time `room_lifecycle` was switched on; Section 9.5 explains its effect.

`pair_formed_at` is when the second player joined the room, or when the server paired two searches. During a match this state has no effect: only the move deadline matters (PO-ON-03).

### 4.5 Rematch

The states stay `pending`, `accepted`, `declined` and `cancelled`. New rule: when the retention ends, the room closes and a pending request becomes `cancelled`.

### 4.6 Who may change what

| Change | Triggered by | Validated by |
|---|---|---|
| Join, leave, move, Next Round, rematch, search, cancel search | The player's own request | Session, membership, state and deadline, under locks |
| Start match | Either member's poll | Both active, room not expired, neither in another activity |
| Timeout, retry, cancel, expire, remove, transfer Host | Any request for that object, or the sweep | Deadline passed, checked under the lock |

---

## 5. Sequence Diagrams for Critical Flows

### 5.1 Private Room: join and automatic start

```mermaid
sequenceDiagram
  participant H as Host
  participant G as Guest
  participant DB as Database
  H->>DB: create room
  DB-->>H: room code, invitation, expires_at = now + 3 min
  loop every 2 s
    H->>DB: poll room, records last_seen
  end
  G->>DB: join with code or invitation
  DB-->>G: full, pair_formed_at = now
  H->>DB: poll room
  Note over DB: Room lock. Not expired, both seen since pair_formed_at, both free
  DB->>DB: create match, round 1 opens in 3 s, clear expires_at
  DB-->>H: match
  G->>DB: poll room
  DB-->>G: same match
```

### 5.2 Pre-match disconnect of the Host

```mermaid
sequenceDiagram
  participant H as Host
  participant G as Guest
  participant DB as Database
  Note over H: App in background, no requests
  G->>DB: join, pair_formed_at = T
  loop every 1 s
    G->>DB: poll, opponent reconnecting
  end
  alt Host polls before T + 15 s and before room expiry
    H->>DB: poll room
    DB-->>H: match created
  else Room expiry comes first or at the same time
    DB-->>G: room closed, expired
  else T + 15 s comes first
    DB->>DB: remove Host, Guest takes seat 1
    DB-->>G: waiting as Host, same code, same expiry
  end
```

### 5.3 Round with one timeout, then the next round

```mermaid
sequenceDiagram
  participant A as Player A
  participant B as Player B
  participant DB as Database
  Note over DB: Round 1 open, deadline D
  A->>DB: move
  Note over B: no move
  A->>DB: poll just after D
  DB->>DB: settle. B loses round 1, B streak = 1
  DB->>DB: round 2 opens at settlement + 8 s
  DB-->>A: round 1 result, opens_at, server time
  A->>DB: Next Round
  B->>DB: Next Round
  DB->>DB: both ready, opens_at = earlier of itself and now + 2 s
  DB-->>B: opens_at, deadline = opens_at + 10 s
```

### 5.4 Quick Match with a disconnect before the match

```mermaid
sequenceDiagram
  participant A as Player A
  participant B as Player B
  participant DB as Database
  A->>DB: find match
  B->>DB: find match
  A->>DB: poll
  DB->>DB: both active, reserve pair P at T
  Note over B: connection lost
  loop every 1 s
    A->>DB: poll, opponent found, connecting
  end
  DB->>DB: T + 15 s, drop B, A searches again with its original deadline
  DB-->>A: searching
```

### 5.5 Both browsers closed during a match

```mermaid
sequenceDiagram
  participant SW as Sweep
  participant DB as Database
  SW->>DB: deadline passed, no moves
  DB->>DB: attempt 2 scheduled
  SW->>DB: deadline passed again, no moves
  DB->>DB: match cancelled, room closed, no W/D/L
```

Time until the match is cancelled, counted from the opening of the round: 10 s round + sweep delay + 8 s pause + 10 s retry + sweep delay. That is at most about 50 seconds with a 10-second sweep and about 2.5 minutes with a one-minute sweep. The result is the same.

---

## 6. Round Progression and Next Round Design

### 6.1 Next Round (D-04) — PO APPROVED (PO-Q1, PO-ON-15)

**Keep the button. The server opens the next round when both players press it, or automatically after a maximum pause.**

| Step | Server behaviour |
|---|---|
| Round resolves, or a mutual timeout triggers the retry | `round_opens_at = settlement time + 8 s`; `round_deadline_at = round_opens_at + 10 s`; both ready flags are cleared |
| A player presses Next Round | Records readiness, only if the request names the round and attempt that are waiting to open (rules below) |
| Both are ready | `round_opens_at = least(round_opens_at, now + 2 s)`; the deadline moves with it. It can only become earlier |
| `round_opens_at` is reached | The result closes on both screens and the moves become available. Nobody still has to press anything |
| Move before `round_opens_at` | Refused with `ROUND_NOT_OPEN`. The client enables the buttons from server time, so this is rare |
| First round of any match, including a rematch | Opens 3 seconds after the match is created, so the second browser can load it. Shown as a "Get Ready" countdown (PO-Q2, approved as PO-ON-16) |

#### Exact timeline

`T0` is the database time at which the previous round was settled. All times are in seconds after `T0`.

| Moment | Both press (first at 2.0, second at 3.0) | Second presses late (at 7.0) | One or nobody presses |
|---|---|---|---|
| Result available, opening time set to 8.0 | 0 | 0 | 0 |
| Opening time after the presses | 3.0 + 2 = **5.0** | Earlier of 8.0 and 9.0 = **8.0** | **8.0** |
| Countdown shown instead of the button | 3.0–5.0 | 7.0–8.0 | From a player's press to 8.0 |
| Round opens, result closes, moves enabled | 5.0 | 8.0 | 8.0 |
| 10-second clock runs | 5.0–15.0 | 8.0–18.0 | 8.0–18.0 |
| First moment a timeout is possible | 15.0 | 18.0 | 18.0 |

- **Nobody can block.** The latest opening is fixed at `T0` and can only move earlier.
- **Nobody is penalized early.** The server refuses moves and cannot record a timeout before the round opens. The full 10 seconds always follow the opening.
- **A mutual timeout** uses the same timeline before the retry. The message says that nobody played and the round is repeated.
- **The round that ends the match** has no pause; the final result is shown.
- **Late settlement** moves `T0` itself, so the pause and the 10 seconds are never shortened.

#### When a Next Round request counts

`rps_ready_next_round(p_match_id, p_round, p_attempt)` has no defaults. `p_round` and `p_attempt` name the round that is **waiting to open**, as shown by the page when the button was pressed. After taking the locks and settling, the function checks in this order:

| Check | If not met |
|---|---|
| 1. Match is `in_progress` and `clock_managed`, and `match_clock` is on | Return the current state, write nothing |
| 2. `p_round` and `p_attempt` equal the match's current round and attempt | Same |
| 3. The database time is before `round_opens_at` | Same |
| 4. The round follows a result or a mutual timeout, so it is not round 1, attempt 1 | Same. The 3-second start countdown has no button |
| 5. This player is not yet marked ready | Same. A repeat does not change the opening time |

Only if all five are met is the player marked ready. If both are then ready, the opening moves as described above.

Example: the request for round 2 arrives when round 2 is already open, or when the match is already waiting for round 3. It fails check 3 or check 2, and readiness for round 3 stays empty. The server never replaces a missing or old round with the current one. The client repeats a failed request with the original round and attempt.

#### How clients receive and show the round state

| Screen | Shown while | Content |
|---|---|---|
| Result | Before the player presses | Round result, Next Round button, "Next round in N" |
| Waiting | The player pressed, the other has not | Result, "Waiting for opponent", same countdown |
| Countdown | Both pressed | "Round 2 starts in N" |
| Open | Opening time until deadline | Moves and the 10-second countdown |
| Locked in | The player's move was accepted | Own move, "Waiting for opponent" |
| Checking | The countdown reached zero | Moves disabled, immediate read of the settled state |

1. The response that contains the result also contains `roundOpensAt`, `roundDeadlineAt`, `roundAttempt` and `serverNow`. From then on the client knows the latest opening time, even if later polls fail.
2. An earlier opening reaches the second presser in the response to the press, and the first presser by the one-second poll. The 2-second lead time is meant for this. It is a target, not a guarantee.
3. The client estimates server time from `serverNow`, corrected by half of the request time. At the opening it enables the moves itself, without waiting for a poll.
4. If the estimate is slightly early, the server answers `ROUND_NOT_OPEN` and the client sends the same move once more at the opening time.

**Remaining limit.** If the first presser's connection fails during the 2-second lead, that player learns of the earlier opening late and loses part of the 10 seconds. This is the approved disconnect rule: no additional time (PO-ON-03). The server cannot distinguish it from any other connection loss.

**Why 2 and 3 seconds.** During these phases clients sync every second. On a normal connection both players see the opening time before it arrives. **This is a target, not a guarantee:** a slow request, packet loss or a paused browser can take longer. What the server does guarantee is that no move or timeout counts before the opening, and that the deadline is 10 seconds after it. The 2 seconds are checked against real delays in Phase 1 (T-7). The 8-second maximum is also validated in Phase 1 (PO-ON-15).

**Compatibility with PO-ON-03.** The rule says the clock never runs "while the previous result is still shown or a player still has to press Next Round". With an automatic opening both conditions end at the same moment as the clock starts. The visible change is that the result screen can close by itself. The PO approved this (PO-ON-15).

| | Content |
|---|---|
| Existing | The button is local only, and the server opens the next round at once (2.2) |
| Rationale | No stalling; fast when both are ready; opening and deadline are known in advance, so no job is needed |
| Trade-offs | A slow reader sees a result for at most 8 s. All rounds stay visible in the history at the end |

### 6.2 Alternatives

| Option | Stall-proof | Speed | Assessment |
|---|---|---|---|
| **A. Both press, maximum 8 s** | Yes | Fast when both press | **Recommended** |
| B. Fixed pause, no button | Yes | Same pause every round | Simplest. Good fallback if the PO prefers no button |
| C. Wait until both press | **No** | — | Rejected: one player can block the match |
| D. First press starts a countdown | Only with an extra maximum | Medium | More complex, and one player hurries the other |
| E. Pressing late counts as a timeout | Yes | Fast | Rejected: penalizes reading the result, contrary to PO-ON-03 |

### 6.3 Special cases

| Case | Behaviour |
|---|---|
| Disconnect while the result is shown | The round opens at the 8-second maximum and the 10 seconds run. A player who returns has the time that is left |
| Duplicate, late or stale Next Round | No effect; returns the current state (checks in 6.1). It can never mark a later round |
| Refresh while the result is shown | The player sees the countdown to the next round. Refreshing does not count as pressing |
| Several tabs | Any tab's press counts for the player |
| Late settlement | The next opening is calculated from the **settlement time**, never from the old deadline. A slow job cannot use up a player's next round |

### 6.4 Timeout rules in the database (PO-ON-03, CONFIRMED rules)

Run under the match lock when `clock_timestamp() >= round_deadline_at`:

| Moves present | Result |
|---|---|
| Two | Normal resolution (safety net). Both streaks reset to 0 |
| One | The player without a move loses the round. That player's streak +1, the other's resets to 0. Streak 2 ends the match with `end_reason = 'timeout'`; otherwise normal scoring applies |
| None, attempt 1 | Same round, attempt 2. Streaks unchanged |
| None, attempt 2 | Match `cancelled`; its Private Room closes |

A normally resolved round also resets both streaks, because a streak counts consecutive resolved rounds. A mutual timeout never leaves a move row behind, so the existing move key (match, round, player) still works for the retry.

**Direct consequences of the approved rules, confirmed by the PO (PO-Q13, PO-ON-17):**

- A single timeout in a **Tie-break** round loses the match, because the first Tie-break win decides it.
- A single timeout in **Single Round** loses the match.

---

## 7. Presence, Disconnect and Reconnect Design

### D-05 — Connection evidence

| | Content |
|---|---|
| Existing | No server-side evidence. Presence is display-only and its key can be forged (2.3) |
| Proposed | The signed-in room or search sync request (POST, Section 11.4) updates that player's own `last_seen_at`. No additional heartbeat. Reading a page or a GET route never counts |
| Rationale | The player is derived from the session, so nobody can fake another player. It proves the browser can reach the server for this room, which is what starting a match needs |
| Alternatives | Realtime Presence: forgeable and not readable inside the transaction. Separate heartbeat endpoint: more traffic, same information. Tab-close message: unreliable, so at most a hint |
| Trade-offs | The regular room request becomes a small write, so it changes from GET to POST |
| PO approval | PO-Q3, for the visible effect on mobile: APPROVED (PO-ON-20) |

**Temporary interruption or real disconnect?** The server does not guess. Five seconds without a request only changes the display to "Reconnecting…". Fifteen seconds has consequences. A short network problem therefore costs nothing.

**When the 15 seconds start.** From the player's last request, but never before the pair was formed. Without the second part, a Host who was in a messaging app when the friend joined would be removed instantly. For the same reason, a Private Room's 15 seconds never start before `room_lifecycle` was last switched on (formula in 4.4, rules in 9.5).

**Important mobile effect (PO-Q3).** Phones often pause a browser that is in the background. A Host who leaves the browser to send the link is "disconnected" until they return:

- While the Host is alone, nothing happens. The room simply has its 3 minutes.
- Once the friend joins, the Host has 15 seconds to return. Otherwise the friend becomes Host and the first Host loses the seat, as PO-ON-05 and PO-ON-09 require.

### Reconnecting

1. The page loads with a plain read, then sends a sync request at once. Both validate the session with `rps_require_user()`.
2. The sync request settles anything overdue and returns the current state. Until then, a round whose deadline has passed is shown as "Checking", not as playable.
3. The client shows that state. Nothing from local storage is trusted.

| Situation on return | Result |
|---|---|
| Within the time limits | The same room, search or match continues |
| Removed from the room | "You were disconnected from this room." The player may join again under the rules in "Rejoining after removal" below (PO-Q7) |
| Room or search expired | Expiry message and a button for a new room or Search Again |
| Match moved on, completed or cancelled | Current round, result, or cancellation notice |

### Rejoining after removal — PO APPROVED (PO-Q7, PO-ON-23)

1. Removal deletes the membership, so the removed player is free to start another activity at once.
2. An old tab that keeps polling gets `ROOM_NOT_FOUND`. **A poll never adds a player back.** The page shows a Rejoin button, which uses the code it already knows. *(Since PR-07 with the room ID; the database accepts only a player who had a seat in that room.)*
3. Rejoin is a normal join: room open and not expired, seat free, player not in another activity. All of this is checked in one transaction under the room lock and then the player lock.
4. The returning player always takes seat 2, also if they were Host before. The current Host stays Host.
5. The room keeps its original expiry (superseded by PO-ON-26 and PO-ON-27). A new pair gets its own 15-second protection, counted from the new join.

| Situation | Result |
|---|---|
| The player has started a search or another room since | `ALREADY_ACTIVE`; they must leave that first |
| Another friend took the seat | `ROOM_FULL` |
| The match started with another friend | `ROOM_FULL`; the removed player has no access to that match |
| Room expired or closed | `ROOM_CLOSED`; create a new room |

Repeated leaving and rejoining cannot keep a room alive, because the 3 minutes never change. *(No longer true since PO-ON-26.)*

### Several tabs or devices

They count as one player. A player stays connected while any tab is active, and one accepted move locks all tabs (existing rule). The database is the only authority, so an old tab can show old information but must not be able to act on it:

| Stale action | Protection |
|---|---|
| Old response arrives after a newer one | The client ignores a lower `stateVersion` **of the same room or match** (existing). Versions of different objects are never compared |
| Move or Next Round for an earlier round or attempt | The request names match, round and attempt; the server refuses or ignores it |
| Accepting or cancelling an old rematch request | The request ID is required (existing) |
| Cancelling a search that has ended | The request ID is required; a newer search is not touched |
| Starting or joining something in a second tab | `ALREADY_ACTIVE` with the current activity |
| **Leaving from an old screen while a newer match is running** | The expected match is mandatory; see "Leave names the expected match" below |

#### Leave names the expected match

**Gap today:** `rps_leave_room(p_room_id)` forfeits whichever match is active in the room. A tab that still shows an old result can therefore forfeit the rematch that started in another tab. The client checks first, but the rematch can start between the check and the request.

**New contract:** `rps_leave_room_checked(p_room_id, p_expected_match_id)`. Both parameters are required and have no default. The second is the ID of the match the page shows, or an explicit `null` for "I see a room without a match". The check runs under the room lock, after settling, so no rematch can start in between.

| Room at that moment | Expected match | Result |
|---|---|---|
| Active match | That match | Forfeit, room closes, as today |
| Active match | Another match, or `null` | **Nothing changes.** `accepted: false` and the current state; the page shows the running match |
| No active match | The room's latest match, or `null` if there has been none | Room closes, no forfeit |
| No active match | Anything else | Nothing changes. `accepted: false` and the current state |
| Already closed | Any | Nothing changes; current state, as today |

Quick Match needs no extra rule, because `rps_leave_match` always names its match.

**Requests without the expected match** come from pages loaded before the release. They still call `rps_leave_room(p_room_id)`:

| Moment | Active match in the room | No active match |
|---|---|---|
| Before activation (15.1, steps 1 to 4) | As today. The existing gap remains for old tabs until activation | As today |
| After activation | **Refused, never a forfeit.** Nothing changes; `LEAVE_MATCH_REQUIRED`, HTTP 409. The player reloads the page and can then leave | Room closes. No match can be lost |

- "After activation" means that `match_clock` has been switched on once. This is stored and is **not** undone when a switch is turned off.
- The rule is in the database, so it also covers direct function calls.
- The status must not be 404: the old result page treats 404 as a successful departure (`rematch-panel.tsx:172`). With 409 it shows an error. If the player presses again, it opens the Lobby, and the match still continues.

The client asks for the player's current activity when a tab becomes visible again, and then shows that room, search or match.

**Cleanup.** `last_seen_at` is a column on existing rows, so no presence records accumulate. Realtime removes its own entries as today.

**Manipulation.** A player can only keep themselves "active", for example with a script. The match then starts and they lose by timeout. Modified Presence data never reaches the game state.

---

## 8. Private Room and Quick Match Design

### 8.1 Answers to the technical questions

**Q1. Both players disconnect before a Private Room match (D-06) — PO-Q4, Private Room part APPROVED (PO-ON-21).**  
PO-ON-05 covers one absent player. Proposed: process the two 15-second deadlines in order. The first player to run out is removed. The other becomes Host if needed and keeps the room until its original expiry, even if absent at that moment. If both end at exactly the same time, the Host stays. Room expiry always takes priority.  
*Alternative:* close the room at once. This frees the room sooner, but both friends need a new room after a shared network problem.  
*Quick Match:* both requests end as `dropped`. There is no shared room worth keeping.

**Q2. The 15-second wait and the 3-minute search (D-07) — PO-Q5.**  
The request's deadline is set once, at creation, and never moves. PO-ON-10 says each request lasts at most 3 minutes.

| Example (request created at 0:00) | Result |
|---|---|
| Paired at 1:00, opponent drops, wait ends at 1:15 | Searching again, 1:45 left |
| Paired at 2:50, opponent does not return | Expires at 3:00, during the wait. The opponent's request is handled by its own deadlines |
| 2:56, another player becomes available | Not paired: the last 5 seconds are too short to confirm a pair reliably |

*Alternatives:* pausing the clock gives a fairer search but allows more than 3 minutes. Extending it conflicts with PO-ON-10.

**Q3. Private Room and Quick Match at the same time (D-08) — PO-Q6, APPROVED (PO-ON-22).**  
*Existing, verified:* a player can create or join any number of rooms and be in several unfinished matches. `rps_room_members` is unique per room only, and no function checks other activity.  
*Proposed:* at most one of the following per player: an open room before its match, an active match, or a live search. A second attempt returns `ALREADY_ACTIVE`, and the screen offers "Return" or "Leave".  
*Rationale:* PO-ON-01 forbids more than one match at a time. With automatic start, two waiting activities could create two matches within seconds, and the player would lose one by timeout.  
*Alternative:* silently leave the first activity. Simpler for the player, but it would close a friend's room or forfeit a match by accident.  
*Retention:* a completed room does not block new activity. If a player starts something new while their own rematch request is pending, that request can no longer be accepted: accepting checks, under both player locks, that both players are free. The request is not cancelled in the same transaction, because that would need a room lock after a player lock (Section 12.1).

**Q4. Concurrent and duplicate requests.** Locks, uniqueness rules and idempotent results; see Section 12.

**Q5. Atomic reservation.** Pairing and match creation each run in one transaction:

1. Take the matchmaking lock.
2. Select the oldest eligible request other than the caller's: `searching`, seen within 5 seconds, more than 5 seconds left.
3. Mark both `paired` with the same `pair_id`.
4. On a later poll, when **both** have been seen after pairing: lock both players, check that neither has another activity, create the match and mark both `matched`.

Step 4 is the confirmation that makes PO-ON-11 meaningful. It normally takes one or two seconds. A player who vanished just before pairing is dropped instead of losing a match.

**Q6. Two workers pair the same player.** Not possible. The matchmaking lock lets one pairing run at a time, and the status is checked again inside it. A unique rule (one live request per player) is the second safeguard. The second worker finds no `searching` request and does nothing.

### 8.2 Private Room rules

| Rule | Implementation |
|---|---|
| Expiry (PO-ON-06, 08) | `expires_at` is set at creation and never moved while waiting. It is checked **first**, so it wins ties |
| Host removal (PO-ON-09) | The remaining player moves from seat 2 to seat 1. The code already treats seat 1 as Host everywhere (`SEAT_ROLE_LABEL`), and joins always fill seat 2. Code, link, format and expiry do not change |
| Automatic start (PO-ON-05) | The match is created inside either member's poll. No separate start request is needed |
| Retention (PO-ON-13) | `expires_at = completed_at + 3 min`, set when the match completes. An accepted rematch clears it |
| Rematch while the requester is gone | Accepting requires the requester to be active. Otherwise the requester would join a match they do not see and lose by timeout (PO-Q9, approved as PO-ON-24) |
| Expired code (PO-ON-07) | Room rows are kept and `join_code` is unique, so a code is never issued twice. *Superseded by PO-ON-28: reuse after one hour. Rejoin therefore names its room (PR-07)* |
| Formats | Best of 3 and Best of 5. The existing Single Round option stays as it is |

### 8.3 Quick Match rules

- **Format:** always `best_of_3`. The client cannot choose.
- **Seats:** technical only. The screen shows "You" and "Opponent", never Host or Guest.
- **Order:** oldest request first, by the time the request was created. Details are in Section 8.4.
- **Leaving an active match:** forfeit, as in a Private Room, through a match-based leave function because there is no room (PO-Q8).
- **After the match:** result page with "Find new match" and "Back to Lobby". No rematch; `rps_request_rematch` already refuses a match without a room.
- **Meeting the same opponent again:** allowed. The farming risk is already accepted (PO-WS08-07).

### 8.4 Queue position when a pairing fails — PROPOSED

A request keeps its creation time and its 3-minute deadline for its whole life. Both are never reset. A player who returns from a failed pairing is therefore ahead of everyone who started later.

| Why the pairing failed | Remaining player | Other player |
|---|---|---|
| Opponent did not return within 15 s | `searching`, same position, same deadline | `dropped`. A new search starts at the back |
| Opponent stopped searching | `searching`, same position, same deadline | `cancelled` |
| Opponent's 3 minutes ended | `searching`, same position, same deadline | `expired`. Search Again starts at the back |
| The player's own 3 minutes ended during the wait | `expired`. Search Again starts at the back | `searching`, same position, if still within both limits |
| Both did not return | `dropped` when their own 15 seconds end, even if the opponent was dropped first | `dropped` |
| One is found in another activity when the match is created | `searching`, same position, same deadline | `cancelled` |
| Technical error while creating the match | Both return to `searching` with the same position; the next poll tries again | — |

- A request whose player is not active is **skipped, not removed**. It keeps its position and can be paired again as soon as its player returns, until its deadline.
- The position is not a promise of time: it depends on how many active players are searching. The screen should show the time searched, not a number in the queue.

---

## 9. Expiration and Background Processing Design

### 9.1 Deadlines

| Deadline | Stored in | Settled when reached |
|---|---|---|
| Move, 10 s | `rps_matches.round_deadline_at` | Section 6.4 |
| Pre-match reconnect, 15 s | Calculated, not stored: formula in Section 4.4 | Remove the member, or drop the request |
| Room waiting, 3 min | `rps_rooms.expires_at` | Close, `close_reason = 'waiting_expired'` |
| Completed room, 3 min | `rps_rooms.expires_at` | Close, `close_reason = 'retention_expired'`; cancel a pending rematch |
| Quick Match search, 3 min | `rps_matchmaking_requests.expires_at` | `expired` |

### 9.2 Mechanism (D-09)

**What is really required.** The sweep is needed so that abandoned rooms, searches and matches end without a browser. Its speed does not affect results: active players settle their own deadlines on request. One run per minute is enough. Ten seconds is a preference that shortens the cleanup delay.

| Option | Assessment |
|---|---|
| Settle on request only | Exact for active players, but nothing happens when all browsers are closed. **Necessary, not sufficient** |
| **`pg_cron` in the database** | **Preferred.** No HTTP call, no secret, same transaction rules. Support on this project is OPEN |
| Vercel Cron | Fallback. Needs a protected endpoint, a secret, the server-only database key and a suitable plan |
| Supabase Edge Function on a schedule | Also started by `pg_cron`; adds a network hop without benefit |
| External scheduler | New service and secret; rejected |

#### What is known and what is not

| Category | Statement |
|---|---|
| **Platform documentation** | Supabase documents Cron based on `pg_cron`, and schedules in seconds for Postgres 15.1.1.61 or later ([Supabase Cron](https://supabase.com/docs/guides/cron/quickstart)) |
| **Platform documentation** | Vercel Cron: at most once a day on Hobby, once a minute on Pro ([Vercel Cron](https://vercel.com/docs/cron-jobs/usage-and-pricing)). Vercel's newer Schedules pages give different Hobby figures |
| **Platform documentation** | Supabase may pause a Free project after about a week of low activity ([Supabase](https://supabase.com/kb/faqs/platform/free-project-pausing)). Whether a scheduled job counts as activity is not stated there |
| **Repository evidence** | No scheduler, no `vercel.json`, no use of cron or `pg_net`. The plans and the Postgres version are not recorded |
| **Unknown environment facts** | Postgres and `pg_cron` versions; whether the extension is available or already enabled; existing jobs; plans; which database Production uses |

#### Read-only verification — authorized (PO-Q12a, PO-ON-18); SQL not executed yet

These statements only read. An authorized person runs them in the environment identified in Section 15.3.

```sql
select version();
select name, default_version, installed_version
from pg_available_extensions where name = 'pg_cron';
select extname, extversion from pg_extension where extname = 'pg_cron';
-- Only if the extension is already installed:
select jobid, schedule, active from cron.job;
```

Also read in the dashboards: the Supabase and Vercel plans, and current usage. A listed extension version proves availability, not that a 10-second job works. That is only proven by a test job, which is a change and needs PO-Q12b.

#### Decision by result

| Verified result | Mechanism | Longest extra delay for abandoned items | Needs |
|---|---|---|---|
| **S1.** Schedules in seconds work | `pg_cron` every 10 s | About 10 s | PO-Q12b |
| **S2.** Only schedules in minutes | `pg_cron` every minute | About 60 s | PO-Q12b |
| **S3.** No `pg_cron`, but Vercel can run every minute | Vercel Cron calls a protected route that runs the same sweep functions | About 1–2 min, since runs can be missed | Separate approval: configuration, secret and possibly cost |
| **S4.** Neither | Settle on request, plus the application settles a few other overdue items after a player's request, in a separate transaction with `SKIP LOCKED` | Unlimited while nobody is online | **Not sufficient for release.** PO decision required |

In S4 an overdue room, search or code is still refused when someone tries to use it, but old matches stay unfinished until somebody plays. No design step enables an extension or changes settings without PO-Q12b.

### 9.3 Sweep behaviour

| Concern | Design |
|---|---|
| Two separate functions | One for searches, one for rooms and matches, each in its own transaction. A single transaction would hold room locks while asking for the matchmaking lock, which breaks the lock order (12.1) |
| Overlapping runs | A try-lock: a second run exits at once |
| Amount of work | At most 100 items per run, oldest first, using partial indexes on open deadlines |
| Busy rows | `SKIP LOCKED` on rooms and matches: the item is skipped completely and handled next time. Details in 12.1 |
| One bad item | Each item runs in its own error block. Its changes and locks are rolled back, the failure is recorded and the rest continue |
| Runs twice | No effect. Each change requires the current state **and** an expired deadline |
| Runs late | Nobody is treated unfairly: late moves are refused by the deadline itself, and the next round starts from the settlement time |
| Creating matches | Never. Only players' own requests can start a match, because it needs fresh evidence from both |
| Returning after a deadline | The first sync request settles. Until it answers, the page shows "Checking" and no move buttons |

Every request that checks another activity treats an overdue waiting room or search as finished, even before the sweep has closed it.

### 9.4 Polling

"Poll" in this document means the POST sync request of Section 11.4 for timed matches, rooms under `room_lifecycle` and searches. Everything else keeps its GET poll.

| Situation | Interval |
|---|---|
| Waiting alone in a room; searching | 2 s |
| Two players found; countdown to a round; waiting for the opponent's move; after a deadline | 1 s |
| Choosing a move | 2 s, plus one read just after the deadline |
| Result with a pending rematch request | 1 s |
| Result otherwise | 2.5 s (unchanged) |
| Returning to the page or going online again | Immediately |

Each response includes `serverNow`. The client counts down the difference between that and the deadline, so a wrong device clock does not matter.

### 9.5 Switching deadlines off and on — PROPOSED

The switches are an emergency and release tool. Only the database owner can change them, through one function.

| Switch | Covers |
|---|---|
| `match_clock` | Round opening, Move Timeout, retry, cancellation |
| `room_lifecycle` | Room expiry, reconnect, retention, one activity at a time |
| `quick_match` | New searches. Allowed only while the other two are on |
| `invite_link` | Showing and redeeming links |

**Changing a switch safely.** Every game function holds a shared lock on the settings for its transaction. The switch function takes the exclusive lock. No request can therefore run half under the old and half under the new setting.

**While `match_clock` is off**

| Item | Behaviour |
|---|---|
| Running matches | Continue without time limits, as today. Nobody times out |
| Round scheduled but not open | Can be played at once. Next Round closes the result on that player's screen only |
| Moves already sent | Stay valid. The round resolves when both moves are there, and the next round counts as open from that moment |
| Timeout streaks and retry number | Kept. A normally resolved round still resets the streaks |
| New matches | Created without a clock and stay without one until they end |
| Results | Finished and cancelled matches do not change |
| Screens | No countdown, because the server sends no deadline |

**When `match_clock` is switched on again**

The switch function stores the time as `resumed_at` of `match_clock`. `match_clock` and `room_lifecycle` each have their own value. Switching on a switch that is already on changes nothing. The function does not update all matches. The next request or sweep that handles a match applies this rule under the match lock:

> Only for a match that is `in_progress` and `clock_managed`: if the round was scheduled to open before `resumed_at`, schedule it again. It opens 8 seconds from now, its 10 seconds follow, and both ready flags are cleared. Otherwise the stored deadline is valid.

- Every open round gets a complete new pause and 10 seconds. A move already sent stays, so only the other player still has to play.
- The rule applies once per match each time the switch is turned on, because the new opening time is later than `resumed_at`.
- A switch-off shorter than the pause leaves a future opening unchanged.
- The result is the same whether a player or the sweep handles the match first.

**State transitions**

| State when switched off | While off | When switched on again | Never changes |
|---|---|---|---|
| **Resolved round, waiting for Next Round** | The next round can be played at once | Next round opens after a new 8-second pause, then 10 seconds. If its stored opening is still in the future, that opening stays | Result, score and streaks of the resolved round |
| **Open round with one move** | The move stays hidden and valid. The other player has no time limit; with the second move the round resolves normally | Same round and attempt, new pause and 10 seconds. Only the missing player can still play. A timeout is then counted for that player only | The submitted move; streaks until the round resolves |
| **Retry after a mutual timeout** | Attempt 2 can be played without a time limit | Still attempt 2, new pause and 10 seconds. No moves again: match cancelled. One move: normal timeout rule | The attempt does not go back to 1. The first mutual timeout leaves the streaks unchanged |
| **Overdue round, not yet settled** | Not settled: no timeout, retry or cancellation. Missing moves are accepted | Same round and attempt, new pause and 10 seconds. The old deadline is never applied later | Moves already sent; streaks |
| **Completed or cancelled match** | Final | Final. The rule above skips it | Status, result and W/D/L. A cancelled match records none, gets no rematch and **can never be played again** |

- A round or match that was settled before the switch-off stays settled. Only unsettled deadlines are replaced.
- A match that finishes while the clock is off counts in W/D/L as usual. A normally resolved round resets the streaks, also while off.
- The existing protection of finished matches is extended to `cancelled` (11.2). No function sets a finished match back to `in_progress`, and moves, Next Round, settling and the sweep all require `in_progress`.

**The other switches**

- **`room_lifecycle` off:** rooms stay open and nobody is removed. The expiry time is still stored for new rooms. **On again:** waiting and completed rooms whose stored time has passed expire, because PO-ON-06 and PO-ON-13 never extend the time. Rooms with a running match are not affected, and rooms from before the migration have no stored time. Nothing is recorded in W/D/L. Reconnect: see below.
- **`quick_match` off:** no new searches. The switch function ends all open searches as `cancelled` in the same transaction; the players see a message. Running Quick Matches continue.
- **`invite_link` off:** links are refused. Room Codes still work.
- **Dependency:** switching `match_clock` or `room_lifecycle` off also switches `quick_match` off. It must be switched on again separately.

**Reconnect after `room_lifecycle` is switched on again**

While the switch is off, pages send no room sync, so `last_seen_at` is out of date for everybody. Without `resumed_at` in the formula (4.4), connected players would be removed at once.

- **Scope:** rooms with two players, no match yet and a stored `expires_at`. Nothing else uses this value.
- **Order under the room lock, for player requests and the sweep alike:** (1) if `expires_at` has passed, close the room; (2) calculate both players' deadlines and remove whoever is overdue, by the rules of 8.1; (3) only then record `last_seen_at` of the calling player, if still a member. A late request therefore cannot save its own player.
- **Both players** get the same earliest limit, `resumed_at + 15 s`. If neither returns, both deadlines are equal, and 8.1 applies: the Host stays (PO-Q4).
- **`expires_at` does not move.** Example: expiry at 3:00, switched on at 2:50. The room closes at 3:00, not at 3:05.
- **Switched on several times:** only the latest `resumed_at` counts; the 15 seconds are not added up. However often the switch is used, the room still ends at its original `expires_at`.
- **Quick Match is not affected.** Switching `room_lifecycle` off ends all open searches, so no search or pair continues after it is switched on again. New searches get their own 3 minutes.

---

## 10. Invitation Link Security Design

### 10.1 Existing — CONFIRMED

- Room Codes have 8 characters from 32 symbols, about 40 bits, from PostgreSQL's random UUID source.
- They are sent in a POST body, never in a URL. `rooms/join/route.ts` and `room-screen.tsx` state this explicitly.
- There is no invitation link and no limit on join attempts.
- Failed joins distinguish `ROOM_NOT_FOUND`, `ROOM_FULL` and `ROOM_CLOSED`. At 40 bits with a 3-minute life this is a small risk: with 1,000 open rooms, one guess finds one with a chance of about 1 in a billion.

### 10.2 Recommendation (D-10) — PO-Q11

| Control | Design |
|---|---|
| Credential | A **separate** random token per room, at least 128 bits from a cryptographic source. The final format is fixed at implementation |
| Link | `/online/invite#<token>`. Browsers do not send the part after `#` to the server, so it stays out of request logs, referrer headers and link previews |
| Room Code | Never in the link. This follows interpretation rule 6 of the register |
| Redeeming | The page reads the token and sends it in a POST body after the player presses **Join room**. Opening or previewing a link never joins |
| Sign-in | Required. The token stays in the browser during Google sign-in; see Section 10.4 |
| Life | Valid only while the room is waiting. It ends with the room or when the match starts; it has no separate deadline |
| Reuse | Reusable while a seat is free, because a removed player or another friend may need it |
| Authorization | The token only lets a signed-in player **join**. Reading the room still requires membership |
| Before joining | The page shows only "Private Room invitation". No Host name, format or Room Code |
| Storage | Same protection as `join_code`: no client access and returned to members only. Storing only a hash would prevent the Host from copying the link again after a refresh, and adds little when the code beside it gives the same access for the same 3 minutes |
| Page headers | `Referrer-Policy: no-referrer`, not indexed |
| Logs and analytics | Never log the token or body. No analytics tool exists in the repository; a future one must exclude this page |

**Alternatives**

| Option | Why not recommended |
|---|---|
| Room Code in the link | Exposes the code in logs and previews; conflicts with the register |
| Token in the path or query | Works, but is recorded in server and proxy logs |
| One-time token | Breaks when the first friend disconnects and the seat reopens |
| Signed token without storage | Cannot be ended early when the room closes without a database check anyway |

### 10.3 Abuse protection

- **Database rate limit:** per player, for example 10 failed joins per minute, for code and token together. It must be in the database because the function can be called directly (2.1).
- **Implementation detail:** a function that raises an error also rolls back its own counter. A failed join must therefore **return** an error result instead of raising it.
- **Forwarded link:** the first signed-in person to use it takes the seat. The Host can leave, which closes the room, and create a new one. Removing a player manually is not in the MVP.

### 10.4 Keeping the token through Google sign-in

**Existing:** the sign-in button starts OAuth in the same tab. It stores the return path in the `rps_auth_next` cookie, and `/auth/callback` checks it with `safeNextPath`, which accepts `/online/invite`. The part after `#` would be lost on the way.

```mermaid
sequenceDiagram
  participant U as Friend's browser
  participant App as RPS ARENA
  participant G as Google
  U->>App: open /online/invite, token stays after the hash
  App-->>U: invitation page, sign-in needed
  U->>U: on Continue with Google, store token in sessionStorage, clear the address bar
  U->>G: sign in, same tab
  G->>App: auth callback with code
  App-->>U: return to /online/invite without token
  U->>U: read token from sessionStorage
  U->>App: Join room, token in POST body
  App-->>U: room
  U->>U: delete token
```

| Rule | Reason |
|---|---|
| Keep the token in the address bar until sign-in starts or the player joins | "Open in browser" or copying the address from a messaging app still works. If it were cleared at once, the new browser would receive a link without a token |
| `sessionStorage`, never `localStorage` or a cookie | Limited to this tab and not sent to the server |
| Return path is exactly `/online/invite` | The token never enters the cookie, the callback address or Google |
| Delete after joining, after a final refusal, or after 5 minutes | The room cannot live longer than 3 minutes |

| Case | Behaviour |
|---|---|
| Already signed in | No redirect; Join room directly |
| Sign-in cancelled or failed | The callback returns to `/online` with an error. If a token is stored, the page offers "Back to invitation" |
| Sign-in returns to another address, for example with and without `www` | Storage is separate per address, so the token is missing. The page asks the player to open the link again. The redirect addresses must be verified before release |
| Sign-in continues in another tab or app | Same: open the link again, or use the Room Code |
| Storage blocked | Detected before sign-in. The page explains it and recommends the Room Code |
| Room expired during sign-in | Expiry message. This is realistic: sign-in uses part of the 3 minutes |

### 10.5 Embedded browsers — known limitation

Google refuses sign-in inside embedded browsers ([error `disallowed_useragent`](https://support.google.com/accounts/answer/16668185)). Some messaging apps open links this way.

- The refusal appears **on Google's page**. RPS ARENA cannot detect it afterwards.
- The invitation page should always show a short hint before sign-in: "If Google blocks the sign-in, open this link in your browser", with a Copy link button. After a return from Google, the button builds the link from the stored token.
- Recognizing embedded browsers by their identification text is possible but unreliable. It may show the hint more clearly; it must not block sign-in.
- A session in the normal browser is not shared with the embedded one. The Room Code remains the alternative.
- Which messaging apps are affected must be tested on real devices (T-6).

---

## 11. Database and API/RPC Design

Names are proposals. Nothing here has been executed.

### 11.1 Entities

```mermaid
erDiagram
  rps_users ||--o{ rps_room_members : "sits in"
  rps_rooms ||--o{ rps_room_members : "has 1 or 2"
  rps_rooms ||--o{ rps_matches : "private room source"
  rps_users ||--o{ rps_matchmaking_requests : "searches"
  rps_matches ||--o{ rps_matchmaking_requests : "created from 2"
  rps_matches ||--|{ rps_match_players : "has 2"
  rps_matches ||--o{ rps_match_rounds : "resolved rounds"
  rps_matches ||--o{ rps_match_moves : "moves"
  rps_matches ||--o{ rps_match_rematches : "rematch requests"
```

### 11.2 Schema changes

| Change | Why the current schema is not enough | Needed |
|---|---|---|
| `rps_matches.status` adds `cancelled`; add `cancelled_at`, `cancel_reason` | `completed` without a winner counts as a Draw | Mandatory |
| `rps_matches.round_opens_at`, `round_deadline_at`, `round_attempt` | No clock and no retry information | Mandatory |
| `rps_matches.seat1_ready`, `seat2_ready` | The server does not know who pressed Next Round | Mandatory for option A |
| `rps_matches.seat1_timeouts`, `seat2_timeouts` (0–2) | Streaks. Could be derived from rounds, but a counter is simpler to check under the lock | Mandatory |
| `rps_matches.end_reason` adds `timeout`; replace `rps_matches_forfeit_check` | Only `normal` and `forfeit` exist | Mandatory |
| `rps_match_rounds.timed_out_seat` | A round can now be lost without a move. History must show why | Mandatory |
| `rps_rooms.expires_at`, `pair_formed_at`, `close_reason`; relax `rps_rooms_closed_check` | Rooms never expire, and closing needs a leaver | Mandatory |
| `rps_room_members.last_seen_at` | No connection evidence | Mandatory |
| `rps_rooms.invite_token` (unique) | No invitation credential | Mandatory for the link |
| Table `rps_matchmaking_requests`: player, status, `pair_id`, `last_seen_at`, `paired_at`, `expires_at`, `match_id`. One live request per player | No queue | Mandatory for Quick Match |
| Table `rps_rate_limits`: player, action, window, count | No limit in the database | Mandatory before public release |
| `rps_matches.clock_managed`, false for all existing rows | Old matches must never be timed by accident. Only matches created while `match_clock` is on are timed | Mandatory |
| Table `rps_online_settings`: one row with the switches, and a separate `resumed_at` for `match_clock` and `room_lifecycle` (9.5) | Safe activation and rollback are impossible without it (15.1) | Mandatory |
| Table `rps_lifecycle_events` | No trace of automatic actions | Recommended |
| Partial indexes on open deadlines | The sweep must not scan finished rows | Mandatory |

The triggers that protect finished matches and rooms are extended to `cancelled` and the new columns. The leaderboard functions do not change, because they read only `completed` matches.

**Existing data.** The schema migration does not change any old match or room. They stay without a clock (`clock_managed = false`, empty `expires_at`) and behave as today. Cancelling them is only a proposal and a separate step (PO-Q10, Section 15.3).

### 11.3 Functions

All follow the current pattern: `SECURITY DEFINER`, empty `search_path`, identity from `auth.uid()`, and execute rights only for the intended role.

| Function | Change | Responsibility |
|---|---|---|
| `rps_settle_room_locked`, `rps_settle_match_locked` | New, internal | Apply overdue deadlines. Used by requests and the sweep, so both use the same formula and order (4.4, 9.5) |
| `rps_create_match` | New, internal | The only place that creates a match, for both modes and rematch. Locks both players and checks that they are free |
| `rps_get_room_state`, `rps_get_match_state` | Stay read-only (`stable`), same parameters | Return the stored state with the new optional fields. Never settle, record activity or start a match |
| `rps_sync_room` | New | Settle, record `last_seen_at`, start the match when possible, return the state |
| `rps_sync_match` | New | Settle if overdue, return the state. For a completed Private Room match it also records `last_seen_at`, which the rematch check needs (PO-Q9) |
| `rps_submit_move` | Changed | Lock room and match, settle, check open time, deadline, round and attempt. Signature: Section 15.1 |
| `rps_ready_next_round` | New, all three parameters required | Next Round for the named match, round and attempt, only while that round waits to open (6.1) |
| `rps_create_private_room`, `rps_join_private_room` | Changed | One-activity check, expiry, rate limit |
| `rps_join_by_invite` | New | Join with a token |
| `rps_start_match` | Kept, delegates | For browsers that still run the old page |
| `rps_leave_room_checked` | New, both parameters required | Settle, compare the expected match, then leave (Section 7) |
| `rps_leave_room` | Same signature, legacy rule | For old pages only. After activation it never ends an active match (Section 7) |
| `rps_request_rematch`, `rps_accept_rematch` | Changed | Settle first; retention, both players free, requester active |
| `rps_leave_match` | New | Forfeit for Quick Match |
| `rps_search_start`, `rps_search_poll`, `rps_search_cancel` | New | Queue |
| `rps_get_my_activity` | New | What the player is in now, for "Return" |
| `rps_sweep_searches`, `rps_sweep_games`, `rps_online_health` | New, not callable by clients | Background jobs, monitoring |
| `rps_set_online_switch` | New, database owner only | Switches and `resumed_at` (9.5). Ends open searches when `quick_match` goes off |

The two sync functions are declared `volatile` and are called only from POST routes.

### 11.4 API routes

| Route | Change |
|---|---|
| `GET /api/online/rooms/[roomId]`, `GET /api/online/matches/[matchId]` | **Read-only, as today.** Additional optional fields |
| `POST /api/online/rooms/[roomId]/sync`, `POST /api/online/matches/[matchId]/sync` | New: settle and return the state. Same response format as the GET route |
| `POST /api/online/rooms/[roomId]/leave` | Body gets `expectedMatchId`: a match ID or `null`. If the field is missing, the legacy rule applies |
| `POST /api/online/matches/[matchId]/moves` | Optional `attempt` |
| `POST /api/online/matches/[matchId]/ready` | New. `round` and `attempt` are required in the body |
| `POST /api/online/matches/[matchId]/leave` | New |
| `POST /api/online/rooms/invite` | New: redeem a token from the body |
| `POST /api/online/matchmaking`; `POST /api/online/matchmaking/[requestId]/sync`; `DELETE /api/online/matchmaking/[requestId]` | New: start, poll, cancel |
| `GET /api/online/activity` | New, read-only. Reports an overdue room or search as ended without changing it |

**GET never changes game state.** Opening, prefetching, previewing or refreshing a page, or repeating a GET request, cannot settle a deadline, count as activity or start a match. This includes the room page itself, which reads the room on the server (`room-screen.tsx:36`).

- **Who syncs:** the visible page, by script, right after loading and then at the intervals of 9.4. Sync routes use the same-origin check of the other POST routes. Repeating a sync is safe.
- **When to use it:** a read or sync response contains `syncRequired: true` for a timed match and for a room while `room_lifecycle` is on. Without that field, the client polls with GET and starts the match through the existing `POST /rooms/[roomId]/match`, as today. This also covers an older database.
- **Number of requests:** sync replaces the GET poll; it is not added to it. One exception: the result page of a Private Room sends a match sync about every 4 seconds during retention, as the activity signal for the rematch check.
- **Unchanged routes:** `GET /rooms/[roomId]/match` and `GET /matches/[matchId]/rematch` are already read-only and stay so. The rematch response reports an overdue room as closed.

New optional match fields: `syncRequired`, `serverNow`, `roundOpensAt`, `roundDeadlineAt`, `roundAttempt`, `viewerReady`, `opponentReady`, `cancelReason`, and `timedOutSeat` per round. New optional room fields: `syncRequired`, `serverNow`, `expiresAt`, `opponentConnection`, `closeReason`, `inviteToken`. Optional fields alone do not make a new application safe on an old database; Section 15.1 lists what else is needed.

New error codes: `ROUND_NOT_OPEN`, `ALREADY_ACTIVE`, `OPPONENT_AWAY`, `INVITE_INVALID`, `SEARCH_NOT_FOUND`, `LEAVE_MATCH_REQUIRED`, `FEATURE_OFF`, `CLIENT_OUTDATED` and `RATE_LIMITED` (HTTP 429).

### 11.5 Time

- One clock: PostgreSQL `clock_timestamp()`, read **after** the lock is taken. `now()` is the transaction start and can be earlier than a wait for the lock.
- A move counts if it is processed **before** the deadline. At or after the deadline it is late. There is no extra tolerance, because that would change the approved 10 seconds.
- Network time counts as part of the 10 seconds. The client should show the countdown reaching zero slightly early, for example 0.3 s.

### 11.6 Error handling

- **Settling must not be undone.** A raised error rolls back the transaction. If a request settled something and then finds the action is too late, it returns the new state with `accepted: false` instead of raising.
- If nothing was settled, existing errors are raised as today.
- After a network error, the client repeats the same request. All actions are safe to repeat.

---

## 12. Concurrency, Idempotency and Race Handling

### 12.1 Lock order

A function may skip levels but never goes back to a lower number.

| Level | Lock | Mode |
|---|---|---|
| 0 | Online settings | Shared, transaction-level advisory lock. Exclusive only when a switch changes |
| 1 | Matchmaking | Exclusive, transaction-level advisory lock |
| 2 | Room row | `FOR UPDATE` |
| 3 | Search request rows | `FOR UPDATE`, by ID |
| 4 | Match row | `FOR UPDATE` |
| 5 | Rematch request row | `FOR UPDATE` |
| 6 | Player rows in `rps_users` | `FOR NO KEY UPDATE`, by ID. This does not block the key checks made when other rows refer to the player |
| 7 | Child rows, rate limits, events | Inserted or updated last |

| Function | Locks today (verified in the migrations) | Locks proposed |
|---|---|---|
| `rps_create_private_room` | None | 0, 6, 7 |
| `rps_join_private_room`, new join by invitation | Room | 0, 2, 6, 7 |
| `rps_get_room_state`, `rps_get_match_state` | None | None: read-only |
| `rps_sync_room` | — | 0, 2, then 4, 6, 7 when it starts a match |
| `rps_start_match` | Room | 0, 2, 4, 6, 7 |
| `rps_sync_match` | — | None if there is nothing to write; otherwise 0, 2, 4, 5, 7 |
| `rps_submit_move`, `rps_resolve_match_locked` | **Match only** | 0, 2, 4, 5, 7 |
| `rps_leave_room`, `rps_leave_room_checked` | Room, match, rematch rows | 0, 2, 4, 5, 7. The expected match is compared after locks 2 and 4 |
| Rematch request, decline, cancel | Room, match, then rematch row | 0, 2, 4, 5, 7 |
| `rps_accept_rematch` | Room, match, rematch row | 0, 2, 4, 5, 6, 7 |
| `rps_ready_next_round`, `rps_leave_match` | — | 0, 2 (none for Quick Match), 4, 7 |
| `rps_search_start` | — | 0, 1, 6, 7 |
| `rps_search_poll` | — | 0, 1, 3, 6, 7 |
| `rps_search_cancel`, `rps_sweep_searches` | — | 0, 1, 3, 7 |
| `rps_sweep_games` | — | 0 once; then for each item 2 and 4 with `SKIP LOCKED`, 5, 7. Never 1 or 6 |
| `rps_set_online_switch` | — | 0 exclusive; 1, 3, 7 only when it ends open searches |
| Display name and avatar functions | Player row, then avatar rows | Unchanged: they start at level 6 and take nothing lower |
| `rps_resolve_identity` | Its own advisory lock | Unchanged: no shared locks |
| Leaderboard, presence and other reads | None | None |

**Why this cannot deadlock**

- `rps_submit_move` is the only existing exception. It must change in the same migration that lets a timeout close a room. Otherwise it would hold the match and wait for the room while Leave does the opposite.
- A match's room never changes, so its ID can be read without a lock before locking the room. `rps_lock_rematch_source` already does this.
- The sweep handles several rooms in one transaction, so it returns to level 2 after level 4. This is the one exception to the order; the next part explains why it is safe.
- A new match is inserted after the player locks. Nobody can wait for it, because other requests cannot see it before the commit, and the room or matchmaking lock prevents a second one.
- Player rows are locked only when an activity **starts**. Ending one needs no player lock: another function may then see a player as busy for a moment too long, which is safe.
- The check for other activities reads other rooms and searches **without** locking them. A new activity of the same player needs the same player lock, so none can be missed.
- No function holds the matchmaking lock and a room lock together.

**Player request and sweep together**

A deadlock needs two transactions that wait for each other. Player requests wait, but always in the same order. The sweep holds locks but never waits for a room or match.

| | Player request | `rps_sweep_games` |
|---|---|---|
| Transaction | One room or match | Up to 100 items |
| Room and match locks | Waits, room first, then match | `FOR UPDATE SKIP LOCKED`: gets the lock at once or skips |
| Not available | Waits up to the short lock timeout, then fails without changes; the client repeats | Skips the whole item and continues |
| Locks held until | End of the transaction | End of the transaction for handled items. A skipped or failed item releases its locks when its block is rolled back |

Steps for each item:

```text
read candidates without locks
for each candidate, in its own block:
  private room: lock the room, SKIP LOCKED      -> not available: skip item
  lock its active match, if any, SKIP LOCKED    -> not available: roll back block, skip item
  quick match: lock only the match, SKIP LOCKED -> not available: skip item
  check state and deadline again under the lock -> no longer due: skip item
  settle (levels 5 and 7)
```

- **The critical case:** the sweep holds match A and wants room B, while a player request holds room B. The sweep skips B and finishes. If a player request waits for room A, it continues when the sweep ends. A cycle cannot form.
- Rematch and child rows of a private match are changed only by a transaction that already holds its room, and those of a Quick Match only by one that holds its match. The sweep therefore does not wait for a game request there either.
- The sweep takes the shared settings lock (level 0) once, before any other lock. It can wait there for a switch change, but holds nothing that others need.
- `rps_sweep_searches` is separate. It takes levels 0, 1 and 3 in order and never a room or match.
- The cost is a short wait: a player whose room is in the current batch waits until the batch ends. The limit of 100 items keeps this short.

As a safety net, every function sets a short lock timeout. A failed request changes nothing and the client repeats it.

### 12.2 Races

| Race | Outcome |
|---|---|
| Move and timeout at the deadline | Whoever gets the match lock second sees the settled state. One result |
| Two last moves together | Existing lock: the round resolves once |
| Both press Next Round together | The second press sees both ready. The opening time only moves earlier |
| Next Round arrives as the round opens | Database time is read after the lock. At or after `round_opens_at`, nothing is recorded |
| Move of attempt 1 arrives in attempt 2 | Refused: wrong attempt |
| Both members start the match together | One match, by the room lock and the existing unique index |
| Join at the moment of expiry | Expiry is checked first. The room closes |
| Reconnect at the 15-second limit | Order of the room lock. At or after the limit the player is removed |
| Reconnect just after `room_lifecycle` is switched on | The limit counts from `resumed_at`. A player request and the sweep calculate the same result under the room lock |
| Two players join one free seat | Existing room lock and unique seat |
| Leave and timeout together | The first one ends the match. A finished match cannot change (existing trigger) |
| Rematch accepted and Leave from an old result screen | Order of the room lock. Rematch first: Leave names the old match, so nothing changes. Leave first: the room is closed and the rematch is refused |
| Leave while the first match is being created | Match first: Leave with `null` changes nothing and the page shows the match. Leave first: the room is closed and no match starts |
| Rematch accepted as retention ends | Order of the room lock. At or after the limit: closed |
| Cancel search and pairing together | Order of the matchmaking lock. If already matched, the player is told and taken to the match |
| Player starts a search and joins a room in two tabs | Player lock: the second gets `ALREADY_ACTIVE` |
| Match creation finds a player busy | No match. The room or pair is left for the next check |
| Sweep and player request together | Player first: the sweep skips the item. Sweep first: the player waits for the batch to end and sees the settled state. No deadlock (12.1) |
| Switch changed during a request | The change waits until the request has finished (level 0) |

### 12.3 Idempotency

| Action | Natural key | Repeated request |
|---|---|---|
| Move | Match, round, player | Same move: current state. Different move: `MOVE_ALREADY_SUBMITTED` (existing) |
| Next Round | Match, round, attempt, player | Current state |
| Start search | Player | Returns the live request |
| Create room | Player | `ALREADY_ACTIVE` with the existing room, so a double click cannot create two |
| Leave | Room and expected match | Current state. A repeat can never affect a later match |
| Join, rematch | Existing rules | Current state |

A separate idempotency-key table is not needed. The logical contract's idempotency key is covered by these natural keys.

**Queue capacity.** The matchmaking lock allows one queue operation at a time. Each is a few indexed row changes, which is suitable for an MVP. If measurements show waiting, row locks with `SKIP LOCKED` can replace it without changing the API.

---

## 13. Security and Abuse Prevention

| Topic | Control | Status |
|---|---|---|
| Authentication | Session checked in the database on every call | CONFIRMED |
| Authorization | Membership or participation checked inside each function. Non-members get the same answer as for a missing object | CONFIRMED; keep |
| Forged moves | Player and seat from the session. Value, round, attempt, open time and deadline checked | Extended |
| Hidden moves | The opponent's unresolved move is never returned. This stays true after a forfeit or cancellation | CONFIRMED; keep |
| Move after a timeout | The round is resolved, so the submitted move may be shown and the missing one shown as "—" | PROPOSED |
| Client time and Presence | Never used for decisions | PROPOSED |
| Cross-site requests | `isSameOrigin` on all changing routes, including sync. GET routes change nothing | CONFIRMED; extend to new routes |
| Rate limits | Database limits for failed joins, room creation and search starts, for example 10 per minute each. Normal play is far below this | PROPOSED; numbers OPEN |
| Automatic actions | Sweep and health functions are not granted to `anon` or `authenticated` | PROPOSED |
| Secrets | No new secret with `pg_cron`. The Vercel Cron fallback needs one | PROPOSED |
| Leaderboard farming | Accepted for V1 (PO-WS08-07). Event records make later checks possible | CONFIRMED |

Each new function's rights must be verified as in the existing `supabase/tests/*_verification.sql`: Supabase grants new functions to client roles by default, so every migration must revoke first.

---

## 14. Observability and Recovery

### 14.1 What to record

`rps_lifecycle_events`: time, object type and ID, event, source (`request` or `sweep`), and delay in milliseconds between the deadline and its settlement. No names, e-mails, moves, codes or tokens. Delete after 30 days.

Events: match created, round timed out, round retried, match completed, match cancelled, room expired, member removed, Host transferred, search paired, search dropped, search expired, settlement failed.

Server errors continue through the existing sanitized `[online-rpc]` logs.

### 14.2 What to watch

| Check in `rps_online_health` | Meaning | Action |
|---|---|---|
| Objects past their deadline by more than 60 s, or three sweep intervals if that is longer | Sweep not running | Check the cron job and its last run. Active games still settle on request |
| Player in two active matches | Broken invariant; must be 0 | Investigate. Cancel through a reviewed manual procedure, not an automatic repair |
| Managed active match without a deadline while `match_clock` is on | A path that does not schedule rounds | Fix the function |
| Growth of the job history | A job that runs every 10 seconds creates 8,640 entries a day | Daily cleanup job |
| Share of cancelled or timed-out matches | Connection or usability problem | Review the timing values |

### 14.3 Failure scenarios

| Failure | Behaviour |
|---|---|
| Sweep stops | Active players are unaffected. Abandoned rooms and matches stay open until the sweep or a request settles them |
| Database unavailable | No move is accepted and no result is created. Afterwards overdue rounds are settled, so a longer outage during play can produce timeouts or cancellations. For a planned outage, switch deadlines off first |
| Vercel unavailable | Players cannot send moves, but the sweep continues. Matches with two absent players are cancelled without W/D/L |
| Realtime unavailable | Only the online player list is affected |
| One player's network fails | Section 7 before the match, Section 6.4 during it |

Section 9.5 defines what happens to running matches when the clock is switched off and on again.

---

## 15. Implementation Phases and Acceptance Criteria

Every phase needs separate authorization. Migrations are forward-only and run manually after review and a backup, as today.

### 15.1 Release sequence for every phase: expand, migrate, activate

Neither order of "application first" or "migration first" is safe by itself:

- **New application, old database:** new functions do not exist, and the API returns HTTP 500. A function called with an unknown parameter, such as `p_attempt`, also fails.
- **Old application, new behaviour:** the old page shows a `cancelled` match as "choose your move" and does not know about timeouts.

The sequence therefore separates **adding** from **switching on**.

| Step | What happens | Check before the next step | How to go back |
|---|---|---|---|
| **0. Verify** | Read-only checks (9.2, 15.3), backup, saved leaderboard totals | Environment identified, backup readable | Nothing changed |
| **1. Expand** | Migration adds columns, tables, functions and wider constraints. All switches are **off**; old rows are untouched | The current application works exactly as before. All existing verification scripts pass, except those already replaced | Leave the additions unused, or restore the previous function definitions |
| **2. Deploy compatible application** | It understands the new states and uses new functions only when the database offers them | Old and new pages both play a match with the switches off | Deploy the previous version. Safe because the switches are still off |
| **3. Migrate data** | Only if the PO approves PO-Q10. Separate from step 1 | Leaderboard totals are identical | Section 15.3 |
| **4. Start the sweep** | Only with PO-Q12b. With the switches off it finds nothing to do | Runs succeed and change nothing | Stop the job |
| **5. Activate** | Switch on one feature at a time, at a quiet time | Health checks and a two-device test | Switch off (9.5). **Do not** deploy an old application |
| **6. Clean up** | A later release removes compatibility code, as described below | No old pages in use | Restore the previous function definitions |

**Automatic deployment.** Merging to `main` may deploy to Production; this is not verified. Step 1 and step 2 must therefore be separate merges, and the step 2 code must also work if it goes live before step 1.

**Rules for the compatible application**

| Rule | Detail |
|---|---|
| Detect, do not assume | Countdown and server-side Next Round only if the response contains `roundOpensAt`. `p_attempt` only if it contains `roundAttempt`, which every `clock_managed` match returns, also while the clock is off. Sync only with `syncRequired`. Otherwise behave as today |
| New entry points stay hidden | The Lobby shows Quick Match and invitation links only if `rps_get_my_activity` reports them as on |
| Missing function | Recognized by the API layer's error code for an unknown function (documented as `PGRST202`; check V-6 below). The current code does not yet distinguish it. New features then count as off, and new routes return `FEATURE_OFF`, not a server error |
| Leave | The page always sends `expectedMatchId`. Only if `rps_leave_room_checked` does not exist does the route call `rps_leave_room`. Before activation that is today's behaviour; after activation the legacy rule protects the match |
| Unknown status | A match status the page does not know shows a "please refresh" message, never the move buttons |

**Rules for the expanding migration**

- There is exactly **one** version of each function name. Overloads are not used: with default parameters, a call could match two versions and be refused as ambiguous.
- Which way a function changes:

| Change | Method | Example |
|---|---|---|
| Same parameters | `create or replace` | `rps_get_match_state` |
| New **optional** parameter | Drop the old signature and create the new one with a default, in the same transaction | `rps_submit_move` |
| New **required** input, or a different response or error format | New function name. The old name stays for old pages until clean-up | `rps_leave_room_checked`, `rps_sync_room` |

- With the switches off, every replaced function gives the same results as before. This is the main test of step 1.
- Widened constraints are added without blocking play for long, with a short lock timeout, and rights are revoked and granted again explicitly.
- The API layer of Supabase (PostgREST) must reload its function list. The migration asks for this with `notify`, which takes effect at the commit. The reload happens afterwards and is not confirmed to the migration, so it must be checked (V-4).

**Example: `rps_submit_move`**

**Precondition:** the signature on the target database is `(uuid, text, bigint)`, as in the last migration that defines it. What is really applied is not verified (T-3). If it differs, `drop function` fails and the whole migration is rolled back.

WS-04 already changed this function twice in the same way (`M/20261211000000_ws04_best_of_matches.sql:312`, `M/20261211010000_ws04_tiebreak.sql:343`).

```sql
-- Illustration only. Not executed.
begin;
drop function public.rps_submit_move(uuid, text, bigint);            -- current signature
create function public.rps_submit_move(
  p_match_id uuid, p_move text,
  p_round bigint default null, p_attempt smallint default null       -- new, optional
) returns jsonb ...;
revoke all on function public.rps_submit_move(uuid, text, bigint, smallint)
  from public, anon, authenticated;
grant execute on function public.rps_submit_move(uuid, text, bigint, smallint) to authenticated;
notify pgrst, 'reload schema';
commit;
```

| Call (parameters are sent by name) | Match | Result |
|---|---|---|
| Old application: `p_match_id`, `p_move`, with or without `p_round` | Not timed | Works exactly as today; `p_attempt` takes its default |
| Old page or direct call without `p_attempt` or `p_round` | `clock_managed` | Refused with `CLIENT_OUTDATED`; no move is stored. Otherwise a late move of attempt 1 could count in attempt 2 |
| New application, not timed: the same parameters as the old one | Not timed | Works on the old and the new database |
| New application: all four parameters | `clock_managed` | Round and attempt are checked under the lock |

- **Named parameters and defaults:** the application sends parameters by name, and `p_round` is already left out when it is not needed (`server-api.ts:213`). `p_attempt` uses the same mechanism. That old calls work with the new signature is therefore expected, but only confirmed by V-2 and V-3.
- **Rights:** `drop function` also removes the old grants. The new function gets its rights in the same transaction: none for `public` and `anon`, execute for `authenticated`.
- **During the change:** the transaction is all or nothing, so no move is stored twice or half. A call at that moment may wait or fail; the client can repeat it.
- **Between commit and reload:** old calls are expected to work, because their parameters still exist. This must be verified (V-4). Until then, run the migration at a quiet time. Calls with `p_attempt` cannot occur yet, because no match is `clock_managed` before activation.
- **Undo before activation:** the reverse transaction restores the three-parameter version, its rights and the reload request. Neither application version uses `p_attempt` at that point.

**Conditions for compatibility**

| Combination | Safe because | Ends when |
|---|---|---|
| Old application, new database | One signature, new parameter has a default, same parameter names and response for matches without a clock | A match is `clock_managed`: calls without round and attempt are refused |
| New application, old database | `p_attempt` is sent only if the server returned `roundAttempt`. An old database never returns it | Never, as long as this rule is kept |

**Acceptance criteria after the migration**

Not executed. V-1, V-2, V-4 and V-5 must pass after step 1 and before step 2; V-6 before step 2; V-3 before general use in step 5. V-1 and V-5 are SQL checks. V-2, V-3, V-4 and V-6 must go through the API layer with a signed-in test player, because SQL alone does not prove how it resolves a call.

| ID | Check | Expected |
|---|---|---|
| V-1 | Number of functions named `rps_submit_move`, and their parameters | Exactly one: `(uuid, text, bigint, smallint)`, the last two with defaults |
| V-2 | Old call with `p_match_id` and `p_move`; old call with `p_round` as well. Match without a clock | Move accepted, same response as before, no "unknown" or "ambiguous function" error |
| V-3 | New call with all four named parameters, in any order. `clock_managed` match | Accepted for the current round and attempt; refused for an old attempt. Without `p_attempt` or `p_round`: `CLIENT_OUTDATED`, no move stored |
| V-4 | The calls of V-2 directly after the commit, and a call with `p_attempt` after the reload | Old calls work throughout. The new parameter is recognized after the reload. If old calls fail in between, the migration needs a short maintenance window |
| V-5 | Execute rights | `authenticated`: yes. `anon` and `public`: no |
| V-6 | New application on a database without the migration | Moves work as today. A missing new function is recognized by its error code and counted as "feature off" |

V-3 needs a match created while `match_clock` is on. It should run on a separate test database; creating one needs approval (R-7). Without one, V-3 is part of the two-device test directly after activation, and a failure means switching off.

**Versions together**

| Application | Database | Result |
|---|---|---|
| Old | Old | Today |
| New | Old | As today: no new fields, so no new calls. Leave uses the legacy function |
| Old | Expanded, switches off | As today, through defaults and legacy functions |
| New | Expanded, switches off | As today, but Leave already uses the checked function |
| New | Activated | New behaviour |
| Old page still open | Activated | Timed matches and Leave during a match are refused without any effect; reload needed |
| Old application deployed again | Activated | **Not allowed** (see Recovery limits) |

**Removing compatibility (step 6).** Only when the new application has been active for an agreed time, no match without a clock is unfinished, and the logs show no more legacy calls. If old matches are kept (PO-Q10, option C), this code stays as long as they are unfinished:

1. `rps_submit_move` keeps its signature. Its body now refuses every call without round and attempt. No second signature change is needed.
2. Remove the legacy call from the application and deploy it. Afterwards drop `rps_leave_room`.
3. Remove the GET polling of matches and rooms from the page. The GET routes stay as read-only routes.

**Old browser tabs after activation**

- Only matches **created after activation** are timed (`clock_managed`). Matches that are already running finish without a clock.
- New pages identify their version in each request. For a timed match, `GET /api/online/matches/[matchId]` answers a page without it with `CLIENT_OUTDATED` and HTTP 404. The old match page already stops and shows its error screen for 404 (`online-match.tsx:225`). Reloading loads the new version.
- The text on that old screen is general, because old code cannot be changed. Waiting at least a day between steps 2 and 5 keeps the number of old tabs small.
- The version value is only for compatibility. It is not a security check.

**Order of activation:** `match_clock` → `room_lifecycle` → `quick_match`. `invite_link` can follow `room_lifecycle`.

**Recovery limits**

- After step 3 or step 5 there can be `cancelled` matches and rooms closed without a leaver. The old constraints can then not be restored, and the old application shows them wrongly. From then on the previous application version must not be deployed again. The way back is to switch off and fix forward.
- Switching off does not reverse results. A wrong result needs a reviewed correction, because finished matches are protected.
- Restoring a backup also removes all play since the backup. It is the last resort.

### 15.2 Where each PO decision is needed

| Moment | Decisions |
|---|---|
| Start Phase 1 development | PO-Q1, Q2, Q13: approved. Implementation still needs its own authorization |
| Read-only checks | PO-Q12a: authorized (PO-ON-18), including all of T-3 |
| Start the sweep | PO-Q12b |
| Activate one activity per player (Phase 2) | PO-Q10, because an old unfinished match would otherwise block its players |
| Later phases | See each phase |

### 15.3 Existing unfinished matches: inventory first — PROPOSED, PO-Q10

**No cancellation is approved.** Without a decision, old matches simply stay as they are. The PO decides after seeing the numbers.

#### Environment

Before any query, an authorized person confirms which Supabase project the Production and Preview deployments use, and compares it with `rps-arena-dev`. Only project identifiers are compared; no keys are copied. If several environments are used, each gets its own inventory.

#### Read-only inventory — authorized (PO-Q12a, PO-ON-18); not executed yet

The statements return only counts, no players.

```sql
begin transaction read only;

-- 1. Unfinished matches by age, format and moves in the current round
select m.status, m.match_format,
       case when m.created_at < now() - interval '1 day' then 'older than 1 day' else 'last day' end as age,
       (select count(*) from public.rps_match_moves mm
        where mm.match_id = m.id and mm.round_number = m.current_round) as current_moves,
       count(*) as matches
from public.rps_matches m
where m.status in ('ready', 'in_progress')
group by 1, 2, 3, 4 order by 1, 2, 3, 4;

-- 2. Open rooms by status and latest match
select r.status, coalesce(l.status, 'no match') as latest_match,
       (r.created_at < now() - interval '3 minutes') as past_waiting_limit, count(*) as rooms
from public.rps_rooms r
left join lateral (
  select m.status from public.rps_matches m
  where m.source_room_id = r.id order by m.created_at desc, m.id desc limit 1
) l on true
where r.status <> 'closed'
group by 1, 2, 3 order by 1, 2, 3;

-- 3. Players in more than one unfinished match
select count(*) as players from (
  select mp.rps_user_id from public.rps_match_players mp
  join public.rps_matches m on m.id = mp.match_id
  where m.status in ('ready', 'in_progress')
  group by mp.rps_user_id having count(*) > 1
) x;

-- 4. Control totals for the leaderboard
select count(*) as completed, count(*) filter (where winner_seat is null) as draws,
       count(*) filter (where winner_seat is not null) as decided
from public.rps_matches where status = 'completed';

commit;
```

Query 1 also shows problem cases: a current round with two moves should already be resolved.

#### Record-level inventory — authorized 2026-12-16; BLOCKED, not executed yet

The query below also lists the affected rooms and matches with a proposed action. It returns room and match IDs, states and times, but no players, names, emails or Room Codes. It is one `SELECT` and changes nothing.

It was tested on a disposable local PostgreSQL with all migrations and sample records. It has **not** run on Supabase: the repository only has the public key, which has no right to read these tables.

**How to run:** in the Supabase SQL Editor of project `nrcslouxviqpziryrzkh`, paste the whole query and run it. The result is one cell; copy all of it. The project holds Production data, so run nothing else from this section.

```sql
with room_info as (
  select r.id as room_id, r.status as room_status, r.created_at, r.close_reason,
         (select count(*) from public.rps_room_members rm where rm.room_id = r.id) as room_players,
         l.id as match_id
  from public.rps_rooms r
  left join lateral (               -- the active match, otherwise the latest one
    select m.id from public.rps_matches m
    where m.source_room_id = r.id
    order by (m.status in ('ready', 'in_progress')) desc, m.created_at desc, m.id desc limit 1
  ) l on true
),
base as (                           -- every room that is not closed, and every active match
  select ri.room_id, ri.room_status, ri.created_at as room_created_at, ri.room_players,
         m.id as match_id, m.status as match_status, m.source_type, m.match_format, m.clock_managed,
         m.created_at as match_created_at, m.completed_at, m.round_deadline_at,
         coalesce(m.status in ('ready', 'in_progress'), false) as active,
         (select count(*) from public.rps_match_players mp where mp.match_id = m.id) as match_players,
         (select count(*) from public.rps_match_players mp
          where mp.match_id = m.id and not exists (select 1 from public.rps_room_members rm
            where rm.room_id = ri.room_id and rm.rps_user_id = mp.rps_user_id)) as players_not_in_room,
         (select count(*) from public.rps_match_moves mm
          where mm.match_id = m.id and mm.round_number = m.current_round) as current_moves,
         (select max(mm.submitted_at) from public.rps_match_moves mm where mm.match_id = m.id) as last_move_at
  from room_info ri
  full join public.rps_matches m on m.id = ri.match_id
  where ri.room_status <> 'closed' or m.status in ('ready', 'in_progress')
),
checked as (
  select b.*,
         -- Rooms have no stored expiry before Phase 2. This is what the approved 3 minutes would give.
         case when b.active or b.room_id is null then null
              else coalesce(b.completed_at, b.room_created_at) + interval '3 minutes' end as calculated_expiry,
         greatest(b.match_created_at, b.last_move_at) as last_activity_at,
         array_remove(array[
           case when b.active and b.room_status = 'closed' then 'active match in a closed room' end,
           case when b.active and b.room_status = 'waiting' then 'active match in a waiting room' end,
           case when b.active and b.source_type = 'private_room' and b.room_id is null then 'match without its room' end,
           case when b.active and b.match_players <> 2 then 'match without two players' end,
           case when b.active and b.room_id is not null and b.players_not_in_room > 0 then 'match player is not in the room' end,
           case when b.room_status = 'waiting' and b.room_players <> 1 then 'waiting room without exactly one player' end,
           case when b.room_status = 'full' and b.room_players <> 2 then 'full room without two players' end,
           case when b.active and b.current_moves = 2 then 'round has both moves but no result' end,
           case when b.active and b.clock_managed and b.round_deadline_at is null then 'timed match without a deadline' end,
           case when b.active and b.clock_managed and b.round_deadline_at < now() - interval '2 minutes' then 'timed match overdue, sweep not working' end
         ], null) as issues
  from base b
),
inventory as (
  select c.*,
         case when cardinality(c.issues) > 0 then 'REVIEW: inconsistent record'
              when c.active and c.clock_managed then 'KEEP: running under the Phase 1 clock'
              when c.active and c.last_activity_at < now() - interval '1 day' then 'CANDIDATE: cancel without W/D/L and close the room'
              when c.active then 'REVIEW: legacy match with activity in the last day'
              when c.calculated_expiry < now() then 'CANDIDATE: close the room'
              else 'KEEP: within the 3-minute limit' end as proposal
  from checked c
)
select jsonb_pretty(jsonb_build_object(
  'takenAt', now(),
  'summary', jsonb_build_object(
    'waitingRooms',               (select count(*) from inventory where room_status = 'waiting'),
    'fullRoomsWithoutActiveMatch',(select count(*) from inventory where room_status = 'full' and not active),
    'openRoomsPastCalculatedExpiry', (select count(*) from inventory where room_status <> 'closed' and calculated_expiry < now()),
    'roomsWithActiveMatch',       (select count(*) from inventory where active and room_id is not null),
    'activeMatches',              (select count(*) from inventory where active),
    'legacyActiveMatches',        (select count(*) from inventory where active and not clock_managed),
    'timedActiveMatches',         (select count(*) from inventory where active and clock_managed),
    'activeMatchesWithoutDeadline', (select count(*) from inventory where active and round_deadline_at is null),
    'inconsistentRecords',        (select count(*) from inventory where cardinality(issues) > 0),
    'playersInSeveralActivities', (select count(*) from (
       select p.rps_user_id from (
         select rm.rps_user_id, i.room_id as activity from inventory i join public.rps_room_members rm on rm.room_id = i.room_id
         union
         select mp.rps_user_id, coalesce(i.room_id, i.match_id) from inventory i join public.rps_match_players mp on mp.match_id = i.match_id
         where i.active) p
       group by p.rps_user_id having count(*) > 1) x)),
  'leaderboardControl', (select jsonb_build_object('completed', count(*), 'draws', count(*) filter (where winner_seat is null),
       'decided', count(*) filter (where winner_seat is not null)) from public.rps_matches where status = 'completed'),
  'records', coalesce((select jsonb_agg(jsonb_build_object(
       'roomId', room_id, 'roomStatus', room_status, 'roomCreatedAt', room_created_at, 'roomPlayers', room_players,
       'storedExpiry', 'none', 'calculatedExpiry', calculated_expiry, 'expiryPassed', calculated_expiry < now(),
       'matchId', match_id, 'matchStatus', match_status, 'matchFormat', match_format, 'matchCreatedAt', match_created_at,
       'matchCompletedAt', completed_at, 'matchActive', active, 'matchPlayers', match_players, 'movesInCurrentRound', current_moves,
       'lastActivityAt', last_activity_at, 'roundDeadlineAt', round_deadline_at,
       'matchType', case when match_id is null then 'no match' when clock_managed then 'Phase 1 timed' else 'legacy' end,
       'issues', to_jsonb(issues), 'proposal', proposal)
     order by proposal, coalesce(room_created_at, match_created_at)) from inventory), '[]'::jsonb)
)) as inventory;
```

**How to read it**

- **Expiry:** `rps_rooms` has no expiry column before Phase 2, so no room has a stored original expiry. `calculatedExpiry` applies the approved 3 minutes to the room's creation, or to the end of its latest match.
- **Proposal:** a suggestion for the PO, not a decision. The 1-day limit for old matches is the example from option A below; the PO chooses the limit.
- **Rooms in use:** a room can be open because two players are in it right now. Repeat the inventory directly before any cleanup.

**Limit found in the current schema:** a cancelled match only accepts the reason `mutual_timeout`, and a room can only be closed as `left` or `match_cancelled`. Option A with the reason `migration` therefore needs a schema change first, which needs its own authorization.

#### Expected impact

| Option | W/D/L and leaderboard | Effect on players |
|---|---|---|
| **A. Cancel old unfinished matches, close old rooms (recommended)** | None expected: unfinished matches are not counted today, and cancelled ones are not counted later | An old match can no longer be continued |
| **B. Start their clocks** | Can change. Matches with exactly one current move (query 1) would give a win and a loss to absent players | Unexpected results |
| **C. Leave them** | None | The match stays playable, but blocks its players from new activity in Phase 2 until they leave it. Leaving is a forfeit and **does** count. Old waiting rooms also block, but leaving them has no effect on W/D/L |

Option A would only cover matches above an age limit chosen by the PO, for example one day, so that a running game is never cancelled.

#### Backup and reconciliation, if the PO approves A

1. Take a backup and prove that it can be restored outside the live project. Which backups the current plan includes must be checked.
2. Save the control totals and the personal W/D/L totals of every player, to be compared inside the database.
3. Run the inventory again. Stop if the numbers differ clearly from those the PO approved.
4. In one transaction: record the ID, old status and version of each affected match and room, then change them with the reason `migration`.
5. Compare in the same transaction: number changed = number expected, control totals and every player's W/D/L identical. Any difference rolls everything back.
6. Keep the record of changes for later correction, and report the numbers to the PO.

### 15.4 Phases

### Phase 1 — Shared match clock

| | |
|---|---|
| Scope | Round scheduling, Next Round, Move Timeout, retry, cancelled match, sync routes, checked Leave, sweep, settings switch, events |
| Depends on | Development: PO-Q1, Q2, Q13 (approved) and a separate implementation authorization. Scheduler choice: results of PO-Q12a (authorized). Running the sweep: PO-Q12b or an approved fallback |
| Files | `online-match.tsx`, `match-result.ts`, `server-api.ts`, `errors.ts`, `messages.ts`, `leave-room.tsx`, `rematch-panel.tsx`, `rooms/[roomId]/leave`, `matches/[matchId]/**`, new `ready` and match `sync` routes |
| Database | `rps_matches`, `rps_match_rounds`; minimal `rps_rooms` closing without a leaver; match functions; lock order in `rps_submit_move`; the scheduled job only after PO-Q12b |
| Accepted when | All rows of 6.4 and the PO-ON-03 example produce the approved result. Two closed browsers end in a cancelled match. Leaderboard totals ignore cancelled matches. A stale Leave never forfeits a newer match, with the new and the legacy request. GET requests change no data. Computer Mode is unchanged |
| Risks, rollback | Highest risk: it changes the functions every match uses. Switch `match_clock` off (9.5). Finished results stay |

`match-result.ts` currently treats every status other than `completed` as "choose a move". The compatible application must handle `cancelled` before activation.

### Phase 2 — Private Room lifecycle

| | |
|---|---|
| Scope | 3-minute expiry, connection evidence, 15-second reconnect, removal, Host transfer, automatic start, retention, one-activity rule, "Return" in the Lobby |
| Depends on | Phase 1; PO-Q3, Q4, Q6, Q7, Q9 (approved) and a separate implementation authorization. Activation: PO-Q10 |
| Files | `room-view.tsx`, `room-lobby.tsx`, `rematch-panel.tsx`, `room-screen.tsx`, `rooms/**` with the room `sync` route, `activity` route |
| Database | `rps_rooms`, `rps_room_members`, room and rematch functions |
| Accepted when | Every row of PO-ON-05 to 09 and PO-ON-13 is demonstrated, including ties. No player can be in two activities |
| Risks, rollback | Mobile Hosts being removed while sharing. Switch `room_lifecycle` off; waiting rooms then behave as today |

The hint "You can return to the Lobby and rejoin this room" (`room-view.tsx:206`) needs new wording, because leaving the page counts as a disconnect once the room is full.

### Phase 3 — Quick Match

| | |
|---|---|
| Scope | Queue, pairing, confirmation, 3-minute search, cancel, match page without a room, leave match, Search Again |
| Depends on | Phases 1 and 2; PO-Q5, Q8 |
| Files | `room-lobby.tsx`, new search view, new page `src/app/online/match/[matchId]`, `online-match.tsx` (no Host/Guest labels, no rematch), `matchmaking/**` |
| Database | `rps_matchmaking_requests`, search functions, `rps_leave_match` |
| Accepted when | Two players are paired once under parallel requests. Dropped, expired and cancelled searches record no W/D/L. Results count for the leaderboard |
| Risks, rollback | Few players online means many expired searches. Switch Quick Match off; Private Room is unaffected |

### Phase 4 — Invitation link

| | |
|---|---|
| Scope | Token, invitation page, redeem after sign-in, rate limits |
| Depends on | Phase 2; PO-Q11 |
| Files | New page `src/app/online/invite`, `room-view.tsx` (copy link), `google-sign-in-button.tsx`, `rooms/invite` route |
| Database | `rps_rooms.invite_token`, `rps_join_by_invite`, `rps_rate_limits` |
| Accepted when | The token appears in no server log or request URL. Expired, closed and full rooms are refused. Previews never join. **Verified on real iPhone and Android devices:** link from a messaging app, Google sign-in, return with the token, join; and the hint and Room Code where an embedded browser blocks sign-in (T-6) |
| Risks, rollback | Sign-in inside messaging apps. Hide the link; Room Codes still work |

Phase 4 does not depend on Quick Match and can move ahead of Phase 3.

### Phase 5 — Release readiness

Full regression, two-device tests on mobile and desktop, load measurement against R-1, health checks in use, PO acceptance. Deployment is a separate decision.

---

## 16. Test Strategy

| Level | Existing base | Add |
|---|---|---|
| Unit | Vitest, `tests/unit/online-*.test.*` | Countdown from server time; cancelled and timeout results; Next Round; search states; token removed from the address bar |
| SQL verification | `supabase/tests/ws*_verification.sql` | One script per phase: rules, rights, constraints, unchanged leaderboard totals |
| Concurrency | None found | Two real database connections for each race in Section 12. A single-connection stand-in cannot prove these |
| E2E | Playwright, `tests/e2e/online-poc.spec.ts` | Two signed-in browser contexts per mode |
| Manual | Two devices | Background app, aeroplane mode, screen lock, sharing through a messaging app |

**Testing time.** Deadline tests must not wait for real minutes. Verification scripts move the stored timestamps into the past inside a transaction that is rolled back. Production functions get no test-only clock parameter.

**Essential scenarios**

1. The PO-ON-03 example: A, then both, then A again. A loses the match.
2. A times out, then plays, then times out. No match loss from the streak.
3. Two mutual timeouts. Cancelled, room closed, no statistics change, no rematch.
4. Timeout in a Tie-break, in Single Round, and at match point.
5. Next Round pressed by both, by one, by nobody and twice. Also late: after its round has opened, after the next result, and with an old attempt. The flags and opening time of the current round do not change.
6. Move just before and at the deadline.
7. Room expiry and reconnect limit at the same moment.
8. Host removed: same code and expiry; a new Guest can join.
9. Both absent before the match.
10. Search paired, dropped, resumed; expiry during the wait.
11. Same player in two tabs: search plus room.
12. Sweep run twice in a row, two runs together, and after 10 minutes of downtime. Also while player requests hold a room or a match of the batch: the item is skipped and no deadlock error occurs.
13. Rematch accepted just before and just after the retention ends.
14. Another signed-in player calls each new function directly: refused.
15. Compatibility: every row of "Versions together", and V-1 to V-6 (15.1).
16. Switch off and on in every row of the state table in 9.5, and during a search. Also `room_lifecycle`, once and several times, with two players waiting: `expires_at` stays the same, connected players stay, and a player request and the sweep give the same result. Results, W/D/L and streaks stay correct; a cancelled match refuses moves, Next Round and rematch.
17. Leave from an old result screen while a rematch runs, and while it is being accepted: the rematch continues. The same with a legacy request after activation, also with the clock switched off again (409, no change). Leave with `null` just after the match started: no change.
18. Removed player rejoins; tries to rejoin while searching.
19. Failed pairing: the remaining player is paired before someone who started later.
20. Invitation through sign-in: success, cancelled sign-in, storage blocked, room expired meanwhile.
21. Read every GET route and load the room page repeatedly with overdue objects: no row changes, no activity is recorded and no match starts. A sync without the right origin is refused.

---

## 17. Risks, Trade-offs and Open Questions

### 17.1 Risks

| ID | Risk | Assessment and response |
|---|---|---|
| R-1 | **Request volume.** A match polled once a second by two players makes about 120 function calls a minute | Vercel documents 1,000,000 included calls a month on Hobby ([Vercel Hobby](https://vercel.com/docs/plans/hobby)). At that upper bound this is about 8,300 match-minutes a month, before all other traffic. Adaptive polling lowers it; measure in Phase 1. Next step if needed: Realtime as a "state changed" hint |
| R-2 | **`pg_cron` not available, or not in seconds** | Read-only check first. Fallbacks S2 to S4 in Section 9.2 |
| R-3 | **Mobile browsers pause in the background** | Hosts can lose their seat while sharing (PO-Q3). Clear messages and easy rejoin reduce the effect |
| R-4 | **Slow connections** lose part of the 10 seconds | Accepted: the approved limit is strict. Monitor timeout rates |
| R-5 | **Old open tabs** after activation | An old tab in a new match is stopped with a general error and can lose by timeout before it is reloaded. Section 15.1 limits this; it cannot be excluded |
| R-6 | **Larger SQL functions** | One settlement function per object, one function that creates matches, verification scripts |
| R-7 | **One database for testing and real use** | Backup, switch off first, then enable. A separate test project is recommended; creating one needs approval |
| R-8 | **Endless Tie-break draws** by two active players | Allowed by PD-01. Not limited here |

### 17.2 Open technical questions

| ID | Question | When |
|---|---|---|
| T-1 | Postgres version, `pg_cron` availability and shortest working interval | Before the scheduler is chosen. The interval also needs a test job (PO-Q12b) |
| T-2 | Vercel and Supabase plans, usage and included backups | Before step 1 of the release sequence |
| T-3 | Which database Production uses, which migrations are applied there, and whether merging to `main` deploys | Before step 1 |
| T-4 | Number of old unfinished matches and open rooms | Before PO-Q10 is decided |
| T-5 | Final rate limits and token format | Phase 4 |
| T-6 | Which messaging apps block Google sign-in, and whether `sessionStorage` survives it on the supported devices | Phase 4, on real devices |
| T-7 | Real delay between a press and the other player's screen, to confirm the 2-second lead | Phase 1 |

T-1 to T-4 need read-only access that has not been used.

---

## 18. PO Approval Required

Only the rows marked APPROVED or AUTHORIZED are decided; all others are open. The recommended answer comes first.

| ID | Decision | Recommendation | Alternative |
|---|---|---|---|
| **PO-Q1** | **APPROVED (PO-ON-15).** Next Round | Keep the button. The round opens when both press, or automatically 8 s after the result (2 s after both press) | Fixed pause without a button; another maximum between 5 and 10 s |
| **PO-Q2** | **APPROVED (PO-ON-16).** Start of a match, including a rematch | A 3-second "Get ready" countdown before round 1 | Shorter countdown; risk that one player loads the match late |
| **PO-Q3** | **APPROVED (PO-ON-20).** When the 15 seconds start | From the player's last contact, at the earliest when the second player joined. An app in the background counts as disconnected | None without changing PO-ON-05 |
| **PO-Q4** | **APPROVED for Private Rooms (PO-ON-21); Quick Match part open.** Both absent before the match | Remove the first one to reach 15 s. The other keeps the room until its original expiry. Quick Match: both searches end | Close the room at once |
| **PO-Q5** | Search time and the 15-second wait | The wait counts. The search ends at exactly 3 minutes, also during the wait. No new pairing in the last 5 s | Pause the search clock during the wait |
| **PO-Q6** | **APPROVED (PO-ON-22).** One Online activity at a time | Block a second one and offer Return or Leave | Leave the first one automatically |
| **PO-Q7** | **APPROVED (PO-ON-23).** Removed player rejoining | Allowed while the seat is free and the room is open | Not allowed |
| **PO-Q8** | Leaving an active Quick Match | Counts as a forfeit, as in a Private Room | Let the Move Timeout decide |
| **PO-Q9** | **APPROVED (PO-ON-24).** Accepting a rematch when the requester is away | Refuse until the requester is back | Start anyway; the absent player loses by timeout |
| **PO-Q10** | Old unfinished matches. Decide after the inventory (15.3) | Cancel those above an agreed age without W/D/L and close old rooms | Leave them; or start their clocks, which can create wins and losses |
| **PO-Q11** | Invitation link | Separate token, Room Code not in the link, sign-in required, reusable until the match starts, no Host details before joining | Show the Host's display name; one-time link |
| **PO-Q12a** | **AUTHORIZED (PO-ON-18).** Permission for **read-only verification** only | Allow the checks in 9.2 and 15.3 and all of T-3. They change nothing | The PO runs them and shares the results |
| **PO-Q12b** | Permission to **enable `pg_cron` and create the jobs** | Decide after Q12a. Every 10 s if supported, otherwise every minute | Vercel Cron, possibly with a paid plan |
| **PO-Q13** | **APPROVED (PO-ON-17).** Confirm consequences of PO-ON-03 | One timeout in a Tie-break or in Single Round loses the match | An exception would change the approved rule |

PO-Q12a and PO-Q12b are separate authorizations. Granting the first does not grant the second.

**Decided:** PO-Q1, Q2, Q3, Q4 (Private Room part), Q6, Q7, Q9, Q13 and Q12a, and Q12b for the Phase 1 match sweep. Section 15.2 shows when the others are needed. Answering these questions still does not authorize implementation.

After approval, the answers should be recorded in the Product Decision Register. This document does not change the register.
