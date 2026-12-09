# RPS ARENA — RPS-010 Landing Screen V3 Implementation Specification

| Field | Value |
|---|---|
| Document ID | RPS-010-SPEC |
| Version | **V0.3 DRAFT** |
| Status | **DRAFT — requires Product Owner review. Not approved. Implementation not authorized.** |
| Supersedes | Nothing until approved. V0.2 remains the current reviewed version. |
| Basis | V0.2 + `docs/reviews/RPS-010-V0.2-Independent-Verification-Report.md` (findings F-01 – F-18) |
| Phase | Phase 1 — Computer Mode |
| Repository baseline | `main` @ `a02ffb0` |
| Visual authority | `docs/design/approved/landing-screen-v3/` — `landing-v3-desktop.png` (1672 × 941), `landing-v3-mobile.png` (941 × 1672), `README.md` |
| Domain authority | `docs/specifications/S1.1-Game-Domain-Specification-V1.0.1.md` (FROZEN) — unchanged |
| Missing required documents | Master Implementation Roadmap (v1.1 cited); RPS-002; RPS-003; S1.4.1 Game UI Integration Specification; Landing V3 design tokens; typography, colour and motion specifications; production asset specification — all `MISSING – REQUIRED DOCUMENT` |

### Status vocabulary

`CONFIRMED` (source/document evidence) · `PO APPROVED` (Q1–Q12) · `OPEN` (PO confirmation required) · `MISSING` (document/evidence unavailable) · `RECOMMENDATION` (proposal, not approved).

### Scope

In scope: the pre-match entry experience for Computer Mode — **Landing**, **Game Options** (full-screen view) and **Help** (behaviour pending OP-03) — and their integration with existing setup/start/return behaviour.

Out of scope: Game Engine, AI, Controller, types, scoring, lifecycle, rules, authentication, Online Multiplayer, leaderboard, statistics, settings, persistence, dependency or configuration changes. **Gameplay and Result UI remain unchanged (Q6).**

### Screen boundaries (F-05, F-03)

| Screen | Owner | RPS-010 change |
|---|---|---|
| Landing | New | Implement per V3 references |
| Game Options | Existing `MatchSetup` | Full-screen layout (Q2) + Back action; visual treatment **OP-04** |
| Help | New (if approved) | **OP-03** |
| Start-failure card (`game-screen.tsx:17`) | Existing | No visual change; its "Return to setup" must land on Landing (Q5) |
| Gameplay (header, scoreboard, play area, feedback, moves, actions) | Existing | **None** (Q6) |
| Result (`match-result.tsx`, `game-actions.tsx`) | Existing | **None** visually (Q6); Return to setup destination becomes Landing (Q5); label **OP-08** |

---

## 1. Existing UI Architecture (CONFIRMED)

### 1.1 Route and render tree

```text
src/app/layout.tsx          RootLayout — <html lang="en">, metadata title "Rock, Paper, Scissors" (:5)
└─ src/app/page.tsx         Home → <GameScreen />
   └─ components/game-screen.tsx   "use client"; reads useGameController()
      ├─ phase === "setup"  → <MatchSetup>                           (:12)
      ├─ no match (error)   → "Unable to start the match" + <GameActions> (:17)
      └─ match present      → <GameHeader>, <Scoreboard>, <PlayArea>, <RoundFeedback>,
                              <MoveSelection> | <MatchResult>, error alert, <GameActions>
```

### 1.2 Controller contract used by the UI (must not change)

| Fact | Evidence |
|---|---|
| Phases: `setup \| active \| resolving \| feedback \| completed \| error`; no landing phase | `use-game-controller.ts:16` |
| Setup `{ mode: GameMode \| null; difficulty: Difficulty \| null }` | `:26-29` |
| **Initial setup is `{ mode: null, difficulty: null }` — no default configuration exists** | `:97`, `:271` |
| `setSetup()` rejected only while a match is `in_progress` | `:168` |
| `startMatch()` only with no match or a `ready` match; rejects null mode/difficulty | `:175`, `:176` |
| Closure state: sequential `setSetup` → `startMatch` in one handler sees the latest setup | `:98`, `:274-276` |
| `returnToSetup()` → phase `setup`, match `null`, **setup retained** | `:250-257` |
| `replay()` restarts with the current setup | `:228-249` |

