# RPS-010 Checkpoint 0.8 — Artwork Revision A-02 to A-05 (APPROVED)

| Field | Value |
|---|---|
| Status | **PO APPROVED (2026-12-08). Not for integration into `public/` or application source until G-4 is granted.** |
| Date | Drafted 2026-12-08; approved 2026-12-08 |
| Authority | PO authorization for Checkpoint 0.8 (artwork revision only); decisions P-1 – P-15 and refinements R-A02, R-A05 in [RPS-010-DR-01 V1.1](../../../decisions/active/RPS-010-Asset-Revision-Decision-Record-V1.1.md) |
| Basis | Approved files in `docs/design/approved/A-02-to-A-09/` (unchanged; SHA-256 as recorded in RPS-010-DR-01 V1.0 §6) |
| Approved copies | `docs/design/approved/A-02-to-A-05-revision/` — byte-identical to the files in this folder; SHA-256 in RPS-010-DR-01 V1.1 §5 |
| G-2 / G-4 | G-2 **Met**. G-4 **NOT granted**. |

## Approval note

The PO approved the seven SVGs listed below on 2026-12-08. By PO decision P-12, the SVG bytes are preserved unchanged, so each file still carries its original line-2 comment `<!-- RPS-010 Checkpoint 0.8 DRAFT (not approved) … -->`. That comment is historical; this README and RPS-010-DR-01 V1.1 are the authority for approval status. Preview PNGs in `previews/` are review aids and are excluded from the C4 commit (P-14).

## Design decision record — SVG text (P-4, P-5)

- Display text inside SVG artwork is set in **Bangers Regular** (`docs/design/approved/fonts/Bangers-Regular.ttf`, Version 2.100, SIL OFL 1.1) and **converted to outlined `<path>` geometry**.
- The SVGs contain no `<text>`, no `font-family`, no embedded font and no `@font-face`; they do not rely on page web fonts.
- No `font-style="italic"` or synthetic weight is applied; the slant is Bangers' built-in design (font `italicAngle` 0) (AC-19).
- Applies to A-02 ("ROCK", "PAPER", "SCISSORS") and A-05 ("RPS ARENA"). The A-06 "?" stays an icon glyph and is not revised (P-4).
- Accessible names come from HTML (Landing H1, badge `alt`, Help button name) per AX-01, AX-03, AX-04. Each outlined path carries a `data-text` attribute for traceability only.

**Outlining tool:** fontkit, as bundled in the installed Next.js (`node_modules/next/dist/compiled/@next/font/dist/fontkit`). No dependency was installed or downloaded. Each text run was laid out with the font's kerning, positioned at the original `x`, baseline `y` and `font-size`, centred by advance width (equivalent to `text-anchor="middle"`), and serialised with 0.01-unit precision. Fill, stroke, stroke-width and `paint-order` are copied from the original `<text>` element.

## Files

| File | Change from approved original | Intrinsic size | viewBox |
|---|---|---|---|
| `A-02-Logo/A-02-logo-lockup-desktop.svg` | Text → Bangers outlines, enlarged and re-spaced (refinement); framing | 479 × 470 | `24 0 461 452` |
| `A-02-Logo/A-02-logo-lockup-mobile.svg` | Text → Bangers outlines, enlarged and re-spaced (refinement); framing | 479 × 470 | `24 0 461 452` |
| `A-03-Player-Hand/A-03-player-scissors-blue-desktop.svg` | Framing only | 435 × 400 | `9 49 483 444` |
| `A-03-Player-Hand/A-03-player-scissors-blue-mobile.svg` | Framing only | 419 × 385 | `9 49 483 444` |
| `A-04-Computer-Hand/A-04-computer-rock-red-desktop.svg` | Mirrored (P-1); framing | 363 × 340 | `78 102 418 391` |
| `A-04-Computer-Hand/A-04-computer-rock-red-mobile.svg` | Mirrored (P-1); framing | 412 × 385 | `78 102 418 391` |
| `A-05-Brand-Badge/A-05-brand-badge.svg` | Horizontal pill frame (refinement); text → Bangers outlines | 326 × 95 | `0 22 586 171` |

- **Framing** = root `width`, `height`, `viewBox` only (P-3 "size and placement"). The viewBox is the measured painted extent (strokes and drop shadow included) plus a 2-unit margin; intrinsic size is that extent contain-fitted into the RPS-010 §13.1 derived size (A-02 600 × 470 / 660 × 470; A-03 550 × 400 / 450 × 385; A-04 500 × 340 / 450 × 385).
- **Mirror** = `transform="matrix(-1 0 0 1 512 0)"` on the existing shadow group; every path is byte-identical to the original.
- A-02, A-03 and A-04: all other elements (gradients, filter, crown, burst, plate, wristbands with white diamond, faces, forearms, outlines) are byte-identical to the approved originals.

## Final refinement (PO-approved, Checkpoint 0.8)

**A-02 lettering.** ROCK / PAPER / SCISSORS enlarged ×1.17 (font sizes 70 / 70 / 64 → 81.9 / 81.9 / 75.1; original size ratio kept), lines re-spaced to a 4-unit gap between text outlines, block raised 12 units and each line centred on its ink width. Sizes come from a fit search over the approved white-plate path: every glyph point keeps ≥ 22 units from the plate's outline centre-line (plate half-stroke 8.5 + text half-stroke 5.5 + 8 margin); achieved minimum 22.5. SCISSORS at the narrowing bottom curve is the binding line. Crown, burst, plate, word order, colours, outlines and shadow unchanged. Desktop and mobile variants carry identical lettering; they differ only in intrinsic size, as before.

**A-05 badge.** Frame reshaped from the 476 × 310 rounded rectangle to a 550 × 120 horizontal pill (4.58 : 1, `rx` 60) with the same layer structure and styling: navy plate (`#071d50`, `#111` stroke 18), gold inner border inset 12 (stroke 14), shadow filter and gradients from the approved file. The crown is the approved path, translated (−40, −2) to overlap the pill's top-left end as in the V3 header reference. "RPS ARENA" stays Bangers at size 70, outlined, white with a `#111` 5 stroke, ink-centred vertically with 12.1 units clear of the gold border top and bottom. The star is the approved path scaled 0.6 so it sits inside the pill right of the lettering; its stroke width is compensated (7 / 0.6) so the rendered outline stays 7.
- Each SVG starts with a one-line `<!-- RPS-010 Checkpoint 0.8 DRAFT … -->` comment, preserved unchanged after approval (P-12; see Approval note).

## Previews (`previews/`)

| File | Content |
|---|---|
| `assets-comparison.png` | Approved original vs revised variants vs V3 reference crops (§3.3 boxes) |
| `viewport-{W}x{H}.png` | Draft composition mock-up at 1280 × 720, 1024 × 768 (desktop); 390 × 844 (mobile); 768 × 1024, 820 × 1180 (tablet portrait) |
| `compare-{W}x{H}.png` | V3 reference (left) beside the draft preview (right), equal height. Tablet portrait uses the mobile reference as the closest available (R-10) |

Previews are review aids only: A-01 background and A-06 Help are the approved files; PLAY NOW, GAME OPTIONS and the mode strip are labelled placeholder boxes, not designs; placement follows §3.3 geometry and §5.1 contain scaling. They are not an implementation of the Landing screen.

**END — PO APPROVED 2026-12-08. G-4 NOT granted.**
