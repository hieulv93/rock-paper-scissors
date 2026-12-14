# RPS ARENA — Project Status & Product Roadmap

**Last reconciled:** 2026-12-14  
**Repository:** `hieulv93/rock-paper-scissors`  
**Product direction:** Hybrid — Computer Mode + Online Multiplayer  
**Current milestone:** Online Private Room MVP merged into `main`

## 1. Current project status

### Confirmed completed

| Area | Status | Evidence / notes |
|---|---|---|
| Product direction | Complete | Hybrid Computer + Online Multiplayer retained. |
| Computer Mode | Complete | Guest play against Computer; existing engine and AI remain independent from Online. |
| Landing / core UI | Complete | Landing V3 and approved visual direction implemented; PO visual acceptance recorded. |
| Authentication foundation | Complete for current MVP | Google sign-in is implemented. Facebook sign-in is a future provider expansion; do not describe it as live. |
| Private Room | Complete for current MVP | Authenticated users can create/join a private room with two seats. |
| Online match foundation | Complete | WS-03A database foundation and match lifecycle implemented. |
| Hidden move submission | Complete | WS-03B; one immutable move per player, opponent move hidden until both submit. |
| Server-side resolution | Complete | WS-03C; database resolves the RPS result and persists the completed match. |
| Online gameplay UI | Complete | WS-03D; players can play a real one-round match, see the result, and recover state after refresh/re-entry. |
| Access control | Verified for tested cases | Non-member and unauthenticated access attempts were rejected. |
| Integration / regression checks | Passed at major milestone | Online tests 108/108, Computer Mode regression 91/91; prior typecheck, lint and production build passed. Later minor visual changes were intentionally not retested. |
| Git integration | Complete | PR #9 merged into `main`; merge commit `9824375848438c0446264a46cafe51dc4d24d095`. |
| Supabase WS-03 migrations | Complete | WS-03A, WS-03B and WS-03C migrations executed on `rps-arena-dev`; WS-03C verification passed 13/13. |
| Real two-player test | Passed | Two separate devices completed a match; both saw consistent results and refresh restored the completed match. |
| WS-08 Leaderboard Technical Design V1.0 | PO approved | Approved 2026-12-14 and recorded as the official WS-08 technical design baseline; ranking is Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only. |\n| WS-08 Leaderboard Implementation Plan V1.0 | PO approved; WP-00 authorized only | Approved 2026-12-14. WP-00 is limited to read-only repository inspection/reporting; no implementation, migration, database, Storage, merge, or deployment changes are authorized. |

### Not yet confirmed / not complete

- **Local repository:** the user was given `git switch main` and `git pull origin main`; completion of the local pull has not been confirmed.
- **Production deployment:** no production deployment is authorized or confirmed. A successful merge is not a deployment.
- **Vercel:** the merge-commit deployment status was previously pending; verify current Vercel status before calling it deployed.
- **Facebook Login:** not implemented. Google is the current Online sign-in provider.
- **Global Leaderboard:** not implemented. WS-08 Technical Design V1.0 and Implementation Plan V1.0 are PO-approved. Only WP-00 read-only inspection is authorized; all implementation and database/security operations remain gated.
- **Facebook Sharing:** not implemented.
- **Quick Match / public matchmaking:** not implemented; deferred.
- **Best of 3, rematch, timeout/forfeit and presence:** excluded from the current single-round Online MVP.

## 2. Current MVP boundary

### Computer Mode
- Guest-accessible play against the Computer.
- Keep the existing Computer game engine, rules, AI and lifecycle independent.
- No account, network or database dependency for Computer Mode.

### Online Private Room MVP
- Exactly two authenticated human players.
- Private Room is the entry point.
- One round per match: each player submits one Rock/Paper/Scissors move.
- Moves remain hidden until both players submit.
- Server/database is authoritative for result calculation and completion.
- Refresh/re-entry restores the persisted match state.
- No timeout, automatic forfeit, presence system, rematch, leaderboard or public matchmaking in this MVP.

The original broader Online product direction remains valid, but the implemented first playable slice is deliberately narrower than the earlier Best-of-3 proposal. Do not silently treat deferred features as implemented.

## 3. Product decisions to preserve