### 1.3 Styling, content and assets

| Fact | Evidence |
|---|---|
| Tailwind 4; neutral slate component classes | `src/app/globals.css` |
| Arial/Helvetica; no `next/font` | `globals.css:11, 18`; `layout.tsx` |
| Headings "Rock, Paper, Scissors": Options h1 and gameplay h1 | `match-setup.tsx:41-46`; `game-header.tsx:4` |
| No Help / Rules / How-to-play content or UI | search of `src/` |
| Short mode/difficulty descriptions | `match-setup.tsx:4-15` |
| `MatchSetup` preselects nothing; Start disabled until both chosen | `match-setup.tsx:74, 113, 134` |
| `public/icons`, `public/images` empty | directory listing |

### 1.4 Tests affected by the entry flow (F-16, F-11)

| Test | Current assumption | Required update (no weakening) |
|---|---|---|
| `tests/unit/game-ui-components.test.tsx:15-31` | First render shows radios (`:19-20`) | Assert Landing is first; navigate via GAME OPTIONS; keep all existing assertions. |
| `tests/e2e/game-ui.spec.ts:3-46` | First page shows choice cards (`:8, :17`); after Return to setup heading "Rock, Paper, Scissors" visible (`:44`) | Navigate via GAME OPTIONS. Replace `:44` (invalidated by Q5) with: Landing view visible + GAME OPTIONS available. Heading name per OP-07. |
| `tests/e2e/game-ui.spec.ts:48-100` | First page shows choice cards (`:63, :72`) | Add overflow checks on Landing and Options; then unchanged. |
| `tests/e2e/playwright-config.smoke.spec.ts:6-9` | Only `desktop` / `mobile` projects exist | Unaffected **if** tablet checks use spec-level viewports (OP-06). A new Playwright project would fail this test and changes configuration. |
| Controller, AI, Engine tests; component test 2 (mocked hook) | Independent of entry flow | No change. |

---

## 2. Approved Design Analysis

### 2.1 Elements in the references

| # | Element | Description | Phase 1 treatment |
|---|---|---|---|
| E1 | Background | Diagonal Blue (left) / Red (right) split, yellow lightning, halftone, speed lines | Decorative |
| E2 | Brand badge | Navy pill, gold crown, "RPS ARENA", star | Static brand element (`RECOMMENDATION`: non-interactive) |
| E3 | Utility icons | **Reference shows four** navy rounded-square buttons: trophy, bar chart, question mark, gear | **PO APPROVED (Q4): retain Help (question mark) only**; trophy, statistics and settings hidden |
| E4 | Logo lockup | "ROCK" red / "PAPER" yellow / "SCISSORS" cyan 3D lettering, crown, burst, cloud | Title artwork |
| E5 | Blue character | Scissors hand, blue star cuff | Decorative; **Player** (Q7) |
| E6 | Red character | Rock fist, red star cuff | Decorative; **Computer** (Q7) |
| E7 | PLAY NOW | Yellow pill, red play triangle, navy italic bold text | Primary action |
| E8 | GAME OPTIONS | Navy pill, gear, white italic bold text | Secondary action |
| E9 | Mode strip | ⚡ Single Round · 👑 Best of 3 / 5 · ∞ Endless · 🎮 Play vs Computer | **PO APPROVED (Q3): informational only** |
| E10 | Clouds, stars, sparkles | Decorative | Decorative |

Not present in the references: difficulty selection, Paper character, Game Options screen, Help screen, gameplay/result screens, Online/login entry.

**Q7 (PO APPROVED):** Blue = Player, Red = Computer wherever the two sides are visually identified. In RPS-010 only Landing is affected, because Q6 keeps gameplay and result UI unchanged. No game-logic change.

