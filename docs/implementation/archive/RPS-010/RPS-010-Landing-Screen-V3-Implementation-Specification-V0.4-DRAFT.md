# RPS ARENA — RPS-010 Landing Screen V3 Implementation Specification

| Field | Value |
|---|---|
| Document ID | RPS-010-SPEC |
| Version | **V0.4 DRAFT** |
| Status | **DRAFT — for final Product Owner approval. Product direction PO APPROVED; implementation NOT authorized.** |
| Supersedes | Nothing until approved. V0.2 and V0.3 DRAFT are retained unchanged. |
| Basis | V0.3 DRAFT; `docs/reviews/RPS-010-V0.2-Independent-Verification-Report.md`; PO decision update on V0.3 (OP-01 – OP-12, UX-01 – UX-08, UX principle) |
| Phase | Phase 1 — Computer Mode |
| Repository baseline | `main` @ `a02ffb0` |
| Visual authority | `docs/design/approved/landing-screen-v3/` — `landing-v3-desktop.png` (1672 × 941), `landing-v3-mobile.png` (941 × 1672), `README.md` |
| Rules authority | `docs/specifications/S1.1-Game-Domain-Specification-V1.0.1.md` (FROZEN) |
| Implementation authority (once approved) | This specification, for RPS-010 scope only (OP-12 waiver) |

### Status vocabulary

`CONFIRMED` (source/document evidence) · `PO APPROVED` · `OPEN` (PO confirmation required) · `MISSING` · `RECOMMENDATION` (proposal; becomes approved only if the PO approves this document without amending it).

---

## 0. Governing UX Principle (PO APPROVED)

> **Minimize user interactions. A new user should be able to start playing with one click. Do not force users to configure settings, navigate unnecessary screens, or confirm actions before playing. When two implementations satisfy the same requirements, prefer the one requiring fewer user actions.**

Every requirement below has been checked against this principle (see §17 consistency review).

## 0.1 Scoped waiver for missing documents (OP-12 — PO APPROVED)

The following documents remain absent from the repository: Master Implementation Roadmap (v1.1 cited), RPS-002, RPS-003, S1.4.1 Game UI Integration Specification, Landing V3 design tokens, typography, colour, motion and production-asset specifications.

For **RPS-010 only**, the PO waives them under these conditions:

1. Frozen S1.1 V1.0.1 remains authoritative for game rules.
2. The approved RPS-010 specification is the implementation authority for this scope.
3. No Engine, AI, Controller, game-rule or Online Multiplayer change is permitted.
4. Missing documents are **not** reconstructed from assumptions or treated as approved requirements. Where a value is needed (e.g. colours), it is taken from PO-approved artefacts — the V3 references or the PO-approved production assets (OP-11) — never invented.
5. The waiver does not apply to any other project work.

---

## 1. Scope and Screen Boundaries

In scope: **Landing**, **Help dialog**, **Game Options** view, Home-return behaviour, entry-flow defaults, and the "Back to Home" label.

Out of scope: Engine, AI, Controller, types, rules, scoring, lifecycle, authentication, Online Multiplayer, leaderboard, statistics, settings, persistence, dependencies, configuration.

| Screen | Source | RPS-010 change | Authority |
|---|---|---|---|
| Landing | New | Implement per V3 references | PO APPROVED |
| Help | New | Compact in-app overlay/dialog opened from Landing | OP-03 PO APPROVED |
| Game Options | Existing `MatchSetup` | Dedicated view (not modal); existing structure and styling retained; minimal adjustments only; H1 "Game Options"; defaults preselected; Back to Home | Q2, OP-04, OP-07, UX-03 |
| Start-failure card (`game-screen.tsx:17`) | Existing | Button label "Back to Home"; destination Landing | OP-08, Q5 |
| Gameplay | Existing | **None**; gameplay H1 "Rock, Paper, Scissors" unchanged | Q6, OP-07 |
| Result | Existing | **Only** the return button label → "Back to Home"; destination Landing | Q6 with PO-approved exception OP-08; Q5 |

---

## 2. Existing UI Architecture (CONFIRMED)

### 2.1 Render tree

```text
src/app/layout.tsx          metadata title "Rock, Paper, Scissors" (:5)
└─ src/app/page.tsx         Home → <GameScreen />
   └─ game-screen.tsx       "use client"; useGameController()
      ├─ phase === "setup"  → <MatchSetup>                               (:12)
      ├─ no match (error)   → "Unable to start the match" + <GameActions> (:17)
      └─ match present      → gameplay components | <MatchResult>, <GameActions>
```

### 2.2 Controller facts relied on (no change)

