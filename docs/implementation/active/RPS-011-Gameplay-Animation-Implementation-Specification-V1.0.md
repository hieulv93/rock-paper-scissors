# RPS ARENA – RPS-011 Gameplay Animation Implementation Specification

**Document ID:** RPS-011  
**Version:** V1.0 (revised after Source Readiness Review)  
**Status:** APPROVED – Implementation Baseline (G-1 Met; PO approval record in §18)  
**Product Phase:** Phase 1 – Computer Mode  
**Implementation Authorization:** GRANTED (G-4) — Implementation COMPLETED; PO Acceptance: ACCEPTED (2026-12-08)  
**Implementation Order:** RPS-010 first; RPS-011 second  
**Source Authority:** S1.1 Game Domain Specification V1.0.1  
**Artwork Authority:** RPS-011 Gesture Artwork Decision Record V1.0

---

## 1. Purpose

Implement an animated Rock Paper Scissors round presentation to make Computer Mode more engaging.

The animation must present the traditional synchronized hand movement, reveal both selected moves simultaneously, show the appropriate battle effect, and then display the round result.

This is a UI presentation feature. Existing game rules, AI decisions, scoring and match lifecycle remain unchanged.

## 2. Scope

### In scope

- Synchronized Player and Computer hand animation.
- Three-second pre-reveal sequence.
- Simultaneous reveal of actual selected moves.
- Battle effects for all possible outcomes.
- Delayed presentation of result, score, announcement and final-round MatchResult.
- Reduced-motion support.
- Input protection during animation and keyboard focus restoration afterwards.
- Cancellation and cleanup when a match is abandoned or ended.
- Unit and UI regression tests.

### Out of scope

- Changes to game rules, Engine, AI, Controller or domain types.
- Changes to score calculation or match lifecycle.
- Online Multiplayer, authentication and leaderboard.
- Sound effects or background music.
- New artwork creation or artwork redesign.
- Changes to the existing gameplay background, layout or slate card.
- New dependencies unless separately approved.

## 3. Round Presentation Sequence

The presentation begins after the existing Controller has successfully resolved a round.

| Time | Stage | Required behavior |
|---|---|---|
| 0–0.5s | Ready | Both hands move into starting position |
| 0.5–3.0s | Rhythm | Both hands remain closed fists and move synchronously |
| 3.0s | Reveal | Player and Computer reveal their actual selected moves simultaneously |
| 3.0–3.7s | Battle Effect | Show the effect corresponding to the move pair |
| After 3.7s | Result | Display WIN, LOSE or DRAW; update visible score and announcement |

The pre-reveal sequence must last exactly 3.0 seconds under normal motion settings.

The default battle-effect duration is 700ms. The implementation may use 500–800ms if required by the final animation timing, without changing the reveal time.

No move, outcome text or updated score may be revealed before the appropriate stage.

## 4. Hand Animation

### 4.1 Artwork

- Player hand: Blue. Computer hand: Red.
- Both hands start as closed fists.
- Preserve the existing gameplay background and slate card.
- Use exactly the six PO-approved SVGs below. All share the 512 × 512 frame. When implementation is authorized, copy them **byte-identically** into `public/images/rps-011/`; do not edit the approved sources.

| Gesture | Approved source |
|---|---|
| Player Rock (also the Player closed fist) | `docs/design/approved/RPS-011-gestures/player-rock-blue.svg` |
| Player Paper | `docs/design/approved/RPS-011-gestures/player-paper-blue.svg` |
| Player Scissors | `docs/design/approved/A-02-to-A-09/A-03-Player-Hand/A-03-player-scissors-blue.svg` |
| Computer Rock (also the Computer closed fist) | `docs/design/approved/A-02-to-A-09/A-04-Computer-Hand/A-04-computer-rock-red.svg`, mirrored horizontally in CSS to face the centre (equivalent to the approved P-1 mirror) |
| Computer Paper | `docs/design/approved/RPS-011-gestures/computer-paper-red.svg` |
| Computer Scissors | `docs/design/approved/RPS-011-gestures/computer-scissors-red.svg` |

The revised RPS-010 A-04 variants are not used: their cropped viewBox does not match the 512 × 512 gesture frame.

### 4.2 Rhythm

During the three-second pre-reveal sequence:

- Both hands move in synchronized traditional Rock Paper Scissors rhythm.
- Both remain visually closed fists.
- Do not reveal the actual selected moves during this stage.
- Do not display the outcome or winner.