### 2.2 Approximate sampled colours (not approved tokens — tokens `MISSING`)

| Role | Sample |
|---|---|
| Blue field | `#3491F7` |
| Red field | `#F4153D` |
| PLAY NOW yellow | `#FDE319` |
| Navy | `#022563` – `#031740` |
| Ink / outline | near-black + white double stroke |

### 2.3 Layout geometry (measured, % of reference frame, approximate)

**Desktop (1672 × 941):**

| Element | Horizontal | Vertical |
|---|---|---|
| Brand badge | 5 – 29 % | 4 – 14 % |
| Utility icons in reference (trophy · stats · help · gear) | 74.5–79 · 81–86 · **87–92** · 93–98 % | 4 – 12 % |
| Logo lockup | 32 – 68 % | 3 – 53 % |
| Blue scissors hand (Player) | 0 – 33 % | 17 – 60 % |
| Red rock fist (Computer) | 70 – 100 % | 22 – 58 % |
| PLAY NOW | 27 – 73 % | 57 – 73 % |
| GAME OPTIONS | 36 – 64 % | 75 – 83 % |
| Mode strip | 18 – 82 % | 85 – 96 % |

**Mobile (941 × 1672):**

| Element | Horizontal | Vertical |
|---|---|---|
| Brand badge | 3 – 41 % | 2 – 7 % |
| Utility icons in reference (trophy · stats · help · gear) | 51–61 · 63–73 · **75–85** · 87–97 % | 2 – 7 % |
| Logo lockup | 15 – 85 % | 9 – 37 % |
| Hands row (Player left, Computer right) | 0 – 48 % / 52 – 100 % | 37 – 60 % |
| PLAY NOW | 9 – 91 % | 61 – 71 % |
| GAME OPTIONS | 20 – 80 % | 73 – 79 % |
| Mode strip (4 columns, icon above label) | 6 – 94 % | 81 – 92 % |

**Help placement after Q4 (`RECOMMENDATION`):** with three icons hidden, align the single Help button to the right edge of the header row (desktop ≈ 93–98 %, mobile ≈ 87–97 %), preserving the reference button size. This is a derived placement, not a measured one.

### 2.4 README constraints (CONFIRMED)

Reference assets are not production UI components; text/icon details require review before final artwork; no authorization to change rules, Engine, AI, Controller or Online scope.

---

## 3. Desktop Implementation Specification (≥ 768 px)

| ID | Requirement | Status |
|---|---|---|
| D-01 | Landing fills the viewport (`min-h-dvh`); no vertical scroll at 1280 × 720. | Proposed |
| D-02 | Three regions: Player (Blue) column, centre stack, Computer (Red) column; header row: brand left, Help right. | Proposed (Q7, Q4) |
| D-03 | DOM and visual order of centre stack: logo → PLAY NOW → GAME OPTIONS → mode strip. | Proposed |
| D-04 | Decorative characters never intersect the bounding box of any interactive control. | Proposed |
| D-05 | Background is full-bleed and behind all content; split direction matches reference. | Proposed |
| D-06 | Mode strip: four segments in one row, icon left of label. | Proposed |
| D-07 | Centre stack width is capped so buttons do not stretch on wide screens. Cap value: `OPEN` (no token/spec — `MISSING`). | OPEN |
| D-08 | At heights < 720 px all controls remain within the viewport or reachable by vertical scroll without overlap. | Proposed |

## 4. Mobile Implementation Specification (< 768 px)

