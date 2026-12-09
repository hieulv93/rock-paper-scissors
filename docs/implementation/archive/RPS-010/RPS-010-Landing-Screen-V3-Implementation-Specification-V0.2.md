# RPS ARENA — RPS-010 Landing Screen V3 Implementation Specification

| Field | Value |
|---|---|
| Document ID | RPS-010-SPEC |
| Version | V0.2 |
| Status | **Product decisions approved — implementation not authorized.** |
| Phase | Phase 1 — Computer Mode |
| Repository baseline | `main` @ `a02ffb0` (Landing Screen V3 references committed) |
| Visual authority | `docs/design/approved/landing-screen-v3/` — `landing-v3-desktop.png` (1672 × 941), `landing-v3-mobile.png` (941 × 1672), `README.md` |
| Domain authority | `docs/specifications/S1.1-Game-Domain-Specification-V1.0.1.md` (FROZEN) — unchanged by this specification |
| Unavailable references | Master Implementation Roadmap v1.1; RPS-002 / RPS-003 definitions; S1.4.1 Game UI Integration Specification; any typography, colour-token or motion specification for V3 |

### Scope

In scope: the pre-match entry experience (Landing + Game Options) for Computer Mode, aligned with the approved V3 references, and its integration with existing setup/start behaviour.

Out of scope: Game Engine, AI, Controller, scoring, lifecycle, game rules, authentication, Online Multiplayer, leaderboard, persistence, dependency or configuration changes. Gameplay and result screens retain the existing UI and are not redesigned in RPS-010 (PO decision Q6).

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
| E3 | Utility icon | One navy rounded-square Help button (question mark) | Interactive; Help content/behavior remains to be specified before implementation |
| E4 | Logo lockup | "ROCK" (red), "PAPER" (yellow), "SCISSORS" (cyan) in 3D comic lettering, gold crown, yellow/orange burst, white cloud | Title / brand artwork |
| E5 | Blue character | Cartoon **scissors** hand, winking, blue star cuff, motion ticks | Decorative |
| E6 | Red character | Cartoon **rock** fist, determined face, red star cuff, motion ticks, puff cloud | Decorative |
| E7 | PLAY NOW | Large yellow glossy pill, red play triangle, navy italic bold text, burst rays | Primary action |
| E8 | GAME OPTIONS | Navy pill, white outline, gear icon, white italic bold text | Secondary action |
| E9 | Mode strip | Navy rounded bar, yellow outline, four segments: ⚡ Single Round · 👑 Best of 3 / 5 · ∞ Endless · 🎮 Play vs Computer | Informational only; not selectable (PO approved) |
| E10 | Clouds, stars, sparkles | Bottom-corner clouds, scattered stars | Decorative |

Not present in either reference: difficulty selection, a Paper character, gameplay/result screens, any Online/login entry. The approved Phase 1 color mapping is Blue = Player and Red = Computer.

### 2.2 Approximate sampled colours (not approved tokens)

| Role | Sample | Location sampled (desktop) |
|---|---|---|
| Blue field | `#3491F7` | left background |
| Red field | `#F4153D` | right lower background |
| PLAY NOW yellow | `#FDE319` | button body |
| Navy (buttons, strip, badge) | `#022563` – `#031740` | GAME OPTIONS, brand badge |
| Outline / ink | near-black + white double stroke | all foreground elements |

### 2.3 Layout geometry (measured as % of reference frame, approximate)

**PO-approved identity mapping:** Blue side = Player; Red side = Computer. This mapping applies to Landing Screen V3 presentation only and does not authorize changes to game logic.

**Desktop (1672 × 941, landscape):**

| Element | Horizontal | Vertical |
|---|---|---|
| Brand badge | 5 – 29 % | 4 – 14 % |
| Help icon (1) | 94 – 98 % | 4 – 12 % |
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
| Help icon (1) | 91 – 97 % | 2 – 7 % |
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
| D-02 | Three-region grid: left character column (Blue / Player), centre stack, right character column (Red / Computer); header row overlays the top (brand left, Help right). Proportions follow §2.3 within ± 3 % of frame width. |
| D-03 | Centre stack order: logo (E4) → PLAY NOW (E7) → GAME OPTIONS (E8) → mode strip (E9). |
| D-04 | Characters (E5/E6) are positioned absolutely within their columns, may bleed off the outer edge as in the reference, and never overlap interactive controls' hit areas. |
| D-05 | Background (E1) is a full-bleed decorative layer behind all content; diagonal split direction and lightning position match the reference. |
| D-06 | Mode strip renders four segments in one row, icon left of a two-line label, with vertical dividers. |
| D-07 | Content is width-capped (proposal: centre stack max ≈ 760 px at 1672 px frame scale, scaling down proportionally) so wide monitors do not stretch buttons. Exact cap: refine during responsive implementation review against desktop/tablet evidence; do not exceed approved composition. |
| D-08 | At short landscape heights (< 720 px), elements scale down; controls stay fully visible and reachable. Validate with short-landscape and tablet viewport tests; retain all controls in reachable view. |

