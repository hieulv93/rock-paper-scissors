# RPS ARENA — Technology Decision Matrix

**Document ID:** RPS-P2-D01-001 | **Version:** 0.3.4  
**Status:** Preliminary; no provider selected. POC Plan v1.0.5; Architecture basis v1.6.

## Candidates
| Option | Pattern | Disposition |
|---|---|---|
| A — Supabase | Supabase Auth + PostgreSQL + Supabase Realtime + Next.js server-side services | Primary candidate for bounded POC; not selected. |
| B — Firebase | Firebase Authentication + Cloud Firestore + realtime listeners + trusted server-side services | Focused comparator if justified; not selected. |
| C — Composable | Better Auth + managed PostgreSQL + managed realtime (e.g. Ably) + Next.js services | Fallback if A has material hard-gate failure; not selected. |

## Evaluation criteria and weights
| Criterion | Weight |
|---|---:|
| C1 Relational data & transactions | 20% |
| C2 Facebook + Google auth & identity | 10% |
| C3 Authorization & data isolation | 15% |
| C4 Realtime private channels | 15% |
| C5 Server authority & concurrency | 10% |
| C6 Next.js / TypeScript fit | 10% |
| C7 Operational simplicity | 10% |
| C8 Early-stage cost visibility | 5% |
| C9 Portability & exit options | 5% |

Historical preliminary weighted scores (A 4.60, B 3.35, C 4.20) are retained only as prior estimates. They are not desk-validation or POC scores and must not be treated as a provider decision.

## Desk validation
- **Supabase:** PostgreSQL transactions/constraints and integrated Auth/Realtime fit the relational match model. Material PD-12 risk: automatic same-email identity linking is documented as default; manual linking is beta. CG-01 must be proven, not assumed.
- **Firebase:** Firestore transactions are atomic. Server Admin SDK bypasses Firestore Security Rules; IAM and server-side authorization are mandatory. Document-model reconciliation needs care.
- **Better Auth + PostgreSQL + Ably:** Better Auth documents explicit linking and disabling implicit linking; PostgreSQL supports relational integrity; Ably supports scoped token capabilities. More services and operational complexity.

## Gate principle
Critical security and data-integrity gates are non-compensable. Weighted scoring cannot compensate for a failed gate. Only update scores with test evidence, assumptions, confidence and residual risks.

## POC candidate order
A first; C fallback if A fails CG-01 or another hard gate; B only when evidence justifies comparison. Untested candidates remain NOT POC-VALIDATED.
