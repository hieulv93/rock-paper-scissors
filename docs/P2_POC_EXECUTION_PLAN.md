# RPS ARENA — POC Execution Plan

**Document ID:** RPS-POC-EXEC-001  
**Version:** 1.0  
**Date:** 2026-12-07  
**Status:** Execution plan — pending Technical Authority execution authorization  
**Baseline:** POC Scope & Acceptance Plan v1.0.5; P2-B POC Review & Approval (2026-12-07)  
**Repository baseline:** main @ 6426b59fe08ddf8ede0d34df77d75e4e48c3886c

## 1. Purpose

Translate the approved bounded POC scope into an executable, evidence-led sequence. The objective is to prove that two independent authenticated human users can play a complete Online 1-vs-1 Private Room game while preserving the existing Computer Mode.

The POC is game-first. Monetization, production cost optimization, global-scale performance and numerical production thresholds are deferred. Identity integrity, authorization, hidden-move privacy, server authority, match integrity, recovery, persistence and Computer Mode compatibility remain mandatory.

This plan does not itself authorize execution, select a production provider, approve the P2 Architecture Baseline or authorize production implementation/deployment.

## 2. Governing baseline

| Artifact | Version | Authority/use |
|---|---:|---|
| Product Scope Revision | v1.3 | Approved product behavior and PD-11/PD-12 |
| Computer Game Domain Specification | v1.0.1 | Frozen authority for Computer Mode |
| Hybrid Architecture Proposal | v1.6 | Architecture review candidate and closed project-level decisions |
| Revised Game Domain Specification | v0.3.1 | Online domain review candidate |
| Online API / State Contract | v1.2 | Logical API/state invariants and idempotency |
| Technology Decision Matrix | v0.3.4 | Candidate comparison; preliminary scores are not POC evidence |
| POC Scope & Acceptance Plan | v1.0.5 | Approved POC scope and hard acceptance gates |
| P2-B Desk Validation Report | v1.1 | Vendor-document research, not runtime evidence |
| POC Review & Approval | 2026-12-07 | APPROVED WITH CONDITIONS for bounded non-production POC |

If this plan conflicts with an approved product decision or controlled Domain/API contract, stop the affected test and record the conflict. Do not silently reinterpret the baseline.

## 3. Objective and definition of playable

Demonstrate this complete flow:

1. Two independent human test users sign in using Facebook and Google through the candidate architecture.
2. Each maps to a stable internal RPS User ID.
3. User A creates a Private Room; User B joins as the only other participant.
4. Guests, a third user and other non-members are denied protected room/match reads and mutations.
5. Both participants become Ready; the trusted server starts a distinct Online Best of 3 match.
6. Each participant submits at most one immutable move per round.
7. The first accepted move remains hidden from the opponent until the opponent submits a valid move.
8. The second valid submission causes exactly one authoritative round resolution.
9. The match completes as canonical WIN or DRAW with final score keyed by Match Participant ID.
10. Both clients converge on the same persisted state after refresh, reconnect or missed realtime notification.
11. Mutual-consent rematch creates a new match record.
12. Existing Computer Mode works independently without authentication/backend dependencies and its regression tests pass.

### Online Best of 3 rules

- At most three rounds; first participant to two round wins wins immediately.
- A Draw round consumes one round but awards neither participant a round win.
- If neither participant reaches two wins after round three, canonical Match Outcome is DRAW.
- Canonical Match Outcome is WIN or DRAW. WIN identifies `winnerParticipantId`; DRAW has no winner participant ID.
- Final score is keyed by Match Participant ID; participant-relative WIN/LOSS/DRAW is derived.
- Computer Best of 3 remains governed by frozen S1.1 v1.0.1 and must not be changed to implement Online rules.

## 4. Scope boundaries

### In scope
- Facebook and Google Online authentication; stable internal RPS User ID; PD-12 explicit linking safeguards.
- Private Room create/join and exactly two authenticated participants.
- Membership authorization for protected reads and mutations.
- Ready/start lifecycle for Online Best of 3.
- Hidden move submission, immutable submissions and server-authoritative resolution.
- Idempotency, concurrency and exactly-once logical resolution.
- Private realtime authorization, revocation behavior and persisted-state recovery.
- Canonical match/round/submission/outcome persistence, statistics integrity and reconciliation evidence.
- Mutual-consent rematch as a new match.
- Computer Mode regression.