| ID | Requirement | Status |
|---|---|---|
| M-01 | Single-column layout per §2.3; no horizontal overflow at 390 × 844. | Proposed |
| M-02 | Header row: brand left, one Help button right. Target size per OP-09 (AA minimum 24 × 24). | Proposed |
| M-03 | Logo lockup centred, ≈ 70 % of viewport width. | Proposed (derived) |
| M-04 | Characters in a row below the logo, Player left, Computer right. | Proposed |
| M-05 | PLAY NOW ≈ 82 % width; GAME OPTIONS ≈ 60 % width; centred. | Proposed (derived) |
| M-06 | Mode strip: four equal columns, icon above label. | Proposed |
| M-07 | PLAY NOW fully visible without scrolling at 390 × 844. | Proposed |
| M-08 | **PO APPROVED (Q10): breakpoint 768 px.** `RECOMMENDATION`: `min-width: 768px` (Tailwind `md`) selects the desktop composition, so 768 px is desktop. Tablet portrait ≥ 768 px therefore receives the desktop composition unless the PO decides otherwise (**OP-05**). | PO APPROVED + OPEN |

---

## 5. Component Reuse and Modification Plan

### 5.1 Integration point — no Controller change (CONFIRMED feasible)

Add UI-only state in `GameScreen`, used only while `phase === "setup"` (`game-screen.tsx:12`):

```ts
type EntryView = "landing" | "options" /* | "help" — only if OP-03 approves an in-app view */;
```

- Initial value `"landing"`.
- Every `returnToSetup` invocation from the UI (result screen **and** start-failure card, `game-screen.tsx:17`) also sets `EntryView` to `"landing"` (Q5).
- Controller, Engine, AI and types are untouched (verification report §7).

### 5.2 Component table

| Component | Action | Evidence / status |
|---|---|---|
| `game-screen.tsx` | Modify: `EntryView`; Landing/Options(/Help) routing; PLAY NOW handler (blocked on OP-01/OP-02); Q5 reset on all return paths. | `:12`, `:17` |
| `match-setup.tsx` | Modify: full-screen layout (Q2) and Back-to-Landing action. Keep radio semantics, `name`, `id`, `data-testid`, controlled props, Start disabled rule. Visual treatment beyond layout: **OP-04**. Heading text: **OP-07**. | `:17-23, 41-46, 69, 108, 134` |
| `landing/landing-screen.tsx` | New: composes E1–E10 (E3 = Help only); props `onPlayNow`, `onOpenOptions`, `onOpenHelp` (if OP-03). | Proposed |
| `landing/landing-background.tsx`, `character-hand.tsx` | New, decorative (`aria-hidden`); `variant: "player-blue-scissors" \| "computer-red-rock"`. | Proposed |
| `landing/brand-badge.tsx` | New, static. | Proposed |
| `landing/help-button.tsx` | New; behaviour per **OP-03**. | PO APPROVED (retain) + OPEN |
| `landing/landing-logo.tsx` | New; contains the Landing `<h1>` (name per **OP-07**). | Proposed |
| `landing/play-now-button.tsx`, `game-options-button.tsx` | New, native `<button>`. | Proposed |
| `landing/mode-strip.tsx` | New, display-only list; no interactive semantics. | PO APPROVED (Q3) |
| `help-view.tsx` | New **only if** OP-03 approves an in-app view; content supplied/approved by PO. | OPEN |
| `globals.css` | Add Landing tokens via `@theme`; existing classes untouched so gameplay is unaffected. | Proposed (values approximate until tokens exist) |
| `layout.tsx` | **Modify metadata title to reflect RPS ARENA (Q8).** Exact string `RECOMMENDATION`: "RPS ARENA". Font integration per **OP-10**. | PO APPROVED + OPEN |
| `game-header.tsx`, `scoreboard.tsx`, `play-area.tsx`, `round-feedback.tsx`, `move-selection.tsx`, `match-result.tsx`, `game-actions.tsx` | **No change** (Q6). | PO APPROVED |
| `engine/*`, `ai/*`, `controllers/*`, `types/*` | **No change.** | AGENTS.md; S1.1 §14 |

### 5.3 Next.js usage notes (CONFIRMED from installed docs)

