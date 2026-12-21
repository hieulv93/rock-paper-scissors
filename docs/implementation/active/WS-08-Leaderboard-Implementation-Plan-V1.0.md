# WS-08 – Leaderboard
## Implementation Plan V1.0

**Workstream:** WS-08 – Leaderboard  
**Document type:** Implementation Plan  
**Version:** 1.0  
**Status:** PO APPROVED — WP-00 Authorized Only  
**Date:** 2026-12-14  
**Technical baseline:** [WS-08 Leaderboard Technical Design V1.0](WS-08-Leaderboard-Technical-Design-V1.0.md)  
**Technical baseline status:** PO APPROVED — official baseline, commit `1a5f4b6fcc66725875785e87c57b8c864401fb8d` on `docs/ws-08-leaderboard-technical-design`

---

## 1. Purpose and Authority

This plan breaks WS-08 implementation into independently reviewable work packages and explicit authorization gates.

The approved Technical Design V1.0 is the sole source of truth for product rules, ranking, eligibility, RPC security, and avatar access. This plan does not amend that design.

**Ranking baseline clarification:** The repository's approved Technical Design V1.0, Sections 3, 6.1, 6.2, 6.3, 6.4 and 17, specifies **Wins DESC → Draws DESC → Losses ASC**. Win Rate is display-only and is not a ranking or tie-breaking criterion. A qualified player with 10 or more eligible matches consisting entirely of Draws is ranked; Win Rate displays as `—`. Any review note quoting Win Rate as the primary ranking key does not match the approved repository baseline and must not be used to change implementation behavior. If the PO intends to replace the approved ranking rule, that requires a separately versioned Technical Design revision and explicit approval before implementation.

PO approval of this plan authorizes only the work package explicitly listed in Section 8. It does not authorize source implementation, migration creation, database execution, Storage policy changes, merge, or deployment.

## 2. Scope

Implement the all-time Online Leaderboard for authenticated Online players, including:
- Server-side aggregation and competition ranking.
- Qualification after at least 10 eligible completed Online matches. *Amended 2026-12-21 (F-01):* only completed Quick Matches are eligible; Private Room and Direct Challenge never count (Technical Design V1.0, Amendment 2026-12-21).
- Personal statistics and personal rank independent of the selected page.
- Pagination (25 default, 50 maximum).
- Display Name and current avatar presentation.
- Safe RPC/API output and authenticated access.
- A Lobby entry point to `/online/leaderboard`.
- Local application-level regression and separately authorized remote SQL verification.

Computer Mode remains independent of authentication, network services, and Supabase.

## 3. Work Packages

### WP-00 — Repository and Implementation Readiness Inspection

**Purpose:** Establish the exact implementation base and identify conflicts before any code work.

**Allowed activities (read-only):**
- Inspect current repository branches, HEADs, working-tree/commit evidence available from the repository, and relevant WS-03/WS-07A/WS-08 files.
- Inspect current Lobby files and determine whether WS-07A.3 is committed, merged, or remains uncommitted/local-only.
- Identify the exact commit that contains the intended WS-07A.3 baseline. Do not assume unmerged work exists on `main`.
- Inspect WS-07A.1 and WS-07A.2 migration files and report whether their application to the remote Supabase project is evidenced by repository records. Do not infer remote application from migration-file presence.
- Inspect the schema, identity mapping, profile fields (`display_name`, `avatar_path`), avatar ownership/state model, Storage bucket/policies, and existing API/UI conventions.
- Confirm whether the planned Lobby entry point can be added without conflicting with uncommitted or unmerged WS-07A.3 work.
- Identify exact files likely to be changed by each later WP, implementation dependencies, and risks.
- Report whether the repository state matches the approved Technical Design.

**Deliverables:** A factual readiness report with inspected refs/commits, relevant files, confirmed facts, unknowns, blockers, recommended implementation base, and proposed file-level change list.

**Restrictions:** No file edits, generated files, migration creation/editing, SQL execution, Supabase calls that mutate state, dependency changes, commits, pushes, merges, or deployments. Do not run tests/build as part of this inspection unless separately requested.

### WP-01 — Shared Authenticated Current-Avatar Read Prerequisite

**Purpose:** Provide one reusable capability for WS-08 and WS-07A.4.

**Scope:**
- Inspect and preserve the WS-07A.2 avatar ownership/state model.
- Permit authenticated, validly mapped Online users to read another player's current avatar only.
- Deny retired, deleted, pending, abandoned, and non-current avatar objects.
- Preserve owner-only upload, replacement, and deletion restrictions.
- Coordinate with WS-07A.4 to avoid duplicate policy/helper work.

**Deliverables:** Implementation proposal, migration/policy diff, and verification cases.

**Gate A applies:** No migration file may be created or edited, and no Storage policy/helper may be changed, until the PO explicitly authorizes the exact WP-01 changes after reviewing the proposed diff. Do not edit the existing WS-07A.2 migration; use a forward-only migration if approved.

### WP-02 — Leaderboard Aggregation RPC

