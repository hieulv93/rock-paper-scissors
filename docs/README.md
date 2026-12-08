# RPS ARENA Documentation Index

This is the active, curated project context for contributors and AI coding agents.

## Read first
1. [Project Overview](PROJECT_OVERVIEW.md)
2. [Product Decision Register](PRODUCT_DECISION_REGISTER.md)
3. [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md)
4. [P2 POC Review & Approval](P2_POC_REVIEW_APPROVAL.md)
5. [Architecture and Delivery Status](ARCHITECTURE_STATUS.md)
6. [Codebase Guide](CODEBASE_GUIDE.md)
7. [AI Working Rules](AI_WORKING_RULES.md)
8. [Frozen Computer Domain Specification](specifications/S1.1-Game-Domain-Specification-V1.0.1.md)

## Authority hierarchy
- Product Scope Revision v1.3 is the PO-approved product baseline; PD-11 and PD-12 are approved.
- S1.1 Game Domain Specification v1.0.1 is FROZEN and authoritative for existing Computer gameplay.
- Hybrid Architecture Proposal v1.6 is the current architecture review candidate, not an approved P2 Architecture Baseline.
- Revised Online Domain v0.3.1 and API/State Contract v1.2 are controlled P2 review candidates.
- Technology Decision Matrix v0.3.4 is preliminary; no production technology is selected.
- POC Plan v1.0.5 defines the bounded validation scope. The POC review approval is limited to non-production technical validation and does not authorize production deployment or implementation rollout.
- Current source code and current test execution are the evidence of implementation. A proposal or plan is not proof that a feature is implemented.

## Current controlled document set
See [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md) for canonical versions, superseded references, and open decisions.

## Change control
Changes to approved product decisions, frozen Computer domain rules, architecture choices, dependencies or external services require explicit authorization and applicable review.

## RPS-010 / RPS-011 document index

Folder conventions: `implementation/active/` current implementation specifications; `implementation/archive/` historical or superseded specifications; `implementation/drafts/` draft specifications pending PO approval; `decisions/active/` current decision records; `decisions/archive/` historical decision records; `design/approved/` approved artwork; `design/drafts/` draft artwork and revision notes. Consult this index before selecting project documents.

### Current Authoritative Documents
| Document | Purpose | Status | Path |
|---|---|---|---|
| RPS-010-SPEC V1.0 | Landing Screen V3 implementation specification | PO APPROVED; G-4 granted; **implemented and committed** (`9ee8ab8`, branch `feat/rps-010-landing-v3`); PO visual acceptance given | [implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md](implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md) |
| RPS-010-DR-01 V1.1 | RPS-010 asset revision decisions, approved artwork hashes, gate status | PO APPROVED; G-2 Met; G-4 granted; RPS-010 implementation complete (`9ee8ab8`). The record's own G-4 entries predate the grant and were not edited. | [decisions/active/RPS-010-Asset-Revision-Decision-Record-V1.1.md](decisions/active/RPS-010-Asset-Revision-Decision-Record-V1.1.md) |
| RPS-011-DR-01 V1.0 | RPS-011 gesture artwork approval, D-8, D-9, artwork hashes | PO APPROVED; G-4 granted; implementation completed; PO accepted | [decisions/active/RPS-011-Gesture-Artwork-Decision-Record-V1.0.md](decisions/active/RPS-011-Gesture-Artwork-Decision-Record-V1.0.md) |
| RPS-011-SPEC V1.0 | Gameplay Animation implementation specification (PO approval record §18) | APPROVED – Implementation Baseline; G-1 Met; G-4 granted; implementation completed; PO accepted | [implementation/active/RPS-011-Gameplay-Animation-Implementation-Specification-V1.0.md](implementation/active/RPS-011-Gameplay-Animation-Implementation-Specification-V1.0.md) |
| RPS-012-STATUS V1.0 | Computer Mode Integration & QA implementation status: D-01/D-02 responsive fixes, D-03 non-decreasing clock, AC-12-01 to AC-12-12 evidence | Implementation accepted by PO; commit pending; AC-12-10 NOT VERIFIED | [implementation/active/RPS-012-Computer-Mode-Integration-Implementation-Status-V1.0.md](implementation/active/RPS-012-Computer-Mode-Integration-Implementation-Status-V1.0.md) |

Approved artwork is in `design/approved/`. Artwork revision notes are in `design/drafts/A-02-to-A-05-revision/README.md` and `design/drafts/RPS-011-gestures/README.md`.

### Draft Documents
| Document | Status | Path |
|---|---|---|
| — | No draft specifications at present. (RPS-011 V1.0 moved to Current Authoritative Documents on PO approval, 2026-12-08.) | — |

### Archived Documents
| Document | Replaced by | Path |
|---|---|---|
| RPS-010-SPEC V0.1, V0.2, V0.3 DRAFT, V0.4 DRAFT, V0.5 DRAFT | RPS-010-SPEC V1.0 (sequence V0.1 → V0.2 → V0.3 DRAFT → V0.4 DRAFT → V0.5 DRAFT → V1.0, per V1.0 §18) | [implementation/archive/RPS-010/](implementation/archive/RPS-010/) |
| RPS-010-DR-01 V1.0 | RPS-010-DR-01 V1.1 | [decisions/archive/RPS-010/](decisions/archive/RPS-010/) |

Historical review of V0.2: [reviews/RPS-010-V0.2-Independent-Verification-Report.md](reviews/RPS-010-V0.2-Independent-Verification-Report.md).

### Usage Rules
- Use only documents listed under Current Authoritative Documents as current references.
- Archived documents are retained for historical traceability and must not be used as current implementation instructions.
- Draft documents are for review only and are not implementation authorization.
- PO approval of a specification or artwork does NOT automatically grant G-4 implementation authorization.
- Implementation authorization must be confirmed separately.
- Git commit authorization (for example C4, C5) is separate from G-4 and does not authorize source integration.