### Explicitly deferred
Monetization, advertising, purchases, subscriptions, virtual currency, payment flows, production cost optimization, paid-tier selection, numeric production latency/throughput/concurrency/availability thresholds, global Leaderboard UI/scaling, Facebook Sharing, public profiles/OG metadata, Quick Match, tournaments, chat, friends/social graph, spectators, production deployment, production data and production credentials.

Do not resolve PD-03, PD-04 or PD-14 as product decisions through the POC. If temporary behavior is necessary for a controlled test, document it as a test limitation, not a product decision.

## 5. Governance and execution authorization

### 5.1 Reviewer disposition

P2-B review is **APPROVED WITH CONDITIONS — BOUNDED NON-PRODUCTION TECHNICAL POC**. This is a technical review disposition, not execution authorization and not a claim that the reviewer holds the organizational Technical Authority role.

### 5.2 Required authorization record

Before any external provider project/configuration, paid resource, OAuth setup, database creation, SDK installation or POC execution, record:

| Prerequisite | Required record |
|---|---|
| Technical Authority | Named person and explicit approval/date |
| POC Owner | Named accountable execution/evidence owner |
| Candidate | Supabase Option A initially, or documented alternative |
| Environment | Isolated non-production project/environment and region |
| Test data | Synthetic users and synthetic game data only |
| OAuth | Approved app ownership and callback/redirect URLs |
| Secrets | Secret manager/environment settings; never Git or evidence |
| Spend control | Explicit spend cap or approved free-tier guardrails, alerts and stop rule |
| Cleanup | Resource inventory and teardown steps/owner |
| Evidence | Evidence owner, storage location and access control |
| Test controls | Test IDs, execution window and stop conditions |

**No paid resources may be created without an explicitly approved spend cap.** Deferred cost optimization does not permit uncontrolled spend.

Record the authorization outcome as **AUTHORIZED** (all prerequisites complete and scope explicit) or **NOT AUTHORIZED** (one or more prerequisites missing). If NOT AUTHORIZED, stop before external setup. A reviewer or implementer must not self-assign the Technical Authority role.

## 6. Candidate strategy

1. **Option A — Supabase integrated backend:** first POC candidate; not pre-approved as final technology.
2. **Option C — Better Auth + managed PostgreSQL + Ably:** fallback if Supabase cannot meet CG-01 or another hard gate.
3. **Option B — Firebase:** focused comparator only if evidence justifies it; server-side authorization must be assessed separately because Admin SDK access bypasses Firestore Security Rules.

### Supabase identity risk

Desk validation identified a known CG-01 risk: Supabase documents automatic identity linking for matching email as default behavior, while manual linking is beta. Therefore:
- Do not assume default Auth behavior satisfies PD-12.
- Prove the selected identity boundary/configuration prevents implicit linking and supports explicit user-initiated linking.
- A same-email match must not cause automatic account merge/link.
- Collision must reject without reassignment or mutation.
- If this cannot be demonstrated safely and repeatably, mark CG-01 FAIL for Option A and evaluate Option C.

Preliminary Technology Matrix scores are estimates, not test results. Record runtime evidence before changing scores. A hard-gate failure rejects the candidate, not the overall RPS ARENA project. Do not choose production technology or approve P2 Architecture Baseline solely because a narrow happy-path demo works.

## 7. Execution sequence / work packages

Proceed sequentially. Later work packages depend on preceding gates. Do not perform provider setup before WP-0 authorization.

### WP-0 — Readiness and controls

**Activities**
1. Complete the authorization record in §5.2.
2. Confirm candidate, non-production environment and region.
3. Define synthetic test identities and test ownership.
4. Confirm OAuth app ownership and approved callback/redirect URLs.
5. Define secret storage and access; verify no secrets will be committed or captured.
6. Set spend cap/free-tier guardrails, alerts and stop rule.
7. Create resource inventory and teardown checklist.
8. Prepare evidence register and assign evidence owner.
9. Capture existing Computer Mode test baseline before Online changes.

**Exit:** authorization is AUTHORIZED; environment and controls are documented; Computer baseline captured. Otherwise STOP before external setup.

### WP-1 — CG-01 Authentication and identity

**Purpose:** prove Facebook + Google sign-in and PD-12 identity invariants.

