# RPS ARENA — RPS-010 Landing Screen V3 Implementation Specification

| Field | Value |
|---|---|
| Document ID | RPS-010-SPEC |
| Version | V0.1 |
| Status | **Proposed — pending Product Owner approval. Not an implementation authorization.** |
| Phase | Phase 1 — Computer Mode |
| Repository baseline | `main` @ `a02ffb0` (Landing Screen V3 references committed) |
| Visual authority | `docs/design/approved/landing-screen-v3/` — `landing-v3-desktop.png` (1672 × 941), `landing-v3-mobile.png` (941 × 1672), `README.md` |
| Domain authority | `docs/specifications/S1.1-Game-Domain-Specification-V1.0.1.md` (FROZEN) — unchanged by this specification |
| Unavailable references | Master Implementation Roadmap v1.1; RPS-002 / RPS-003 definitions; S1.4.1 Game UI Integration Specification; any typography, colour-token or motion specification for V3 |

### Scope

In scope: the pre-match entry experience (Landing + Game Options) for Computer Mode, aligned with the approved V3 references, and its integration with existing setup/start behaviour.

Out of scope: Game Engine, AI, Controller, scoring, lifecycle, game rules, authentication, Online Multiplayer, leaderboard, persistence, dependency or configuration changes. Gameplay and result screens have **no approved V3 reference** and are not redesigned here (see Q6).

### Evidence conventions

- **Implemented** = verified in current source. **Proposed** = this specification. **Open** = requires a PO decision; not assumed.
- Colour values are sampled from the reference PNGs and are **approximate** (halftone texture, JPEG-like noise). They are not approved design tokens.

---

## 1. Existing UI Architecture (Implemented)

### 1.1 Route and render tree

```text
src/app/layout.tsx          RootLayout — <html lang="en">, metadata title "Rock, Paper, Scissors"
└─ src/app/page.tsx         Home → <GameScreen />
   └─ components/game-screen.tsx   "use client"; reads useGameController()
      ├─ phase === "setup"  → <MatchSetup>          (match-setup.tsx)
      ├─ no match (error)   → "Unable to start the match" card + <GameActions>
      └─ match present      → <GameHeader>, <Scoreboard>, <PlayArea>, <RoundFeedback>,
                              <MoveSelection> | <MatchResult>, error alert, <GameActions>
```

### 1.2 Controller contract used by the UI (must not change)

| Fact | Evidence |
|---|---|
| Phases: `setup \| active \| resolving \| feedback \| completed \| error` | `use-game-controller.ts:16` |
| Setup is `{ mode: GameMode \| null; difficulty: Difficulty \| null }` | `use-game-controller.ts:26-29` |
| `startMatch()` rejects when mode or difficulty is null (`INVALID_STATE_TRANSITION`) | `use-game-controller.ts:176` |
| Controller state lives in a closure (`let snapshot`), so sequential calls in one handler (e.g. `setSetup` then `startMatch`) see the latest state | `use-game-controller.ts:98`, `:274-276` |
| `useGameController(initialSetup)` accepts an initial setup without controller changes | `use-game-controller.ts:271-272` |
| `returnToSetup()` returns phase to `setup`, clears match, **keeps** setup | `use-game-controller.ts:250-257` |
| `replay()` restarts with the same setup | `use-game-controller.ts:228-249` |
| No landing/options phase exists; it is not a domain or controller concern | `use-game-controller.ts:16` |

### 1.3 Styling and assets

| Fact | Evidence |
|---|---|
| Tailwind 4 via `@import "tailwindcss"`; component classes `.game-shell`, `.game-card`, `.choice-card`, `.primary-button`, `.secondary-button`, `.text-button`, `.move-button`, `.game-badge` | `src/app/globals.css` |
| Palette is neutral slate; blue used only for focus outlines | `src/app/globals.css` |
| Font is Arial/Helvetica; no `next/font` usage | `src/app/globals.css`, `src/app/layout.tsx` |
| Move visuals are emoji (`✊ ✋ ✌`) | `move-selection.tsx` |
| `public/` contains only create-next-app SVGs; `public/icons` and `public/images` are empty | `public/` |
| One responsive layout using `sm:` breakpoints; no separate desktop/mobile layout | `match-setup.tsx`, `game-screen.tsx` |