## 4. Mobile Implementation Specification (Proposed)

| ID | Requirement |
|---|---|
| M-01 | Single-column layout per §2.3 mobile; no horizontal overflow at 390 × 844 (existing check pattern, `tests/e2e/game-ui.spec.ts:48-100`). |
| M-02 | Header row: brand badge left, one Help button right, ≥ 44 × 44 CSS px. |
| M-03 | Logo lockup centred, ≈ 70 % of viewport width. |
| M-04 | Characters in a row facing each other below the logo, lightning divider between them. |
| M-05 | PLAY NOW ≈ 82 % width; GAME OPTIONS ≈ 60 % width; both centred. |
| M-06 | Mode strip: four equal columns, icon above two-line label. |
| M-07 | On viewports taller than the reference ratio, extra space is distributed around the hands row; on shorter viewports the page may scroll vertically but PLAY NOW must remain visible without scrolling at 390 × 844. |
| M-08 | Mobile and desktop are **separate layout compositions** (not merely scaled), switched at a breakpoint. Use 768 px as the approved starting breakpoint; test tablet widths and orientations explicitly. |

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
| `game-screen.tsx` | **Modify**: add `EntryView` state; route setup phase to Landing or Options; wire PLAY NOW to the verified default setup and `game.startMatch`; wire GAME OPTIONS to the full-screen setup view. | `game-screen.tsx:12` |
| `match-setup.tsx` | **Modify styling only**: V3 visual treatment; add Back to Landing action. Keep radio semantics, `name`, `id`, `data-testid`, controlled props and Start disabled rule. | `match-setup.tsx:17-23, 69, 108, 134` |
| `landing/landing-screen.tsx` | **New**: composes the approved Landing elements; receives `onPlayNow` and `onOpenOptions`. Mode strip is display-only; no `onModeSelect`. Pure presentational. | — |
| `landing/landing-background.tsx` | **New**, decorative (`aria-hidden`). | — |
| `landing/brand-badge.tsx` | **New**. | — |
| `landing/utility-nav.tsx` | **New** — renders only the Help action; Help destination/content must be defined before implementation. | Approved to retain Help only; behavior detail open |
| `landing/landing-logo.tsx` | **New** — contains the page `<h1>`. | — |
| `landing/character-hand.tsx` | **New**, decorative; `variant: "blue-scissors" \| "red-rock"`. | — |
| `landing/play-now-button.tsx`, `landing/game-options-button.tsx` | **New**, native `<button>`. | — |
| `landing/mode-strip.tsx` | **New** — display-only labels; no interactive behavior. | — |
| `globals.css` | **Modify**: add V3 tokens (`--rps-blue`, `--rps-red`, `--rps-yellow`, `--rps-navy`, outline) via `@theme`; keep existing classes so gameplay screens are unaffected. | `src/app/globals.css` |
| `layout.tsx` | **Possibly modify**: display font via `next/font` (built into Next; no new dependency) and metadata title. Product-facing title follows approved name RPS ARENA; font integration follows Q9. | `src/app/layout.tsx` |
| `game-header.tsx`, `scoreboard.tsx`, `play-area.tsx`, `round-feedback.tsx`, `move-selection.tsx`, `match-result.tsx`, `game-actions.tsx` | **No change in RPS-010** (no approved reference — Q6). | — |
| `engine/*`, `ai/*`, `controllers/*`, `types/*` | **No change.** | AGENTS.md; S1.1 §14 |

### 5.3 Next.js usage notes (verified in installed `node_modules/next/dist/docs`)

- Use `next/image` for raster artwork; the LCP hero (logo or background) should use `preload` — **`priority` is deprecated in Next.js 16** (`app/api-reference/components/image.md` §priority).
- `next/font/local` or `next/font/google` self-hosts fonts with no new package. `next/font/google` downloads the font at **build time** (network at build). Font choice requires licence verification before implementation.
- `next.config.ts` enables `cacheComponents`; `GameScreen` is already a client component, so no config change is expected.

---

## 6. Interaction Mapping

