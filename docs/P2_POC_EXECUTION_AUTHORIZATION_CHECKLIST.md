# RPS ARENA — POC Execution Authorization Checklist

**Document ID:** RPS-POC-AUTH-001  
**Version:** 1.3  
**Date:** 2026-12-08  
**Status:** CORE OWNERSHIP, NON-PRODUCTION SUPABASE ENVIRONMENT AND FREE-TIER COST CONTROLS CONFIRMED; OPERATIONAL ITEMS PARTLY PENDING; WP-0 NOT YET AUTHORIZED  
**Related plan:** [POC Execution Plan v1.0](P2_POC_EXECUTION_PLAN.md)  
**Approved scope:** [POC Scope & Acceptance Plan v1.0.5](P2_POC_SCOPE_ACCEPTANCE_PLAN.md)  
**Review disposition:** [P2-B POC Review & Approval](P2_POC_REVIEW_APPROVAL.md)

---

## 1. Purpose and authorization rule

This checklist records prerequisites for a bounded non-production POC.

The user has explicitly confirmed:
- Authority to approve the POC: **YES**.
- POC Owner: **SELF**.
- Engineering Owner: **SELF**.
- Supabase account: **OWN ACCOUNT**.
- Access to both Facebook Developer and Google Cloud Console: **CONFIRMED**.
- Cost constraint: **FREE TIER ONLY**; no paid resources, upgrades, overage or charges.

The user has also confirmed that the Supabase project `rps-arena-dev` was just created for RPS ARENA. The supplied Dashboard screenshots show the existing Organization on Free Plan, Spend cap enabled, `rps-arena-dev` in Singapore (`ap-southeast-1`), two active projects and one paused project. No further Supabase environment inspection is required for this checklist update.

**Current decision: NOT YET AUTHORIZED TO START WP-0.** WP-0 requires a separate explicit start instruction. This update does not authorize provider configuration, OAuth, database/schema creation, SDK installation or external POC testing.

Until separately authorized:
- Do not create additional Supabase projects or provider resources.
- Do not configure Facebook or Google OAuth applications or callback URLs.
- Do not create tables, buckets, policies or realtime channels.
- Do not install provider SDKs or add provider dependencies.
- Do not run POC tests against external provider services.
- Do not create paid resources, upgrade plans or incur provider charges.
- Documentation-only planning and local, read-only codebase inspection may continue.

## 2. Authority and ownership

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| AUTH-01 | Project Owner / Technical Authority | **CONFIRMED BY USER** | User explicitly confirmed authority to approve this POC. |
| AUTH-02 | Final instruction to start WP-0 | **PENDING** | Separate clear instruction required. |
| AUTH-03 | POC Owner | **CONFIRMED — USER** | User confirmed self. |
| AUTH-04 | Engineering Owner | **CONFIRMED — USER** | User confirmed self. |
| AUTH-05 | Evidence Owner | **PROPOSED — USER / POC OWNER** | User is proposed to maintain evidence register and sanitization; confirmation still required. |
| AUTH-06 | Operational escalation authority | **DEFINED — PROJECT OWNER** | Stop/escalate to the user as Project Owner / Technical Authority. No external escalation contact has been identified. |

## 3. Supabase candidate and environment

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| ENV-01 | Initial candidate | **RECORDED** | Supabase Option A is the POC candidate, not the production technology selection. |
| ENV-02 | Fallback | **RECORDED** | Option C: Better Auth + managed PostgreSQL + Ably. Option B: Firebase only as a focused comparator if evidence justifies it. Same hard gates and Free Tier-only restriction apply. |
| ENV-03 | Dedicated non-production project | **CONFIRMED BY USER** | `rps-arena-dev` was just created for RPS ARENA POC. Treat it as non-production only. No production users, credentials or data may be used. |
| ENV-04 | Provider region | **CONFIRMED BY DASHBOARD** | Singapore (`ap-southeast-1`). |
| ENV-05 | Organization/project access | **PARTIALLY CONFIRMED** | Existing Organization and user's own Supabase account confirmed. Keep access limited to the user; verify actual role/access list before granting access to anyone else. |
| ENV-06 | Production separation | **CONTROL CONFIRMED; MUST BE PRESERVED** | Dedicated POC project. No production credentials, data, users or resources. Verify secrets and client configuration remain environment-specific before any integration. |

## 4. Identity, OAuth and synthetic test data

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| ID-01 | Synthetic-only test data | **CONTROL APPROVED / NOT CREATED** | Use synthetic users and game data only. |
| ID-02 | Facebook OAuth app access | **ACCESS CONFIRMED; APP IDENTIFICATION PENDING** | User has Facebook Developer access. Record exact non-production Facebook App name/ID and confirm authority to use it before configuration. Never put app secret in Git or evidence. |
| ID-03 | Google OAuth app access | **ACCESS CONFIRMED; PROJECT/CLIENT IDENTIFICATION PENDING** | User has Google Cloud Console access. Record exact non-production Cloud Project and OAuth Client identity before configuration. Never put client secret in Git or evidence. |
| ID-04 | Callback/redirect URL list | **PENDING — AFTER ENVIRONMENT URL IS KNOWN** | Derive from the approved non-production application URL; review before configuration. |
| ID-05 | PD-12 explicit-only linking | **MANDATORY TEST — NOT PASSED** | Prove no automatic same-email link/merge, explicit linking only, collision rejection and safe unlink. Supabase behavior is a risk to prove, not assume. |
| ID-06 | Synthetic identity matrix | **DEFINED; TEST ACCOUNTS NOT CREATED** | Use the matrix below. Create test identities only after relevant authorization. |

