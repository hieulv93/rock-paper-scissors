# RPS ARENA — POC Scope & Acceptance Plan

**Document ID:** RPS-P2-POC-001 | **Version:** 1.0.5  
**Status:** Bounded non-production POC scope approved with conditions by technical review; separate Technical Authority execution authorization still required.

## Objective
Prove a real, playable Online 1-vs-1 Private Room game using two independent authenticated human test users, while preserving Computer Mode.

## Workstreams
1. Authentication & Identity: Facebook + Google sign-in, stable internal RPS User ID, PD-12 explicit linking, same-email no-auto-link, collision rejection and unlink safeguards.
2. Private Room & Authorization: create/join, exactly two participants, non-member/guest denial.
3. Realtime & Recovery: private subscriptions, authorization, revocation, reconnect and authoritative state recovery.
4. Hidden Move & Match Resolution: hidden first move, immutable submissions, server authority, idempotency, concurrency and one resolution.
5. Persistence & Statistics: canonical records, atomicity, no double-counting, reconciliation and backup/restore evidence.
6. Hosting & Runtime: record environment, region and runtime facts; only minimal observations needed to run POC.

## Game-first POC success
- Two independent users authenticate.
- User A creates a private room; User B joins; third/unauthenticated/non-member access is denied.
- Both ready; server starts Online Best of 3.
- First move is accepted privately and remains hidden.
- Second move triggers exactly one resolution; both clients see the same result.
- Match completes as canonical WIN or DRAW with participant-keyed score.
- Refresh/reconnect recovers from persisted state.
- Mutual-consent rematch creates a new match.
- Existing Computer Mode regression tests pass.

## Hard acceptance gates
CG-01 identity and PD-12 compliance; CG-02 membership authorization; CG-03 hidden move privacy; CG-04 atomic match integrity, idempotency and concurrency; CG-05 private realtime and recovery; CG-06 canonical persistence/reconciliation; Computer regression.

Any hard identity/security/integrity failure blocks the candidate, not the overall project; evaluate the fallback architecture.

## Explicitly deferred
Monetization, advertising, purchases, subscriptions, virtual currency, production cost optimization, paid-tier selection, numeric latency/throughput/concurrency/availability thresholds, global leaderboard UI/scaling, Facebook Sharing, public profiles/OG polish, Quick Match, tournaments, chat, friends/social graph and production deployment.

A separately approved spend cap is still required before creating paid resources. No production performance threshold is required to prove the initial playable loop.

## Execution authorization prerequisites
Named Technical Authority approval and POC owner; named candidate(s), isolated non-production environment and region; synthetic users/data only; approved OAuth app ownership and callback URLs; secrets stored in provider secret manager and never committed; spend cap/free-tier guardrails and stop rule; cleanup/teardown steps; evidence owner; test IDs and reproducible evidence.

POC authorization, P2 Architecture Baseline approval, implementation authorization and production release are independent gates.