**Purpose:** Implement `public.rps_get_online_leaderboard` according to Technical Design V1.0.

**Scope:**
- Aggregate only completed eligible matches with exactly two distinct RPS participants and valid `winner_seat`.
- Derive W/D/L from participant seat and match winner seat.
- Count completed forfeits and legacy Match Draws correctly.
- Exclude ready, in-progress, malformed, and incomplete matches.
- Apply the 10-eligible-match threshold; rank qualified all-Draw players.
- Apply Wins DESC → Draws DESC → Losses ASC and PostgreSQL competition ranking.
- Calculate Win Rate for display only; Draws are excluded from its denominator; use null/— when undefined.
- Return the authenticated caller's personal statistics/rank independently of the requested page.
- Enforce authenticated-only execution, derive identity from the verified session, fail closed for missing identity mapping, and return no internal IDs or pagination key.

**Deliverables:**
1. A new forward-only migration file defining the RPC and required grants.
2. A matching `supabase/tests/ws08_verification.sql` verification script, prepared but **not executed**.
3. Mocked TypeScript tests for the application-side RPC contract/handling where appropriate.
4. A concise implementation note describing SQL behavior and the verification cases.

**Database test limitation:** The repository has no local PostgreSQL/Supabase runtime. Do not claim that mocked tests prove SQL aggregation, ranking, grants, RLS, or Storage behavior. Those require Gate B remote verification.

**Gate A applies:** No migration file creation/editing until the PO explicitly authorizes the exact WP-02 migration after reviewing its proposed contents. Preparing a verification script is also subject to the WP authorization; it must not be run.

### WP-03 — Avatar URL Enrichment

**Purpose:** Add server-side batch signing for opaque current avatar object names.

**Scope:**
- Use the request-scoped Supabase client and authenticated session.
- Batch-sign with `createSignedUrls`, TTL 900 seconds.
- Never use a service-role key or make the bucket public.
- Return signed URLs without internal user identifiers.
- If cross-player signing is denied under the current owner-only policy, return null/default avatar gracefully.

**Dependency:** WP-02 RPC response contract. WP-03 may be implemented before WP-01 is live by using the existing permission-denied/null fallback. Once WP-01 is approved, implemented, and verified, current avatars should work without redesigning the enrichment flow.

**No migration or Storage policy changes are included in WP-03.**

### WP-04 — API and Service Integration

**Scope:**
- Integrate the RPC and avatar enrichment using existing server/API conventions.
- Default page size 25; maximum 50.
- Invalid page/page-size values return HTTP 400; RPC independently validates bounds.
- Preserve caller-derived personal statistics and off-page rank.
- Normalize expected authorization, RPC, and Storage failures without leaking internals.

**Dependencies:** WP-02 and WP-03.

### WP-05 — Frontend and Navigation

**Route:** `/online/leaderboard`  
**Entry point:** Add a Leaderboard navigation/action from the Online Lobby.

**Scope:**
- Display rank, avatar, display name, Wins, Draws, Losses, eligible matches, and display-only Win Rate.
- Provide distinct personal statistics and personal rank when outside the current page.
- Show the unranked state below 10 eligible matches.
- Show loading, empty, error, pagination, and default-avatar states.
- Keep anonymous users on the sign-in path; backend authorization remains mandatory.
- Match the existing RPS ARENA visual language and responsive conventions.

**Dependency:** WP-04. Before editing Lobby files, WP-00 must identify and settle the WS-07A.3 base/overlap. Do not overwrite or silently absorb uncommitted Lobby work.

### WP-06 — Local Application Tests and Regression

**Scope:**
- Mocked TypeScript tests for request validation, response mapping, authentication/error handling, avatar signing success/failure, and fallback behavior.
- UI tests for ranked/unranked, all-Draw display, personal off-page rank, pagination, loading, empty, and error states where the current test setup supports them.
- Focused Computer Mode regression at the agreed milestone.

**Explicit limitation:** No local database integration test is available in the current repository. The SQL verification script is a prepared artifact only. Do not represent mocked tests as proof of PostgreSQL ranking, eligibility, permissions, grants, RLS, or Storage policies.

### WP-07 — Supabase Verification and Release Readiness

**Purpose:** Execute the prepared SQL verification only after explicit remote authorization.

**Prerequisites:**
- WS-07A.1 migration is confirmed applied to the intended remote project.
- WS-07A.2 migration is confirmed applied to the intended remote project.
- WP-01 shared avatar-read migration is approved, applied, and ready for verification if cross-player avatar display is to be accepted.
- WP-02 migration is reviewed and separately approved for remote execution.
- The target Supabase project/environment and rollback approach are confirmed.

**Verification cases:** Exactly two participants; ready/in-progress exclusion; legacy draws; completed forfeits; W/D/L ranking and tie equality; competition rank gaps; all-Draw qualification; 10-match threshold; pagination; personal off-page rank; authenticated/unauthenticated invocation; grants; safe client-visible output; current-avatar access; denial of retired/deleted/pending/non-current objects; anonymous denial; existing upload/replacement/deletion behavior.