### Synthetic identity matrix

| Actor | Provider / identity | Purpose |
|---|---|---|
| U-FB-01 | Facebook test identity A | Primary Facebook sign-in and first room participant |
| U-GG-01 | Google test identity B, independently controlled | Google sign-in and second room participant |
| U-FB-02 | Separate Facebook test identity C | Third-user/non-member access denial |
| U-SAME-EMAIL | Controlled test identities whose provider profiles expose the same verified email | Verify that matching email does not silently link or merge identities |
| U-COLLISION | Test identity mapped to an already-claimed provider subject / controlled collision fixture | Verify collision rejects without reassignment or mutation |
| U-ANON | No authenticated identity | Verify unauthenticated actor cannot access protected room/match data |

Use only provider-supported test identities and synthetic email addresses under the user's control. Do not use unrelated people's accounts or real production users. Record opaque test labels in evidence; do not record passwords, tokens, authorization codes, app secrets or unnecessary personal profile data.

## 5. Secrets, cost, cleanup and evidence

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| CTRL-01 | Secret storage | **CONTROL RECORDED** | Use protected local environment settings or provider secret settings; never commit secrets or include them in evidence. |
| CTRL-02 | Secret custodian and revocation | **PROPOSED — USER / ENGINEERING OWNER** | User is proposed as sole custodian. Before credentials are created, document where secrets are stored, who can access them, and how to revoke/rotate Facebook, Google and Supabase credentials. |
| CTRL-03 | Cost constraint | **CONFIRMED — FREE TIER ONLY** | No paid plan, add-on, overage or paid resource authorized. If a required feature cannot be tested within free limits, STOP and request a new decision; never upgrade automatically. |
| CTRL-04 | Free-tier billing guardrails | **CONFIRMED BY DASHBOARD** | Existing Organization displays Free Plan and Spend cap Enabled. Supplied Projects view shows included-usage meters. Continue monitoring usage; if a required capability exceeds Free limits, stop rather than upgrade. |
| CTRL-05 | Resource inventory | **DEFINED; UPDATE BEFORE EACH AUTHORIZED PROVISIONING ACTION** | Record resource, owner, region, purpose, tier, quota guardrail, secret location reference (never secret value), and teardown action. Current known resource: Supabase project `rps-arena-dev`, Singapore, Free Plan. |
| CTRL-06 | Teardown owner/steps | **PROPOSED — USER / POC OWNER** | User is proposed as teardown owner. Steps: stop test clients; disable OAuth test usage; revoke/rotate test credentials; export only sanitized evidence; remove POC test data/resources when approved; verify no paid resource or residual access remains. Confirm owner before execution. |
| CTRL-07 | Evidence location | **PROPOSED** | Private local project workspace, e.g. `docs/evidence/poc/`; keep raw secrets and personal data out. Do not commit evidence unless sanitized and explicitly intended for repository history. |
| CTRL-08 | Evidence retention/access | **PROPOSED** | Access: user/Project Owner only unless additional reviewers are approved. Proposed retention: 90 days after POC closure, then review/archive/delete. User confirmation required. |
| CTRL-09 | Execution window/escalation | **PARTIALLY DEFINED** | Execution window remains TBD. Stop immediately on any hard-gate failure, secret exposure, unexpected cost/quota risk or production-data exposure; escalate to user as Project Owner / Technical Authority. |

### Free Tier operating stop rules

- Keep Organization plan at Free and Spend cap enabled.
- Do not select Upgrade, paid add-ons, paid compute or any paid resource.
- Review included-usage meters before and after each POC test session.
- Stop the relevant test workload before a quota is exhausted or if the Dashboard indicates a risk of service suspension/read-only behavior.
- Do not treat Spend cap as a guarantee that a Free-tier service remains available after included quota is exhausted.
- If the required test cannot be completed within Free limits, record **BLOCKED — FREE TIER LIMIT** and request a new Project Owner decision. Do not self-upgrade.

## 6. Test readiness

| ID | Prerequisite | Status | Record / required action |
|---|---|---|---|
| TEST-01 | POC Execution Plan v1.0 | **DOCUMENTED** | WP-0 to WP-7 and 30 test cases defined. |
| TEST-02 | CG-01 through CG-06 | **DOCUMENTED; NOT EXECUTED** | All six gates mandatory; none is claimed passed. |
| TEST-03 | Computer Mode baseline | **PENDING — USER ACTION REQUIRED** | On the local repository, run the existing Computer Engine and AI test suites without Online changes; record command, pass/fail output, current commit SHA and date. |
| TEST-04 | Synthetic actors/data plan | **DEFINED** | Use Section 4 identity matrix. Test account creation remains gated. |
| TEST-05 | Evidence register | **TEMPLATE DEFINED / OWNER PROPOSED** | Use Appendix A of POC Execution Plan. Confirm Evidence Owner and location/retention in Section 5. |
| TEST-06 | Stop conditions | **DOCUMENTED** | Stop on secret exposure, cross-user access, hidden-move leak, identity violation, duplicate resolution, free-tier/cost risk or production-data exposure. |

