# RPS ARENA — POC Execution Authorization Checklist

**Document ID:** RPS-POC-AUTH-001  
**Version:** 1.0  
**Date:** 2026-12-07  
**Status:** PREPARATION PARTIALLY COMPLETE — NOT AUTHORIZED  
**Related plan:** [POC Execution Plan v1.0](P2_POC_EXECUTION_PLAN.md)  
**Approved scope:** [POC Scope & Acceptance Plan v1.0.5](P2_POC_SCOPE_ACCEPTANCE_PLAN.md)  
**Review disposition:** [P2-B POC Review & Approval](P2_POC_REVIEW_APPROVAL.md)  
**Current main baseline:** `9dc8fcea4d0fbd099b149cc00ecfb0270f341e8e`

---

## 1. Purpose and authorization rule

This checklist records whether the prerequisites for a bounded non-production POC are complete. It is not a substitute for the P2-B technical review and does not grant execution authority by itself.

**Current decision: NOT AUTHORIZED.** The technical reviewer approved proceeding to a bounded POC with conditions, but the designated organizational Technical Authority has not yet been identified in the available project record and has not provided explicit execution authorization.

Until every mandatory item in Sections 2–5 is complete and the Technical Authority records an explicit AUTHORIZED decision:
- Do not create or configure a Supabase/provider project.
- Do not create/configure Facebook or Google OAuth applications or callback URLs.
- Do not create databases, tables, buckets, policies or realtime channels.
- Do not install provider SDKs or add provider dependencies.
- Do not create paid resources or incur provider charges.
- Do not execute POC tests against external provider services.
- Documentation-only planning and local inspection of the existing codebase may continue.

## 2. Authorization and ownership

| ID | Prerequisite | Current status | Record / required action |
|---|---|---|---|
| AUTH-01 | Named organizational Technical Authority | **PENDING** | Name and role must be recorded; no authorized person is identified in the current project baseline. |
| AUTH-02 | Explicit Technical Authority execution approval | **PENDING** | Written approval/date and approved scope required after all prerequisites are ready. |
| AUTH-03 | Named POC Owner | **PENDING** | Identify accountable person for execution, test coordination, evidence and stop decisions. |
| AUTH-04 | Engineering/implementation owner | **PENDING** | Identify person responsible for implementation and safe handling of credentials/configuration. |
| AUTH-05 | Evidence owner | **PENDING** | Identify person responsible for evidence register, sanitization and retention. |

## 3. Candidate and environment

| ID | Prerequisite | Current status | Record / required action |
|---|---|---|---|
| ENV-01 | Initial candidate | **PROPOSED** | Supabase Option A is the first candidate under P2-B review; it is not selected as production technology. |
| ENV-02 | Fallback candidate | **RECORDED** | Option C: Better Auth + managed PostgreSQL + Ably. Option B: Firebase only as a focused comparator if evidence justifies it. |
| ENV-03 | Isolated non-production project/environment | **PENDING** | Must be explicitly selected and verified as non-production before setup. |
| ENV-04 | Provider region | **PENDING** | Select and record region after environment/provider review. |
| ENV-05 | Environment ownership/access list | **PENDING** | Record owner, authorized operators and least-privilege access. |
| ENV-06 | Production separation | **REQUIRED CONTROL** | No production credentials, data, users or production resources may be used. Verify separation before testing. |

## 4. Identity, OAuth and test data

| ID | Prerequisite | Current status | Record / required action |
|---|---|---|---|
| ID-01 | Synthetic-only test data | **APPROVED CONTROL / NOT CREATED** | Use synthetic users and game data only; create no test accounts until authorization. |
| ID-02 | Facebook OAuth app ownership | **PENDING** | Identify approved app owner and confirm permission to configure a non-production test app. |
| ID-03 | Google OAuth app ownership | **PENDING** | Identify approved app owner and confirm permission to configure a non-production test app. |
| ID-04 | Callback/redirect URL list | **PENDING** | Derive from the approved non-production environment and obtain owner approval before configuration. |
| ID-05 | PD-12 explicit-only account linking | **MANDATORY TEST** | Prove no automatic same-email linking/merge; explicit linking only; collision rejection; safe unlink. |
| ID-06 | Test identity matrix | **PENDING** | Define synthetic Facebook user, Google user, same-email identities, collision case, third user and unauthenticated actor without using real personal accounts unless explicitly approved for controlled provider testing. |

## 5. Secrets, cost, cleanup and evidence controls