- `next/image` for raster artwork; use `preload` for the LCP element — `priority` is deprecated in Next.js 16 (`node_modules/next/dist/docs/app/api-reference/components/image.md`).
- `next/font/local` (WOFF2 + licence in repo) or `next/font/google` (build-time download) — no new package (`…/app/getting-started/fonts.md`). Choice: **OP-10**.
- No `next.config.ts` change expected.

---

## 6. Interaction Mapping

| UI element | Behaviour | Existing function | Status |
|---|---|---|---|
| **PLAY NOW** | Start a Computer match with the default configuration; must never call `startMatch` with null values. **No default exists in source or documentation (CONFIRMED absent).** | `setSetup` → `startMatch` (`:166-191`) | **PO APPROVED (Q1); values `OPEN – PO CONFIRMATION REQUIRED` (OP-01); semantics OP-02. Blocked.** |
| **GAME OPTIONS** | Switch `EntryView` to `"options"`; full-screen view, not a modal. | `MatchSetup` (`match-setup.tsx:17-23`) | PO APPROVED (Q2) |
| Options → Start game | Unchanged. | `match-setup.tsx:134` | CONFIRMED |
| Options → Back | Return to Landing; selections retained in Controller setup. | `:166-171` | Proposed (interaction with PLAY NOW per OP-02) |
| Mode strip | Display-only; no focus, no click handler, no button/radio/selected semantics; never mutates setup. | — | PO APPROVED (Q3) |
| Help | Retained (Q4). Behaviour, destination and content: **OP-03**. `RECOMMENDATION`: in-app full-screen Help view with Back to Landing; content restricted to frozen S1.1 §2 and §8.1 rules. No external link. | — | PO APPROVED + OPEN. Blocked. |
| Statistics, Settings, Trophy | Not rendered. | — | PO APPROVED (Q4) |
| Brand badge | Static. | — | RECOMMENDATION |
| Difficulty | Only in Game Options. | `match-setup.tsx` | CONFIRMED |
| Return to setup (result screen and start-failure card) | `returnToSetup()` and `EntryView = "landing"`. Button label: **OP-08**. | `:250-257`; `game-screen.tsx:17` | PO APPROVED (Q5) |
| Play again | Unchanged. | `:228-249` | CONFIRMED |

---

## 7. Asset Requirements (Q11 — PO APPROVED: separate production assets based on V3)

Reference PNGs are flattened rasters and must not be sliced/cropped into production assets. Sizes below are **derived from §2.3 at reference scale** (`RECOMMENDATION`); approved dimensions are `MISSING`.

| Asset | Purpose | Desktop | Mobile | Derived size (reference scale) | Format (RECOMMENDATION) |
|---|---|---|---|---|---|
| A-01 Background | Decorative full-bleed | Landscape ≈ 1.78:1 | Portrait ≈ 0.56:1 | full frame | SVG/WebP or CSS-generated; separate desktop/mobile compositions |
| A-02 Logo lockup | Title artwork, carries h1 name | ✓ | ✓ | ≈ 600 × 470 / ≈ 660 × 470 | SVG preferred; WebP/PNG-alpha ≥ 2×; LCP `preload` |
| A-03 Blue scissors hand (Player) | Decorative | ✓ | ✓ | ≈ 550 × 400 / ≈ 450 × 385 | SVG or PNG-alpha ≥ 2× |
| A-04 Red rock fist (Computer) | Decorative | ✓ | ✓ | ≈ 500 × 340 / ≈ 450 × 385 | as A-03 |
| A-05 Brand badge | Brand | ✓ | ✓ | ≈ 400 × 95 / ≈ 385 × 85 | SVG; accessible text |
| A-06 Help icon | Q4 utility | ✓ | ✓ | ≈ 80 × 75 / ≈ 85 × 85 | SVG |
| A-07 Play triangle, gear | Button icons | ✓ | ✓ | inline | SVG, `aria-hidden` |
| A-08 Strip icons (lightning, crown, infinity, gamepad) | Informational | ✓ | ✓ | inline | SVG, `aria-hidden` |
| A-09 Clouds, stars, ticks | Decorative | ✓ | ✓ | — | SVG |
| A-10 Display font | Buttons, strip labels | ✓ | ✓ | — | Per OP-10 |

