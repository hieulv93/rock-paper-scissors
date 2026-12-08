# RPS ARENA — RPS-011 Gesture Artwork Decision Record

| Field | Value |
|---|---|
| Document ID | RPS-011-DR-01 |
| Version | V1.0 |
| Status | **PO APPROVED — gesture artwork and decisions D-8, D-9.** Artwork integrated under RPS-011: G-4 (source implementation) **GRANTED**; implementation **COMPLETED**; PO acceptance **ACCEPTED** (2026-12-08). C5 commit completed (`7e0f1bc`). |
| Approval date | 2026-12-08 |
| Phase | Phase 1 — Computer Mode |
| Source of decisions | PO review of RPS-011 Step 2 gesture drafts and the Development Ready assessment, 2026-12-08 (delivered in the working session; not stored in the repository) |
| Visual authority | Approved A-03 (Player Scissors) and A-04 (Computer Rock) in `docs/design/approved/A-02-to-A-09/` — unchanged |
| Related record | [RPS-010-DR-01 V1.1](RPS-010-Asset-Revision-Decision-Record-V1.1.md) (P-15: C5 sequencing) |
| Repository basis | Branch `docs/rps-010-specification` @ `e65f1f4` |

## 1. Purpose and scope

This record captures the PO approval of the four new gameplay gesture SVGs and the PO decisions on gameplay reveal presentation. It is **not** an implementation specification.

RPS-011 affects the **Gameplay** screen. The [RPS-010 V1.0 specification](../../implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md) §1 sets the Gameplay change to **None**, so RPS-010 is not the implementation authority for RPS-011. Current source (`src/`, 2026-12-08) contains no reveal timer, countdown or reduced-motion handling, so D-8 and D-9 describe **new** presentation behaviour. A separate PO-approved RPS-011 implementation specification is required before G-4 can be granted for RPS-011.

## 2. Approved gesture set

| Side | Rock | Paper | Scissors |
|---|---|---|---|
| Player (blue) | `player-rock-blue.svg` (**new, approved**) | `player-paper-blue.svg` (**new, approved**) | Approved A-03 |
| Computer (red) | Approved A-04, mirrored to face the centre (P-1, `matrix(-1 0 0 1 512 0)`) | `computer-paper-red.svg` (**new, approved**) | `computer-scissors-red.svg` (**new, approved**, with eyebrow revision) |

Construction of each new file (verbatim reuse of approved A-03 / A-04 elements, shared 512 × 512 frame per side, Paper outline method, palette) is documented in the [RPS-011 README](../../design/drafts/RPS-011-gestures/README.md).

## 3. Decisions (PO APPROVED, 2026-12-08)

| ID | Decision (as approved) |
|---|---|
| R11-1 | The four gesture SVGs in §5 are approved for future integration. They have **not** been integrated. |
| R11-2 | **Computer Scissors eyebrow revision approved:** in `computer-scissors-red.svg`, the second eyebrow subpath is shifted +12 units in x (`M283 217 L320 188` → `M295 217 L332 188`) so it no longer touches the finger outline. All other A-04 face elements are verbatim. |
| D-8 | **Reduced Motion:** preserves the 3-second wait, uses a static 3-2-1 indicator or a subtle transition, and uses a short fade for battle effects. |
| D-9 | **Reveal rhythm:** both hands use closed fists during the synchronized 3-second preparation rhythm; the actual move is revealed at 3.0 seconds. If the final move is Rock, a reveal flash is used. |
| R11-3 | **Sound effects are postponed.** No audio is in scope. |
| R11-4 | **Preserve the existing slate gameplay card and layout.** Gesture artwork is placed within the existing card; no gameplay layout redesign. |
| R11-5 | Preserve all approved SVG bytes, including the existing `<!-- RPS-011 Step 2 DRAFT (not approved; not for integration) … -->` comment on line 2. Approval status is recorded here and in the README, not in the SVG files. |
| R11-6 | Copy the approved artwork into `docs/design/approved/RPS-011-gestures/`, preserving the draft originals in `docs/design/drafts/RPS-011-gestures/`. |
| R11-7 | Keep preview PNGs (`docs/design/drafts/RPS-011-gestures/previews/`) out of the C5 commit. |
| R11-8 | Commit RPS-011 artwork in a separate C5 commit after C4 (RPS-010-DR-01 P-15). |

D-8 and D-9 are the only RPS-011 presentation decisions recorded in this repository.

### 3.1 Domain boundary