| Fact | Evidence |
|---|---|
| No landing phase | `use-game-controller.ts:16` |
| Hook signature `useGameController(initialSetup = { mode: null, difficulty: null })` — initial setup is an **existing parameter** | `:271-272` |
| `createGameController(…, initialSetup)` copies it into setup | `:97-100` |
| `setSetup()` rejected only while `in_progress` | `:168` |
| `startMatch()` requires no match or `ready`, and non-null mode/difficulty | `:175-176` |
| Sequential calls in one handler see latest state (closure) | `:98`, `:274-276` |
| `returnToSetup()` clears match and **retains setup** | `:250-257` |
| `replay()` reuses current setup | `:228-249` |
| Default values in source today: none (`null`, `null`) | `:97`, `:271` |

### 2.3 UI facts relied on

| Fact | Evidence |
|---|---|
| Options H1 "Rock, Paper, Scissors", id `setup-heading` | `match-setup.tsx:41-46` |
| Gameplay H1 "Rock, Paper, Scissors" | `game-header.tsx:4` |
| Radios are controlled by `mode`/`difficulty` props; Start disabled when either is null | `match-setup.tsx:74, 113, 134` |
| Return button label "Return to setup" rendered in two places (terminal match; error with no match) | `game-actions.tsx:3` |
| Existing control sizes: `.primary-button`/`.secondary-button` `py-3`, `.text-button` `py-3`, `.move-button` `min-h-24`, `.choice-card` `p-4` | `globals.css:24-28` |
| No Help/Rules content exists | search of `src/` |
| No authentication code in `src/` | search of `src/` (UX-08) |

---

## 3. Approved Design Analysis

### 3.1 Elements

| # | Element | Phase 1 treatment |
|---|---|---|
| E1 | Background — Blue (Player) / Red (Computer) split, lightning, halftone, speed lines | Decorative |
| E2 | Brand badge "RPS ARENA" | Static brand element (Q8) |
| E3 | Utility icons — reference shows four (trophy, stats, help, gear) | **Help only** (Q4); others not rendered |
| E4 | Logo lockup "ROCK PAPER SCISSORS" | Artwork; carries Landing H1 "Rock Paper Scissors" (OP-07) |
| E5 | Blue scissors hand | Decorative; Player (Q7) |
| E6 | Red rock fist | Decorative; Computer (Q7) |
| E7 | PLAY NOW | Primary action — one-click start (UX-01) |
| E8 | GAME OPTIONS | Secondary action — opens Options view |
| E9 | Mode strip | Informational only (Q3) |
| E10 | Clouds, stars, sparkles | Decorative |

### 3.2 Colours

Sampled reference values (approximate, **not** tokens): Blue `#3491F7`, Red `#F4153D`, Yellow `#FDE319`, Navy `#022563`–`#031740`. Under OP-12 condition 4, final CSS colour values are taken from the PO-approved production assets (OP-11); until then the samples are for planning only.

### 3.3 Geometry (measured, % of reference frame, approximate)

**Desktop (1672 × 941):** Brand 5–29 % × 4–14 % · Help (reference position, 3rd icon) 87–92 % × 4–12 % · Logo 32–68 % × 3–53 % · Player hand 0–33 % × 17–60 % · Computer fist 70–100 % × 22–58 % · PLAY NOW 27–73 % × 57–73 % · GAME OPTIONS 36–64 % × 75–83 % · Mode strip 18–82 % × 85–96 %.

**Mobile (941 × 1672):** Brand 3–41 % × 2–7 % · Help (reference position) 75–85 % × 2–7 % · Logo 15–85 % × 9–37 % · Hands row 0–48 % / 52–100 % × 37–60 % · PLAY NOW 9–91 % × 61–71 % · GAME OPTIONS 20–80 % × 73–79 % · Mode strip 6–94 % × 81–92 %.

Help placement with three icons removed: right-aligned in the header row (`RECOMMENDATION`, confirmation item CI-01).

---

## 4. Functional Requirements

### 4.1 Entry flow and defaults

| ID | Requirement | Authority |
|---|---|---|
| FR-01 | The application opens on Landing. | PO APPROVED |
| FR-02 | Approved defaults: **mode = Single Round (`"single"`), difficulty = Normal (`"normal"`)**. | OP-01 |
| FR-03 | The default setup is supplied to the existing hook parameter: `useGameController({ mode: "single", difficulty: "normal" })` in `GameScreen`. The hook's own default (`null`, `null`, `:271`) and the Controller are **not** modified. | OP-01, UX-03; `:271-272` |
| FR-04 | PLAY NOW uses the current setup; any field that is null falls back to its approved default; then starts the match. Handler: `setSetup({ mode: setup.mode ?? "single", difficulty: setup.difficulty ?? "normal" })` followed by `startMatch()`. With FR-03, both fields are normally non-null; the fallback is retained as a defensive guarantee that `startMatch` is never called with null values. | OP-02 |
| FR-05 | PLAY NOW requires exactly one activation from Landing to start a match. No confirmation, configuration, Help or intermediate screen is shown. | UX-01, UX-02, UX-06 |
| FR-06 | Selections made in Game Options persist when returning to Landing, after a completed or abandoned match, and after Back to Home; PLAY NOW then uses them. (Controller retains setup: `:166-171`, `:253`.) | OP-02, UX-04 |
| FR-07 | Play again (`replay()`) is unchanged and uses the current setup. | `:228-249` |