### 1.4 Tests that touch the entry flow

| Test | Current assumption | Evidence |
|---|---|---|
| Component: "provides accessible setup controls…" | First render shows mode/difficulty radios | `tests/unit/game-ui-components.test.tsx:19-20` |
| E2E: "configures and plays a match…" | First page shows `label.choice-card`; after Return to setup a heading named "Rock, Paper, Scissors" is visible | `tests/e2e/game-ui.spec.ts:8, 17, 44` |
| E2E: "remains within the mobile viewport…" | First page shows `label.choice-card` | `tests/e2e/game-ui.spec.ts:63, 72` |

These tests **will need updating** because a Landing view precedes the setup controls. Updates must preserve every existing assertion's intent (no weakening).

---

## 2. Approved Design Analysis

### 2.1 Elements present in both references

| # | Element | Description | Nature |
|---|---|---|---|
| E1 | Background | Diagonal Blue (left) vs Red (right) split, yellow lightning divider, halftone dots, radial speed lines | Decorative |
| E2 | Brand badge | Navy pill, gold crown, "RPS ARENA", small star | Brand / possibly link |
| E3 | Utility icons | Four navy rounded-square buttons: trophy, bar chart, question mark, gear | Interactive (purpose undefined — Q4) |
| E4 | Logo lockup | "ROCK" (red), "PAPER" (yellow), "SCISSORS" (cyan) in 3D comic lettering, gold crown, yellow/orange burst, white cloud | Title / brand artwork |
| E5 | Blue character | Cartoon **scissors** hand, winking, blue star cuff, motion ticks | Decorative |
| E6 | Red character | Cartoon **rock** fist, determined face, red star cuff, motion ticks, puff cloud | Decorative |
| E7 | PLAY NOW | Large yellow glossy pill, red play triangle, navy italic bold text, burst rays | Primary action |
| E8 | GAME OPTIONS | Navy pill, white outline, gear icon, white italic bold text | Secondary action |
| E9 | Mode strip | Navy rounded bar, yellow outline, four segments: ⚡ Single Round · 👑 Best of 3 / 5 · ∞ Endless · 🎮 Play vs Computer | Interactive or informational — Q3 |
| E10 | Clouds, stars, sparkles | Bottom-corner clouds, scattered stars | Decorative |

Not present in either reference: difficulty selection, a Paper character, gameplay/result screens, any Online/login entry.

### 2.2 Approximate sampled colours (not approved tokens)

| Role | Sample | Location sampled (desktop) |
|---|---|---|
| Blue field | `#3491F7` | left background |
| Red field | `#F4153D` | right lower background |
| PLAY NOW yellow | `#FDE319` | button body |
| Navy (buttons, strip, badge) | `#022563` – `#031740` | GAME OPTIONS, brand badge |
| Outline / ink | near-black + white double stroke | all foreground elements |

### 2.3 Layout geometry (measured as % of reference frame, approximate)

**Desktop (1672 × 941, landscape):**

| Element | Horizontal | Vertical |
|---|---|---|
| Brand badge | 5 – 29 % | 4 – 14 % |
| Utility icons (4) | 74 – 98 % | 4 – 12 % |
| Logo lockup | 32 – 68 % (centred) | 3 – 53 % |
| Blue scissors hand | 0 – 33 % | 17 – 60 % |
| Red rock fist | 70 – 100 % | 22 – 58 % |
| PLAY NOW | 27 – 73 % (centred) | 57 – 73 % |
| GAME OPTIONS | 36 – 64 % (centred) | 75 – 83 % |
| Mode strip (4 segments, icon left of label) | 18 – 82 % (centred) | 85 – 96 % |

