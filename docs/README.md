# RPS ARENA Documentation Index

This is the active, curated project context for contributors and AI coding agents.

## Current project status

Start with [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md) for the latest implementation status, merged milestone, deferred features and next actions. Test results and open tests are in the [Test Record](TEST_RECORD.md).

## Read first

1. [Project Status & Product Roadmap](PROJECT_STATUS_AND_ROADMAP.md)
2. [Project Overview](PROJECT_OVERVIEW.md)
3. [Product Decision Register](PRODUCT_DECISION_REGISTER.md)
4. [Architecture and Delivery Status](ARCHITECTURE_STATUS.md)
5. [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md)
6. [Codebase Guide](CODEBASE_GUIDE.md)
7. [AI Working Rules](AI_WORKING_RULES.md)
8. [Frozen Computer Domain Specification](specifications/S1.1-Game-Domain-Specification-V1.0.1.md)

## Authority hierarchy

- Project Status & Product Roadmap is the concise snapshot of current delivery status and future sequencing. It does not override approved product decisions or active implementation contracts.
- Project Overview describes the current product scope.
- Product Decision Register records approved and open product decisions.
- S1.1 Game Domain Specification v1.0.1 remains FROZEN and authoritative for existing Computer gameplay.
- Active implementation specifications under `implementation/active/` define their respective work-package contracts.
- Historical P2 review documents record the earlier decision process; their pre-implementation status must not be mistaken for current implementation evidence.
- Current source code and actual test/deployment results are the evidence of implementation and release status.

## Current authoritative implementation documents

| Document | Purpose | Status | Path |
|---|---|---|---|
| RPS-010-SPEC V1.0 | Landing Screen V3 implementation specification | PO APPROVED; implemented; visual acceptance recorded | [RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md](implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md) |
| WS-03 Technical Specification V1.0 | Online Private Room match implementation contract | Implementation slices WS-03A–WS-03D completed and merged. Covers the first, Single Round version; Best of 3 and 5 and rematch came later | [WS-03-Technical-Specification-V1.0.md](implementation/active/WS-03-Technical-Specification-V1.0.md) |
| WS-07A Player Profile Technical Design | Online Player Profile technical design | Design reference; implementation status tracked separately | [WS-07A-Player-Profile-Technical-Design.md](implementation/active/WS-07A-Player-Profile-Technical-Design.md) |
| WS-08 Leaderboard Technical Design V1.0 | Online Leaderboard ranking, aggregation, API, avatar access, and verification contract | PO APPROVED 2026-12-14; official V1.0 design baseline; implemented, merged and deployed to Production; ranking after a real Production match not tested | [WS-08-Leaderboard-Technical-Design-V1.0.md](implementation/active/WS-08-Leaderboard-Technical-Design-V1.0.md) |
| WS-08 Leaderboard Implementation Plan V1.0 | Work-package sequence, dependencies, approval gates, and execution rules | PO APPROVED 2026-12-14; historical plan, the leaderboard is implemented and deployed | [WS-08-Leaderboard-Implementation-Plan-V1.0.md](implementation/active/WS-08-Leaderboard-Implementation-Plan-V1.0.md) |
| Online MVP Technical Design V1.0 | Private Room and Quick Match design, in phases | PO APPROVED design baseline; Phase 1 IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS), see the [Runbook](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md); Phase 2 (Private Room lifecycle) and Phase 3 (Quick Match) IMPLEMENTED – MERGED – DEPLOYED TO PRODUCTION; on Production only their rate limits are tested. Phase 4 (invitation link) not implemented | [ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md](implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md) |
| Phase 2 Private Room Lifecycle | Rules, components, old records, tests and activation order | IMPLEMENTED – DEPLOYED TO PRODUCTION – SWITCHED ON; merge commit `7feae06`; two-player test on Production not recorded yet | [PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md](implementation/active/PHASE-2-PRIVATE-ROOM-LIFECYCLE-IMPLEMENTATION.md) |
| Phase 1 Match Clock Runbook | Manual migration, activation and background sweep steps; verification record | IMPLEMENTED – DEPLOYED TO PRODUCTION – PRODUCTION VERIFIED (PASS); merge commit `04ca9ba` | [PHASE-1-MATCH-CLOCK-RUNBOOK.md](implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md) |
| Admin Dashboard Phase 1 | Admin role, dashboard KPIs and definitions, security design, rollout steps | IN PRODUCTION (PO-AD-01 to PO-AD-09): Phase 1 merged in PR #27 (`15ca64c`), F-02 (Admin email) and F-03 (read-only user directory `/admin/users`) merged in PR #28 (`b3a934f`, the Production baseline); both migrations applied on Hosted by the PO, user directory verification UD-1 to UD-11 PASS (PO report). The Overall / Web / Android view (section 7) is not committed or deployed | [ADMIN-DASHBOARD-PHASE-1.md](implementation/active/ADMIN-DASHBOARD-PHASE-1.md) |

Approved artwork is in `design/approved/`.

## Folder conventions

- `implementation/active/`: current implementation specifications.
- `implementation/archive/`: historical or superseded specifications.
- `decisions/active/`: current decision records.
- `decisions/archive/`: historical decision records.
- `design/approved/`: approved artwork.

## Usage rules

- Use current authoritative documents as current references.
- Archived documents are retained for traceability and must not be used as current implementation instructions.
- A proposal or roadmap item is not proof that a feature is implemented.
- PO approval of a specification does not automatically grant implementation, merge or deployment authorization.
- Migrations, production configuration, merge and deployment remain separate authorization gates.
