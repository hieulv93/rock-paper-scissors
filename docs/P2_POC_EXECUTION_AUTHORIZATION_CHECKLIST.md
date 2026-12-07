# RPS ARENA — POC Execution Authorization Checklist

**Document ID:** RPS-POC-AUTH-001  
**Version:** 1.2  
**Date:** 2026-12-07  
**Status:** OWNER, ENGINEERING OWNER, SUPABASE ACCOUNT AND OAUTH ACCESS CONFIRMED; WP-0 NOT YET AUTHORIZED  
**Related plan:** [POC Execution Plan v1.0](P2_POC_EXECUTION_PLAN.md)  
**Approved scope:** [POC Scope & Acceptance Plan v1.0.5](P2_POC_SCOPE_ACCEPTANCE_PLAN.md)  
**Review disposition:** [P2-B POC Review & Approval](P2_POC_REVIEW_APPROVAL.md)  
**Baseline before this update:** 48b3aa05bbb709a963c28253a08c06b306721d12

---

## 1. Purpose and authorization rule

This checklist records prerequisites for a bounded non-production POC.

On 2026-12-07, the user explicitly confirmed in this conversation:
- Authority to approve the POC: **YES**.
- POC Owner: **SELF**.
- Cost constraint: **FREE TIER ONLY**; no paid resources or charges.

These confirmations are recorded as the user's project authorization declaration. They do not waive remaining environment, identity, security, evidence and readiness prerequisites.

**Current decision: NOT YET AUTHORIZED TO START WP-0.** The Project Owner/Technical Authority and POC Owner are confirmed, and the Free Tier-only constraint is confirmed. A separate final instruction to start WP-0 has not yet been issued after review of the remaining blockers.

Until the remaining blockers are resolved and WP-0 is explicitly authorized:
- Do not create/configure a Supabase/provider project.
- Do not create/configure Facebook or Google OAuth applications or callback URLs.
- Do not create databases, tables, buckets, policies or realtime channels.
- Do not install provider SDKs or add provider dependencies.
- Do not create paid resources, upgrade plans or incur provider charges.
- Do not execute POC tests against external provider services.
- Documentation-only planning and local codebase inspection may continue.

## 2. Authority and ownership

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| AUTH-01 | Project Owner / Technical Authority | **CONFIRMED BY USER** | User explicitly confirmed authority to approve this POC in ChatGPT on 2026-12-07. Formal display name/title may be added for audit purposes. |
| AUTH-02 | Final instruction to start WP-0 | **PENDING** | Separate clear instruction required after reviewing and resolving/accepting remaining blockers. |
| AUTH-03 | POC Owner | **CONFIRMED — SELF** | User confirmed they will act as POC Owner. |
| AUTH-04 | Engineering Owner | **CONFIRMED — SELF** | User explicitly confirmed they will perform engineering/configuration tasks. |
| AUTH-05 | Evidence Owner | **PROPOSED — POC OWNER** | Confirm whether the user will also maintain evidence register and sanitization. |

## 3. Candidate and environment

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| ENV-01 | Initial candidate | **PROPOSED** | Supabase Option A is the first POC candidate, not the production technology selection. |
| ENV-02 | Fallback | **RECORDED** | Option C: Better Auth + managed PostgreSQL + Ably. Option B: Firebase only as a focused comparator if evidence justifies it. Same hard gates and Free Tier-only restriction apply. |
| ENV-03 | Isolated non-production environment | **PENDING — BLOCKING** | User confirms they have their own Supabase account; still confirm organization/account context and dedicated non-production separation before provisioning. |
| ENV-04 | Provider region | **PENDING — BLOCKING** | Select and record region before provisioning. |
| ENV-05 | Environment owner/access list | **PENDING — BLOCKING** | User owns the Supabase account; record organization owner and minimum authorized operators before provisioning. |
| ENV-06 | Production separation | **MANDATORY CONTROL** | No production credentials, data, users or resources. Verify separation before testing. |