### 4.3 Simultaneous reveal

At exactly 3.0 seconds:

- Reveal the Player's actual move and the Computer's actual move in the same presentation frame.
- Use the resolved moves from `latestRound.playerMove` and `latestRound.computerMove`.

If the selected move is Rock, use a reveal flash or equivalent visual distinction so the final Rock is not confused with the preparatory closed fist.

## 5. Battle Effects

The effect is selected by the **move pair**, independent of which side wins. The Engine's `round.result` remains the sole authority for WIN, LOSE or DRAW; the UI must not calculate the winner.

| Move pair (either side) | Effect |
|---|---|
| Rock + Scissors | Crush / impact |
| Scissors + Paper | Cut / slash |
| Paper + Rock | Wrap / cover |
| Same move | Draw clash |

All nine combinations map to one of these four effects. Do not infer the result from the effect.

## 6. Result and Score Presentation

The Controller resolves the round and updates `match.score`, `latestRound` and `phase` in one synchronous snapshot.

The presentation layer must therefore:

- Determine during render whether `latestRound.id` is a new, not-yet-presented round, so the updated score is never shown, even for one frame, before the Result stage.
- Keep the visible scoreboard at the last settled score during the hand animation and battle effect.
- Reveal the updated score from `match.score` only in the Result stage.
- Pass the round to the existing `RoundFeedback` only in the Result stage.

Do not recalculate, mutate or duplicate scoring logic in the UI.

If the round ends the match, hold **MatchResult** and the post-match actions **Play again** and **Return to setup** (labelled "Back to Home" after RPS-010) until the presentation completes.

## 7. Input and Match Lifecycle

During the animation:

- Disable move selection. The Controller accepts a new move in the `feedback` phase, so this UI guard is required to prevent duplicate submission.
- Preserve existing match state and Controller behavior.

When the user abandons or ends the match:

- Cancel the active presentation before calling the existing `abandon` or `completeEndless` action.
- Do not leave pending timers or animation callbacks.
- Show the existing terminal result immediately.

A final round completes the match before its presentation starts, so Abandon and End are not available during that presentation; this is existing behavior.

When a new round begins, or on Replay or Return to setup:

- Cancel any previous presentation and reset presentation state.
- Key presentation state to the existing `Round.id` (`latestRound.id`). Do not introduce another identifier.

On component unmount:

- Clear timers.
- Prevent stale callbacks from updating UI state.

## 8. Accessibility

- The 3-2-1 indicator, hands and battle effect are decorative and hidden from screen readers (`aria-hidden="true"`).
- The result is announced only through the existing `RoundFeedback` live region, in the Result stage. Do not add another live region or result component.
- After the presentation completes, restore keyboard focus to the move-selection group (the move button the player used). If the match has ended, RPS-011 does not change existing focus behavior.

## 9. Reduced Motion

Respect the user's system reduced-motion preference using the project's existing Tailwind conventions (`motion-safe:` / `motion-reduce:` variants). No dependency is added.

When reduced motion is enabled:

- Preserve the three-second pre-reveal wait.
- Do not animate the hands.
- Show a static 3-2-1 indicator or equivalent static stage indication.
- Reveal both actual moves simultaneously at 3.0 seconds.
- Use a short fade for the battle effect.
- Preserve the same result and score timing.

If the preference cannot be determined, use the no-motion fallback while preserving the timing and correctness of the round. Movement is applied only under `motion-safe:`, which provides this fallback.

## 10. Architecture Constraints

The existing Game Engine and Controller remain the sole authorities for game decisions.

The presentation layer may read only existing values: `latestRound.id`, `latestRound.playerMove`, `latestRound.computerMove`, `latestRound.result`, `match.score`, `match.status` and `phase`.

The presentation layer must not:

- Calculate the winner.
- Select or change the Computer move.
- Call the Engine to resolve the round again.
- Call Controller actions to update score.
- Change game rules or match lifecycle.
- Mutate domain state to support animation.

A UI timer in a presentation hook coordinates the display sequence without altering game logic.

## 11. Component Design

Paths follow the existing structure under `src/features/game/`. Reuse existing components; do not create duplicates.

