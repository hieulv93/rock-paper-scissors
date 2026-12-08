<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# RPS ARENA — Repository Instructions

Before every task:
1. Read `docs/README.md` and `docs/AI_WORKING_RULES.md`.
2. Read the relevant approved product/domain documents.
3. Inspect current source and tests; documentation alone does not prove implementation.
4. Select project documents through the index in `docs/README.md`. Current specifications and decision records are in `docs/implementation/active/` and `docs/decisions/active/`; `archive/` folders are historical only. Specification or artwork approval and Git commit authorization do not grant G-4 implementation authorization.

The PO-approved product baseline is summarized in `docs/PROJECT_OVERVIEW.md` and `docs/PRODUCT_DECISION_REGISTER.md`. Current code facts are summarized in `docs/CODEBASE_GUIDE.md`. Architecture gates and interim hosting direction are in `docs/ARCHITECTURE_STATUS.md`.

The frozen Computer Game Domain authority is `docs/specifications/S1.1-Game-Domain-Specification-V1.0.1.md`.

Preserve existing Computer behavior. Do not change domain rules, add dependencies, modify configuration, inspect or print secrets, commit, push or deploy unless the user explicitly authorizes it. Hybrid Architecture Proposal v1.3 and P2-D01 v0.2 are not approved implementation baselines.
