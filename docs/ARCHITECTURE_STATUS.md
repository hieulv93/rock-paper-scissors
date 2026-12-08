# RPS ARENA — Architecture and Delivery Status

**Reconciled:** 2026-12-07; implemented-source facts updated 2026-12-08 for RPS-012
**Repository baseline checked:** `feat/rps-010-landing-v3` @ a379d068417722e1088de9c9bd5c2918c98a36a3 plus the uncommitted RPS-012 working tree (2026-12-08). The P2 document baseline below was reconciled against main @ 8890a1a9eace423ee0f2a5619172cf2afe1e619f.
**Documentation update branch:** docs/p2-controlled-baseline-20261207

## Implemented source facts
- Next.js App Router, React and TypeScript.
- Computer Engine: `src/features/game/engine/`. Unchanged by RPS-010, RPS-011 and RPS-012.
- Computer domain types: `src/features/game/types/domain.ts`. Unchanged.
- Computer AI: `src/features/game/ai/`. Unchanged. RPS-012 accepted the Easy/Normal/Hard behaviour as the baseline.
- UI components: `src/features/game/components/`:
  - Landing V3: RPS-010, `9ee8ab8`.
  - Gameplay animation: RPS-011, `a379d06`; presentation hook in `src/features/game/hooks/`.
  - Responsive gameplay and user-facing error copy: RPS-012, uncommitted.
- Controller: `src/features/game/controllers/use-game-controller.ts`. RPS-012 D-03 (PO-authorized) changed only the browser runtime dependencies, which now use the non-decreasing clock in `controllers/monotonic-clock.ts`. The controller contract and Engine timestamp validation are unchanged.
- Unit/component tests and Playwright E2E test files exist (Chromium desktop and mobile projects). See `docs/CODEBASE_GUIDE.md`.
- RPS-012 regression results recorded on 2026-12-08, all in the RPS-012 working tree:
  - ESLint and production build pass;
  - after the final live-region change, 197/197 unit tests and 190/190 Playwright tests pass.
  - See `implementation/active/RPS-012-Computer-Mode-Integration-Implementation-Status-V1.0.md`.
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

## Delivery principle
The immediate objective is a playable, reliable Online 1-vs-1 Private Room game. Monetization, production operating cost optimization, traffic/latency thresholds, leaderboard scale optimization and public sharing polish are deferred. Security, identity integrity, server authority, move privacy and match-result correctness are not deferred.

Computer Mode must remain usable without authentication, network, database or realtime services. Do not modify its frozen rules or lifecycle.
