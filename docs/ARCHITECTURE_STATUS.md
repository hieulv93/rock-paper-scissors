# RPS ARENA — Architecture and Delivery Status

**Reconciled:** 2026-12-07  
**Repository baseline checked:** main @ 8890a1a9eace423ee0f2a5619172cf2afe1e619f  
**Documentation update branch:** docs/p2-controlled-baseline-20261207

## Implemented source facts
- Next.js App Router, React and TypeScript.
- Computer Engine: `src/features/game/engine/`.
- Computer domain types: `src/features/game/types/domain.ts`.
- Computer AI: `src/features/game/ai/`.
- UI components: `src/features/game/components/`.
- Controller: `src/features/game/controllers/use-game-controller.ts`.
- Unit/component tests and Playwright E2E test files exist.
- No Supabase client, Online authentication, room/match backend, Online API, Realtime subscriptions, leaderboard persistence or Facebook sharing implementation was found in the inspected main source tree.

This is repository inspection, not a claim that tests/build currently pass. Re-run checks before relying on quality status.

## Controlled document baseline
- Product Scope Revision v1.3: PO-approved; PD-11 (Facebook + Google login) and PD-12 (explicit linking/no automatic merge) synchronized.
- S1.1 Game Domain Specification v1.0.1: FROZEN authority for Computer gameplay.
- Product Owner Decision Confirmation Register v1.5: PO-01 and the two related domain decisions are recorded closed at project level.
- Revised Game Domain Specification v0.3.1: maintenance correction of legacy v0.2 metadata and decision references; approval pending.
- Hybrid Architecture Proposal v1.6: current review candidate; NOT approved as P2 Architecture Baseline.
- API / State Contract v1.2: first-submission shared stateVersion inconsistency corrected; Architecture/Engineering sign-off pending.
- Technology Decision Matrix v0.3.4: preliminary candidate evaluation; no technology selected.
- POC Scope & Acceptance Plan v1.0.5: current proposed test plan.
- P2-B Desk Validation v1.1: desk research only; no provider has passed a POC.

See [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md) for the single canonical version register.

## Closed project-level domain decisions (2026-12-07)
1. Online Best of 3 is a distinct, versioned ruleset. Preserve Computer Best of 3 exactly under S1.1 v1.0.1.
2. Canonical Online Match Outcome is WIN or DRAW. WIN identifies the winning Match Participant ID; DRAW has no winner ID. Final score is keyed by Match Participant ID; participant-relative outcome is derived.
3. Online Match, Round, Submission and Outcome are separate domain concepts/types. Share only proven-compatible primitives/pure rules; do not generalize/refactor Computer Engine solely to force type reuse.

These decisions close only the listed questions. They do not approve the full P2 Architecture Baseline.

## POC review disposition
A bounded non-production POC is APPROVED WITH CONDITIONS for game-first technical feasibility validation. This is not approval of a production provider, P2 Architecture Baseline, implementation rollout, or production deployment. See [P2 POC Review & Approval](P2_POC_REVIEW_APPROVAL.md).

## Interim technology direction
- Option A (Supabase integrated backend) remains the first candidate to validate, not a selected production provider.
- Option C (Better Auth + managed PostgreSQL + Ably) is the fallback if Option A cannot satisfy hard identity/security/integrity requirements.
- Option B (Firebase) is a focused comparator only if justified by findings.
- No production provider, plan, database region or deployment topology is approved.

## Deferred product decisions
PD-03 (room expiry), PD-04 (disconnect/reconnect outcome), PD-14 (public share fields) and AD-15 (technical identity-linking design) remain open for their respective implementation gates.

## Forward compatibility: analytics and cross-platform data
Future requirements for Phase 4 (Admin Dashboard & Cross-platform Analytics) and Phase 5 (Mobile Expansion) in the [Development roadmap](PROJECT_OVERVIEW.md#development-roadmap). Record them now so Phase 2 – 3 designs do not block them. **Do not build an analytics pipeline, event store or Admin Dashboard yet.**

1. **Event tracking:** important events can be recorded, such as registration, login, match started and match completed.
2. **Platform identification:** each event identifies its source platform (Web, iOS, Android).
3. **Traffic attribution:** acquisition source (for example Direct, Search, Facebook, Referral) is preserved where available.
4. **Consistent identity:** after authentication, the stable RPS User ID is the key for cross-platform aggregation, never an email address or provider ID.
5. **Operational metrics:** active users, visits, open rooms and live matches are distinct measures.
6. **Analytics separation:** operational game data (identity, rooms, matches) stays conceptually separate from analytics and reporting data. Reporting must not read hidden moves or other protected state, and analytics must not become a source of truth for gameplay.

## Delivery principle
The immediate objective is a playable, reliable Online 1-vs-1 Private Room game. Monetization, production operating cost optimization, traffic/latency thresholds, leaderboard scale optimization and public sharing polish are deferred. Security, identity integrity, server authority, move privacy and match-result correctness are not deferred.

Computer Mode must remain usable without authentication, network, database or realtime services. Do not modify its frozen rules or lifecycle.