### 4.2 Game Options

| ID | Requirement | Authority |
|---|---|---|
| FR-10 | GAME OPTIONS opens a dedicated view that replaces Landing in `<main>`; it is not a modal/dialog. | Q2 |
| FR-11 | Retain `MatchSetup` structure and styling (eyebrow, description, two fieldsets, choice cards, Start game button). Permitted minimal adjustments only: (a) H1 text "Game Options"; (b) a "Back to Home" action; (c) Bangers display font only where applied to the H1 (CI-03); (d) adjustments needed to meet OP-09 target size. No V3 restyle. | OP-04, OP-07 |
| FR-12 | Defaults (FR-02) appear preselected on first open; Start game is enabled immediately. The user is never required to re-select either field. | UX-03 |
| FR-13 | Radio semantics, `name`, `id`, `data-testid`, controlled props and the `!mode \|\| !difficulty` disabled rule are preserved (`match-setup.tsx:69, 108, 134`). | Regression |
| FR-14 | Start game from Options starts the selected configuration (existing behaviour). | CONFIRMED |
| FR-15 | Back to Home returns to Landing and keeps selections (FR-06). | OP-08 (see CI-02), UX-04 |

### 4.3 Help

| ID | Requirement | Authority |
|---|---|---|
| FR-20 | The Landing header shows one Help control; trophy, statistics and settings are not rendered. | Q4 |
| FR-21 | Help opens a compact in-app overlay/dialog over Landing. No separate view, no route change, no external link. | OP-03 |
| FR-22 | Closing Help (close button, Escape) returns to Landing with state unchanged and focus restored to the Help control. | OP-03 |
| FR-23 | Help never opens automatically and is never required before PLAY NOW. | UX-05 |
| FR-24 | Help content is concise and derived only from frozen S1.1 V1.0.1 (§10 below). | OP-03 |

### 4.4 Return to Home

| ID | Requirement | Authority |
|---|---|---|
| FR-30 | The existing return button reads **"Back to Home"** in both places it renders (`game-actions.tsx:3`: terminal match; start-failure card). | OP-08 |
| FR-31 | Every return path calls `returnToSetup()` and sets the UI entry view to Landing: result screen, start-failure card, and Options Back to Home. No path lands on Game Options. | Q5 |

### 4.5 Product naming

| ID | Requirement | Authority |
|---|---|---|
| FR-40 | Metadata title reflects RPS ARENA (`layout.tsx:5`). Exact string: "RPS ARENA" (CI-04). | Q8 |
| FR-41 | Headings: Landing H1 "Rock Paper Scissors"; Options H1 "Game Options"; Gameplay H1 unchanged "Rock, Paper, Scissors". | OP-07 |

---

## 5. Desktop Specification (≥ 768 px — CI-05)

| ID | Requirement |
|---|---|
| D-01 | Landing fills the viewport (`min-h-dvh`); no vertical scroll at 1280 × 720. |
| D-02 | Regions: Player (Blue) column · centre stack · Computer (Red) column; header row: brand left, Help right. |
| D-03 | Centre stack DOM and visual order: logo → PLAY NOW → GAME OPTIONS → mode strip. |
| D-04 | No decorative element intersects the bounding box of any interactive control (UX-07). |
| D-05 | Background full-bleed behind all content; split direction as reference. |
| D-06 | Mode strip: four segments in one row, icon left of label. |
| D-07 | The composition scales proportionally to the reference frame; it does not grow beyond the reference frame width (1672 CSS px); beyond that, it is centred and the background extends (CI-06). |
| D-08 | At heights below 720 px, all controls remain reachable without overlap; PLAY NOW stays within the initial viewport at 1024 × 768. |

## 6. Mobile Specification (< 768 px)

| ID | Requirement |
|---|---|
| M-01 | Single-column composition per §3.3; no horizontal overflow at 390 × 844. |
| M-02 | Header row: brand left, Help right. |
| M-03 | Logo ≈ 70 % of viewport width (derived). |
| M-04 | Hands row: Player left, Computer right. |
| M-05 | PLAY NOW ≈ 82 % width; GAME OPTIONS ≈ 60 % width (derived). |
| M-06 | Mode strip: four equal columns, icon above label. |
| M-07 | PLAY NOW fully visible without scrolling at 390 × 844 (UX-01). |

### 6.1 Breakpoint and tablet (Q10, OP-05)

- Breakpoint 768 px (PO APPROVED). `min-width: 768px` selects the desktop composition, so 768 px is desktop (CI-05).
- Tablet viewports (PO APPROVED): **768 × 1024**, **820 × 1180**, **1024 × 768**. Under CI-05 all three receive the desktop composition; the two portrait sizes are therefore the critical layout checks (R-10).

---

## 7. Component Integration Plan

### 7.1 Integration — Controller unchanged (CONFIRMED feasible)

