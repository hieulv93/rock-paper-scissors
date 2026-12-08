# RPS-011 Step 2 — Gesture Artwork (APPROVED)

| Field | Value |
|---|---|
| Status | **PO APPROVED (2026-12-08) for future integration. NOT integrated. NOT for integration into `public/` or application source until G-4 is granted.** |
| Date | Drafted 2026-12-08; approved 2026-12-08 |
| Authority | PO authorization for RPS-011 Step 2 (artwork drafts and previews only); approval and decisions D-8, D-9 in [RPS-011-DR-01](../../../decisions/active/RPS-011-Gesture-Artwork-Decision-Record-V1.0.md). Implementation (G-4 / RPS-011) is **not** authorized. |
| Visual authority | Approved A-03 (Player Scissors) and A-04 (Computer Rock) in `docs/design/approved/A-02-to-A-09/` — unchanged |
| Approved copies | `docs/design/approved/RPS-011-gestures/` — byte-identical to the files in this folder; SHA-256 in RPS-011-DR-01 §5 |

## Approval note

The PO approved the four SVGs listed below, including the Computer Scissors eyebrow revision, on 2026-12-08. By PO decision (RPS-011-DR-01 R11-5), the SVG bytes are preserved unchanged, so each file still carries its original line-2 comment `<!-- RPS-011 Step 2 DRAFT (not approved; not for integration) … -->`. That comment is historical; this README and RPS-011-DR-01 are the authority for approval status. Approved alongside the artwork: D-8 (Reduced Motion), D-9 (closed-fist 3-second rhythm, reveal at 3.0 s, Rock reveal flash), sound effects postponed, existing slate gameplay card and layout preserved. Preview PNGs in `previews/` are review aids and are excluded from the C5 commit.

## Files (all PO APPROVED)

| File | Gesture | Construction |
|---|---|---|
| `player-rock-blue.svg` | Player Rock (Blue) | A-04 fist outline (verbatim); A-03 forearm, blue wristband, white diamond and face (verbatim; face translated 12, 4) |
| `player-paper-blue.svg` | Player Paper (Blue) | **New** open-hand outline; A-03 forearm, blue wristband, white diamond and face (verbatim; face translated −4, 6) |
| `computer-paper-red.svg` | Computer Paper (Red) | **New** open-hand outline (same as Player Paper); A-04 forearm, red wristband, white diamond and face (verbatim, at A-04 position); mirrored to face the centre |
| `computer-scissors-red.svg` | Computer Scissors (Red) | A-03 scissors outline (verbatim); A-04 forearm, red wristband, white diamond and face (verbatim; face translated −10, −15), except one eyebrow: the second eyebrow subpath is shifted +12 units in x (`M283 217 L320 188` → `M295 217 L332 188`, PO-authorized minor revision) so it no longer touches the finger outline; mirrored to face the centre |

Existing gestures used with these drafts: Player Scissors = approved A-03; Computer Rock = approved A-04 shown with the P-1 mirror (`matrix(-1 0 0 1 512 0)`, the same transform as the revised A-04 drafts).

## Design rules applied

- **One arm per side.** Every Player gesture shares the A-03 forearm, wristband and diamond; every Computer gesture shares the A-04 ones. All three gestures on a side sit in the same 512 × 512 frame, so the arm does not move when the rhythm pose (closed fist, D-9) is replaced by the final gesture at 3.0 s.
- **Verbatim approved elements.** Forearm, wristband, diamond, face elements, `<defs>` (gradients, `#shadow` filter) and the group attributes (`stroke="#111"`, round joins/caps) are byte-identical lines from A-03 or A-04. Faces are only translated (not scaled), so face stroke widths are unchanged.
- **Paper outline.** Built as an outline layer (`#111`, widened by 17 units on every side, i.e. stroke 34 on the palm and finger width + 34) under a skin layer (palm + five rounded fingers). The visible outline is therefore 17 units — the same visible weight as the A-03/A-04 hands, whose `stroke-width="17"` is painted over their fill. The skin layer uses `skinHand`, a user-space copy of the approved `skin` gradient (same stops `#fffdf9 → #f4cdb9`) so palm and fingers shade as one surface.
- **Palette.** Only colours present in A-03/A-04 are used.
- **No text, fonts, images, scripts or external references.**
- **Computer faces centre.** Computer drafts apply the P-1 horizontal mirror; the arm enters from the right edge.

## Previews (`previews/`)

| File | Content |
|---|---|
| `gestures-six.png` | All six gestures (2 × 3), new drafts and approved references labelled |
| `gestures-detail.png` | The four new drafts at 1.5× for detail inspection |
| `matchups-desktop-1280x720.png` | All 9 Player vs Computer matchups in the existing slate gameplay card styling, 1280 × 720 |
| `matchups-mobile-390x844.png` | Same, 390 × 844 |
| `gameplay-desktop-1280x720.png` | Existing gameplay card layout with hands in the "Moves played" area (Paper vs Rock), 1280 × 720 |
| `gameplay-mobile-390x844.png` | Same layout (Scissors vs Paper), 390 × 844 |

Previews are static mock-ups transcribed from the current gameplay component styles; the application was not run or modified. WIN / LOSE / DRAW labels are preview annotations only — the Game Engine remains the sole outcome authority.

**END — PO APPROVED 2026-12-08. G-4 NOT granted.**