Composition: three columns — hands flank a central stack (logo → PLAY NOW → GAME OPTIONS → strip). Whole composition fits one viewport without scrolling.

**Mobile (941 × 1672, portrait):**

| Element | Horizontal | Vertical |
|---|---|---|
| Brand badge | 3 – 41 % | 2 – 7 % |
| Utility icons (4) | 51 – 97 % | 2 – 7 % |
| Logo lockup | 15 – 85 % | 9 – 37 % |
| Hands row (scissors left, fist right, facing each other) | 0 – 48 % / 52 – 100 % | 37 – 60 % |
| PLAY NOW | 9 – 91 % | 61 – 71 % |
| GAME OPTIONS | 20 – 80 % | 73 – 79 % |
| Mode strip (4 columns, icon above label) | 6 – 94 % | 81 – 92 % |

Composition: single column — header row → logo → hands row → PLAY NOW → GAME OPTIONS → strip.

### 2.4 README constraints

- Assets are **visual references**, not production UI components.
- Text and small icon details must be reviewed before treating artwork as final production artwork.
- No authorization to change rules, Engine, AI, Controller or Online scope.

---

## 3. Desktop Implementation Specification (Proposed)

| ID | Requirement |
|---|---|
| D-01 | Landing fills the viewport (`min-h-dvh`), no page scroll at ≥ 1280 × 720 (Playwright desktop project, `playwright.config.ts`). |
| D-02 | Three-region grid: left character column, centre stack, right character column; header row overlays the top (brand left, utilities right). Proportions follow §2.3 within ± 3 % of frame width. |
| D-03 | Centre stack order: logo (E4) → PLAY NOW (E7) → GAME OPTIONS (E8) → mode strip (E9). |
| D-04 | Characters (E5/E6) are positioned absolutely within their columns, may bleed off the outer edge as in the reference, and never overlap interactive controls' hit areas. |
| D-05 | Background (E1) is a full-bleed decorative layer behind all content; diagonal split direction and lightning position match the reference. |
| D-06 | Mode strip renders four segments in one row, icon left of a two-line label, with vertical dividers. |
| D-07 | Content is width-capped (proposal: centre stack max ≈ 760 px at 1672 px frame scale, scaling down proportionally) so wide monitors do not stretch buttons. Exact cap: Q10. |
| D-08 | At short landscape heights (< 720 px), elements scale down; controls stay fully visible and reachable. Exact behaviour: Q10. |

## 4. Mobile Implementation Specification (Proposed)

| ID | Requirement |
|---|---|
| M-01 | Single-column layout per §2.3 mobile; no horizontal overflow at 390 × 844 (existing check pattern, `tests/e2e/game-ui.spec.ts:48-100`). |
| M-02 | Header row: brand badge left, four utility buttons right, each ≥ 44 × 44 CSS px. |
| M-03 | Logo lockup centred, ≈ 70 % of viewport width. |
| M-04 | Characters in a row facing each other below the logo, lightning divider between them. |
| M-05 | PLAY NOW ≈ 82 % width; GAME OPTIONS ≈ 60 % width; both centred. |
| M-06 | Mode strip: four equal columns, icon above two-line label. |
| M-07 | On viewports taller than the reference ratio, extra space is distributed around the hands row; on shorter viewports the page may scroll vertically but PLAY NOW must remain visible without scrolling at 390 × 844. |
| M-08 | Mobile and desktop are **separate layout compositions** (not merely scaled), switched at a breakpoint. Proposed: Tailwind `md` (768 px) width breakpoint. Final breakpoint and tablet/landscape-phone handling: Q10. |

---

## 5. Component Reuse and Modification Plan (Proposed)

### 5.1 Integration point — no Controller change

`GameScreen` currently renders `MatchSetup` when `game.phase === "setup"` (`game-screen.tsx:12`). Proposed: add **local UI state** in `GameScreen`, used only while `phase === "setup"`:

```ts
type EntryView = "landing" | "options"; // UI-only; not a Controller phase
```

- `landing` → render `<LandingScreen>`; `options` → render `<MatchSetup>` (restyled).
- Rationale: the Controller has no landing concept (`use-game-controller.ts:16`) and must not change; navigation between Landing and Options is presentation state only.

### 5.2 Component table

| Component | Action | Evidence / reason |
|---|---|---|
| `game-screen.tsx` | **Modify**: add `EntryView` state; route setup phase to Landing or Options; wire PLAY NOW / GAME OPTIONS handlers to existing `game.setSetup` / `game.startMatch`. | `game-screen.tsx:12` |
| `match-setup.tsx` | **Modify styling only**: V3 visual treatment; add Back to Landing action. Keep radio semantics, `name`, `id`, `data-testid`, controlled props and Start disabled rule. | `match-setup.tsx:17-23, 69, 108, 134` |
| `landing/landing-screen.tsx` | **New**: composes E1–E10; receives `setup`, `onPlayNow`, `onOpenOptions`, (optionally) `onModeSelect`. Pure presentational. | — |
| `landing/landing-background.tsx` | **New**, decorative (`aria-hidden`). | — |
| `landing/brand-badge.tsx` | **New**. | — |
| `landing/utility-nav.tsx` | **New** — rendering depends on Q4. | — |
| `landing/landing-logo.tsx` | **New** — contains the page `<h1>`. | — |
| `landing/character-hand.tsx` | **New**, decorative; `variant: "blue-scissors" \| "red-rock"`. | — |
| `landing/play-now-button.tsx`, `landing/game-options-button.tsx` | **New**, native `<button>`. | — |
| `landing/mode-strip.tsx` | **New** — behaviour depends on Q3. | — |
| `globals.css` | **Modify**: add V3 tokens (`--rps-blue`, `--rps-red`, `--rps-yellow`, `--rps-navy`, outline) via `@theme`; keep existing classes so gameplay screens are unaffected. | `src/app/globals.css` |
| `layout.tsx` | **Possibly modify**: display font via `next/font` (built into Next; no new dependency) and metadata title. Both gated by Q8/Q9. | `src/app/layout.tsx` |
| `game-header.tsx`, `scoreboard.tsx`, `play-area.tsx`, `round-feedback.tsx`, `move-selection.tsx`, `match-result.tsx`, `game-actions.tsx` | **No change in RPS-010** (no approved reference — Q6). | — |
| `engine/*`, `ai/*`, `controllers/*`, `types/*` | **No change.** | AGENTS.md; S1.1 §14 |

### 5.3 Next.js usage notes (verified in installed `node_modules/next/dist/docs`)

- Use `next/image` for raster artwork; the LCP hero (logo or background) should use `preload` — **`priority` is deprecated in Next.js 16** (`app/api-reference/components/image.md` §priority).
- `next/font/local` or `next/font/google` self-hosts fonts with no new package. `next/font/google` downloads the font at **build time** (network at build). Choice: Q9.
- `next.config.ts` enables `cacheComponents`; `GameScreen` is already a client component, so no config change is expected.

---

## 6. Interaction Mapping