`GameScreen` gains UI-only state while `phase === "setup"`:

```ts
type EntryView = "landing" | "options";   // Help is an overlay, not a view (OP-03)
const [entryView, setEntryView] = useState<EntryView>("landing");
const [helpOpen, setHelpOpen] = useState(false);
const game = useGameController({ mode: "single", difficulty: "normal" }); // FR-03
```

- `onPlayNow` → FR-04.
- `onOpenOptions` → `setEntryView("options")`.
- `onBackHome` (Options) → `setEntryView("landing")`.
- `onReturnToSetup` passed to `GameActions` → `game.returnToSetup(); setEntryView("landing"); setHelpOpen(false)` (FR-31).

### 7.2 Component table

| Component | Action | Evidence |
|---|---|---|
| `game-screen.tsx` | Modify: FR-03 initial setup; `EntryView`; Help state; handlers §7.1. | `:12`, `:17` |
| `match-setup.tsx` | Minimal modify: H1 "Game Options"; Back to Home button (new prop `onBackHome`); target-size adjustments if needed. Structure, styling, semantics and test IDs retained. | `:17-23, 41-46, 69, 108, 134` |
| `game-actions.tsx` | Modify **label text only**: "Return to setup" → "Back to Home" (both occurrences). Props, layout and other buttons unchanged. | `:3` |
| `landing/landing-screen.tsx` | New, presentational: props `onPlayNow`, `onOpenOptions`, `onOpenHelp`. | — |
| `landing/landing-background.tsx`, `character-hand.tsx` | New, decorative. | — |
| `landing/brand-badge.tsx` | New, static. | — |
| `landing/landing-logo.tsx` | New; H1 "Rock Paper Scissors" (visually represented by logo artwork). | OP-07 |
| `landing/play-now-button.tsx`, `game-options-button.tsx`, `help-button.tsx` | New, native `<button>`. | — |
| `landing/mode-strip.tsx` | New, display-only list. | Q3 |
| `landing/help-dialog.tsx` | New: compact dialog (§9 AX-20 – AX-25). | OP-03 |
| `globals.css` | Add Landing-only tokens (values per §3.2 rule); existing classes unchanged except target-size adjustments if required (§9 AX-08). | — |
| `layout.tsx` | Metadata title (FR-40); register Bangers via `next/font/local` and expose as a CSS variable for Landing display text. | OP-10, Q8 |
| Font file location | `src/app/fonts/` (`RECOMMENDATION`, matches Next docs example "`fonts` inside the `app` directory") with the OFL licence text alongside. | `node_modules/next/dist/docs/app/api-reference/components/font.md:108` |
| `game-header.tsx`, `scoreboard.tsx`, `play-area.tsx`, `round-feedback.tsx`, `move-selection.tsx`, `match-result.tsx` | **No change.** | Q6 |
| `engine/*`, `ai/*`, `controllers/*`, `types/*` | **No change.** | OP-12 condition 3 |

### 7.3 Technical notes (CONFIRMED)

- `next/image`: use `preload` for the LCP element; `priority` is deprecated in Next.js 16.
- `next/font/local` accepts `.woff2` and `.ttf` sources (Next docs `font.md:108-110, 975`). The Bangers source in `google/fonts` is distributed as `Bangers-Regular.ttf`; using TTF directly avoids adding a conversion tool. Format choice: CI-07.
- jsdom 29.1.1 (installed) provides `HTMLDialogElement` without `showModal()`/`close()` (`node_modules/jsdom/lib/jsdom/living/nodes/HTMLDialogElement-impl.js`). If a native modal `<dialog>` is used, component tests require a test-only stub and focus/inert/Escape behaviour must be verified in Playwright. A React-controlled `role="dialog"` element is the alternative. Either satisfies OP-03; the choice is an implementation decision recorded at implementation review (no dependency either way).

---

## 8. Interaction Mapping

| UI element | Behaviour | Existing function | Status |
|---|---|---|---|
| **PLAY NOW** | One activation starts a match with current setup or defaults (FR-04). | `setSetup` → `startMatch` (`:166-191`) | PO APPROVED (Q1, OP-01, OP-02) |
| **GAME OPTIONS** | Opens Options view with current/default selection preselected. | `MatchSetup` | PO APPROVED (Q2, OP-04, UX-03) |
| Options → Start game | Starts selected configuration. | `startMatch` | CONFIRMED |
| Options → Back to Home | Landing; selections kept. | — | PO APPROVED (Q5, UX-04); label CI-02 |
| Mode strip | Display-only. | — | PO APPROVED (Q3) |
| Help | Opens compact dialog; Close/Escape returns to Landing. | — | PO APPROVED (Q4, OP-03) |
| Brand badge | Static. | — | PO APPROVED (Q8) / RECOMMENDATION (non-interactive) |
| Result → Back to Home | `returnToSetup()` + Landing. | `:250-257` | PO APPROVED (Q5, OP-08) |
| Start-failure → Back to Home | `returnToSetup()` + Landing. | `game-screen.tsx:17` | PO APPROVED (Q5, OP-08) |
| Play again | Unchanged. | `:228-249` | CONFIRMED |
| Gameplay controls | Unchanged. | — | Q6 |

