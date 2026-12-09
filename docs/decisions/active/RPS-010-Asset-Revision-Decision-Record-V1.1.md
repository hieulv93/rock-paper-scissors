# RPS ARENA — RPS-010 Asset Revision Decision Record

| Field | Value |
|---|---|
| Document ID | RPS-010-DR-01 |
| Version | V1.1 |
| Status | **PO APPROVED decisions P-1 – P-11 and P-12 – P-15. Revised A-02 – A-05 artwork PO APPROVED. G-2 Met.** G-4 (source implementation) is **NOT granted**. C4 commit completed (`deacd8b`). |
| Supersedes | [V1.0](../archive/RPS-010/RPS-010-Asset-Revision-Decision-Record-V1.0.md), retained unchanged as the historical record |
| Approval dates | P-1 – P-11: 2026-12-08. Revised artwork and P-12 – P-15: 2026-12-08 |
| Phase | Phase 1 — Computer Mode |
| Governing specification | [RPS-010 V1.0](../../implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md) (PO APPROVED) |
| Source of decisions | P-1 – P-11: RPS-010 Checkpoint 0.5 report, §11 (see V1.0). Artwork approval and P-12 – P-15: PO review of the Checkpoint 0.8 artwork revision and the Development Ready assessment, 2026-12-08 (delivered in the working session; not stored in the repository) |
| Repository basis | Branch `docs/rps-010-specification` @ `e65f1f4` |

## 1. Purpose and relationship to V1.0

V1.1 records the PO approval of the revised A-02 – A-05 artwork (Checkpoint 0.8). It also records two refinements that go beyond the V1.0 §4 constraints, the SHA-256 hashes of the approved revision, the G-2 gate status and the Git sequencing for the approved artwork. Decisions P-1 – P-11 are unchanged and remain as recorded in V1.0 §3.

V1.1 does **not** change any V1.0 specification functional, UX, accessibility, responsive or acceptance requirement.

**Branch scope note (2026-12-09).** This copy of the record is on the Landing Page V3 branch merged into `main`. That branch excludes RPS-011 work (including RPS-011-DR-01 and the RPS-011 gesture artwork) and all draft artifacts under `docs/design/drafts/` (Checkpoint 0.8 draft originals, README and previews; the concept reference PNG; the A-02 – A-09 draft SVGs). These items and the original commit history cited in §7 and §8 are preserved on the branch `archive/rps-011-rps-012-and-drafts-20261209`. References to them below are historical and are not links to files in this branch. No decision, hash or gate status is changed by this note.

| V1.0 specification section | Effect of this record |
|---|---|
| §13.1 Production artwork | Revised A-02 – A-05 desktop/mobile variants are PO-approved production artwork (OP-11 satisfied for A-01 – A-09). |
| §14.1 Gates | G-2 **Met** (see §6). G-4 unchanged (**NOT granted**). |

## 2. Decisions P-1 – P-11 (unchanged)

See [V1.0 §3](../archive/RPS-010/RPS-010-Asset-Revision-Decision-Record-V1.0.md). In summary: P-1 mirror A-04 to face the centre; P-2 keep the white diamond wristband marks; P-3 keep forearm design, adjusting only size and placement; P-4 / P-5 Bangers text in A-02 and A-05 converted to outlined paths, A-06 "?" stays an icon glyph; P-6 exclude the 14 byte-identical draft SVGs and commit the concept reference; P-7 feature branch only after C4; P-8 artwork revision separately authorized; P-9 / P-10 A-01 unchanged with C2PA metadata preserved; P-11 do not push or merge the docs branch.

## 3. Approved refinements beyond the V1.0 §4 constraints (PO APPROVED, 2026-12-08)

V1.0 §4 listed elements that "must remain unchanged". The PO approved the following refinements, which supersede §4 for the listed elements only.

| ID | Asset | Approved refinement | V1.0 §4 element superseded |
|---|---|---|---|
| R-A02 | A-02 Logo | ROCK / PAPER / SCISSORS lettering enlarged ×1.17 (font sizes 70 / 70 / 64 → 81.9 / 81.9 / 75.1; size ratio kept), lines re-spaced to a 4-unit gap between text outlines, block raised 12 units, each line centred on its ink width; ≥ 22 units clearance from the white-plate outline centre-line (achieved minimum 22.5). | "Required changes" for A-02 extended beyond text conversion to lettering size and spacing. Crown, burst, white plate, word order and stacking, word colours, outlines and shadow style remain unchanged. |
| R-A05 | A-05 Brand badge | Frame reshaped from the 476 × 310 rounded rectangle to a 550 × 120 horizontal pill (`rx` 60), same layer structure and styling (navy plate `#071d50`, `#111` stroke 18, gold inner border inset 12, stroke 14, approved shadow filter and gradients). Crown is the approved path translated (−40, −2) to overlap the pill's top-left end. Star is the approved path scaled 0.6 and placed inside the pill right of the lettering, stroke compensated so the rendered outline stays 7. "RPS ARENA" stays Bangers size 70, outlined. | "Navy plate, gold border, crown, star" — plate/border **shape**, crown **position** and star **scale and position** changed. Colours, outline style and drawn paths of crown and star remain as approved. |