## 4. Identity, OAuth and test data

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| ID-01 | Synthetic-only test data | **CONTROL APPROVED / NOT CREATED** | Use synthetic users and game data only. |
| ID-02 | Facebook OAuth app ownership | **PENDING — BLOCKING FOR FACEBOOK AUTH TEST** | User confirms access to Facebook Developer; identify exact app and verify non-production use before configuration. |
| ID-03 | Google OAuth app ownership | **PENDING — BLOCKING FOR GOOGLE AUTH TEST** | User confirms access to Google Cloud Console; identify exact project/OAuth client and verify non-production use before configuration. |
| ID-04 | Callback/redirect URL list | **PENDING** | Derive after environment selection; approve before configuration. |
| ID-05 | PD-12 explicit-only linking | **MANDATORY TEST** | Prove no automatic same-email link/merge, explicit linking only, collision rejection and safe unlink. Supabase behavior is a risk to prove, not assume. |
| ID-06 | Synthetic test identity matrix | **PARTIALLY DOCUMENTED** | Finalize Facebook/Google test identities, same-email case, collision case, third user and unauthenticated actor. |

## 5. Secrets, cost, cleanup and evidence

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| CTRL-01 | Secret storage | **CONTROL RECORDED** | Use provider secret manager/protected environment settings; never commit secrets or include them in evidence. |
| CTRL-02 | Secret custodian and revocation | **PENDING** | Identify custodian and revoke/rotate procedure before credentials are created. |
| CTRL-03 | Cost constraint | **CONFIRMED — FREE TIER ONLY** | No paid plan, add-on, overage or paid resource authorized. If a required feature cannot be tested within free limits, STOP and request a new decision; never upgrade automatically. |
| CTRL-04 | Free-tier quota/billing guardrails | **PENDING — BLOCKING** | Verify current free-tier eligibility/limits, billing settings and paid-overage behavior; define usage stop thresholds. Free Tier is not unlimited and does not by itself guarantee zero incidental charges. |
| CTRL-05 | Resource inventory | **PENDING** | Before provisioning, record owner, region, service, purpose, tier, quota guardrail and teardown action. |
| CTRL-06 | Teardown owner/steps | **PLAN DEFINED / OWNER TO CONFIRM** | Disable OAuth tests, revoke credentials, remove/disable non-production resources and verify no residual paid resource. Confirm responsible person. |
| CTRL-07 | Evidence location | **PENDING** | Select access-controlled location for sanitized evidence. |
| CTRL-08 | Evidence retention/access | **PENDING** | Define retention period and authorized reviewers; exclude secrets and personal data. |
| CTRL-09 | Execution window/escalation | **PENDING** | Agree test window and escalation route. |

## 6. Test readiness

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| TEST-01 | POC Execution Plan v1.0 | **DOCUMENTED** | WP-0 to WP-7 and 30 test cases defined. |
| TEST-02 | CG-01 through CG-06 | **DOCUMENTED** | All six gates mandatory; none has been executed or passed. |
| TEST-03 | Computer Mode baseline | **PENDING — BEFORE ONLINE CODE CHANGES** | Capture current test output and commit identifier before Online source changes. |
| TEST-04 | Synthetic actors/data plan | **PARTIALLY DOCUMENTED** | Finalize exact synthetic identities and ownership. |
| TEST-05 | Evidence register | **TEMPLATE DEFINED / OWNER PENDING** | Use Appendix A of POC Execution Plan; confirm evidence owner and storage. |
| TEST-06 | Stop conditions | **DOCUMENTED** | Stop on secret exposure, cross-user access, hidden-move leak, identity violation, duplicate resolution, free-tier/cost risk or production-data exposure. |

## 7. POC scope confirmation

In scope: two independent authenticated users; Facebook and Google Online identity providers subject to CG-01/PD-12; exactly-two-member Private Room; membership-only access; Ready and Online Best of 3; hidden immutable moves; trusted server resolution; canonical WIN/DRAW and participant-keyed score; private realtime and persisted-state recovery; mutual-consent rematch as a new match; CG-01–CG-06 and Computer Mode regression.

Deferred: monetization, ads, purchases/subscriptions, virtual currency, production cost optimization, paid-tier selection, numeric production performance thresholds, Global Leaderboard UI/scaling, Facebook Sharing, public profiles/OG, Quick Match, tournaments, chat/social graph, spectators and production deployment.