**Gate B:** Remote migration execution, SQL Editor execution, remote SQL verification, and Storage policy changes require explicit authorization specifying the target project and exact operations. A prepared SQL script is not permission to run it.

### WP-08 — Merge and Deployment

Merge, production configuration changes, and Vercel deployment are separate actions. Each requires explicit PO authorization after review of implementation and verification evidence. No work package in this plan grants those permissions.

## 4. Dependency Model

| Work package | Dependency / sequencing |
|---|---|
| WP-00 | Approved plan; read-only inspection |
| WP-01 | Gate A; can proceed in parallel with application work after approval |
| WP-02 | Gate A; approved RPC design and confirmed schema |
| WP-03 | WP-02; can precede WP-01 using null/default-avatar fallback |
| WP-04 | WP-02 and WP-03 |
| WP-05 | WP-04; Lobby base must be resolved by WP-00 |
| WP-06 | Relevant implementation WPs completed |
| WP-07 | WP-01/WP-02 migrations and prerequisites; Gate B |
| WP-08 | Implementation and verification accepted; separate release authorization |

## 5. Recommended Execution Sequence

1. Complete WP-00 read-only inspection and review its report.
2. Resolve the intended WS-07A.3 base and confirm the remote status of WS-07A.1/WS-07A.2.
3. Review proposed WP-01 and WP-02 migration diffs; obtain Gate A before either migration file is created/edited.
4. Implement WP-02; prepare but do not run `ws08_verification.sql`.
5. Implement WP-03 with safe fallback; WP-01 may proceed in parallel once Gate A is granted.
6. Implement WP-04, then WP-05.
7. Run WP-06 local application tests/regression at the feature milestone.
8. Review exact SQL/migration scripts and prerequisites; obtain Gate B before any remote operation.
9. Review release evidence and obtain separate Gate C before merge/deployment.

## 6. Execution Rules for Claude Code

1. Read `AGENTS.md`, `AI_WORKING_RULES.md`, this plan, and the approved Technical Design V1.0 before acting.
2. The approved Technical Design V1.0 is authoritative. Do not change ranking, qualification, eligibility, output privacy, avatar security, or other product/technical rules.
3. Do not assume unmerged or uncommitted work exists on `main`; identify and report the exact base commit.
4. Execute only the work package explicitly authorized by the PO.
5. Do not create/edit migration files without explicit Gate A authorization naming the migration/work package.
6. Do not run `supabase db push`, remote SQL, SQL Editor scripts, or migrations without explicit Gate B authorization.
7. Do not modify remote Supabase configuration, grants, RLS, or Storage policies without explicit authorization.
8. Never introduce or expose a service-role key for this feature.
9. Do not weaken WS-07A.2 avatar ownership, upload, replacement, or deletion protections.
10. Do not duplicate the shared avatar-read capability; coordinate with WS-07A.4.
11. Keep Computer Mode independent; do not refactor or couple its engine to Online.
12. Do not merge, push unrelated changes, or deploy without separate explicit authorization.
13. If repository evidence conflicts with the approved Technical Design or the chosen base is ambiguous, stop and report; do not silently reconcile by changing code or documents.
14. For each authorized implementation WP, report changed files, behavior, tests actually run, security implications, unresolved issues, and deviations. Do not claim unrun tests or remote checks passed.

## 7. Required WP-00 Report Format

WP-00 must report:
- Inspected branch/ref and commit SHA for each relevant finding.
- WS-07A.3 status: committed, merged, or local/uncommitted (only where evidence is available); exact safe base recommendation.
- WS-07A.1 and WS-07A.2 migration file names and any reliable evidence of remote application; explicitly mark unknown where not verifiable.
- Current schema/profile/avatar/Storage policy facts relevant to WS-08.
- Lobby file overlap and recommended safe integration point for `/online/leaderboard`.
- File-level change map for WP-01 through WP-06.
- Conflicts with Technical Design V1.0, blockers, and decisions needed.
- A clear statement that no files, database objects, policies, or remote settings were changed.

## 8. Approval and Authorization Record

**Implementation Plan:** PO APPROVED — 2026-12-14. Version 1.0 is the approved implementation plan, subject to its explicit work-package gates.

**Authorized now:**
- **WP-00 — Repository and Implementation Readiness Inspection only.**
- Read-only inspection and reporting as defined in Section 3.
- No code, document, migration, database, Storage, configuration, Git write, merge, or deployment operation is authorized by WP-00.

**Not authorized yet:**
- WP-01 shared avatar-read implementation or migration creation.
- WP-02 RPC implementation or migration creation.
- WP-03 through WP-08 implementation/release activities.
- Any remote Supabase operation, SQL execution, migration application, Storage policy change, merge, or deployment.

**Gate A:** Separate explicit approval required before creating/editing WP-01 or WP-02 migration files and before changing Storage policy/helper definitions.

**Gate B:** Separate explicit approval required before applying migrations or running remote SQL/verification or changing remote Storage policies.

**Gate C:** Separate explicit approval required for merge and deployment.

---

**End of WS-08 Leaderboard Implementation Plan V1.0**