Asset owner, delivery format, delivery sizes and review gate: **OP-11**. Asset creation is a prerequisite gate, not an implementation step (§9).

### 7.1 Font candidates (`RECOMMENDATION`; licence verified read-only from `github.com/google/fonts`)

| Font | Licence | Styles | Notes |
|---|---|---|---|
| Bangers | SIL OFL 1.1 | 400 only | Built-in slant; closest to reference button lettering |
| Luckiest Guy | Apache 2.0 | 400 only | Heavy rounded, upright |
| Lilita One | SIL OFL | 400 only | Bold rounded, upright |
| Titan One | SIL OFL | 400 only | Very heavy, upright |
| Bowlby One | SIL OFL | 400 only | Heavy grotesque, upright |

None ships an italic; reference lettering is italic → treatment **OP-10**.

---

## 8. Accessibility Requirements (Q12 — PO APPROVED: WCAG 2.2 AA)

| ID | Requirement | WCAG 2.2 SC |
|---|---|---|
| AX-01 | Exactly one `<h1>` per view; Landing h1 accessible name per **OP-07**. | 1.3.1, 2.4.6 |
| AX-02 | `<main>` landmark; header row in `<header>`. | 1.3.1 |
| AX-03 | Decorative layers `alt=""` / `aria-hidden="true"`. | 1.1.1 |
| AX-04 | Native `<button>` for PLAY NOW, GAME OPTIONS, Help, Back; icon-only Help has an accessible name. | 2.1.1, 4.1.2 |
| AX-05 | Focus order: Help → PLAY NOW → GAME OPTIONS (brand static). Mode strip not focusable. | 2.4.3 |
| AX-06 | Visible focus indicator with ≥ 3:1 contrast against blue, red, yellow and navy. | 2.4.7, 1.4.11 |
| AX-07 | Focused controls not hidden by decorative layers. | 2.4.11 |
| AX-08 | Target size ≥ 24 × 24 CSS px (AA). 44 × 44 is a stricter `RECOMMENDATION` (**OP-09**). | 2.5.8 |
| AX-09 | Text contrast ≥ 4.5:1 (≥ 3:1 large). Approximate: navy/yellow ≈ 11:1; white/navy ≈ 14:1; white/red ≈ 4.2:1 (large only); white/blue ≈ 3.2:1 (fails normal text) — no small text directly on blue/red fields. Recheck against final tokens. | 1.4.3 |
| AX-10 | Mode strip exposes no button/radio semantics or selected state. | 4.1.2 |
| AX-11 | Motion (if any) respects `prefers-reduced-motion`; none required. | 2.3.3 (AAA, advisory) / 2.2.2 |
| AX-12 | Reflow at 320 CSS px width; text resize to 200 %. | 1.4.10, 1.4.4 |
| AX-13 | If Help appears on more than one view, it keeps the same relative position. | 3.2.6 |
| AX-14 | Gameplay live regions unchanged (`round-feedback.tsx`, `match-result.tsx`). | 4.1.3 |

---

## 9. Prerequisite Gates and Implementation Sequence

### 9.1 Prerequisite gates (must close before implementation authorization)

| Gate | Item |
|---|---|
| G-A | OP-01, OP-02 — default configuration and PLAY NOW semantics |
| G-B | OP-03 — Help behaviour and approved content |
| G-C | OP-04, OP-07, OP-08 — Options visual treatment, heading names, return label |
| G-D | OP-05, OP-06 — tablet viewports and test mechanism |
| G-E | OP-10, OP-11 — font and production assets delivered and reviewed |
| G-F | OP-12 — missing authorities provided or waived |
| G-G | Separate PO implementation authorization |

### 9.2 Implementation sequence (after all gates)