Technical details of both refinements are in the Checkpoint 0.8 draft README (not part of this branch; preserved on the archive branch, see the branch scope note in §1).

## 4. Further decisions (PO APPROVED, 2026-12-08)

| ID | Decision | Affects |
|---|---|---|
| P-12 | Preserve all approved SVG bytes, including the existing `<!-- RPS-010 Checkpoint 0.8 DRAFT (not approved) … -->` comment on line 2. Approval status is recorded in this record and in the READMEs, not in the SVG files. | Artwork (no byte change) |
| P-13 | Copy the approved artwork into `docs/design/approved/A-02-to-A-05-revision/`, preserving the original draft files (draft originals not part of this branch; see §1 branch scope note). | Artwork location |
| P-14 | Keep the Checkpoint 0.8 draft preview PNGs out of the C4 commit. | Git sequencing |
| P-15 | RPS-011 gesture artwork is handled in a separate C5 commit after C4, recorded in RPS-011-DR-01 (outside this branch's scope; see §1 branch scope note). | Git sequencing |

## 5. Approved revised artwork (SHA-256 at approval)

Approved copies are in `docs/design/approved/A-02-to-A-05-revision/`. They are byte-identical to the Checkpoint 0.8 draft originals (not part of this branch; see §1 branch scope note).

| Approved file (under `docs/design/approved/A-02-to-A-05-revision/`) | Intrinsic size | viewBox | SHA-256 |
|---|---|---|---|
| `A-02-Logo/A-02-logo-lockup-desktop.svg` | 479 × 470 | `24 0 461 452` | `56f1b52bfb901469eee4a09d6906eca33f2d860a46c806eb4ddc43c84848287d` |
| `A-02-Logo/A-02-logo-lockup-mobile.svg` | 479 × 470 | `24 0 461 452` | `ecec3e6d4d64335e5de4b49483ee52480576092677ac40c1e6571441ea12e48d` |
| `A-03-Player-Hand/A-03-player-scissors-blue-desktop.svg` | 435 × 400 | `9 49 483 444` | `a314090a0c72534a53d1c5f85d0d6b3f4ead145c1c252830a8e173a90503b60a` |
| `A-03-Player-Hand/A-03-player-scissors-blue-mobile.svg` | 419 × 385 | `9 49 483 444` | `bf0bc7c1d8ddd3cbb1f476b53af1f988b454147e65be3818ffacc959d4af6733` |
| `A-04-Computer-Hand/A-04-computer-rock-red-desktop.svg` | 363 × 340 | `78 102 418 391` | `1bd56bd2016529671e35ef6f585ea9831b7d608165e2b47a3d0d03446a31353e` |
| `A-04-Computer-Hand/A-04-computer-rock-red-mobile.svg` | 412 × 385 | `78 102 418 391` | `4a87c3c77fd86297908552ae6b4ba3628243ea1e2cb003917ba26ec603203e58` |
| `A-05-Brand-Badge/A-05-brand-badge.svg` | 326 × 95 | `0 22 586 171` | `53b98861e0e8dd2251ab398c5f25c1ea35f44e0ade8acf5be1c154eecd99e992` |

Hashes apply to the exact file bytes at approval. Verified line endings (no file ends with a trailing newline): A-02 desktop and mobile use CRLF throughout (17 CR / 17 LF); A-03 desktop and mobile are mixed — line 1 CRLF, all other lines LF (1 CR / 18 LF); A-04 desktop and mobile are mixed (1 CR / 19 LF); A-05 is mixed (9 CR / 15 LF). These bytes are preserved as approved (P-12). The root `.gitattributes` marks these SVG paths `-text`, so Git stores and checks them out byte-for-byte on every platform and the hashes above remain reproducible from the repository.

Notes:
- The A-02 desktop and mobile variants share identical lettering and the same intrinsic size (479 × 470, height-bound when contain-fitted into the §13.1 derived sizes); they differ only in the line-2 comment.
- The approved A-01 – A-09 basis, font and concept reference (the concept reference is a draft artifact, not part of this branch) in [V1.0 §6](../archive/RPS-010/RPS-010-Asset-Revision-Decision-Record-V1.0.md) are unchanged (re-verified 2026-12-08, all 19 hashes match). The original A-02 – A-05 files in `docs/design/approved/A-02-to-A-09/` remain as the approved basis and are not deleted.
- Correction to V1.0 §6 line-ending note (verified 2026-12-08): the 14 A-02 – A-09 basis SVGs are LF; their recorded hashes match the LF content stored in Git and do not match a CRLF Windows checkout. `OFL.txt` is CRLF and its hash applies to a Windows checkout as stated.

## 6. Gate status

| Gate | Status after this record |
|---|---|
| G-1 Specification approval | **Met** — V1.0 PO APPROVED |
| G-2 Production assets PO-approved | **Met** — A-01, A-06 – A-09 approved basis (V1.0 §6); revised A-02 – A-05 approved (§5) |
| G-3 Bangers font with OFL text | **Met** — `docs/design/approved/fonts/` |
| G-4 Implementation authorization | **NOT granted** |

## 7. Git sequencing on `docs/rps-010-specification`

| Step | Content | Status |
|---|---|---|
| C1 | Approved artwork basis A-01 – A-09 (16 files) | Committed (`3b72f58`) |
| — | Concept reference PNG (P-6) | Committed (`60fb34d`); draft artifact, not part of this branch |
| C2 | Bangers font and OFL licence | Committed (`6534441`) |
| C3 | Decision record V1.0 and §14.1 status correction | Committed (`e65f1f4`) |
| C4 | Approved revised A-02 – A-05 (7 SVGs in `docs/design/approved/A-02-to-A-05-revision/` and their draft originals), Checkpoint 0.8 README, this record, §14.1 G-2 update. Preview PNGs excluded (P-14). | Artwork **PO APPROVED**; committed (`deacd8b`, PO-authorized). The commit also included `.gitattributes` and RPS-011-DR-01. On this branch only the approved copies, this record and `.gitattributes` are present |
| C5 | RPS-011 gesture artwork (P-15) | Committed separately (`7e0f1bc`, PO-authorized). Outside this branch's scope; preserved on the archive branch (§1 branch scope note) |
| Branch | `feat/rps-010-landing-v3` created from the docs branch tip after C4 | **NOT authorized** (P-7, P-11) |

The 14 byte-identical A-02 – A-09 draft SVGs remain excluded and untracked (P-6).

## 8. Authorization status

- Revised A-02 – A-05 artwork: **PO APPROVED.** Integration into `public/` or application source: **NOT authorized.**
- C4 and C5 commits: completed (`deacd8b`, `7e0f1bc`) under separate PO authorizations. Commit authorization does not grant G-4.
- Feature branch `feat/rps-010-landing-v3`: **NOT created.**
- Push or merge of `docs/rps-010-specification`: **NOT authorized** (P-11).
- Source implementation IMP-01 – IMP-07: **NOT authorized. G-4 is NOT granted.**

## 9. Change log

| Version | Change |
|---|---|
| V1.0 | P-1 – P-11 recorded; approved basis hashes; G-1 / G-3 Met; G-2 Pending |
| V1.1 | Revised A-02 – A-05 PO APPROVED with hashes (§5); refinements R-A02 and R-A05 recorded (§3); P-12 – P-15 (§4); G-2 Met (§6); C4/C5 sequencing (§7). P-1 – P-11 unchanged. |
| V1.1 (status correction, 2026-12-08) | C4 / C5 commit status only (header, §7, §8): "NOT authorized" corrected to completed (`deacd8b`, `7e0f1bc`). No decision, hash, gate or G-4 status changed. |
| V1.1 (addendum, 2026-12-09) | §10 added: four artwork-only SVG derivatives and HTML rendering of the artwork lettering (Typography Rendering Refactor). §1 – §8, all decisions and all recorded hashes unchanged. |
| V1.1 (branch-scope edit, 2026-12-09) | Landing Page V3 merge branch: §1 branch scope note added; links and path references to RPS-011-DR-01 and `docs/design/drafts/` (§3, §4 P-13 – P-15, §5, §7) revised to plain references, because those files are excluded from this branch and preserved on `archive/rps-011-rps-012-and-drafts-20261209`. No decision, hash, gate or G-4 status changed. |

## 10. Addendum — Typography Rendering Refactor (2026-12-09)

Authority: user/PO authorization of the Typography Rendering Refactor (Landing A-01 – A-09), 2026-12-09, delivered in the working session; implementation report accepted. Committed together with this addendum; no commit hash is recorded here.

**Decision.** Lettering embedded in the Landing artwork is rendered as HTML text over an artwork-only image instead of inside the SVG. SVG keeps the artwork (plates, crown, star, outlines, shadow); HTML/CSS renders the typography. This is a rendering change, not a redesign: font, size, colour, outline, baseline and position are the artwork's own values, applied in each SVG's viewBox units so the text scales with the image.

| Asset | Lettering | Rendering |
|---|---|---|
| A-02 logo (desktop, mobile) | ROCK / PAPER / SCISSORS (outlined Bangers paths, sizes 81.9 / 81.9 / 75.1, `#ed1526` / `#ffcf00` / `#00c9ed`, `#111` stroke 11 under the fill) | HTML text in the Landing H1 (`landing-logo.tsx`) |
| A-05 brand badge | RPS ARENA (outlined Bangers path, size 70, white, `#111` stroke 5 under the fill) | HTML text, `aria-hidden`, inside the badge's `role="img"` named "RPS ARENA" (`brand-badge.tsx`) |
| A-06 Help | `?` (SVG `<text>`, Arial Black 900, size 330, white, `#111` stroke 15, centred at x 256, baseline y 365) | HTML text, `aria-hidden`, inside the Help button named "Help" (`help-button.tsx`) |
| A-01, A-03, A-04, A-07 – A-09 | none (shapes only) | Unchanged |

**New artwork-only derivatives** (`public/images/landing/`, covered by the existing `-text` rule in `.gitattributes`). Each is its source file with only the lettering element(s) removed and a derivation note at line 2 (A-02, A-05: replacing the source's line-2 comment; A-06: inserted, as its source has no comment); every other byte is identical. Intrinsic size and viewBox are unchanged.

| File | Derived from | Removed | SHA-256 | Line endings |
|---|---|---|---|---|
| `A-02-logo-lockup-desktop-artwork.svg` | `A-02-logo-lockup-desktop.svg` (§5) | 3 lettering paths | `66a515805c65914b6905f0fe24494a6f5411622f280e640b8dc01fba0ab78f5f` | CRLF (14 CR / 14 LF) |
| `A-02-logo-lockup-mobile-artwork.svg` | `A-02-logo-lockup-mobile.svg` (§5) | 3 lettering paths | `089a7a42d953e42bc8a2ee8aa16c5c898065b53c38a12d09400a77e43a11e088` | CRLF (14 CR / 14 LF) |
| `A-05-brand-badge-artwork.svg` | `A-05-brand-badge.svg` (§5) | 1 lettering path | `fd75b272c14d8587b9169b9614f72f8a84cd1e5dec60d5ff3a9b2dcdee8503d8` | Mixed (8 CR / 14 LF) |
| `A-06-help-artwork.svg` | `A-06-help.svg` (approved basis, V1.0 §6) | 1 `<text>` element | `75f1f4e2213ca005bcf3447734c66329633e2bf9c666512eaffd07259ad0a470` | LF (8 LF) |

**Approved originals.** The approved A-02, A-05 and A-06 files remain in `public/images/landing/` and in `docs/design/approved/`, unmodified; the §5 hashes were re-verified on 2026-12-09 against the files in `public/images/landing/`. They are no longer referenced by the Landing source.

**Known rendering differences.** (1) Chromium applies a fixed join to HTML text stroke and ignores `stroke-linejoin`, so a few sharp outline corners of the A-02 lettering lose sub-pixel miter tips. (2) The lettering now depends on the self-hosted Bangers face (preloaded, `font-display: swap`); until it loads, or if it fails, the next/font fallback face (`bangers Fallback`, local Arial, `size-adjust` 83.35%) is shown. A-02 and A-05 words are anchored at the centre of their Bangers advance box (fallback-alignment fix, 2026-12-09), so fallback text stays centred on the same axis; A-06 is centred by `text-align`. Because that face is wider than Bangers, the A-02 and A-05 lettering use a dedicated fallback instead (PO-approved, 2026-12-09): `RPS Lettering Fallback`, the same local Arial at `size-adjust` 66%, listed directly after the Bangers family `bangers`. Measured with Bangers blocked (1920 × 1080 and 390 × 844): ROCK, PAPER and SCISSORS stay centred and inside the white plate including its outline (tightest: SCISSORS, 5.7 units left / 13.4 right); A-05 RPS ARENA uses its own fallback (PO-approved, 2026-12-09): `RPS Badge Fallback`, the same local Arial at `size-adjust` **60%**, because at 66% its upright R overlapped the crown's lower-right corner by about 8 units. Measured at 60% with Bangers blocked (1920 × 1080 and 390 × 844): centred at x 329.98 (design centre 329.99), 3.8 units clear of the crown and 11.1 units clear of the star, outline to outline. With Bangers loaded, the logo and badge render pixel-identical to the version without these fallbacks (0 changed pixels at 1920 × 1080, 768 × 1024, 390 × 844 and 844 × 390). PLAY NOW, GAME OPTIONS and A-06 keep their existing font stacks. Layout boxes are unaffected (measured CLS 0).

**END — RPS-010-DR-01 V1.1.**