| UI element | Proposed behaviour | Existing function used | Status |
|---|---|---|---|
| **PLAY NOW** | Start a Computer match with the current setup. If mode or difficulty is null, behaviour per Q1. | `game.startMatch()` (`use-game-controller.ts:173-191`); null guard `:176` | **Open — Q1** |
| **GAME OPTIONS** | Switch `EntryView` to `options` (existing MatchSetup, restyled). | `MatchSetup` props (`match-setup.tsx:17-23`) | Proposed; view vs dialog: Q2 |
| Options → Start game | Unchanged: `game.startMatch()`; disabled until both chosen. | `match-setup.tsx:134` | Implemented |
| Options → Back | Return to `landing`, keeping selections. | `game.setup` persists (`use-game-controller.ts:166-171`) | Proposed |
| Mode strip — Single Round / Best of 3 / 5 / Endless | Informational **or** selects `setup.mode` via `game.setSetup`. "Best of 3 / 5" is one segment and cannot map to one `GameMode` without a sub-choice. | `game.setSetup` (`game-screen.tsx:12`) | **Open — Q3** |
| Mode strip — Play vs Computer | Indicates opponent type; Computer is the only Phase 1 opponent. | `opponentType: "computer"` (`use-game-controller.ts:182`) | Informational (proposed) |
| Utility: trophy / stats / help / settings | No existing feature. Leaderboard is Online-scope and not in Phase 1; stats need persistence the Controller does not have (memory-only) and S1.1 §13 excludes. Help and settings content is undefined. | — | **Open — Q4** |
| Brand badge | Static, or returns to Landing. | — | Open (minor) — Q4 |
| Difficulty | Not on Landing; only in GAME OPTIONS. | `match-setup.tsx` difficulty fieldset | Implemented (via Options) |
| After match: Return to setup | Controller returns phase to `setup`; UI shows `landing` or `options`. | `use-game-controller.ts:250-257` | **Open — Q5** |
| After match: Play again | Unchanged. | `use-game-controller.ts:228-249` | Implemented |

---

## 7. Asset Requirements

The reference PNGs are flattened, single-layer rasters at 1672 px maximum. Cropping them would produce non-transparent, low-resolution fragments with baked-in text — **not acceptable as production assets** (README: "not production UI components").

| Asset | Format (proposed) | Variants | Exists? |
|---|---|---|---|
| A-01 Background: blue/red split, halftone, speed lines, lightning | SVG or WebP; or CSS-generated (gradients + `radial-gradient` halftone) | Desktop landscape + mobile portrait | No |
| A-02 Logo lockup "ROCK PAPER SCISSORS" + crown + burst + cloud | SVG preferred; else WebP/PNG with alpha @2x | Single (scales) | No |
| A-03 Blue cuff scissors hand character | SVG / PNG alpha @2x | Desktop and mobile poses if different | No |
| A-04 Red cuff rock fist character | SVG / PNG alpha @2x | As above | No |
| A-05 Brand badge crown + star | SVG | — | No |
| A-06 Utility icons: trophy, bar chart, question, gear | SVG | — | No (needed only if Q4 keeps them) |
| A-07 Play triangle, gear (GAME OPTIONS) | SVG | — | No |
| A-08 Mode strip icons: lightning, crown, infinity, gamepad | SVG | — | No |
| A-09 Clouds, stars, motion ticks, sparkles | SVG | — | No |
| A-10 Display font for comic lettering (buttons, strip labels) | WOFF2 with licence, or Google Font | — | No — Q9 |
| A-11 Paper hand character | — | Not in references; needed only if gameplay is later restyled | No (out of RPS-010 scope) |

Source of production assets: **Q11**.

---

## 8. Accessibility Requirements (Proposed)

| ID | Requirement |
|---|---|
| AX-01 | Exactly one `<h1>` on Landing; accessible name "Rock Paper Scissors" (logo artwork with `alt` or visually hidden text). Options view keeps its `h1` (`match-setup.tsx:41-42`). |
| AX-02 | Landmarks: `<main>`; header row in `<header>`; utility buttons in `<nav aria-label="…">` if interactive. |
| AX-03 | Decorative layers (E1, E5, E6, E10) use `alt=""` / `aria-hidden="true"`. |
| AX-04 | All actions are native `<button>` elements reachable by Tab, activated by Enter/Space. Icon-only buttons have `aria-label`. |
| AX-05 | Focus order: brand → utilities → PLAY NOW → GAME OPTIONS → mode strip. |
| AX-06 | Visible focus indicator with ≥ 3:1 contrast on blue, red, yellow and navy (proposal: white + navy double ring). |
| AX-07 | Target size ≥ 44 × 44 CSS px for all controls. |
| AX-08 | Text contrast ≥ 4.5:1 (≥ 3:1 for large text). Approximate checks: navy on yellow ≈ 11:1 ✔; white on navy ≈ 14:1 ✔; white on red `#F4153D` ≈ 4.2:1 (large text only); **white on blue `#3491F7` ≈ 3.2:1 — fails for normal-size text**. Small text must not sit directly on the blue/red fields. |
| AX-09 | Mode and selection state never conveyed by colour alone. If the strip is selectable (Q3), use radio semantics (`role="radiogroup"` or native radios) with checked state announced. |
| AX-10 | Any motion (bursts, wiggles, speed lines) respects `prefers-reduced-motion: reduce`. The references are static; no animation is required. |
| AX-11 | 200 % zoom and 320 px width: no loss of content or function. |
| AX-12 | Existing live-region behaviour in gameplay is preserved (`round-feedback.tsx`, `match-result.tsx`). |

