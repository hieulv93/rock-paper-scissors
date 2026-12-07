# RPS ARENA — Project Overview

**Product direction:** Hybrid — Computer + Online Multiplayer  
**Product baseline:** Product Scope Revision v1.2, PO Approved with Conditions  
**Current implementation:** Computer game experience in Next.js / React / TypeScript  
**Hybrid Online implementation:** Not present in the inspected source tree; architecture not yet approved for implementation.

## Product vision and users
RPS ARENA supports casual play against Computer and competitive 1-vs-1 play against another person.

- **Guest:** can play Computer, choose modes/difficulty, replay and view local results. Cannot create/join Online Rooms or appear on the Global Leaderboard.
- **Registered Player:** retains Guest capabilities and can use Online Private Rooms, Online matches, match history, Leaderboard and Gamer Profile.

## Computer Mode — retained
- Modes: Single Round, Best of 3, Best of 5, Endless.
- Difficulty: Easy, Normal, Hard.
- Guest access and replay remain.
- Existing scoring, AI behavior and match lifecycle must remain functional.
- Computer matches do not count toward the Global Competitive Leaderboard.

The frozen S1.1 Game Domain Specification v1.0.1 governs the existing Computer domain. Hybrid work does not silently amend it.

## Online MVP — approved product scope
- Private Room first; exactly two authenticated human players per room.
- Initial Online mode: Best of 3 only.
- Both players connected and Ready before start.
- One immutable move submission per player per round.
- Opponent move hidden until both valid submissions are accepted.
- Server validates/resolves; both clients receive the same confirmed result.
- Match ends when a player reaches two round wins or after round three.
- A Draw consumes one of the three rounds but awards no round win.
- Equal round wins after round three produce Match Draw.
- Completed matches reject further moves.
- Rematch requires both players' consent and creates a separate match record.
- Reconnect and room expiration are required; exact policies remain open.
- Quick Match, Online Best of 5 and Online Endless are excluded from initial Online release.

## Global Leaderboard — approved semantics
- Only eligible completed Online matches count; Computer, abandoned, invalid, unverified and incomplete matches are excluded.
- Win Rate = Wins / (Wins + Losses) × 100%; Draws excluded from denominator.
- Minimum 10 eligible completed Online matches; completed Draw matches count toward threshold.
- Zero Wins + Losses means no defined Win Rate and unranked.
- Tie-break: Win Rate → Wins → eligible completed Online match count.
- Initial period: All-time.
- Product baseline profile fields include display name, avatar, global rank, Win Rate, W/L/D, eligible completed match count and match history. Exact public-share allowlist remains open (PD-14).

## Facebook
- Facebook is the sole Online login provider at MVP launch; other providers deferred.
- Facebook Login and Facebook Sharing are separate.
- Sharing is user-initiated and optional; approved share types are Match Result and public Gamer Profile.
- Achievement sharing excluded unless separately approved.
- Invitation sharing only with scoped, revocable, expiring tokens validated server-side. Never expose room codes or reusable identifiers publicly.
- Use internal RPS ARENA user IDs; never expose Facebook IDs/tokens as public gamer IDs.

## Explicitly out of scope
Quick Match/public random matchmaking, tournaments, betting, virtual currency, purchases/subscriptions, chat, voice, friends/social graph, spectator mode, teams, >2 players, Online Endless/Best of 5, AI opponents in Online matches, cross-game leaderboards.

## Visual baseline
Approved Landing Screen V3: Comic Pop Art 2D, Blue vs Red, cartoon hand characters, bold typography, comic effects, separate desktop/mobile layouts. Extend rather than replace.

If this summary conflicts with Product Scope Revision v1.2, the approved Product Scope governs.