---

## 9. Accessibility Requirements (Q12 — WCAG 2.2 AA; OP-09)

| ID | Requirement | SC |
|---|---|---|
| AX-01 | One `<h1>` per view: Landing "Rock Paper Scissors"; Options "Game Options"; Gameplay unchanged. | 1.3.1, 2.4.6 |
| AX-02 | `<main>` landmark; header row in `<header>`. | 1.3.1 |
| AX-03 | Decorative layers `alt=""` / `aria-hidden="true"`. | 1.1.1 |
| AX-04 | Native `<button>` for PLAY NOW, GAME OPTIONS, Help, Close, Back to Home; Help and Close have accessible names. | 2.1.1, 4.1.2 |
| AX-05 | Landing focus order: Help → PLAY NOW → GAME OPTIONS. No element is auto-focused on load. Mode strip not focusable. | 2.4.3 |
| AX-06 | Visible focus indicator with ≥ 3:1 contrast on blue, red, yellow and navy. | 2.4.7, 1.4.11 |
| AX-07 | Focused controls never hidden by decorative layers (UX-07). | 2.4.11 |
| AX-08 | **All interactive controls in RPS-010 scope ≥ 44 × 44 CSS px** (OP-09, exceeds AA 2.5.8). Existing gameplay/result controls are measured as a regression check; if any is below 44 × 44, report to the PO rather than restyle (Q6). | 2.5.8 (+ OP-09) |
| AX-09 | Text contrast ≥ 4.5:1 (≥ 3:1 large); no small text directly on blue/red fields; recheck with final asset colours. | 1.4.3 |
| AX-10 | Mode strip exposes no button/radio semantics or selected state. | 4.1.2 |
| AX-11 | No animation required; any motion respects `prefers-reduced-motion`. | 2.2.2 |
| AX-12 | Reflow at 320 CSS px; text resize to 200 %. | 1.4.10, 1.4.4 |
| AX-13 | Help appears on Landing only, in a consistent position. | 3.2.6 |
| AX-14 | Gameplay live regions unchanged. | 4.1.3 |
| AX-20 | Help dialog: `role="dialog"` (or native `<dialog>`), `aria-modal="true"`, labelled by its heading. | 4.1.2 |
| AX-21 | On open, focus moves into the dialog; Tab is contained within it; background is inert. | 2.4.3 |
| AX-22 | Escape and the Close button close the dialog; focus returns to the Help button. | 2.1.2 |
| AX-23 | Dialog content reflows at 320 px and scrolls internally if needed; Close stays reachable. | 1.4.10 |
| AX-24 | Close button ≥ 44 × 44. | OP-09 |
| AX-25 | Help text uses the body font (Bangers is display-only) and meets 1.4.3. | 1.4.3 |

---

## 10. Help Content (OP-03 — derived from frozen S1.1 V1.0.1 only)

Dialog heading: "Help" (CI-08). Proposed content (verbatim-derived, no new rules):

| Section | Text | Source |
|---|---|---|
| Moves | Rock beats Scissors. Scissors beats Paper. Paper beats Rock. Same move is a draw. | S1.1 §8.1 |
| Single Round | One round decides the match. | S1.1 §2, §8.2; `match-setup.tsx:5` |
| Best of 3 | First to 2 wins. | S1.1 §8.3; `match-setup.tsx:6` |
| Best of 5 | First to 3 wins. | S1.1 §8.4; `match-setup.tsx:7` |
| Endless | Play until you end the match. | S1.1 §8.5; `match-setup.tsx:8` |
| Draws | Draws do not count as wins. | S1.1 §8.3–8.4 |
| Difficulty | Difficulty changes how the Computer plays; it does not change scoring or match-ending rules. | S1.1 §2 |

No external links, statistics, leaderboard or Online references.

---

## 11. Acceptance Criteria

### 11.1 UX acceptance criteria (PO APPROVED)

| ID | Criterion | Verification |
|---|---|---|
| UX-01 | From a fresh load, one activation of PLAY NOW starts a match (phase active, `mode = "single"`, `difficulty = "normal"`). | Component (real controller) + E2E desktop, mobile, tablet |
| UX-02 | No mode or difficulty selection is required before starting (PLAY NOW and Options → Start game both work with no selection made). | Component |
| UX-03 | Game Options shows Single Round and Normal checked on first open; Start game is enabled. | Component + E2E |
| UX-04 | After selecting e.g. Best of 5 / Hard in Options, Back to Home then PLAY NOW starts Best of 5 / Hard; selection also persists after a finished match and Back to Home. | Component |
| UX-05 | Help never opens automatically; with Help closed or never opened, PLAY NOW still starts in one activation; closing Help leaves Landing state unchanged. | Component + E2E |
| UX-06 | No confirmation or intermediate screen appears between PLAY NOW activation and the active match. | Component + E2E |
| UX-07 | No decorative element intersects the bounding box of PLAY NOW, GAME OPTIONS or Help at any tested viewport. | Playwright (bounding boxes) |
| UX-08 | No login/account UI or authentication request exists in the Landing/Options/Help/Gameplay flow. | Component + code inspection |