| UI element | Proposed behaviour | Existing function used | Status |
|---|---|---|---|
| **PLAY NOW** | Start a Computer match using the project-defined default mode and difficulty configuration. It must never call `startMatch` with null values. | `game.setSetup()` then `game.startMatch()` (`use-game-controller.ts:173-191`); initial setup support `:271-272` | **PO approved; exact default values must be verified in source. If no existing defaults are defined, stop and request PO clarification.** |
| **GAME OPTIONS** | Switch `EntryView` to `options` (existing MatchSetup, restyled) as a full-screen view, not a modal. | `MatchSetup` props (`match-setup.tsx:17-23`) | **PO approved** |
| Options → Start game | Unchanged: `game.startMatch()`; disabled until both chosen. | `match-setup.tsx:134` | Implemented |
| Options → Back | Return to `landing`, keeping selections. | `game.setup` persists (`use-game-controller.ts:166-171`) | Proposed interaction consistent with the approved entry flow; confirm no conflict during implementation review |
| Mode strip — Single Round / Best of 3 / 5 / Endless | Display-only labels; do not change `setup.mode`, do not behave as buttons or radios. | Visual reference | **PO approved: informational only** |
| Mode strip — Play vs Computer | Indicates opponent type; Computer is the only Phase 1 opponent. | `opponentType: "computer"` (`use-game-controller.ts:182`) | **Informational; PO approved** |
| Utility: Help | Retain only the Help icon. Statistics and Settings are not shown in Phase 1. Help content/destination must be defined before implementation; do not invent a destination. | Existing feature inventory to be inspected | **PO approved: Help only; behavior prerequisite remains** |
| Brand badge | Static brand identity element; no separate navigation behavior is required. | Visual reference | Proposed; no further PO decision required unless implementation discovers a navigation need |
| Difficulty | Not on Landing; only in GAME OPTIONS. | `match-setup.tsx` difficulty fieldset | Implemented (via Options) |
| After match: Return to setup | Return to Landing. | `use-game-controller.ts:250-257` | **PO approved** |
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
| A-06 Help icon | SVG | — | No (only utility icon retained by PO) |
| A-07 Play triangle, gear (GAME OPTIONS) | SVG | — | No |
| A-08 Mode strip icons: lightning, crown, infinity, gamepad | SVG | — | No |
| A-09 Clouds, stars, motion ticks, sparkles | SVG | — | No |
| A-10 Display font for comic lettering (buttons, strip labels) | WOFF2 with compatible licence; integrate using built-in `next/font` | — | No — select a suitable licensed comic-bold font before implementation (PO approved direction) |
| A-11 Paper hand character | — | Not in references; needed only if gameplay is later restyled | No (out of RPS-010 scope) |

Production artwork decision: **PO approved preparation of separate production assets based on Landing Screen V3**. The reference PNGs must not be sliced/cropped into production components. The asset creation workflow and review remain to be planned; no production artwork is included in this specification.

---

## 8. Accessibility Requirements (Proposed)

| ID | Requirement |
|---|---|
| AX-01 | Exactly one `<h1>` on Landing; accessible name "Rock Paper Scissors" (logo artwork with `alt` or visually hidden text). Options view keeps its `h1` (`match-setup.tsx:41-42`). |
| AX-02 | Landmarks: `<main>`; header row in `<header>`; utility buttons in `<nav aria-label="…">` if interactive. |
| AX-03 | Decorative layers (E1, E5, E6, E10) use `alt=""` / `aria-hidden="true"`. |
| AX-04 | All actions are native `<button>` elements reachable by Tab, activated by Enter/Space. Icon-only buttons have `aria-label`. |
| AX-05 | Focus order: brand (if interactive) → Help → PLAY NOW → GAME OPTIONS. The informational mode strip is not focusable. |
| AX-06 | Visible focus indicator with ≥ 3:1 contrast on blue, red, yellow and navy (proposal: white + navy double ring). |
| AX-07 | Target size ≥ 44 × 44 CSS px for all controls. |
| AX-08 | Text contrast ≥ 4.5:1 (≥ 3:1 for large text). Approximate checks: navy on yellow ≈ 11:1 ✔; white on navy ≈ 14:1 ✔; white on red `#F4153D` ≈ 4.2:1 (large text only); **white on blue `#3491F7` ≈ 3.2:1 — fails for normal-size text**. Small text must not sit directly on the blue/red fields. |
| AX-09 | Mode strip is informational only and must not expose button/radio semantics or a misleading selected state. |
| AX-10 | Any motion (bursts, wiggles, speed lines) respects `prefers-reduced-motion: reduce`. The references are static; no animation is required. |
| AX-11 | 200 % zoom and 320 px width: no loss of content or function. |
| AX-12 | Existing live-region behaviour in gameplay is preserved (`round-feedback.tsx`, `match-result.tsx`). |