Conformance target (e.g. WCAG 2.2 AA) is not recorded in the repository: **Q12**.

---

## 9. Implementation Sequence (after approval)

| Step | Work | Verification |
|---|---|---|
| 1 | PO answers Q1–Q12; production assets (§7) delivered and committed under `public/images/landing/` and `public/icons/`. | Asset review against references |
| 2 | Add V3 tokens to `globals.css` (`@theme`); add display font if approved. | Lint, build |
| 3 | Build presentational Landing components (§5.2) with no Controller coupling. | Component tests: render, roles, names |
| 4 | Integrate `EntryView` in `GameScreen`; wire PLAY NOW / GAME OPTIONS / Back / mode strip per approved Q1–Q3. | Component tests using the real controller |
| 5 | Restyle `MatchSetup` to V3 without changing semantics or test IDs. | Existing radio/start tests |
| 6 | Desktop composition, then mobile composition at the approved breakpoint. | Playwright desktop + mobile |
| 7 | Update existing tests (§1.4) to navigate via Landing; add new tests (§10). | `npm run lint`, `npm run test`, `npm run build`, Playwright desktop + mobile |
| 8 | Visual comparison against both PNGs; PO review. | Screenshot review (manual or approved tooling) |

No step changes Engine, AI, Controller, types, rules, dependencies or configuration.

---

## 10. Acceptance Criteria

| ID | Criterion | Verification |
|---|---|---|
| AC-01 | First load shows Landing V3 with all elements E1–E10 approved for inclusion (per Q4). | Component + E2E |
| AC-02 | Desktop composition matches `landing-v3-desktop.png` layout and hierarchy (§2.3, ± 3 % position tolerance). | PO visual review |
| AC-03 | Mobile composition matches `landing-v3-mobile.png` layout and hierarchy. | PO visual review |
| AC-04 | No horizontal overflow at 1280 × 720 and 390 × 844; PLAY NOW visible without scroll at both. | Playwright |
| AC-05 | PLAY NOW behaves exactly as approved in Q1 and never calls `startMatch` with a null mode or difficulty. | Component test (real controller) |
| AC-06 | GAME OPTIONS opens setup; all four modes and three difficulties selectable; Start game starts the selected configuration. | Component + E2E |
| AC-07 | Mode strip behaves as approved in Q3. | Component test |
| AC-08 | All four modes × three difficulties can be started from the new entry flow, and the resulting match `mode`/`difficulty` equal the selection. | Component test (parameterised) |
| AC-09 | Gameplay, round feedback, End match, Abandon, Retry, Play again and Return to setup behave as before. | Existing + updated tests |
| AC-10 | Keyboard-only: Landing → Options → select → Start → play a move. | Component + E2E |
| AC-11 | AX-01 – AX-11 satisfied. | Automated role/name checks + manual contrast check |
| AC-12 | No diff in `src/features/game/engine/`, `ai/`, `controllers/`, `types/`, `package.json`, lockfiles or config files. | `git diff --stat` |
| AC-13 | `npm run lint`, `npm run test`, `npm run build` and Playwright desktop + mobile all pass in the worktree. | Command output |
| AC-14 | Updated existing tests keep the intent of every prior assertion; no test deleted or weakened. | Review of test diff |