### 11.2 Functional acceptance criteria

| ID | Criterion | Verification |
|---|---|---|
| AC-01 | First load shows Landing; header has brand and exactly one utility control (Help); no trophy/statistics/settings controls in the DOM. | Component + E2E |
| AC-02 | Desktop order per D-03; no vertical scroll at 1280 × 720. | Playwright |
| AC-03 | Mobile: no horizontal overflow; PLAY NOW fully in viewport at 390 × 844. | Playwright |
| AC-04 | PO visual sign-off of desktop and mobile against the references. | PO review |
| AC-05 | PLAY NOW implements FR-04: current selection when set, defaults otherwise; `startMatch` never called with null. | Component (real controller) |
| AC-06 | Options is a view, not a dialog: the Options container has no `role="dialog"`/`aria-modal` and Landing is not rendered while Options is shown. (The Help dialog is excluded from this check.) | Component |
| AC-07 | Mode strip has no interactive role, is not focusable, and clicking it does not change setup. | Component |
| AC-08 | All 4 modes × 3 difficulties start from Options with matching `mode`/`difficulty`. | Parameterised component |
| AC-09 | Gameplay and result behaviour unchanged (round feedback, End match, Abandon, Retry, Play again); only the return label changes to "Back to Home". | Existing + updated tests |
| AC-10 | Keyboard-only: Landing → PLAY NOW → play a move; Landing → Options → Start game → play a move; Landing → Help → Escape → focus on Help. | Component + E2E |
| AC-11 | AX-01 – AX-25 verified against WCAG 2.2 AA plus OP-09. | Automated + manual |
| AC-12 | No diff in `src/features/game/engine/`, `ai/`, `controllers/`, `types/`, `package.json`, lockfiles, `next.config.ts`, `playwright.config.ts`, `vitest.config.ts`. | `git diff --stat` |
| AC-13 | `npm run lint`, `npm run test`, `npm run build`, Playwright desktop + mobile projects and tablet spec-level viewports pass. | Command output |
| AC-14 | Updated tests keep the intent of every prior assertion; none deleted or weakened. | Test diff review |
| AC-15 | Back to Home from the result screen, the start-failure card and Options all show Landing. | Component + E2E |
| AC-16 | Help opens as a dialog from Landing, contains only §10 content, has no external links, and closes via Close and Escape returning focus to Help. | Component + Playwright |
| AC-17 | At 768 × 1024, 820 × 1180 and 1024 × 768 (spec-level viewports): no horizontal overflow; PLAY NOW, GAME OPTIONS and Help visible and not obscured; composition per CI-05. | Playwright |
| AC-18 | All RPS-010 interactive controls measure ≥ 44 × 44 CSS px at every tested viewport. | Playwright (bounding boxes) |
| AC-19 | Bangers is loaded via `next/font/local` from a repository file with its OFL licence present; no synthetic italic (`font-style: italic`/`oblique` or skew) is applied to Bangers text. | Code inspection + build |

---

## 12. Regression Test Impact (updated)

| Test | Change required (no weakening) |
|---|---|
| `tests/unit/game-ui-components.test.tsx:15-31` | Begin on Landing → GAME OPTIONS; existing radio clicks still pass (already-checked defaults stay checked); keep all assertions. Add UX-01/UX-03 tests separately. |
| `tests/e2e/game-ui.spec.ts:3-46` | Navigate via GAME OPTIONS; `:38, :41` `/return to setup/i` → `/back to home/i` (OP-08); `:44` heading "Rock, Paper, Scissors" → Landing heading "Rock Paper Scissors" (OP-07, Q5). |
| `tests/e2e/game-ui.spec.ts:48-100` | Navigate via GAME OPTIONS; add overflow checks for Landing and Options. |
| New E2E | Tablet checks via `test.use({ viewport })` / `page.setViewportSize()` (OP-06); one-click start (UX-01); Help dialog (AC-16). |
| `tests/e2e/playwright-config.smoke.spec.ts` | Unchanged (no new project — OP-06). |
| Controller / AI / Engine tests | Unchanged. |

---

## 13. Asset and Typography Requirements

### 13.1 Production artwork (OP-11 — PO APPROVED process)

Separate production assets are prepared from Landing V3; **PO must review and approve them before source integration**. Reference PNGs are not sliced.