- Product direction: Hybrid — Computer + Online Multiplayer.
- Online accounts are required; Computer Mode remains Guest.
- Facebook and Google are the intended Online login providers; Google is currently implemented. Facebook remains a future integration.
- Account linking must be explicit; no automatic account merge.
- Initial matchmaking direction: private-room-first. Quick Match is deferred until after the private-room experience is stable.
- Global Leaderboard display metric: Win Rate = Wins / (Wins + Losses) × 100%; Draws are excluded from the denominator and Win Rate is display-only.
- WS-08 PO-approved ranking: Wins DESC → Draws DESC → Losses ASC; at least 10 eligible completed Online matches for an official rank; qualified all-Draw players are ranked. Competition ranking; all-time period.
- Facebook sharing is user-initiated and separate from Facebook Login. Planned share types: Match Result and public Gamer Profile; public fields/privacy boundary must be defined before implementation.
- Monetization is a later-stage concern; no monetization feature or revenue model is part of the current MVP.

## 4. Roadmap

### Phase 1 — Computer Mode

<badge>Completed</badge>

- Landing V3 and approved visual experience.
- Core RPS engine and AI difficulty strategies.
- Quick Play Computer Mode gameplay, result presentation and replay flow.
- Preserve Guest access and independence from Online services.

### Phase 2 — Online Multiplayer: Private Room MVP

<badge>Completed — merged to main</badge>

- Google authentication foundation.
- Private Room create/join for two authenticated players.
- Match and participant persistence.
- Hidden move submission.
- Server-authoritative result resolution.
- Online gameplay UI and refresh/re-entry recovery.
- Security checks for unauthenticated users and non-participants.
- PR #9 merged to `main`.

**Release gate still open:** local sync and production deployment/verification are separate steps. Do not deploy without explicit authorization.

### Phase 3 — Online account expansion and match experience

<badge color="info">Next product phase</badge>

- Add Facebook Login alongside Google, following the approved provider-independent internal RPS identity model.
- Complete explicit account-linking UX and collision handling; never auto-merge accounts.
- Review the current single-round match experience and decide whether/when to introduce Best of 3 and mutual-consent rematch.
- Define room lifecycle, idle-room cleanup and reconnect/disconnect policy before implementing those behaviors.
- Keep Private Room as the stable baseline; do not add Quick Match until the private-room flow is reliable and the scope is explicitly approved.

### Phase 4 — Global Leaderboard

- **Design baseline:** WS-08 Leaderboard Technical Design V1.0 — PO APPROVED 2026-12-14.
- Implement persistent player statistics from eligible completed Online matches only after separate implementation authorization.
- Apply ranking order Wins DESC → Draws DESC → Losses ASC; Win Rate is display-only.
- Require 10 eligible completed Online matches for an official rank; count Draws toward eligibility and rank qualified all-Draw players.
- Preserve the approved server-side aggregation, privacy, avatar-access and verification gates in the WS-08 design.

### Phase 5 — Facebook Sharing

- Implement user-initiated sharing, separate from Login.
- Support the approved share concepts: Match Result and public Gamer Profile.
- Define public fields and privacy/OG metadata boundaries before implementation.
- Never expose private room state, room codes, hidden moves, provider tokens or private match data in public URLs/metadata.

### Phase 6 — Hardening, public release and future growth

- Production security and privacy review.
- Cross-device/browser QA, accessibility, performance and operational monitoring.
- Confirm deployment environment, database backups/recovery and cost limits before release.
- Public release only after explicit approval.
- Consider monetization only after the core game has usage and retention evidence; no monetization scope is approved yet.

## 5. Immediate next actions

1. Confirm local `main` is synchronized with merge commit `9824375`.
2. Check the current Vercel status for the merge commit; distinguish Preview from Production.
3. Perform a focused smoke test against the intended environment: landing → Google sign-in → create/join room → two-player match → refresh/re-entry → access-control checks.
4. Decide whether to authorize a production deployment. Do not deploy automatically.
5. For WS-08, execute only WP-00 read-only repository inspection and review its report before authorizing any implementation work package.

## 6. Working rules

- Prefer a working product over additional process documents.
- Do not refactor the Computer Mode engine to force Online reuse.
- Do not expand scope into Quick Match, leaderboard, sharing or monetization during unrelated fixes.
- Run full tests/build at major feature completion, not after every small visual adjustment.
- Migrations, production configuration changes, merge and deployment remain separate authorization gates.
- Treat implementation, successful tests, Git merge and deployment as distinct statuses.

## 7. Source of truth

This document is the concise status/roadmap snapshot. Detailed product decisions remain in [Product Decision Register](PRODUCT_DECISION_REGISTER.md), and implementation contracts remain in the active specifications. If this snapshot and live implementation differ, verify the current source and latest execution evidence before changing status.
