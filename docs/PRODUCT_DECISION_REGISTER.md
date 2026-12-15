# RPS ARENA — Product Decision Register

**Product baseline:** Product Scope Revision v1.3 — PO-approved; PD-11 and PD-12 synchronized.  
**Decision sync:** 2026-12-07.  
**Detailed P2 version register:** [P2 Controlled Baseline](P2_CONTROLLED_BASELINE.md).

## Approved product decisions
| ID | Decision | Approved rule |
|---|---|---|
| PD-01 | Initial Online mode | Online Private Room Best of 3; max 3 Main Rounds; first to 2 round wins wins; a Draw consumes a Main Round without a win; if neither reaches 2 after 3 Main Rounds, Tie-break: no round limit, a Tie-break Draw is followed by another Tie-break round, the first Tie-break round win wins the match. No Match Draw for Best of 3 / Best of 5 (Best of 5: max 5 Main Rounds, first to 3). Tie-break approved by the PO on 2026-12-11, replacing the earlier Match Draw rule. |
| PD-02 | Private Room capacity | Exactly 2 authenticated human players. |
| PD-05 | Win Rate | Wins / (Wins + Losses) × 100%; Draws excluded from denominator. |
| PD-06 | Eligibility | At least 10 eligible completed Online matches for an official rank; completed Draws count toward threshold. A qualified all-Draw player is ranked; Win Rate is undefined and displayed as `—`. |
| PD-07 | Ranking order | Wins DESC → Draws DESC → Losses ASC. Win Rate is display-only and is not a ranking or tie-break criterion (PO-WS08-08, approved 2026-12-14). |
| PD-08 | Leaderboard period | All-time initially. |
| PD-09 | Rematch | Both players consent; rematch creates a new match record. |
| PD-10 | Quick Match | Deferred to Post-MVP, excluded from Hybrid MVP. |
| PD-11 | Login providers | Facebook and Google are approved Online login providers at MVP launch. Computer Mode remains Guest. Facebook Login and Facebook Sharing are separate integrations. |
| PD-12 | Account linking | Explicit account linking only; no automatic merge. Stable internal RPS User ID; provider + subject identity is unique. Matching email does not auto-link. Collision rejects without reassignment/merge. No account merge in MVP. Unlink only if at least one valid provider remains; unlink does not delete match history/statistics. |
| PD-13 | Sharing | User-initiated sharing. Approved share types are Match Result and public Gamer Profile; public fields remain subject to PD-14. |

## WS-08 Leaderboard decisions — PO approved 2026-12-14

| ID | Decision | Approved rule |
|---|---|---|
| PO-WS08-01 | Leaderboard access | Changed by PO 2026-12-15: guests may view the ranked list; personal statistics remain signed-in only. Guests see the default avatar, because no anonymous Storage access or service-role key is approved. Originally: signed-in Online players only. |
| PO-WS08-02 | Page size | 25 by default; maximum 50. |
| PO-WS08-03 | Below-threshold statistics | Personal statistics remain visible; no official rank below 10 eligible completed Online matches. |
| PO-WS08-04 | Personal position | Show personal rank even when outside the current page. |
| PO-WS08-05 | Ties | Competition ranking; identical Wins, Draws and Losses share rank. |
| PO-WS08-06 | Legacy Match Draws | Count as Draw. |
| PO-WS08-07 | Ranking farming | Accept V1 risk; monitor after launch. |
| PO-WS08-08 | Ranking criteria | Wins DESC, Draws DESC, Losses ASC; supersedes the earlier Win Rate-based ranking proposal. |

The authoritative technical contract is [WS-08 Leaderboard Technical Design V1.0](implementation/active/WS-08-Leaderboard-Technical-Design-V1.0.md), PO APPROVED 2026-12-14. Its approval does not authorize implementation, migrations, Storage policy changes, remote SQL verification, merge or deployment.

## Approved domain decisions — 2026-12-07
| Ref. | Decision | Compatibility boundary |
|---|---|---|
| PO-01 / DOM-OPEN-01 | Online Best of 3 is a distinct, versioned Online ruleset. | Preserve Computer Best of 3 exactly under frozen S1.1 v1.0.1. |
| DOM-OPEN-02 | Canonical Online Match Outcome is WIN or DRAW. | WIN identifies winning Match Participant ID; DRAW has no winner ID; final score keyed by participant ID; participant-relative outcome derived. |
| DOM-OPEN-03 | Online Match, Round, Submission and Outcome are separate concepts/types. | Do not generalize/refactor Computer Engine solely to force type reuse. |

These domain decisions were closed by explicit Project Owner instruction recorded in Architecture Proposal v1.6 §24. They close the listed questions only; they do not approve the full P2 Architecture Baseline.

## Open decisions
| ID | Decision | Required gate |
|---|---|---|
| PD-03 | Room idle expiration and cleanup | Before P3 room lifecycle implementation. |
| PD-04 | Reconnect grace period, timeout and disconnect outcome | Before P4 gameplay/disconnect implementation. |
| PD-14 | Exact public share result/profile fields and OG privacy boundary | Before P5 sharing implementation. |
| AD-01–04 | Technology/provider/runtime/database/realtime selection | P2 architecture decision. |
| AD-15 | Technical identity broker, provider mapping and account-linking design | Before P3 account/profile implementation. |
| AD-16–18 | Public sharing strategy and invitation token security | Before sharing/invitation implementation. |

## Mandatory interpretation
1. Approved product/domain decisions do not prove implementation.
2. Do not infer open decision values from vendor defaults.
3. Do not add deferred features to MVP.
4. Facebook and Google Login do not grant permission for automatic timeline publishing.
5. Never expose provider identifiers/tokens as public gamer IDs.
6. Do not expose private room state, hidden moves, personal match data, room codes or reusable room identifiers in public URLs/metadata.
7. Computer Mode must remain usable without authentication, network, database or realtime services.
8. Online is server-authoritative. Client-supplied identity, score, winner and timestamps are not trusted.
9. POC approval, P2 Architecture Baseline approval, implementation authorization and production release are separate gates.