| Asset | Purpose | Variants | Derived size at reference scale (RECOMMENDATION) | Format (RECOMMENDATION) |
|---|---|---|---|---|
| A-01 Background | Decorative | Desktop landscape ≈ 1.78:1; mobile portrait ≈ 0.56:1 | full frame | SVG/WebP or CSS |
| A-02 Logo lockup | Landing H1 artwork | desktop/mobile | ≈ 600 × 470 / 660 × 470 | SVG; else WebP/PNG-alpha ≥ 2×; LCP `preload` |
| A-03 Player scissors hand (blue) | Decorative | desktop/mobile | ≈ 550 × 400 / 450 × 385 | SVG or PNG-alpha ≥ 2× |
| A-04 Computer rock fist (red) | Decorative | desktop/mobile | ≈ 500 × 340 / 450 × 385 | as A-03 |
| A-05 Brand badge | Brand | — | ≈ 400 × 95 / 385 × 85 | SVG with accessible text |
| A-06 Help icon | Q4 | — | rendered in ≥ 44 × 44 control | SVG |
| A-07 Play triangle, gear | Button icons | — | inline | SVG, `aria-hidden` |
| A-08 Strip icons | Informational | — | inline | SVG, `aria-hidden` |
| A-09 Clouds, stars, ticks | Decorative | — | — | SVG |

Asset producer and delivery format remain an execution matter for the asset gate (G-2); approval authority is the PO.

### 13.2 Typography (OP-10 — PO APPROVED)

| Item | Decision |
|---|---|
| Display font | **Bangers** — SIL OFL 1.1 (`google/fonts/ofl/bangers/METADATA.pb` `license: "OFL"`; `OFL.txt`), designer Vernon Adams, Regular 400 only |
| Slant | Use Bangers' built-in slant; no synthetic italic unless separately approved |
| Delivery | Local (`next/font/local`); file + licence committed with the implementation (font not installed in this task) |
| Usage | PLAY NOW, GAME OPTIONS, mode-strip labels, Options H1 (CI-03); body text, Help body and gameplay keep the existing font |

---

## 14. Prerequisite Gates and Implementation Sequence

### 14.1 Gates

| Gate | Item | Status |
|---|---|---|
| G-1 | PO final approval of this V0.4 (including confirmation items CI-01 – CI-08) | **Pending** |
| G-2 | Production assets (§13.1) prepared and **PO-approved** | **Pending** (OP-11) |
| G-3 | Bangers font file obtained from its licensed source with OFL text | Pending (part of asset preparation) |
| G-4 | Separate PO implementation authorization | **Pending** |
| — | Missing dependent documents | **Waived for RPS-010** (OP-12) |
| — | Product open points OP-01 – OP-12 | **Closed — PO APPROVED** |

### 14.2 Implementation sequence (after G-1 – G-4)

| Step | Work | Verification |
|---|---|---|
| 1 | Bangers via `next/font/local`; metadata title; Landing tokens from approved assets. | Lint, build |
| 2 | Landing presentational components and Help dialog. | Component tests (roles, names, order, dialog behaviour) |
| 3 | `GameScreen` integration: FR-03 initial setup, PLAY NOW (FR-04), `EntryView`, Help state, Back to Home on all paths. | Component tests with real controller (UX-01 – UX-06, AC-05, AC-15) |
| 4 | `MatchSetup` minimal adjustments; `GameActions` label. | Existing + updated tests |
| 5 | Desktop (≥ 768) and mobile (< 768) compositions; integrate approved assets. | Playwright desktop, mobile, tablet viewports |
| 6 | Update existing tests (§12) and add new ones (§11). | Full lint/test/build/Playwright |
| 7 | PO visual sign-off. | AC-04 |

---

## 15. Open Point Register

### 15.1 Resolved (PO APPROVED)

| OP | Decision |
|---|---|
| OP-01 | Defaults: Single Round + Normal |
| OP-02 | Current selection with default fallback |
| OP-03 | Help: compact in-app overlay/dialog; S1.1-based; no external link; close returns to previous view |
| OP-04 | Keep `MatchSetup` structure/styling; minimal adjustments; no V3 restyle |
| OP-05 | Tablet viewports 768 × 1024, 820 × 1180, 1024 × 768 |
| OP-06 | Spec-level Playwright viewports; no project/config change |
| OP-07 | H1s: Landing "Rock Paper Scissors"; Options "Game Options"; Gameplay unchanged |
| OP-08 | Return button label "Back to Home" |
| OP-09 | Minimum target 44 × 44 CSS px |
| OP-10 | Bangers; built-in slant; local delivery |
| OP-11 | Separate production artwork; PO approval before integration |
| OP-12 | Scoped waiver for RPS-010 |

### 15.2 Remaining Open Points

None at product-direction level.

### 15.3 Confirmation items (RECOMMENDATIONS — confirmed by PO approval of V0.4 unless amended)