**Conformance target: WCAG 2.2 AA (PO approved).** Verify contrast, keyboard operation, focus visibility, semantics, target sizes, zoom/reflow and reduced-motion behavior against this target.

---

## 9. Implementation Sequence (after approval)

| Step | Work | Verification |
|---|---|---|
| 1 | Confirm source-defined default mode/difficulty for PLAY NOW; define Help destination/content; prepare separate production assets (§7) under `public/images/landing/` and `public/icons/`. | PO decisions already recorded; verify defaults in source; asset review against references |
| 2 | Add V3 tokens to `globals.css` (`@theme`); add display font if approved. | Lint, build |
| 3 | Build presentational Landing components (§5.2) with no Controller coupling. | Component tests: render, roles, names |
| 4 | Integrate `EntryView` in `GameScreen`; PLAY NOW starts with verified project defaults; GAME OPTIONS opens full-screen setup; Back returns to Landing; mode strip remains informational. | Component tests using the real controller |
| 5 | Restyle `MatchSetup` to V3 without changing semantics or test IDs. | Existing radio/start tests |
| 6 | Desktop composition, then separate mobile composition; use 768 px as the approved starting breakpoint and test tablet widths/orientations. | Playwright desktop + mobile + tablet viewport matrix |
| 7 | Update existing tests (§1.4) to navigate via Landing; add new tests (§10). | `npm run lint`, `npm run test`, `npm run build`, Playwright desktop + mobile |
| 8 | Visual comparison against both PNGs; PO review. | Screenshot review (manual or approved tooling) |

No step changes Engine, AI, Controller, types, rules, dependencies or configuration.

---

## 10. Acceptance Criteria

| ID | Criterion | Verification |
|---|---|---|
| AC-01 | First load shows Landing V3 with approved elements; utility area contains Help only. | Component + E2E |
| AC-02 | Desktop composition matches `landing-v3-desktop.png` layout and hierarchy (§2.3, ± 3 % position tolerance). | PO visual review |
| AC-03 | Mobile composition matches `landing-v3-mobile.png` layout and hierarchy. | PO visual review |
| AC-04 | No horizontal overflow at 1280 × 720 and 390 × 844; PLAY NOW visible without scroll at both. | Playwright |
| AC-05 | PLAY NOW starts using the existing project-defined default mode and difficulty; never calls `startMatch` with null values. If defaults are absent/ambiguous, implementation is blocked pending PO clarification. | Component test (real controller) |
| AC-06 | GAME OPTIONS opens setup; all four modes and three difficulties selectable; Start game starts the selected configuration. | Component + E2E |
| AC-07 | Mode strip is informational only, has no interactive semantics, and does not mutate setup. | Component/accessibility test |
| AC-08 | All four modes × three difficulties can be started from the new entry flow, and the resulting match `mode`/`difficulty` equal the selection. | Component test (parameterised) |
| AC-09 | Gameplay, round feedback, End match, Abandon, Retry, Play again and Return to setup behave as before. | Existing + updated tests |
| AC-10 | Keyboard-only: Landing → Options → select → Start → play a move. | Component + E2E |
| AC-11 | AX-01 – AX-11 satisfy WCAG 2.2 AA target. | Automated role/name checks + manual contrast and keyboard review |
| AC-12 | No diff in `src/features/game/engine/`, `ai/`, `controllers/`, `types/`, `package.json`, lockfiles or config files. | `git diff --stat` |
| AC-13 | `npm run lint`, `npm run test`, `npm run build` and Playwright desktop + mobile all pass in the worktree. | Command output |
| AC-14 | Updated existing tests keep the intent of every prior assertion; no test deleted or weakened. | Review of test diff |

---

## 11. Risks and Open Questions

### 11.1 Product decisions recorded and remaining implementation prerequisites

The following Product Owner decisions were explicitly confirmed for RPS-010. They are binding for this specification; they do not authorize implementation.

