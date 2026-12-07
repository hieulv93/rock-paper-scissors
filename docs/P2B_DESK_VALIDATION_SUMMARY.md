# RPS ARENA — P2-B Desk Validation Summary

**Version:** 1.1  
**Date:** 2026-12-07  
**Status:** Desk validation complete for candidate screening; POC evidence still required.

## Executive result
No technology provider is selected. Option A (Supabase integrated backend) remains the primary candidate for a bounded POC because it offers a coherent relational data/transaction/Auth/Realtime path. However, CG-01 is a known risk: Supabase documents automatic identity linking for matching email as default and manual identity linking as beta. The POC must prove PD-12 explicit-only linking; otherwise move to Option C or another compliant design.

Option C (Better Auth + managed PostgreSQL + Ably) is the fallback because documented explicit-link controls appear better aligned with PD-12, at the cost of more integration/operations. Option B (Firebase) remains a focused comparator; server Admin SDK bypasses Firestore Security Rules, so IAM and server-side authorization must be independently designed.

## Desk findings
| Area | Supabase | Firebase | Composable |
|---|---|---|---|
| Identity | Automatic same-email linking default; manual linking beta. CG-01 risk. | Provider support exists; exact PD-12 behavior must be implemented/tested. | Better Auth supports explicit linking and disabling implicit linking; still needs provider edge-case tests. |
| Transactions | PostgreSQL transaction/constraints align with canonical Match/Round/Submission model. | Firestore transactions are atomic but document model needs careful reconciliation. | PostgreSQL transaction/constraints strong; separate realtime service adds consistency boundary. |
| Authorization | RLS and private Realtime authorization available; service-role boundary must be tested. | Server Admin SDK bypasses Security Rules; IAM and server authorization required. | Application/server auth, DB permissions and scoped Ably token capabilities. |
| Realtime | Private Broadcast/Presence and authoritative read recovery; compare Broadcast with Postgres Changes. | Listener model is convenient; read costs/lifecycle must be assessed later. | Ably token capabilities; membership revocation must be tested. |
| Operations/cost | Free POC tier may suffice; verify pause/quotas/region and no paid resources without approval. | Free quotas may suffice for limited tests; monitor usage. | More components/vendors and operational overhead. |

## POC decision
Follow the reviewer disposition in [P2 POC Review & Approval](P2_POC_REVIEW_APPROVAL.md): Option A first, Option C fallback, Option B only if justified. No cost/latency/concurrency threshold is a POC gate for proving the playable loop; security and correctness gates remain mandatory.

## Evidence distinction
This document records vendor-document desk research only. It is not proof that any candidate has passed CG-01 through CG-06. Record NOT TESTED until actual POC evidence exists.