| CI | Item | Recommendation | Basis |
|---|---|---|---|
| CI-01 | Help position after removing three icons | Right-aligned in header row | Derived from reference layout |
| CI-02 | Label of the Options back action | "Back to Home" (same as OP-08) | OP-08 consistency; fewer labels |
| CI-03 | Bangers on Options H1 | Apply (only typographic change to Options) | OP-04 "minimal adjustments to fit RPS ARENA" |
| CI-04 | Exact metadata title | "RPS ARENA" | Q8 |
| CI-05 | Breakpoint inclusivity | `min-width: 768px` = desktop composition, so all three approved tablet sizes use desktop composition | Q10 + Tailwind `md` semantics |
| CI-06 | Maximum composition width | Reference frame width 1672 CSS px, then centred | Reference frame |
| CI-07 | Bangers file format | TTF as distributed (no conversion tool needed) | Next docs `font.md:109, 975`; `google/fonts` distribution |
| CI-08 | Help dialog heading text | "Help" | Matches the control's name |

---

## 16. Risks

| ID | Risk | Mitigation |
|---|---|---|
| R-01 | Assets late or divergent | Gate G-2 |
| R-02 | CSS cannot reproduce logo | Logo as artwork (A-02) |
| R-03 | White text on blue fails contrast | AX-09 |
| R-04 | Heavy artwork slows load / delays PLAY NOW visibility | SVG/WebP, `preload` LCP only; UX-01 timing in E2E |
| R-05 | Existing tests break | §12, AC-14 |
| R-06 | Native `<dialog>` unsupported by jsdom `showModal()` | Test stub + Playwright verification (§7.3) |
| R-07 | Characters overlap controls at intermediate widths | UX-07, AC-17, AC-18 |
| R-08 | Waiver misread as approval of missing documents | §0.1 conditions; scope limited to RPS-010 |
| R-09 | An existing gameplay control is below 44 × 44 | Measure (AX-08); report to PO; do not restyle under Q6 |
| R-10 | Portrait tablets (768 × 1024, 820 × 1180) receive the landscape-oriented desktop composition | AC-17 explicit checks; PO visual review; CI-05 can be amended at approval |
| R-11 | Bangers lacks some glyphs or weights | Display use only; Regular 400 sufficient for approved labels |

---

## 17. Consistency Review (V0.3 → V0.4)

| # | V0.3 statement | Conflict with new decision | Resolution in V0.4 |
|---|---|---|---|
| 1 | AC-05 "Blocked until OP-01/OP-02" | OP-01/OP-02 decided | AC-05 defined (FR-04) |
| 2 | §5.1 `EntryView` could include `"help"` view | OP-03: overlay/dialog, not a view | `EntryView = "landing" \| "options"`; `helpOpen` state |
| 3 | AC-06 "no element with `role="dialog"`" | Help is now a dialog | AC-06 scoped to the Options container; Help excluded |
| 4 | Recommendation that Help be a full-screen view | OP-03 | Removed |
| 5 | `useGameController(initialSetup)` preselection flagged as changing Options behaviour | UX-03 requires preselection | Adopted as FR-03 |
| 6 | Options "visual treatment OPEN" | OP-04 | FR-11 minimal adjustments |
| 7 | Gameplay/Result "no change" (Q6) | OP-08 label change | Recorded as PO-approved exception limited to the label |
| 8 | AX-08 target ≥ 24 × 24 with 44 × 44 as recommendation | OP-09 | 44 × 44 required in scope; gameplay measured only (R-09) |
| 9 | AX-05 focus order without auto-focus statement | UX principle (no forced steps) | No auto-focus; PLAY NOW reachable second |
| 10 | Font OPEN, five candidates | OP-10 | Bangers only; AC-19 |
| 11 | Tablet sizes OPEN; config vs spec-level OPEN | OP-05, OP-06 | AC-17, §12 |
| 12 | Gate G-F (missing documents) | OP-12 waiver | Waived with conditions §0.1 |
| 13 | AC-10 keyboard path required Options first | UX principle | One-click keyboard path added first |
| 14 | E2E `:44` heading name OPEN | OP-07 | "Rock Paper Scissors" |
| 15 | Help content OPEN | OP-03 | §10, S1.1-derived |

No remaining V0.4 requirement requires a configuration step, confirmation screen or extra navigation before the first match.

---

## 18. Change Log

| Version | Change | Status |
|---|---|---|
| V0.1 | Initial technical analysis | Superseded |
| V0.2 | PO decisions Q1–Q12 | Reviewed |
| V0.3 DRAFT | Verification-report corrections; open points OP-01 – OP-12 | Reviewed by PO |
| **V0.4 DRAFT** | UX principle; OP-01 – OP-12 PO decisions; UX-01 – UX-08; FR set; Help dialog; defaults via existing hook parameter; Back to Home on all return paths; Bangers local; tablet viewports; scoped waiver; consistency review; confirmation items CI-01 – CI-08 | **DRAFT — for final PO approval** |

### Authorization boundary

The PO has approved the product direction, **not** implementation. This document does not authorize source changes, asset creation or integration, font installation, dependency or configuration changes, commits or pushes.

**END — V0.4 DRAFT. Awaiting final PO approval and separate implementation authorization.**
