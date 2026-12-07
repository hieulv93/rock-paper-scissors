# RPS ARENA — Product Decision Register

**Product baseline:** Product Scope Revision v1.3 — PO-approved; PD-11 and PD-12 synchronized.
**Decision sync:** 2026-12-07. See controlled project documents: Product Owner Decision Confirmation Register v1.5, Revised Game Domain Specification v0.3, and Hybrid Architecture Proposal v1.6.

## Approved product decisions

| ID | Decision | Approved rule |
|---|---|---|
| PD-01 | Initial Online mode | Online Private Room Best of 3; max 3 rounds; first to 2 round wins wins; if neither reaches 2 after round 3, Match Draw. |
| PD-02 | Private Room capacity | Exactly 2 authenticated human players. |
| PD-05 | Win Rate | Wins / (Wins + Losses) × 100%; Draws excluded from denominator. |
| PD-06 | Eligibility | At least 10 eligible completed Online matches; completed Draws count toward threshold; zero W+L means unranked. |
| PD-07 | Tie-break | Win Rate → Wins → eligible completed Online match count. |
| PD-08 | Leaderboard period | All-time initially. |
| PD-09 | Rematch | Both players consent; rematch creates a new match record. |
| PD-10 | Quick Match | Deferred to Post-MVP, excluded from Hybrid MVP. |
| PD-11 | Login providers | Facebook and Google are approved Online login providers at MVP launch. Computer Mode remains Guest; Facebook Login and Facebook Sharing are separate integrations. |
| PD-12 | Account linking | Explicit account linking only; no automatic merge. Stable internal RPS User ID; provider + subject identity is unique. Matching email does not auto-link. Collision rejects without reassignment/merge. No account merge in MVP. Unlink only if at least one valid provider remains; unlink does not delete match history/statistics. |
| PD-13 | Sharing | User-initiated sharing. Approved content types: Match Result and public Gamer Profile. Achievement sharing excluded unless separately approved. Invitation sharing remains subject to scoped, revocable, expiring token security. |

## Approved domain decisions — 2026-12-07

| Ref. | Decision | Compatibility / implementation boundary |
|---|---|---|
| PO-01 / DOM-OPEN-01 | Online Best of 3 is a distinct, versioned ruleset. | Preserve Computer Best of 3 exactly under frozen S1.1 v1.0.1. Do not change Computer scoring, draw-round handling, progression or lifecycle. Share only proven-compatible primitives and pure comparison logic. |
| DOM-OPEN-02 | Canonical Online Match Outcome is WIN or DRAW. | WIN identifies the winning Match Participant ID; DRAW has no winner ID. Final score is keyed by Match Participant ID. Participant-relative WIN/LOSS/DRAW is derived. Exact API field names are deferred to the API/State Contract. |
| DOM-OPEN-03 | Online uses separate Match, Round, Submission and Outcome domain concepts/types. | Preserve Computer Match/Round structures and lifecycle. Do not generalize/refactor Computer Engine solely to force type reuse. |

These three domain decisions were closed by explicit Project Owner instruction recorded by the PM on 2026-12-07. They close the decision questions only; they do not approve the P2 Architecture Baseline or implementation.

## Open decisions — do not invent values

| ID | Decision | Required gate |
|---|---|---|
| PD-03 | Room idle expiration duration and cleanup behavior | Before P3 room lifecycle implementation. |
| PD-04 | Reconnect grace period, timeout handling and match outcome on disconnect | Before P4 gameplay implementation. |
| PD-14 | Exact result/profile fields exposed via public share URLs and Open Graph metadata | Before P5 public share-page implementation. |
| AD-01–04 | Technology/provider/runtime selection | P2 architecture gate. |
| AD-15 | Technical authentication broker, identity mapping and account-linking design | Before account-linking implementation. |
| AD-16–18 | Public sharing boundary, preview and invitation token security | Before sharing/invitation implementation. |

## Mandatory interpretation

1. Approved product/domain decisions do not prove implementation.
2. Never infer open decision values from vendor defaults or old drafts.
3. Do not add deferred features to MVP.
4. Facebook Login and Google Login do not grant permission for automatic timeline publishing.
5. Never expose provider identifiers/tokens as public gamer IDs.
6. Do not expose private room state, hidden moves, personal match data, room codes or reusable room identifiers in public URLs/metadata.
7. Computer Mode must remain usable without authentication, network, database or realtime services.
8. Online is server-authoritative. Client-supplied identity, score, winner and timestamps are not trusted.
9. P2 approval, POC authorization, implementation authorization and production release are separate gates.

**Source of truth:** Product Scope Revision v1.3; Product Owner Decision Confirmation Register v1.5; Revised Game Domain Specification v0.3; S1.1 Game Domain Specification v1.0.1 (frozen Computer authority).