---

## 11. Risks and Open Questions

### 11.1 Open questions (PO decision required; not assumed)

| ID | Question | Why it matters | Evidence |
|---|---|---|---|
| Q1 | What does PLAY NOW do when mode/difficulty are not yet chosen? (a) start with PO-defined defaults, (b) open GAME OPTIONS, (c) disabled until chosen. If (a), which defaults? | Controller rejects null setup | `use-game-controller.ts:176`; defaults possible via `:271` |
| Q2 | GAME OPTIONS as a full view (proposed) or a modal dialog? | A dialog needs focus trapping; no dialog component exists | `src/features/game/components/` |
| Q3 | Is the mode strip informational or selectable? If selectable, how are Best of 3 and Best of 5 chosen from one segment? | Four distinct `GameMode` values; strip shows three mode segments | `types/domain.ts` `GameMode` |
| Q4 | Trophy, stats, help, settings and brand badge: hide, show disabled, or implement (and with what content)? | Leaderboard is Online scope; stats need persistence the Phase 1 Controller lacks | `PROJECT_OVERVIEW.md`; `use-game-controller.ts` (memory-only); S1.1 §13 |
| Q5 | After a match, does Return to setup show Landing or Game Options? | Affects flow and E2E `:44` | `use-game-controller.ts:250-257` |
| Q6 | Should gameplay and result screens adopt V3 styling in this task, and against what reference? | No approved gameplay reference | `docs/design/approved/landing-screen-v3/` |
| Q7 | Is Blue = Player and Red = Computer? | Not stated in README; affects later gameplay colour mapping | README |
| Q8 | Product name in metadata/title: "RPS ARENA", "Rock Paper Scissors" or both? | `layout.tsx` title "Rock, Paper, Scissors" | `src/app/layout.tsx` |
| Q9 | Which display font, with which licence, via `next/font/local` or `next/font/google`? | Google option needs build-time network | Next docs `getting-started/fonts.md` |
| Q10 | Desktop/mobile breakpoint, tablet behaviour, short-landscape behaviour, wide-screen cap. | Separate layouts required; references define only two frames | `playwright.config.ts` |
| Q11 | Who supplies layered production artwork (§7), and in what format? | References cannot be cropped into production assets | README usage note |
| Q12 | Accessibility conformance target (e.g. WCAG 2.2 AA)? | Determines AX-08 thresholds | Not found in repository |

### 11.2 Risks

| ID | Risk | Mitigation |
|---|---|---|
| R-01 | Assets not available → implementation blocked or placeholder art diverges from approval. | Gate step 3 on Q11; if CSS placeholders are allowed, mark them as such. |
| R-02 | Reproducing the 3D comic logo in CSS/text will not match the reference. | Use approved logo artwork (A-02) with an accessible name. |
| R-03 | White text on the blue field fails contrast (≈ 3.2:1). | Keep text on navy/yellow surfaces, as the reference already does. |
| R-04 | Large raster artwork hurts load time (each reference PNG ≈ 2.2 MB). | SVG where possible; WebP via `next/image` with `preload` only for the LCP element. |
| R-05 | Existing tests break when Landing precedes setup. | Planned updates (§1.4, AC-14). |
| R-06 | PLAY NOW defaults or a selectable strip could be read as a product decision made by engineering. | Blocked on Q1/Q3. |
| R-07 | Decorative hands overlap buttons at intermediate widths. | AC-04 at both viewports; D-04 hit-area rule; Q10 breakpoints. |
| R-08 | Missing Roadmap v1.1 and RPS-002/003 definitions: readiness gates cannot be confirmed. | PO to provide or waive. |

---

**END — awaiting Product Owner approval. No implementation has been performed.**