**Tests:** separate Facebook and Google synthetic users; stable internal RPS User IDs; unique provider-subject mapping; same email does not auto-link; explicit linking requires user intent and proof of control of both identities; provider-subject collision rejects without reassignment/merge/mutation; unlink is rejected if it leaves no valid provider; unlink does not delete match history or stats.

**Exit:** every CG-01 assertion has repeatable evidence. Any implicit merge, identity takeover, collision reassignment or unsafe unlink is a hard candidate FAIL.

### WP-2 — CG-02 Private Room and membership authorization

**Tests:** A creates private room; B joins as second participant; third user cannot join a full room or read protected state; guest/unauthenticated access denied; non-member cannot read or mutate by guessing/changing room/match identifiers; actor identity is derived from validated session, not client-supplied user/player ID; authorized participants read only permitted state.

**Exit:** exactly two authenticated participants are enforced and guest/non-member protected access is denied at the authoritative boundary.

### WP-3 — CG-03 Hidden move privacy

**Tests:** A submits while B has not submitted; inspect opponent-visible API responses, client state, database access paths available to test roles, realtime messages and application logs; verify first submit does not advance shared Match `stateVersion` or emit opponent-visible event/read-model signal revealing a move; probe direct requests, alternate query paths, identifiers and replayed events; after B submits, resolved result becomes visible as contracted.

**Exit:** no move value or inferential side channel is exposed before both valid submissions. Any leakage is a hard FAIL.

### WP-4 — CG-04 Server authority, idempotency and match integrity

**Tests:** actor identity from validated session; one immutable submission per participant/round; same idempotency key + same payload replays original accepted response; same key + different payload returns `IDEMPOTENCY_KEY_REUSE`; different key after accepted move returns `ALREADY_SUBMITTED`; uncertain retry reuses same key; concurrent second submissions resolve once; server validates moves and determines outcome/score/state/timestamps; round result and match score/state persist atomically and exactly once at logical level; realtime broadcast only after successful commit.

**Exit:** no duplicate resolution, overwritten accepted move, client-forged result or inconsistent score/state under defined retry/concurrency tests.

### WP-5 — CG-05 Private realtime and recovery

**Tests:** only authorized members can subscribe; guests/non-members denied; test member removal/revocation and existing subscription behavior; simulate missed, delayed, duplicate and out-of-order notifications; refresh/reconnect both clients; recover from authoritative persisted state rather than cache/event order; stale mutations return deterministic conflict and safe refresh path.

**Exit:** private authorization/revocation behavior evidenced; notification loss/reordering does not corrupt state; both clients recover to the same authoritative state.

### WP-6 — CG-06 Persistence, statistics and reconciliation

**Tests:** match/round/participant/submission/outcome references consistent; canonical outcome WIN or DRAW; WIN has winner participant ID and DRAW has none; score keyed by Match Participant ID; participant-relative result derivable; duplicate requests/events do not double-count stats; reconciliation can detect and repair or quarantine inconsistent derived state without inventing a canonical result; document available non-production backup/restore evidence without implying production-grade DR.

**Exit:** canonical persisted state and derived stats are consistent; reconciliation path and evidence documented.

### WP-7 — End-to-end playable loop and Computer regression

**End-to-end sequence**
1. A and B authenticate independently.
2. A creates room; B joins.
3. Both become Ready.
4. Server starts Online Best of 3.
5. Play enough rounds to verify early completion and three-round draw behavior.
6. Verify canonical outcome and participant-keyed score.
7. Refresh/reconnect both clients and verify identical persisted result.
8. Both consent to rematch; verify a new match record and unchanged previous match.
9. Run existing Computer Engine, AI, scoring, lifecycle and guest-mode regression suites.

**Rule scenarios**
- One participant reaches two wins before round three; match ends immediately.
- A Draw consumes a round but awards no round win.
- Neither participant reaches two wins after round three; canonical outcome DRAW.
- Rematch creates a new match and leaves prior match unchanged.

**Exit:** end-to-end scenario passes, CG-01–CG-06 all PASS with evidence, and Computer regression passes.

## 8. Minimum test case register

