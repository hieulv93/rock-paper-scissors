# RPS ARENA — P2-B POC Review & Approval

**Review disposition:** APPROVED WITH CONDITIONS — BOUNDED NON-PRODUCTION TECHNICAL POC  
**Review date:** 2026-12-07  
**Basis:** Architecture Proposal v1.6; API / State Contract v1.2; Technology Decision Matrix v0.3.4; POC Scope & Acceptance Plan v1.0.5; POC Execution Readiness Checklist v1.2.

## 1. Reviewer decision

As the project's technical design reviewer for this review, I approve proceeding to a bounded POC whose primary purpose is to prove that RPS ARENA can run a real, playable Online 1-vs-1 Private Room game.

This approval is intentionally game-first. It does not require monetization modeling, production cost optimization, production traffic assumptions, global-scale performance targets or numerical latency thresholds. Those are deferred until the game loop is proven and product usage assumptions exist.

This is a technical review disposition, not a claim to hold the user's organizational Technical Authority role. The designated Technical Authority must still issue the explicit execution authorization required by project governance before any external provider project/configuration, paid resource, OAuth setup, database creation, SDK installation or POC execution begins.

## 2. Approved POC objective

Demonstrate the end-to-end Online game loop with two independent authenticated human test users:

1. Sign in using approved Online identity providers (Facebook and Google) through the candidate authentication architecture.
2. Maintain stable internal RPS User IDs; enforce PD-12 explicit linking only, no automatic merge, collision rejection and unlink safeguards.
3. Create a Private Room and allow exactly one second authenticated participant to join.
4. Enforce member-only room/match reads and mutations.
5. Both participants become Ready and start a distinct Online Best of 3 match.
6. Accept one immutable move per participant per round; the first move remains hidden from the opponent.
7. Resolve each round exactly once on the trusted server after both valid moves.
8. Complete the match as canonical WIN or DRAW, with participant-keyed final score.
9. Both clients converge on the same persisted result after refresh/reconnect or missed realtime notification.
10. Support mutual-consent rematch as a new match record.
11. Prove Computer Mode still works independently without authentication/backend dependencies.

## 3. Explicitly deferred from this POC

- Monetization, ads, purchases, subscriptions, virtual currency and payment flows.
- Production cost optimization and paid-tier selection.
- Numeric production latency, throughput, concurrency, availability or scale thresholds.
- Global Leaderboard UI and ranking/query optimization. Preserve approved product semantics; validate only data representability if needed.
- Facebook Sharing, public Gamer Profile and OG metadata.
- Quick Match (in the Online MVP since PO decision 2026-12-16, but outside this POC), tournaments, chat, friends/social graph, spectators and all other post-MVP features.
- Production deployment, production data and production credentials.

No money-related target or numeric performance threshold is a POC pass/fail condition. Actual provider charges must nevertheless remain within a separately approved spend cap; do not create paid resources without explicit budget authorization.

## 4. Hard acceptance gates — not deferred

| Gate | Required evidence |
|---|---|
| CG-01 Identity and PD-12 | Facebook + Google sign-in; stable internal identity; matching email does not auto-link; explicit linking only; collision rejects without mutation; cannot unlink final valid provider. |
| CG-02 Room membership | Exactly two authenticated participants; guests/non-members denied protected reads and writes. |
| CG-03 Privacy | First move hidden across API, DB access paths, logs and realtime; no opponent move leakage before both submissions. |
| CG-04 Match integrity | Immutable one-per-participant move; idempotent retries; concurrent submissions resolve once; canonical result and score persisted once. |
| CG-05 Realtime/recovery | Private channel authorization; removal/revocation behavior measured; notification loss does not corrupt state; authoritative read recovers client. |
| CG-06 Data consistency | Match, round, submission and result references consistent; statistics are not double-counted; rebuild/reconciliation path documented. |
| Computer regression | Existing Computer Engine, AI, scoring, match lifecycle and guest mode remain unchanged and tests pass. |

A hard security, identity or match-integrity failure blocks that candidate. It does not block the overall game project: evaluate the documented fallback architecture or isolate the failing component.

## 5. Candidate order

1. **Option A — Supabase integrated backend:** primary POC target because PostgreSQL transactions/constraints and integrated Auth/Realtime provide the shortest path to a playable game. CG-01 is a known risk: Supabase documents automatic identity linking for matching email as default and manual linking as beta. The POC must explicitly prove that the chosen configuration/custom identity boundary enforces PD-12. Do not assume the gate passes.
2. **Option C — Better Auth + managed PostgreSQL + Ably:** fallback if Option A cannot meet CG-01 or another hard gate. Better Auth's explicit linking/disable implicit linking controls are promising, but Facebook/Google edge cases must still be tested.
3. **Option B — Firebase:** focused comparator only if findings justify it. Server-side Admin SDK authorization must be treated separately because server client libraries bypass Firestore Security Rules.

Do not update weighted technology scores until test evidence is recorded. The old preliminary scores are not POC results.

## 6. Simplified POC governance

Before execution, record:
- Named Technical Authority authorization and named POC owner.
- Selected candidate(s), non-production project/environment and region.
- Synthetic users only; no production user data.
- Approved provider app ownership and callback/redirect URLs.
- Secrets stored only in provider secret manager/environment settings; never in Git or test evidence.
- Spend cap / free-tier guardrails and alert/stop rule. Monetary optimization is deferred; uncontrolled spend is not acceptable.
- Exact cleanup and teardown steps.
- Test IDs, evidence owner and stop conditions.

POC execution authorization is not P2 Architecture Baseline approval. P2 approval is not implementation authorization.

## 7. Reviewer conclusion

**APPROVED WITH CONDITIONS for bounded non-production POC.** Prioritize a playable two-person Online match over monetization and production optimization. Keep identity security, authorization, hidden-move privacy, server authority, idempotency, atomic resolution and Computer compatibility as hard requirements.

Do not spend additional review cycles on P2-A unless a new, evidenced technical contradiction appears. Continue from the controlled API Contract v1.2 and POC Plan v1.0.5.
