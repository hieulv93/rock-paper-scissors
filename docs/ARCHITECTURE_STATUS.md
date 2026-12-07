# RPS ARENA — Architecture and Delivery Status

**Reconciled:** 2026-12-07.

## Implemented source facts
- Next.js App Router, React and TypeScript.
- Computer Engine: src/features/game/engine/.
- Current Computer domain types: src/features/game/types/domain.ts.
- Computer AI: src/features/game/ai/.
- UI components: src/features/game/components/.
- Controller: src/features/game/controllers/use-game-controller.ts.
- Unit/component tests and Playwright E2E test files exist.
- No Supabase client, Online authentication, room/match backend, Online API, Realtime subscriptions, leaderboard persistence or Facebook sharing implementation was found in the inspected source tree.

This is repository inspection, not a claim that tests/build currently pass. Re-run checks before relying on quality status.

## Current controlled document baseline
- Product Scope Revision v1.3: PO-approved; PD-11 (Facebook + Google login) and PD-12 (explicit linking/no automatic merge) synchronized.
- S1.1 Game Domain Specification v1.0.1: FROZEN authority for existing Computer gameplay.
- Product Owner Decision Confirmation Register v1.5: PO-01 closed; remaining unrelated items retain their own status.
- Revised Game Domain Specification v0.3: PO-01 / DOM-OPEN-01, DOM-OPEN-02 and DOM-OPEN-03 decision-closed at project level; P2-A domain baseline candidate, not implementation authorization.
- Hybrid Architecture Proposal v1.6: decision-synchronized review candidate; NOT approved as P2 Architecture Baseline or for implementation.
- P2-D01 Technology Decision Matrix v0.3.3: preliminary draft; no technology selected or approved.
- Architecture final-review findings/correction plan: outstanding corrections and approval gates remain in force.

## Closed project-level domain decisions (2026-12-07)
1. Online Best of 3 is a distinct, versioned ruleset. Preserve Computer Best of 3 exactly under S1.1 v1.0.1.
2. Canonical Online Match Outcome is WIN or DRAW. WIN identifies the winning Match Participant ID; DRAW has no winner ID. Score is keyed by Match Participant ID; participant-relative result is derived.
3. Online Match, Round, Submission and Outcome are separate domain concepts/types. Share only proven-compatible primitives/pure rules; do not generalize/refactor Computer Engine solely to force type reuse.

These decisions close the listed questions only. They do not close the full P2 Architecture Baseline.

## Interim development/hosting direction
- Application hosting: Vercel Hobby, Singapore (sin1) is an interim direction only.
- Backend POC candidate: Supabase Auth + PostgreSQL + Supabase Realtime.
- Initial evaluation tier: Supabase Free for non-commercial development/POC.
- Candidate Supabase region: Singapore (ap-southeast-1), subject to latency measurement.

No provider project, database, migration, OAuth app, callback, secret or deployment change is authorized. Supabase remains a candidate, not a selected production technology. Before commercial operation or monetization, confirm commercially eligible hosting and service tiers.

## Remaining architecture gates before Online implementation
Resolve and approve: technology decision; API contracts/state machines; data model, integrity and atomic transactions; server authority; authorization/RLS/Realtime; room/invitation threat model; disconnect/reconnect policy at phase gates; leaderboard precision/aggregation; technical auth lifecycle/account linking; public sharing privacy allowlist; deployment/operations/backup/monitoring/rollback; traceable tests.

PD-03, PD-04 and PD-14 remain open at their respective gates. AD-01–04 technology/provider/runtime decisions remain open. AD-15 technical account-linking design remains open.

Until the P2 Architecture Baseline is explicitly approved, do not implement Online features or configure external services based only on preliminary architecture documents. No source-code change, dependency installation, provider configuration, database/schema creation or migration, POC execution, or production deployment is authorized by this status update.