## 7. POC scope confirmation

In scope: two independent authenticated users; Facebook and Google Online identity providers subject to CG-01/PD-12; exactly-two-member Private Room; membership-only access; Ready and Online Best of 3; hidden immutable moves; trusted server resolution; canonical WIN/DRAW and participant-keyed score; private realtime and persisted-state recovery; mutual-consent rematch as a new match; CG-01–CG-06 and Computer Mode regression.

Deferred: monetization, ads, purchases/subscriptions, virtual currency, production cost optimization, paid-tier selection, numeric production performance thresholds, Global Leaderboard UI/scaling, Facebook Sharing, public profiles/OG, Quick Match, tournaments, chat/social graph, spectators and production deployment.

## 8. Remaining blockers before WP-0 authorization

| Priority | Remaining item | Required closure |
|---|---|---|
| P0 | Exact Facebook App and Google Cloud Project/OAuth Client | Identify the intended non-production apps/projects and confirm permission. No OAuth configuration yet. |
| P1 | Evidence Owner | Confirm whether user will own evidence capture, sanitization and register. |
| P1 | Secret custodian/revocation | Confirm user as sole custodian and document protected storage/revoke-rotate procedure before creating credentials. |
| P1 | Evidence location/access/retention | Confirm private evidence location, authorized access and retention period. |
| P1 | Teardown responsibility | Confirm user as teardown owner and accept the teardown steps in Section 5. |
| P1 | Computer Mode baseline | Run existing local tests and record output plus commit SHA before Online source changes. |
| P1 | Execution window | Set a suitable POC execution window. Escalation route is Project Owner / Technical Authority (user). |
| P1 | WP-0 start instruction | User must separately and explicitly authorize WP-0 after reviewing the remaining items. |

Items closed by current confirmations/evidence: Engineering Owner, dedicated RPS ARENA non-production project identity, region, Organization Free Plan and Spend cap Enabled. Do not reopen Supabase environment inspection unless a new contradiction or change is reported.

## 9. Readiness status and authorization record

### Confirmed
- [x] P2-B review disposition APPROVED WITH CONDITIONS.
- [x] POC Scope v1.0.5 and POC Execution Plan v1.0 available in Git.
- [x] User confirmed Project Owner / Technical Authority authority.
- [x] User confirmed POC Owner = self.
- [x] User confirmed Engineering Owner = self.
- [x] User confirmed Free Tier only; no paid resources/charges.
- [x] Supabase account belongs to user; `rps-arena-dev` was created for RPS ARENA POC.
- [x] Dashboard evidence shows Singapore region, Free Plan and Spend cap Enabled.
- [x] User confirms access to Facebook Developer and Google Cloud Console.
- [x] Supabase-first candidate and fallback documented.
- [x] CG-01–CG-06, Computer regression and evidence requirements documented.
- [x] Synthetic identity matrix and stop/escalation rules defined.

### Pending
- [ ] Exact Facebook App and Google Cloud Project/OAuth Client identification and non-production permission.
- [ ] Evidence Owner confirmation.
- [ ] Secret custodian and revocation procedure confirmation.
- [ ] Evidence location, access and retention confirmation.
- [ ] Teardown owner confirmation.
- [ ] Computer Mode baseline captured locally.
- [ ] POC execution window.
- [ ] Final explicit instruction to start WP-0.

### Current decision

**NOT YET AUTHORIZED TO START WP-0.**

The confirmations establish authority, POC Owner and Engineering Owner responsibility, a dedicated RPS ARENA non-production Supabase project, region, Free Plan/Spend cap controls, OAuth console access and the Free Tier-only cost constraint. They do not mean OAuth, database, SDK or external POC testing is authorized.

| Authorization field | Record |
|---|---|
| Project Owner / Technical Authority | User-confirmed |
| POC Owner | User |
| Engineering Owner | User |
| Evidence Owner | Proposed: user; confirmation pending |
| Secret custodian | Proposed: user; confirmation pending |
| Teardown Owner | Proposed: user; confirmation pending |
| Supabase project | `rps-arena-dev` |
| Environment / region | Non-production POC / Singapore (`ap-southeast-1`) |
| Organization plan / cost control | Free Plan / Spend cap Enabled |
| Cost constraint | Free Tier only; no paid resources/charges authorized |
| Approved scope | Bounded non-production POC per POC Scope v1.0.5 and Execution Plan v1.0 |
| WP-0 start decision | NOT YET AUTHORIZED |
| Final authorization date | PENDING |
| Conditions | Close remaining items in Section 8 and obtain separate WP-0 start instruction |

**Important:** WP-0 authorization does not approve P2 Architecture Baseline, production technology selection, Online implementation rollout or production release.