| Path | Change |
|---|---|
| `src/features/game/hooks/use-round-presentation.ts` (new) | Stage timers keyed by `latestRound.id`, held score, `cancel()`, unmount cleanup |
| `src/features/game/components/battle/battle-hand.tsx` (new) | One hand: closed-fist rhythm, reveal pose, Rock reveal flash |
| `src/features/game/components/battle/battle-effect.tsx` (new) | Move-pair effect |
| `src/features/game/components/play-area.tsx` | Renders the battle stage inside the existing "Moves played" section |
| `src/features/game/components/game-screen.tsx` | Wires the hook: held score and round, disabled moves, held MatchResult, cancel before Abandon / End, focus restoration |
| `src/features/game/components/game-actions.tsx` | `presenting` prop to hold Play again / Return to setup |
| `src/app/globals.css` | Keyframes; movement under `motion-safe:` only |
| `public/images/rps-011/` | Byte-identical copies of the six SVGs in §4.1 |

`Scoreboard`, `RoundFeedback`, `MoveSelection` and `MatchResult` are reused unchanged. No `result-badge` component is created.

## 12. Acceptance Criteria

**AC-01 – Initial state:** Both hands appear as closed fists before reveal.

**AC-02 – Timing:** Normal-motion pre-reveal duration is exactly 3.0 seconds.

**AC-03 – Synchronization:** Player and Computer hand movements remain synchronized.

**AC-04 – Concealment:** Actual moves and outcome are not revealed before 3.0 seconds.

**AC-05 – Simultaneous reveal:** Both actual moves appear at the same 3.0-second boundary.

**AC-06 – Rock distinction:** Final Rock reveal is visually distinguishable from the preparatory fist.

**AC-07 – Battle effects:** All nine move combinations display the effect for their move pair (§5).

**AC-08 – Result authority:** Displayed result matches the Engine `round.result`.

**AC-09 – Score timing:** Visible score remains unchanged until the Result stage, including the first render after the move.

**AC-10 – Final round:** MatchResult, Play again and Return to setup are held until presentation completes.

**AC-11 – Input protection:** No additional move can be submitted during presentation.

**AC-12 – Cancellation:** Abandon and End cancel the presentation immediately.

**AC-13 – Round isolation:** A new round cannot receive stale callbacks from a previous round.

**AC-14 – Reduced motion:** Reduced-motion behavior preserves timing and simultaneous reveal without hand movement.

**AC-15 – Cleanup:** No pending timer or stale state update remains after unmount.

**AC-16 – Accessibility:** The 3-2-1 indicator is hidden from screen readers; the result is announced once through `RoundFeedback`; keyboard focus returns to the move-selection group after presentation.

## 13. Verification Plan

### Unit tests (Vitest, jsdom)

- Use fake timers (with `userEvent.setup({ advanceTimers })`) to test presentation boundaries.
- No reveal at 2,999ms; simultaneous reveal at 3,000ms; result only after the battle effect.
- All nine move combinations map to the correct effect.
- Score unchanged until Result.
- Cancellation, new-round reset and unmount cleanup.
- Final round holds MatchResult and post-match actions.
- Focus restoration and hidden 3-2-1 indicator.
- Presentation code makes no additional Engine or Controller resolution calls.

### Existing tests to update (without weakening assertions)

- `tests/unit/game-ui-components.test.tsx`: advance timers past the presentation before asserting the result.
- `tests/e2e/game-ui.spec.ts`: wait for the presentation to complete before asserting the post-match state.

### E2E and viewport checks (Playwright)

- Desktop 1280 × 720 and Mobile 390 × 844 (existing projects); tablet per the coverage added by RPS-010.
- One round with reduced motion emulated.
- Abandon during presentation.
- Multi-round match and replay without horizontal overflow.
- Existing game modes and AI difficulties remain unchanged.

### Final checks

- Full test suite, ESLint, production build and Playwright.

## 14. Protected Areas

Do not modify:

- Game Engine (`src/features/game/engine/`).
- AI strategies (`src/features/game/ai/`).
- Controller (`src/features/game/controllers/use-game-controller.ts`), including scoring and match lifecycle.
- Domain rules and types (`src/features/game/types/domain.ts`).
- Online Multiplayer architecture.
- Existing gameplay background and slate card.
- Approved artwork source files.

Any unavoidable protected-area change must be reported with its reason and proposed minimal scope. Do not implement it without PO approval.

## 15. Implementation Sequence