D-8 and D-9 are presentation-only. They do not change the frozen [S1.1 Game Domain Specification V1.0.1](../../specifications/S1.1-Game-Domain-Specification-V1.0.1.md): the AI selects the Computer move and the Game Engine remains the sole authority for result, score and match state. Win / Lose / Draw labels in the previews are annotations only.

## 4. Points for the RPS-011 implementation specification (OPEN — not decided here)

These are recorded for the future specification and are not decisions:

- How the 3-second rhythm relates to the existing Controller / move submission flow without changing domain timing or lifecycle.
- Which asset represents the Computer closed fist in the shared 512 × 512 frame. The approved revised A-04 variants (RPS-010) use cropped viewBoxes, whereas the RPS-011 Computer gestures use the full 512 × 512 frame with the same mirror transform.
- Reduced-motion detection mechanism and the exact "short fade" duration (D-8).
- Accessible announcement of the revealed moves and result.

## 5. Approved artwork (SHA-256 at approval)

Approved copies are in `docs/design/approved/RPS-011-gestures/`. They are byte-identical to the draft originals in `docs/design/drafts/RPS-011-gestures/`. All files: 512 × 512, viewBox `0 0 512 512`; no text, fonts, images, scripts or external references.

| Approved file (under `docs/design/approved/RPS-011-gestures/`) | Gesture | SHA-256 |
|---|---|---|
| `player-rock-blue.svg` | Player Rock (blue) | `d5d7789eae92bf900b1225a9be5de9623275a3c6b506d21ecfa5fca8d7cd01a1` |
| `player-paper-blue.svg` | Player Paper (blue) | `b5d020f6a17ab9a24925827618c0f43ddfa28b94021ec62bf8e12baa79f09a5f` |
| `computer-paper-red.svg` | Computer Paper (red) | `b8b3d7434f6c7fa730ca41028de4f6ba4d21ce2d6c13ff7c97e3fd2c6d6f35a7` |
| `computer-scissors-red.svg` | Computer Scissors (red) | `882413c88c35de61f5e555384321b7e395546614fce3d7c3787739ebfaa28e7a` |

Hashes apply to the exact file bytes at approval. Verified line endings: all four files use CRLF throughout, with no trailing newline (`player-rock-blue.svg` 20 CR / 20 LF; `player-paper-blue.svg` 36 / 36; `computer-paper-red.svg` 37 / 37; `computer-scissors-red.svg` 21 / 21). These bytes are preserved as approved (R11-5). The root `.gitattributes` marks these SVG paths `-text`, so Git stores and checks them out byte-for-byte on every platform and the hashes above remain reproducible from the repository.

## 6. Authorization status

- RPS-011 gesture artwork: **PO APPROVED**. Integration into `public/` and application source: **authorized (G-4) and completed** — byte-identical copies in `public/images/rps-011/`, hashes unchanged (§5).
- C5 commit: completed (`7e0f1bc`), after C4 (`deacd8b`). Commit authorization does not grant G-4 or source integration.
- RPS-011 implementation specification: [RPS-011 V1.0](../../implementation/active/RPS-011-Gameplay-Animation-Implementation-Specification-V1.0.md), **PO APPROVED – Implementation Baseline** (G-1 Met, 2026-12-08). Specification approval does not grant G-4.
- Source implementation: **G-4 GRANTED; implementation COMPLETED; PO acceptance ACCEPTED** (2026-12-08).
- Sound effects: **postponed.**

## 7. Change log

| Version | Change |
|---|---|
| V1.0 | Gesture artwork and D-8, D-9 PO APPROVED; artwork hashes (§5); authorization status (§6) |
| V1.0 (status correction, 2026-12-08) | C5 documentation/artwork commit completed: `7e0f1bc`. Records Git commit history only. Does **not** grant G-4 implementation authorization or authorize source integration. No decision, hash or authorization status changed. |
| V1.0 (status correction, 2026-12-08) | §6: implementation specification status updated from "not yet written" to drafted, pending PO approval. No decision or authorization status changed. |
| V1.0 (status correction, 2026-12-08) | §6: specification link updated to `implementation/active/` and status to PO APPROVED – Implementation Baseline (G-1 Met). No artwork decision, hash or G-4 status changed. |
| V1.0 (status correction, 2026-12-08) | Header and §6: authorization status updated after RPS-011 implementation and PO acceptance — G-4 GRANTED, integration into `public/` authorized and completed, implementation COMPLETED, PO acceptance ACCEPTED. No artwork decision, approved decision text or hash changed. |

**END — RPS-011-DR-01 V1.0.**
