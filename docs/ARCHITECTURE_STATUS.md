# RPS ARENA — Architecture and Delivery Status

**Reconciled:** 2026-12-07.

## Implemented source facts
- Next.js App Router, React and TypeScript.
- Computer Engine: `src/features/game/engine/`.
- Current Computer domain types: `src/features/game/types/domain.ts`.
- Computer AI: `src/features/game/ai/`.
- UI components: `src/features/game/components/`.
- Controller: `src/features/game/controllers/use-game-controller.ts`.
- Unit/component tests and Playwright E2E test files exist.
- No Supabase client, Online authentication, room/match backend, Online API, Realtime subscriptions, leaderboard persistence or Facebook sharing implementation was found in the inspected source tree.

This is repository inspection, not a claim that tests/build currently pass. Re-run checks before relying on quality status.

## Approval status
- Product Scope Revision v1.2: PO Approved with Conditions.
- S1.1 Game Domain Specification v1.0.1: FROZEN for existing Computer Engine.
- Hybrid Architecture Proposal v1.3: revised for final review, **not approved for implementation**.
- Architecture Review v1.3: Conditional Approval; not a P2 implementation baseline.
- P2-D01 Technology Decision Matrix v0.2: preliminary draft, not approved.
- Master Implementation Roadmap v1.1: revised draft; final baseline pending architecture review.

Do not treat proposed schemas, APIs, state machines, providers, RLS rules or orchestration designs as approved implementation instructions.

## Interim development/hosting direction (PO choice)
- Application hosting: Vercel Hobby.
- Deployment region: Singapore (`sin1`).
- Backend POC candidate: Supabase Auth + PostgreSQL + Supabase Realtime.
- Initial evaluation tier: Supabase Free for non-commercial development/POC.

This is an interim direction only. It does not mean Supabase is configured or integrated. No provider project, DB, migration, OAuth app, callback, secret or deployment change is authorized here. Vercel Hobby is restricted to personal/non-commercial use; before commercial operation or monetization, upgrade to Vercel Pro or another commercially eligible host. Candidate Supabase region for POC is Singapore (`ap-southeast-1`), subject to latency measurement; Vercel `sin1` does not prove database region.

## Architecture gates before Online implementation
Resolve and approve: technology decision; revised shared Game Domain and Computer compatibility; API contracts/state machines; data model, integrity and atomic transactions; server authority; authorization/RLS/Realtime; room/invitation threat model; disconnect/reconnect policy at phase gates; leaderboard precision/aggregation; auth lifecycle/account linking; public sharing privacy allowlist; deployment/operations/backup/monitoring/rollback; traceable tests.

PD-03, PD-04, PD-12 and PD-14 remain open at their respective gates.

Until P2 architecture baseline is explicitly approved, do not implement Online features or configure external services based only on preliminary architecture documents.