1. RPS-010 is implemented first. RPS-010 also changes `game-screen.tsx`, `game-actions.tsx` and the UI tests; RPS-011 is built on the RPS-010 result.
2. PO approval of this specification (G-1).
3. Separate G-4 authorization for RPS-011.
4. Implement in this order: copy artwork → `use-round-presentation` → battle hand and effect in `PlayArea` → `GameScreen` / `GameActions` wiring → tests.
5. Run the final checks (§13).

## 16. Approval Gates

| Gate | Requirement | Status |
|---|---|---|
| G-1 | PO approval of this specification | Met — PO APPROVED as Implementation Baseline (§18) |
| G-2 | Gesture artwork approval | Met |
| G-3 | Source readiness review | Completed 2026-12-08 (READY WITH ISSUES; issues resolved in this revision) |
| G-4 | Separate authorization to modify source code | GRANTED — implementation COMPLETED; PO ACCEPTED (2026-12-08) |

Specification approval, artwork approval and Git commit authorization do not grant G-4.

## 17. Change Log

| Version | Change |
|---|---|
| V1.0 | Initial draft |
| V1.0 (revised after Source Readiness Review, 2026-12-08) | Paths adapted to `src/features/game/`; move-pair effect selection (§5); final-round hold extended to Play again / Return to setup (§6, AC-10); focus restoration and screen-reader rules (§8, AC-16); reuse of `RoundFeedback` (no result badge); existing `Round.id` (§7); six approved SVGs (§4.1); implementation order RPS-010 → RPS-011 (§15); G-3 completed. Status unchanged: DRAFT – Pending PO Approval. |
| V1.0 (PO approval, 2026-12-08) | PO approved the specification as Implementation Baseline: G-1 Met (§16); file moved from `implementation/drafts/` to `implementation/active/`; PO approval record added (§18). Technical requirements in §1 – §15 unchanged. G-4 not granted. |
| V1.0 (PO clarification, 2026-12-08) | PO acceptance review: clarification A-5 of §8 / AC-16 (conditional focus restoration) added to §18. Clarifies the existing requirement; scope and §1 – §15 text unchanged. |
| V1.0 (status correction, 2026-12-08) | Authorization status updated after implementation and PO acceptance: header, §16 (G-4) and the §18 closing statement and footer now record G-4 GRANTED, implementation COMPLETED and PO acceptance ACCEPTED. Technical requirements §1 – §15 and records A-1 – A-5 unchanged. |

## 18. PO Approval Record (2026-12-08)

The PO approved this specification as the RPS-011 Implementation Baseline and confirmed the following points raised by the implementation readiness review. They confirm or clarify the existing requirements; they do not change scope.

| ID | PO decision | Relates to |
|---|---|---|
| A-1 | Battle-effect duration default is **700 ms** (the 500–800 ms range in §3 remains the permitted tolerance). The reveal stays at exactly 3.0 s; the Result stage (result, score, announcement and any held final-round MatchResult and post-match actions) begins when the battle effect ends — 3.7 s with the default. | §3, §6, AC-02, AC-09, AC-10 |
| A-2 | The `GameHeader` match-status badge and the `PlayArea` move labels are held at their settled values until the reveal/Result stage, so neither the moves nor whether the round ended the match is revealed early. Achieved in the presentation wiring; `GameHeader` is reused unchanged. | §3, §4.2, AC-04 |
| A-3 | Tests may accelerate presentation time with fake timers (Vitest) and Playwright `page.clock`, without Playwright or Vitest configuration changes. | §13 |
| A-4 | `.gitattributes` rule `public/images/rps-011/*.svg -text` is approved so the copied SVGs keep their approved bytes (CRLF) in Git. | §4.1 |
| A-5 | *PO clarification at acceptance review, 2026-12-08.* Focus restoration after a completed presentation while the match is still in progress: focus returns to the move button the player used **only** if focus is on `document.body` (lost when the button was disabled) or still inside the move-selection group. Focus the user deliberately moved outside the move-selection group is preserved and not taken. If the match has ended, existing focus behaviour is preserved. A presentation cancelled by Abandon or End does not restore focus. | §8, AC-16 |

G-4 (source implementation authorization) was subsequently **GRANTED**; the implementation is **COMPLETED** and **PO ACCEPTED** (2026-12-08).

---

**End of RPS-011 Implementation Specification V1.0 — APPROVED, Implementation Baseline (G-4 granted; implementation completed; PO accepted)**
