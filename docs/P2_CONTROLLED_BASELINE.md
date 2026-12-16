# RPS ARENA — P2 Controlled Baseline

**Baseline register:** v1.0  
**Reconciled:** 2026-12-07  
**Repository baseline inspected:** main @ 8890a1a9eace423ee0f2a5619172cf2afe1e619f

## Canonical document versions

| Priority | Artifact | Canonical version | Status / authority |
|---|---|---:|---|
| 1 | Product Scope Revision | v1.3 | Product Owner-approved product rules; PD-11/PD-12 approved. |
| 2 | S1.1 Game Domain Specification | v1.0.1 | Frozen authority for Computer Mode. |
| 3 | Hybrid Architecture Proposal | v1.6 | Current architecture review candidate; not P2 baseline approval. |
| 4 | Revised Game Domain Specification | v0.3.1 | Corrected legacy version metadata and closed-decision references; review sign-off pending. |
| 5 | Online API / State Contract | v1.2 | Review candidate; first-submit shared stateVersion response corrected. |
| 6 | Technology Decision Matrix | v0.3.4 | Preliminary evaluation; no provider selected. |
| 7 | POC Scope & Acceptance Plan | v1.0.5 | Bounded validation plan; use for test IDs and evidence. |
| 8 | P2-B Desk Validation Report | v1.1 | Vendor-document desk research; not POC evidence. |
| 9 | POC Execution Readiness Checklist | v1.2 | Readiness checklist; complete execution controls before provider setup. |

## Version synchronization rules
- Architecture references use v1.6, not v1.5.
- Domain uses corrected v0.3.1. Project-level PO-01, DOM-OPEN-02 and DOM-OPEN-03 closures are recorded in Architecture v1.6 §24; do not reopen without a demonstrated technical contradiction.
- API Contract v1.2 supersedes v1.1 because the first-submission response in v1.1 contradicted the rule that a private first submission must not advance shared Match stateVersion.
- Technology Matrix v0.3.4 supersedes v0.3.3 and references POC Plan v1.0.5.
- POC Plan v1.0.5 supersedes v1.0.4 and references Architecture v1.6, Domain v0.3.1, API v1.2 and Matrix v0.3.4.

## Open decisions retained
- PD-03 room expiration/cleanup — closed by PO 2026-12-16; see the [Product Decision Register](PRODUCT_DECISION_REGISTER.md).
- PD-04 disconnect/reconnect/timeout and exceptional match outcome — closed by PO 2026-12-16; see the Product Decision Register.
- PD-14 public share fields/privacy.
- AD-01–04 provider, broker, database, realtime and runtime selection.
- AD-15 technical identity linking design.
- AD-16–18 sharing/OG and invitation-token design.

## Gate separation
The bounded non-production POC has a separate review disposition documented in [P2 POC Review & Approval](P2_POC_REVIEW_APPROVAL.md). POC approval does not approve the P2 Architecture Baseline, production technology, implementation rollout or production deployment.
