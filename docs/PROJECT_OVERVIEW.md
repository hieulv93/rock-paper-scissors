# RPS ARENA — Project Overview

**Product direction:** Hybrid — Computer + Online Multiplayer  
**Product baseline:** Product Scope Revision v1.3 — PO-approved  
**Current implementation:** Computer game in Next.js / React / TypeScript  
**Online implementation:** Not yet present in inspected source tree.

## Product and modes
- Computer Mode remains Guest-accessible and governed by frozen S1.1 Game Domain Specification v1.0.1.
- Online MVP: Private Room, exactly two authenticated human players, Best of 3, first to two round wins, maximum three rounds; if neither reaches two after round three, Match Draw.
- One immutable move per participant per round; first move remains hidden until both valid submissions; server-authoritative resolution.
- Rematch requires both players' consent and creates a new match.
- Facebook and Google are approved Online login providers (PD-11). Account linking is explicit only, no auto merge (PD-12).
- Global Leaderboard semantics are approved, but leaderboard implementation is not part of the first playable POC.
- Facebook Sharing is user-initiated and separate from Login; public field/privacy boundary remains subject to PD-14.

## Immediate delivery objective
Build a working Online 1-vs-1 game loop while preserving Computer Mode:
1. Authenticate two separate human users.
2. Create/join a private room.
3. Both users become Ready.
4. Start Online Best of 3.
5. Submit hidden immutable moves.
6. Resolve each round once on the server.
7. Complete WIN/DRAW result consistently for both players.
8. Support basic state refresh/recovery and mutual-consent rematch.

Monetization, purchases, subscriptions, advertising, production cost optimization, load/latency targets, leaderboard scaling and public sharing polish are deferred. Security, identity integrity, authorization, hidden-move privacy, server authority and match correctness are not deferred.

## Development roadmap
This is the single project roadmap. Phases run in order; a later phase starts only when the earlier one is stable. A phase listed here is direction, not implementation authorization: each implementation step still needs its own approval (see [AI Working Rules](AI_WORKING_RULES.md)).

| Phase | Scope | Status |
|---|---|---|
| **Phase 1 – Computer Mode** | Complete and stabilize the single-player experience against the computer: Single Round, Best of 3, Best of 5, Endless, adaptive AI, Game Options, Quick Play, Session Statistics, desktop and mobile. | Computer Mode v1.0 accepted and merged to `main`. |
| **Phase 2 – Online Multiplayer** | Authentication (Google, then Facebook per PD-11), stable RPS User ID mapping and PD-12 identity integrity, Private Room, online gameplay (Online Best of 3), match integrity, and the agreed multiplayer experience: PLAY ONLINE on Landing → Login Screen → Online Lobby (CREATE / JOIN PRIVATE ROOM), with an invitation link that returns an unauthenticated player to the intended room after login. | In progress as a bounded non-production POC (WS-01 / WS-02 built locally; live acceptance pending). Invitation links are not built yet: they need an approved invitation-token design (deferred in the API / State Contract). |
| **Phase 3 – Platform Stabilization** | Validate reliability, performance, security and user experience across the supported platforms before expanding. | Not started. |
| **Phase 4 – Admin Dashboard & Cross-platform Analytics** | Future scope, not part of the current implementation. Expected capabilities: registered users and new registrations; active and currently playing users; open rooms and live matches; match statistics and game-mode breakdown; traffic and visits over time; acquisition sources (Direct, Search, Facebook, Referral); platform breakdown (Web, iOS, Android); geographic and usage analytics where appropriate. | Future. Forward-compatibility requirements are recorded in [Architecture Status](ARCHITECTURE_STATUS.md#forward-compatibility-analytics-and-cross-platform-data). |
| **Phase 5 – Mobile Expansion** | Mobile applications. Mobile activity joins the same analytics model as Web (same events, platform-identified), not an isolated reporting system. | Future. |

## Product boundaries
Quick Match, public random matchmaking, tournaments, betting, virtual currency, purchases/subscriptions, chat, voice, friends/social graph, spectators, teams, >2 players, Online Best of 5/Endless and Online AI opponents are excluded from the first Online release.

## Computer compatibility
Computer Mode must remain usable without authentication, network, database or realtime services. Do not alter frozen Computer rules, scoring, AI behavior or lifecycle to force Online reuse.
