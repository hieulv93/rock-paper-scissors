# RPS ARENA — Product Decision Register

**Authority:** Product Scope Revision v1.2 — PO Approved with Conditions.

## Approved decisions

| ID | Decision | Approved rule |
|---|---|---|
| PD-01 | Initial Online mode | Best of 3; max 3 rounds; first to 2 round wins wins; if neither reaches 2 after round 3, match is Draw. |
| PD-02 | Private Room capacity | Exactly 2 authenticated players. |
| PD-05 | Win Rate | Wins / (Wins + Losses) × 100%; Draws excluded from denominator. |
| PD-06 | Eligibility | At least 10 eligible completed Online matches; completed Draws count toward threshold; zero W+L means unranked. |
| PD-07 | Tie-break | Win Rate → Wins → eligible completed Online match count. |
| PD-08 | Leaderboard period | All-time initially. |
| PD-09 | Rematch | Both players consent; new match record. |
| PD-10 | Quick Match | Deferred to Post-MVP, excluded from Hybrid MVP. |
| PD-11 | Login provider | Facebook is the sole Online login provider at MVP launch; additional providers deferred. |
| PD-13 | Sharing | Match Result and public Gamer Profile. Achievement excluded unless separately approved. Invitation sharing conditional on scoped, revocable, expiring server-validated tokens. |

## Open decisions — do not invent values

| ID | Decision | Required gate |
|---|---|---|
| PD-03 | Room idle expiration duration and cleanup behavior | Before P3 room lifecycle implementation. |
| PD-04 | Reconnect grace period, timeout handling and match outcome on disconnect | Before P4 gameplay implementation. |
| PD-12 | Existing-account collision/linking behavior for Facebook sign-in | Before P3 profile/account mapping. |
| PD-14 | Exact result/profile fields exposed via public share URLs and Open Graph metadata | Before P5 public share-page implementation. |

## Mandatory interpretation
1. Approved product decision does not prove implementation.
2. Never infer open decision values from vendor defaults or old drafts.
3. Do not add deferred features to MVP.
4. Facebook Login is not permission for automatic timeline publishing.
5. Never expose Facebook identifiers/tokens as public gamer IDs.
6. Do not expose private room state, hidden moves, personal match data, room codes or reusable room identifiers in public URLs/metadata.
7. If a task depends on an open decision, stop and ask for the PO decision.

Source: Product Scope Revision v1.2, RPS-PSR-001, Sections 4–6, 9–15.