| Test ID | Gate | Test | Expected result |
|---|---|---|---|
| POC-01 | CG-01 | Facebook sign-in | Stable internal RPS User ID |
| POC-02 | CG-01 | Google sign-in | Stable internal RPS User ID |
| POC-03 | CG-01 | Same email, separate providers | No automatic link/merge |
| POC-04 | CG-01 | Explicit account link | Explicit intent and proof of both identities |
| POC-05 | CG-01 | Provider subject collision | Reject without reassignment/merge/mutation |
| POC-06 | CG-01 | Unlink final valid provider | Reject; history/stats remain |
| POC-07 | CG-02 | Create room and join | Exactly two authenticated participants |
| POC-08 | CG-02 | Third user/guest/non-member | Protected reads/writes denied |
| POC-09 | CG-02 | Spoof actor ID | Server derives actor from session |
| POC-10 | CG-03 | First participant submits | Hidden; no shared stateVersion advance |
| POC-11 | CG-03 | Probe API/DB/realtime/log paths | No opponent move disclosure |
| POC-12 | CG-04 | Valid second submission | One authoritative resolution |
| POC-13 | CG-04 | Same key/same payload | Original accepted response replayed |
| POC-14 | CG-04 | Same key/different payload | IDEMPOTENCY_KEY_REUSE |
| POC-15 | CG-04 | New key after accepted move | ALREADY_SUBMITTED; immutable move |
| POC-16 | CG-04 | Concurrent submissions/retries | One logical resolution/result |
| POC-17 | CG-04 | Client forges result/score | Server rejects/ignores client authority |
| POC-18 | CG-05 | Non-member subscribes | Protected subscription denied |
| POC-19 | CG-05 | Member removal/revocation | Subsequent protected access revoked as designed |
| POC-20 | CG-05 | Lost/delayed/duplicate/out-of-order event | Reconcile from authoritative state |
| POC-21 | CG-05 | Refresh/reconnect | Recover current persisted state |
| POC-22 | CG-06 | Inspect canonical match graph | References consistent |
| POC-23 | CG-06 | Duplicate request/event stats | No double-counting |
| POC-24 | CG-06 | Reconciliation exercise | Discrepancy detected and documented/reconciled |
| POC-25 | E2E | Early two-win completion | Match ends at two wins |
| POC-26 | E2E | Draw round | Consumes round; no round win |
| POC-27 | E2E | Three rounds without two wins | Canonical Match Outcome DRAW |
| POC-28 | E2E | Mutual-consent rematch | New record; old record unchanged |
| POC-29 | Regression | Computer Engine and AI suites | Existing tests pass; no Online dependency |
| POC-30 | Regression | Computer guest/lifecycle | Existing behavior unchanged |

For every test, record test ID, date/time, candidate/environment, build/commit, synthetic actors, preconditions, steps, expected/actual result, PASS/FAIL/BLOCKED/NOT RUN, evidence reference and tester.

## 9. Evidence and reporting

### Evidence register

Keep one evidence record per test. Evidence may include sanitized request/response traces, server decision/transaction traces, database results using synthetic IDs and test roles, realtime authorization observations, client screenshots/recordings, automated test output, build/commit IDs and reconciliation notes.

Never include passwords, OAuth/refresh tokens, provider secrets, service-role keys, private signing keys or real personal data in Git, screenshots or evidence.

### Evidence status

- **PASS:** expected behavior demonstrated with sufficient reproducible evidence.
- **FAIL:** observed behavior violates a required assertion.
- **BLOCKED:** test could not run because prerequisite/environment/dependency unavailable.
- **NOT RUN:** no execution evidence exists.

BLOCKED or NOT RUN is never PASS. A gate passes only if every mandatory assertion in that gate passes. A screenshot of a happy path alone is insufficient for identity, privacy, authorization or concurrency gates.

## 10. Stop conditions, fallback and teardown

### Immediate stop conditions

Stop the affected test and prevent further exposure if:
- A secret, credential, provider token or real personal data is exposed.
- Cross-user access or unauthorized room/match mutation is possible.
- Opponent move leaks before both submissions.
- Identity is implicitly linked/merged or ownership reassigned without explicit authorization.
- Duplicate or contradictory canonical match resolution occurs.
- Spend cap/free-tier guardrail is reached or spend cannot be bounded.
- Environment is production or contains production data.
- Behavior conflicts with a controlled product/domain/API invariant and remains unresolved.

Preserve sanitized evidence, revoke exposed credentials where applicable, disable affected integration/resource and notify POC Owner/Technical Authority.