| Step | Work | Verification |
|---|---|---|
| 1 | Add tokens and approved font. | Lint, build |
| 2 | Presentational Landing components. | Component tests (roles, names, order) |
| 3 | `EntryView` integration: PLAY NOW, GAME OPTIONS, Back, Help, Q5 reset on all return paths. | Component tests with the real controller |
| 4 | Options full-screen layout (and approved visual treatment). | Existing radio/start tests |
| 5 | Desktop (≥ 768 px) and mobile (< 768 px) compositions. | Playwright desktop, mobile, tablet viewports |
| 6 | Update existing tests (§1.4); add new tests (§10). | `npm run lint`, `npm run test`, `npm run build`, Playwright |
| 7 | PO visual sign-off against both PNGs. | PO review |

No step changes Engine, AI, Controller, types, rules, dependencies or configuration.

---

## 10. Acceptance Criteria

| ID | Criterion | Verification |
|---|---|---|
| AC-01 | First load shows Landing; header contains brand and exactly one utility control (Help); no trophy, statistics or settings controls exist in the DOM. | Component + E2E |
| AC-02 | Desktop: DOM/visual order matches D-03; no decorative element intersects an interactive control's bounding box; no vertical scroll at 1280 × 720. | Playwright (bounding boxes, scroll metrics) |
| AC-03 | Mobile: order per §4; no horizontal overflow and PLAY NOW fully in viewport at 390 × 844. | Playwright |
| AC-04 | PO visual sign-off of desktop and mobile against the reference PNGs (separate subjective gate). | PO review |
| AC-05 | PLAY NOW starts a match whose `mode`/`difficulty` equal the PO-approved defaults (OP-01) under the approved semantics (OP-02); `startMatch` is never called with null values. **Blocked until OP-01/OP-02 are decided.** | Component test (real controller) |
| AC-06 | GAME OPTIONS renders a full-screen view (no element with `role="dialog"`, Landing not rendered behind it); all four modes and three difficulties selectable; Start game starts the selected configuration. | Component + E2E |
| AC-07 | Mode strip has no interactive role, is not focusable, and does not change setup when clicked. | Component test |
| AC-08 | All 4 modes × 3 difficulties start from Options with matching `mode`/`difficulty`. | Parameterised component test |
| AC-09 | Gameplay, round feedback, End match, Abandon, Retry and Play again behave as before; gameplay/result markup unchanged except Return-to-setup destination. | Existing + updated tests |
| AC-10 | Keyboard-only: Landing → Options → select → Start → play a move; and Landing → PLAY NOW → play a move. | Component + E2E |
| AC-11 | AX-01 – AX-14 verified against WCAG 2.2 AA. | Automated role/name checks + manual contrast/keyboard review |
| AC-12 | No diff in `src/features/game/engine/`, `ai/`, `controllers/`, `types/`, `package.json`, lockfiles, `next.config.ts`, `playwright.config.ts`, `vitest.config.ts`. | `git diff --stat` |
| AC-13 | `npm run lint`, `npm run test`, `npm run build` and Playwright (desktop, mobile, tablet viewports) pass. | Command output |
| AC-14 | Updated tests keep the intent of every prior assertion; no test deleted or weakened. | Test diff review |
| AC-15 | Return to setup from the result screen **and** from the start-failure card shows Landing (Q5). | Component + E2E |
| AC-16 | Help behaves as approved in OP-03. **Blocked until OP-03 is decided.** | Component test |
| AC-17 | Tablet viewports (sizes per OP-05) — no overflow, all controls visible/reachable, correct composition for width — tested via spec-level viewports without Playwright config change (subject to OP-06). | Playwright |

---

## 11. Open Points, Risks and Change Log

### 11.1 PO decisions (PO APPROVED)