| ID | Prerequisite | Current status | Record / required action |
|---|---|---|---|
| CTRL-01 | Secret storage method | **CONTROL RECORDED** | Secrets must be held only in provider secret manager or protected environment settings; never commit to Git or include in evidence. |
| CTRL-02 | Secret access owner and rotation/revocation process | **PENDING** | Name authorized custodians and define revoke/rotate steps before credentials are created. |
| CTRL-03 | Spend cap or free-tier guardrails | **PENDING — BLOCKING** | Record explicit cap or approved free-tier-only limits, alerts and stop rule. No paid resources before approval. |
| CTRL-04 | Resource inventory | **PENDING** | Create before provisioning; include owner, region, service, purpose, plan/tier and teardown action. |
| CTRL-05 | Teardown owner and steps | **PLAN DEFINED / OWNER PENDING** | Disable OAuth test integrations, revoke test credentials, remove/disable non-production resources and verify no unintended paid resource remains. Assign owner. |
| CTRL-06 | Evidence storage location | **PENDING** | Select access-controlled location; store sanitized evidence only. |
| CTRL-07 | Evidence retention/access | **PENDING** | Define retention period and authorized reviewers; exclude secrets and personal data. |
| CTRL-08 | Execution window | **PENDING** | Agree date/time window and responsible participants. |
| CTRL-09 | Stop/escalation contacts | **PENDING** | Record POC Owner and Technical Authority contact/escalation route. |

## 6. Test readiness

| ID | Prerequisite | Current status | Record / required action |
|---|---|---|---|
| TEST-01 | POC Execution Plan v1.0 | **DOCUMENTED** | WP-0 to WP-7 and 30 test cases are defined in the linked plan. |
| TEST-02 | CG-01 through CG-06 | **DOCUMENTED** | All six hard gates remain mandatory; no gate has been executed or passed. |
| TEST-03 | Computer Mode baseline test run | **PENDING** | Capture existing test results/commit before Online code changes. |
| TEST-04 | Test actors and synthetic data plan | **PARTIALLY DOCUMENTED** | Test categories defined; exact synthetic identities and account ownership remain pending. |
| TEST-05 | Evidence register | **TEMPLATE DEFINED** | Use test execution record in POC Execution Plan Appendix A; assign evidence owner and location. |
| TEST-06 | Stop conditions | **DOCUMENTED** | Follow Section 10 of POC Execution Plan; immediately stop on secret exposure, cross-user access, hidden-move leak, identity violation, duplicate resolution, uncontrolled spend or production-data exposure. |

## 7. POC scope confirmation

The following scope is already established by the approved POC documents and must not be expanded without change control:

- Two independent authenticated human test users.
- Facebook and Google Online identity providers, subject to CG-01 proof of PD-12.
- Private Room with exactly two authenticated participants.
- Membership-only protected reads and mutations.
- Ready and Online Best of 3.
- Hidden first move and immutable one-per-participant submission.
- Trusted server authority and one canonical round/match resolution.
- Canonical WIN or DRAW and participant-keyed score.
- Private realtime and persisted-state recovery.
- Mutual-consent rematch as a new match.
- CG-01 through CG-06 and Computer Mode regression.

Deferred: monetization, ads, purchases/subscriptions, virtual currency, production cost optimization, paid-tier selection, numeric production performance thresholds, Global Leaderboard UI/scaling, Facebook Sharing, public profiles/OG, Quick Match, tournaments, chat/social graph, spectators and production deployment.

## 8. Completion rule and authorization record

### Readiness status

- [x] P2-B technical review disposition recorded as APPROVED WITH CONDITIONS.
- [x] POC Scope & Acceptance Plan v1.0.5 available in Git.
- [x] POC Execution Plan v1.0 available in Git.
- [x] Supabase-first candidate sequence and fallback options documented.
- [x] CG-01–CG-06, Computer regression and evidence requirements documented.
- [ ] Technical Authority named.
- [ ] POC Owner, Engineering Owner and Evidence Owner named.
- [ ] Non-production environment and region selected and verified.
- [ ] Facebook/Google OAuth app ownership and callback URLs approved.
- [ ] Synthetic test identities and test matrix finalized.
- [ ] Secret custody/revocation process assigned.
- [ ] Spend cap or free-tier-only guardrails, alerts and stop rule approved.
- [ ] Resource inventory and teardown owner finalized.
- [ ] Evidence location, access and retention finalized.
- [ ] Computer Mode baseline test captured.
- [ ] Execution window and escalation contacts recorded.
- [ ] Technical Authority explicit execution authorization received.

### Final decision

**Current status: NOT AUTHORIZED — DO NOT START EXTERNAL SETUP OR POC EXECUTION.**

This status changes to AUTHORIZED only when every blocking prerequisite above is completed and the Technical Authority explicitly signs the authorization below.

| Authorization field | Record |
|---|---|
| Technical Authority name / role | PENDING |
| POC Owner | PENDING |
| Approved candidate | Supabase Option A proposed; final authorization pending |
| Non-production environment / region | PENDING |
| Spend cap or free-tier guardrails | PENDING |
| Approved execution scope | Bounded non-production POC per POC Scope v1.0.5 and Execution Plan v1.0 |
| Authorization decision | NOT AUTHORIZED |
| Technical Authority approval / date | PENDING |
| Conditions / limitations | PENDING |

**Important:** Completion of this checklist authorizes only the bounded POC when explicitly approved. It does not approve P2 Architecture Baseline, production technology selection, Online implementation rollout or production release.
