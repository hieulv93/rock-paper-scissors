# RPS ARENA — AI Working Rules

## Before working
1. Read `AGENTS.md` and `docs/README.md`.
2. Read Project Overview, Product Decision Register and Architecture Status.
3. Read the frozen S1.1 Game Domain Specification before changing Engine behavior.
4. Inspect actual source/tests before proposing or editing.
5. Before using Next.js APIs, read the installed guides under `node_modules/next/dist/docs/` and follow generated Next.js agent instructions.
6. Select specifications, decision records and artwork through the index and folder conventions in `docs/README.md`. Do not use archived documents as current implementation instructions.

## Evidence discipline
- Label facts as implemented, product-approved, architecture-proposed, open or not found.
- Source code and current test execution prove implementation; a plan does not.
- Never claim a test/build passed unless run in the current worktree; report exact command/results.
- Cite file paths/symbols. Report document conflicts instead of silently reconciling.
- Historical test counts are not current verification.

## Protect Computer experience
- Preserve frozen S1.1 domain rules and current Computer behavior.
- Do not change scoring, lifecycle, AI or replay as collateral work.
- Engine remains independent of React, UI, browser storage, APIs, Supabase and network.
- AI selects a Computer move; Engine resolves result, score and match state.
- Any domain change requires a separately revised and approved specification.

## Hybrid boundaries
- Product baseline is in `docs/PROJECT_OVERVIEW.md` and `docs/PRODUCT_DECISION_REGISTER.md`.
- Product approval is not architecture approval or implementation authorization.
- Hybrid Architecture Proposal v1.3 and P2-D01 v0.2 are not approved implementation baselines.
- Do not implement Online auth, rooms, APIs, DB schema, RLS, Realtime, leaderboard or Facebook sharing until architecture baseline and task are explicitly approved.
- Online MVP scope, timeouts and room lifecycle follow PO-ON-01 to PO-ON-28 in the Product Decision Register; later entries supersede the marked parts of earlier ones. The match clock, the Private Room lifecycle and Quick Match are implemented, merged and deployed to Production; the invitation link is not implemented. Deployed does not mean tested on Production: check `docs/TEST_RECORD.md`. These decisions do not authorize further changes.
- Do not guess PD-12, PD-14, the invitation token design (AD-16–18) or the open design questions in Architecture Status.
- Supabase is in use. Local, Preview and Production share one project, so Online tests and SQL act on Production data. Do not run SQL without explicit authorization.

## Change control
- Do only the requested task; do not refactor unrelated modules.
- Do not add/remove/upgrade dependencies without explicit approval.
- Do not change configuration, deployment, database, OAuth, secrets or environment variables without explicit authorization.
- Do not commit, push, create branches/PRs or deploy unless explicitly authorized.
- G-4 implementation authorization is separate from specification or artwork approval and from Git commit authorization; none implies the others.
- For non-trivial changes, state intended files and impact first.
- After changes, report files, rationale, tests, results and limitations.

## Security
- Never print/commit/expose values from `.env*`, credentials, tokens, API keys, database URLs or private user data. Redact values.
- Service-role credentials and privileged backend secrets remain server-side.
- Never expose Facebook IDs/tokens as public gamer IDs.
- Never expose hidden moves, private room state/codes or non-public player data through URLs, logs or Open Graph.

## Tests and communication
Run relevant tests and broader regression tests where practical. Report skipped/blocked tests. Never weaken/delete tests merely to pass. If a requirement conflicts with an approved decision or depends on an open decision, stop and ask one focused question.