| ID | Decision | Consequence in this draft |
|---|---|---|
| Q1 | PLAY NOW starts with default configuration | Defaults absent → OP-01/OP-02 |
| Q2 | Options full-screen, not modal | `EntryView`; AC-06 |
| Q3 | Mode strip informational | AC-07, AX-10 |
| Q4 | Help only | AC-01; Help behaviour OP-03 |
| Q5 | Return to Landing | §5.1; AC-15 |
| Q6 | Gameplay/result unchanged | Screen boundaries; AC-09 |
| Q7 | Blue = Player, Red = Computer | §2.1, D-02, M-04 |
| Q8 | RPS ARENA | `layout.tsx` metadata; headings OP-07 |
| Q9 | Comic-bold licensed font | §7.1; OP-10 |
| Q10 | 768 px; test tablet | M-08; AC-13, AC-17; OP-05/06 |
| Q11 | Separate production assets | §7; OP-11 |
| Q12 | WCAG 2.2 AA | §8; AC-11 |

### 11.2 Open Points (`OPEN` — PO confirmation required)

| OP | Item | Blocks |
|---|---|---|
| OP-01 | **Default mode and default difficulty — `OPEN – PO CONFIRMATION REQUIRED`** (none defined: `use-game-controller.ts:97, 271`) | AC-05 |
| OP-02 | PLAY NOW: always fixed defaults, or current selection with default fallback | AC-05 |
| OP-03 | Help destination, content, reachability | AC-16 |
| OP-04 | Game Options visual treatment (no approved reference) | Options styling |
| OP-05 | Tablet viewport sizes/orientations; composition for tablet portrait ≥ 768 px | AC-17 |
| OP-06 | Tablet tests via spec-level viewports (no config change) vs new Playwright project (needs config authorization + smoke-test update) | AC-13, AC-17 |
| OP-07 | Landing h1 name; whether Options h1 changes; gameplay `GameHeader` h1 stays (Q6) | AX-01, test updates |
| OP-08 | "Return to setup" label after Q5 | — |
| OP-09 | Target size 24 × 24 (AA) vs 44 × 44 product standard | AX-08 |
| OP-10 | Font selection, italic treatment, local vs Google delivery | Typography |
| OP-11 | Asset owner, formats, delivery sizes, review gate | Implementation |
| OP-12 | Provide or waive Roadmap, RPS-002, RPS-003, S1.4.1, token/typography/colour/motion specs | Readiness gates |

### 11.3 Risks

| ID | Risk | Mitigation |
|---|---|---|
| R-01 | Assets late or divergent | Gate G-E; PO review before integration |
| R-02 | CSS logo cannot match reference | Logo as artwork (A-02) |
| R-03 | White text on blue fails contrast | AX-09 |
| R-04 | Heavy raster artwork slows load | SVG; WebP via `next/image`; `preload` LCP only |
| R-05 | Existing tests break | §1.4; AC-14 |
| R-06 | Undefined defaults lead to an engineering-chosen product decision | OP-01/OP-02 gate |
| R-07 | Characters overlap controls at intermediate widths | AC-02, AC-17 |
| R-08 | Readiness gates unverifiable | OP-12 |
| R-09 | Tablet project added to Playwright config breaks smoke test | OP-06 |

### 11.4 Change log

| Version | Change | Status |
|---|---|---|
| V0.1 | Initial technical analysis | Superseded |
| V0.2 | Incorporated PO decisions Q1–Q12 | Current reviewed version |
| **V0.3 DRAFT** | Evidence-based corrections from the independent verification report: absent defaults recorded (F-01); PLAY NOW semantics (F-02); Q5 AC contradiction and start-failure path (F-03); Help open point (F-04); Options visual scope (F-05); reference icon measurements (F-06); open-point labelling (F-07); Q8 naming (F-08); objective ACs (F-10); tablet testing vs config (F-11); Q7 wording (F-12); WCAG 2.2 AA mapping (F-13); font candidates (F-14); asset table (F-15); test impact (F-16); status (F-17); gate separation (F-18). | **DRAFT — PO review required** |

### Authorization boundary

This draft is **not** an approval and **not** permission to modify source code, create assets, install dependencies, change configuration, commit, push or change game behaviour.

**END — V0.3 DRAFT. Awaiting Product Owner review.**