### Candidate fallback

If Supabase fails a hard gate:
1. Mark the relevant Supabase gate FAIL with evidence.
2. Classify the cause: provider limitation, configuration issue, implementation defect or unresolved requirement.
3. Do not weaken PD-12 or another hard requirement to preserve Supabase.
4. Evaluate Option C against the failed and dependent gates.
5. Use Option B only if evidence justifies a focused comparator.
6. Update Technology Matrix only after test evidence is recorded.

### Teardown

At stop or completion, disable test OAuth integrations and revoke test credentials/secrets as appropriate; remove/disable non-production resources according to the approved inventory; confirm no paid resource remains unintentionally active; retain only sanitized authorized evidence and synthetic test records required for review; record teardown owner, date and exceptions.

## 11. Risks and controls

| Risk | Control |
|---|---|
| Supabase implicit linking conflicts with PD-12 | CG-01 first critical spike; fail candidate if explicit-only behavior cannot be proven |
| Cross-user access | Test authorization at every protected read/write/realtime boundary |
| Hidden move leaks through secondary path | Inspect API, DB roles, realtime, logs and shared version/event behavior |
| Concurrent submissions duplicate resolution | Retry/concurrency tests; require one canonical persisted result |
| Realtime treated as source of truth | Persist authoritative state; recover after missed/out-of-order events |
| Scope expands into production work | Enforce deferred list and change control |
| Uncontrolled provider charges | Spend cap/free-tier guardrails, alerts, stop rule and teardown |
| Computer Mode regression | Capture baseline before Online changes and rerun existing tests |

## 12. Change control

A proposed scope change must state why it is necessary for the playable loop or a hard gate, affected requirement/test, security/privacy/identity/integrity/cost impact, whether it creates or alters a product decision, and the required approver. Do not silently change Product Scope, frozen Computer Engine, Online API/State Contract or hard gates. Record and escalate unresolved ambiguity.

## 13. POC completion and decision

The POC is **candidate-successful** only when:
1. CG-01 through CG-06 are PASS with reproducible evidence.
2. Complete two-player Online Best of 3 loop passes.
3. Mutual-consent rematch creates a new match record.
4. Computer Mode regression passes.
5. Evidence register, limitations, environment details, cost observations and teardown record are complete.

Final disposition:
- **PASS — candidate suitable for P2 Architecture Baseline decision:** all criteria pass. This does not itself approve P2 Architecture Baseline or implementation.
- **FAIL — candidate rejected:** one or more hard gates fail; evaluate fallback, do not weaken requirements.
- **INCONCLUSIVE — further evidence required:** a gate remains BLOCKED/NOT RUN or evidence is insufficient.

After PASS, prepare a separate POC Results Report and proposed P2 Architecture Baseline update. Technology selection, P2 approval, Online implementation authorization and production release remain separate decisions.

## 14. Deferred after POC

Continue to defer monetization, ads, purchases, subscriptions, virtual currency, production cost optimization, paid-tier selection, numeric production SLOs/global-scale thresholds, Global Leaderboard UI/scaling, Facebook Sharing/public profiles/OG polish, Quick Match, tournaments, chat/social graph/spectators, production deployment and production data unless separately approved.

---

## Appendix A — Test execution record

| Field | Value |
|---|---|
| Test ID | |
| Gate | |
| Date/time | |
| Candidate/environment/region | |
| Build or commit | |
| Synthetic test actors | |
| Preconditions | |
| Steps executed | |
| Expected result | |
| Actual result | |
| Status (PASS/FAIL/BLOCKED/NOT RUN) | |
| Evidence reference | |
| Tester / evidence owner | |
| Notes / follow-up | |

## Appendix B — Gate sign-off

| Gate | Result | Evidence references | Reviewer/date |
|---|---|---|---|
| CG-01 Identity and PD-12 | | | |
| CG-02 Membership authorization | | | |
| CG-03 Hidden move privacy | | | |
| CG-04 Match integrity/idempotency/concurrency | | | |
| CG-05 Realtime/recovery | | | |
| CG-06 Persistence/reconciliation | | | |
| Computer regression | | | |
| End-to-end playable loop | | | |

**Final POC disposition:** PASS / FAIL / INCONCLUSIVE  
**Technical Authority decision on next phase:**  
**POC Owner:**  
**Date:**