| ID | PO decision | Specification consequence |
|---|---|---|
| Q1 | PLAY NOW starts with default configuration | Use existing source-defined default mode and difficulty. Do not invent defaults. Verify their exact values before implementation; if no clear defaults exist, stop and ask the PO. |
| Q2 | GAME OPTIONS is a full screen/view | Use `EntryView = "landing" | "options"`; no modal dialog. |
| Q3 | Mode Strip is informational only | No selection, click behavior, radio/button semantics or setup mutation. |
| Q4 | Keep Help only | Remove/hide Statistics and Settings utility icons; retain Help. Help destination/content must be defined before implementation and must not imply unapproved features. |
| Q5 | Return to setup goes to Landing | After `returnToSetup()`, set entry view to `landing`. |
| Q6 | Keep current Gameplay UI | Do not restyle gameplay or result screens in RPS-010. |
| Q7 | Blue = Player; Red = Computer | Apply to visual composition only; no game logic changes. |
| Q8 | Product name is RPS ARENA | Use RPS ARENA for product-facing brand/metadata naming; retain accessible descriptive page heading/name as needed. |
| Q9 | Comic-bold display font with suitable licence | Select and verify font licence before adding; no unlicensed font assets. |
| Q10 | 768 px breakpoint; test tablet | Use 768 px as initial desktop/mobile breakpoint; explicitly test tablet widths and orientations and adjust only with PO review if visual evidence requires. |
| Q11 | Prepare separate assets based on V3 | Create production-ready individual assets; do not crop the flattened reference PNGs. |
| Q12 | WCAG 2.2 AA | Acceptance criteria and accessibility checks target WCAG 2.2 AA. |

### 11.2 Remaining implementation prerequisites (not unresolved product direction)

| ID | Prerequisite | Why it matters | Required handling |
|---|---|---|---|
| P-01 | Exact default mode and difficulty values | PO approved default-config start, but this document does not establish the exact values. | Inspect current source and project-approved decisions. Use only clearly established defaults; otherwise pause and ask PO. |
| P-02 | Help content and destination | PO approved retaining Help, but did not specify its behavior/content. | Inspect existing help/rules content. If none exists, propose minimal in-scope help content for PO approval; do not invent external navigation. |
| P-03 | Production artwork creation and review | PO approved preparing separate V3 assets; individual production assets do not yet exist. | Prepare an asset plan and samples for PO review before integrating them. |
| P-04 | Font selection and licence evidence | Direction approved, exact font not selected. | Present candidate comic-bold font, source and licence evidence before adding it. |
| P-05 | Missing readiness authorities | Master Implementation Roadmap v1.1 and RPS-002/RPS-003 definitions are unavailable in the repository. | Obtain authoritative copies or explicit PO waiver before claiming readiness-gate completion. |
| P-06 | Missing S1.4.1 and V3 token/motion specifications | Not available in the repository baseline. | Do not infer their contents; proceed only using accessible approved references and this specification. |

### 11.3 Risks

| ID | Risk | Mitigation |
|---|---|---|
| R-01 | Production assets not available → implementation blocked or placeholder art diverges from approval. | Prepare separate assets and obtain PO visual review before integration. |
| R-02 | Reproducing the 3D comic logo in CSS/text will not match the reference. | Use approved logo artwork (A-02) with an accessible name. |
| R-03 | White text on the blue field fails contrast (≈ 3.2:1). | Keep text on navy/yellow surfaces, as the reference already does. |
| R-04 | Large raster artwork hurts load time (each reference PNG ≈ 2.2 MB). | SVG where possible; WebP via `next/image` with `preload` only for the LCP element. |
| R-05 | Existing tests break when Landing precedes setup. | Planned updates (§1.4, AC-14). |
| R-06 | Existing default configuration may be absent or ambiguous. | Verify source-defined defaults; do not invent values; escalate to PO if unclear. |
| R-07 | Decorative hands overlap buttons at intermediate widths. | AC-04 at both viewports; D-04 hit-area rule; Q10 breakpoints. |
| R-08 | Missing Roadmap v1.1 and RPS-002/003 definitions: readiness gates cannot be confirmed. | Obtain authoritative documents or explicit PO waiver; do not claim gates are satisfied. |

---

## 12. Change Log and Authorization Boundary

| Version | Change | Status |
|---|---|---|
| V0.1 | Initial technical analysis and proposed design implementation plan. | Superseded by V0.2 for PO decisions. |
| V0.2 | Incorporated all 12 Product Owner decisions supplied on 08 December 2026; clarified remaining implementation prerequisites and acceptance criteria. | Product decisions approved; **implementation not authorized**. |

### Authorization boundary

This document records Product Owner decisions and an implementation proposal only. It is **not permission to modify source code, create/replace production assets, install dependencies, commit, push, or change game behavior**. Claude Code must remain in read-only/specification mode until the Product Owner separately authorizes the next activity. Any readiness gate dependent on unavailable roadmap/decision documents remains unverified.

**END — V0.2 reviewed with PO decisions recorded. Awaiting separate authorization for the next activity.**