## 8. Remaining blockers before WP-0 authorization

| Priority | Remaining item | Required closure |
|---|---|---|
| P0 | Engineering Owner | **CLOSED** — user confirmed self. |
| P0 | Non-production environment ownership | **PARTIALLY CLOSED** — own Supabase account confirmed; record organization/project context and dedicated non-production separation. |
| P0 | Region | Select region before project creation. |
| P0 | Free-tier billing guardrails | Verify free eligibility/limits, billing state, overage/upgrade behavior and stop thresholds. |
| P0 | OAuth app ownership | **PARTIALLY CLOSED** — access to both consoles confirmed; identify exact apps/projects and verify non-production permissions. |
| P1 | Secret custodian | Confirm credential storage access and revocation owner/process. |
| P1 | Evidence Owner/location/retention | Confirm owner, storage location, access and retention. |
| P1 | Synthetic identity matrix | Finalize test actors and same-email/collision scenarios. |
| P1 | Teardown responsibility | Confirm who removes resources and verifies no residual charges. |
| P1 | Computer Mode baseline | Capture current tests and commit before Online code changes. |
| P1 | Execution window/escalation | Record test window and stop/escalation route. |

**WP-0 boundary:** WP-0 is readiness/control work, not blanket permission for provider provisioning. After WP-0 is separately authorized, it may document and verify the above items. Provider project creation, OAuth setup, database creation, SDK installation and external provider tests remain prohibited until their specific prerequisites are met and the relevant action is explicitly authorized. Paid resources remain prohibited under the Free Tier-only decision.

## 9. Readiness status and authorization record

### Confirmed
- [x] P2-B review disposition APPROVED WITH CONDITIONS.
- [x] POC Scope v1.0.5 and POC Execution Plan v1.0 available in Git.
- [x] User confirmed Project Owner / Technical Authority authority.
- [x] User confirmed POC Owner = self.
- [x] User confirmed Free Tier only; no paid resources/charges.
- [x] Supabase-first candidate and fallback documented.
- [x] CG-01–CG-06, Computer regression and evidence requirements documented.

### Pending
- [x] Engineering Owner = user (self-confirmed).
- [ ] Non-production environment owner and project separation.
- [ ] Region.
- [ ] Free-tier eligibility, billing state, limits and stop guardrails.
- [x] User confirms access to Facebook Developer and Google Cloud Console; exact app/project and non-production configuration remain to verify.
- [ ] Secret custodian/revocation process.
- [ ] Evidence Owner, location, access and retention.
- [ ] Synthetic identity matrix.
- [ ] Teardown responsibility.
- [ ] Computer Mode baseline.
- [ ] Execution window and escalation route.
- [ ] Final explicit instruction to start WP-0 after reviewing remaining blockers.

### Current decision

**NOT YET AUTHORIZED TO START WP-0.**

The user's confirmations establish authority, POC Owner and Engineering Owner responsibility, ownership of a Supabase account, access to Facebook Developer and Google Cloud Console, and the Free Tier-only cost constraint. It does not mean operational prerequisites are complete or automatically start WP-0.

| Authorization field | Record |
|---|---|
| Project Owner / Technical Authority | User-confirmed in ChatGPT on 2026-12-07; formal project display name/title may be added |
| POC Owner | User (self-confirmed) |
| Engineering Owner | User (self-confirmed) |
| Evidence Owner | PENDING — POC Owner proposed; confirmation required |
| Initial evaluation candidate | Supabase Option A proposed; not production-selected |
| Non-production environment / region | PENDING |
| Cost constraint | Free Tier only; no paid resources/charges authorized |
| Approved scope | Bounded non-production POC per POC Scope v1.0.5 and Execution Plan v1.0 |
| WP-0 start decision | NOT YET AUTHORIZED |
| Final authorization date | PENDING |
| Conditions | Close or explicitly resolve remaining blockers in Section 8 |

**Important:** WP-0 authorization does not approve P2 Architecture Baseline, production technology selection, Online implementation rollout or production release.
