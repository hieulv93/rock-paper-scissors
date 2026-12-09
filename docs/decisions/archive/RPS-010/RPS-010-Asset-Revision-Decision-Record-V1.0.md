# RPS ARENA — RPS-010 Asset Revision Decision Record

| Field | Value |
|---|---|
| Document ID | RPS-010-DR-01 |
| Version | V1.0 |
| Status | **PO APPROVED decisions P-1 – P-11.** Artwork revision is **NOT authorized**. G-4 (source implementation) is **NOT granted**. |
| Approval date | 2026-12-08 |
| Phase | Phase 1 — Computer Mode |
| Governing specification | [RPS-010 V1.0](../../../implementation/active/RPS-010-Landing-Screen-V3-Implementation-Specification-V1.0.md) (PO APPROVED) |
| Source of decisions | RPS-010 Checkpoint 0.5 — Git & Asset Readiness Preparation report, 2026-12-08, §11 "Remaining PO Decisions" (P-1 – P-11). The report was delivered in the working session and is not stored in the repository; the findings it relied on are summarised in §2 below. |
| Repository basis | Branch `docs/rps-010-specification` @ `bbc2d0f` (V1.0 specification) |

## 1. Purpose and relationship to V1.0

This record captures the PO decisions taken on the Checkpoint 0.5 report. It **supplements** the V1.0 specification for asset preparation and Git sequencing. It does **not** change any V1.0 functional, UX, accessibility, responsive or acceptance requirement.

| V1.0 section | Effect of this record |
|---|---|
| §13.1 Production artwork | Confirms that A-02, A-03 and A-04 require separate Desktop and Mobile variants (already listed in §13.1) and adds the revision constraints P-1 – P-3. |
| §13.2 Typography | Adds a design rule for text **inside SVG artwork** (P-4, P-5), which §13.2 did not cover. The §13.2 HTML usage list (PLAY NOW, GAME OPTIONS, mode-strip labels, Options H1) is unchanged. Consistent with AC-19 (no synthetic italic on Bangers). |
| §14.1 Gates | G-1 and G-3 status references corrected (see §5). G-2 and G-4 remain pending. |
| §16 R-04 | P-9 keeps the background files unchanged; performance is reported during implementation. |

## 2. Findings the decisions rely on (Checkpoint 0.5, CONFIRMED)

- The A-04 Computer fist is drawn with the wrist bottom-left and the fist upper-right — the same direction as A-03 — while both V3 references show the Computer arm entering from the right edge with the fist facing the centre.
- A-03 and A-04 wristbands carry a white diamond (`A-03-player-scissors-blue.svg:14`, `A-04-computer-rock-red.svg:13`); the references show a star.
- SVG text is editable `<text>` using system fonts with synthetic italic/weight: `A-02-logo-lockup.svg:12-14` ("ROCK", "PAPER", "SCISSORS"; `Impact, Arial Black`), `A-05-brand-badge.svg:13` ("RPS ARENA"; `Arial Black`), `A-06-help.svg:8` ("?"; `Arial Black`).
- An SVG displayed through `<img>` / `next/image` cannot use page web fonts, so naming Bangers inside the SVG would not render Bangers.
- The 14 SVG files under `docs/design/drafts/A-02-to-A-09/` are byte-identical (SHA-256) to their `docs/design/approved/A-02-to-A-09/` counterparts.
- A-01 PNGs: 8-bit RGB, no alpha, ≈ 2.3 MB each, with an embedded C2PA (`caBX`) provenance chunk.

## 3. Decisions (PO APPROVED, 2026-12-08)

| ID | Decision (as approved) | Affects |
|---|---|---|
| P-1 | Mirror A-04 so the Computer fist faces toward the centre. | Artwork revision |
| P-2 | Retain the white diamond wristband marks. | Artwork revision |
| P-3 | Preserve forearm design; only adjust size and placement in variants. | Artwork revision |
| P-4 | Use Bangers for A-02 and A-05. Keep the A-06 question mark as an icon glyph. | Artwork revision |
| P-5 | Convert applicable Bangers SVG text into outlined paths. Record this as a design decision. Do not embed the font or rely on page web fonts inside SVG images. | Artwork revision (design decision) |
| P-6 | Exclude the 14 byte-identical SVG files under `docs/design/drafts/A-02-to-A-09/`. Do not delete them. Commit the concept reference PNG at `docs/design/drafts/A-02-to-A-05/A-02-to-A-05-approved-concept-reference.png`. | Git sequencing |
| P-7 | Create the feature branch only after C4, once final revised artwork has been produced and approved. | Git sequencing |
| P-8 | Artwork revision requires a separate authorization. | Artwork revision; Git sequencing (gates C4) |
| P-9 | Keep A-01 background PNGs unchanged. Report performance during implementation. | Artwork (no revision); implementation reporting |
| P-10 | Preserve C2PA metadata. | Artwork (no revision) |
| P-11 | Do not push or merge `docs/rps-010-specification` into `main`. Use the docs branch as the eventual feature branch base. | Git sequencing |

### 3.1 Decisions affecting artwork revision

P-1, P-2, P-3, P-4, P-5 and P-8 govern the future revision of A-02, A-03, A-04 and A-05. P-9 and P-10 confirm that A-01 is **not** revised. P-4 confirms that A-06 is **not** revised for typography.

### 3.2 Decisions affecting Git branch sequencing

P-6, P-7, P-8 and P-11. Approved sequence on `docs/rps-010-specification`:

| Step | Content | Status |
|---|---|---|
| C1 | Approved artwork basis A-01 – A-09 (16 files) | Authorized (Checkpoint 0.7) |
| — | Concept reference PNG (P-6) | Authorized (Checkpoint 0.7) |
| C2 | Bangers font and OFL licence | Authorized (Checkpoint 0.7) |
| C3 | This decision record and the §14.1 status correction | Authorized (Checkpoint 0.7) |
| C4 | Revised A-02 – A-05 artwork, PO-approved | **Not authorized** (P-8) |
| Branch | `feat/rps-010-landing-v3` created from the docs branch tip after C4 | **Not authorized** until C4 is approved (P-7, P-11) |

## 4. Asset revision constraints (for the future, separately authorized revision)

| Asset | Required outputs | Required changes | Must remain unchanged |
|---|---|---|---|
| A-02 Logo | Desktop and Mobile variants (§13.1) | "ROCK", "PAPER", "SCISSORS" set in Bangers and converted to outlined paths (P-4, P-5); no `font-style="italic"` or synthetic weight | Crown, burst, white plate, word order and stacking, word colours, outlines, shadow style |
| A-03 Player hand | Desktop and Mobile variants | Size and placement only (P-3) | Scissors gesture, face, blue wristband with white diamond (P-2), forearm design (P-3), outline style |
| A-04 Computer fist | Desktop and Mobile variants | Mirrored to face the centre (P-1); size and placement only (P-3) | Fist gesture, face, red wristband with white diamond (P-2), forearm design (P-3), outline style |
| A-05 Brand badge | Single asset (§13.1) | "RPS ARENA" set in Bangers and converted to outlined paths (P-4, P-5) | Navy plate, gold border, crown, star, outline style |
| A-06 Help icon | — | None; "?" stays an icon glyph (P-4) | Entire asset |
| A-01, A-07 – A-09 | — | None (P-9, P-10 for A-01) | Entire assets, including A-01 C2PA metadata |

Accessible names for outlined text come from HTML (Landing H1 "Rock Paper Scissors", badge `alt`, Help button name), per V1.0 AX-01, AX-03 and AX-04. Each revision requires preview against the V3 references at the §6.3 viewports and PO approval before integration (OP-11).

## 5. Gate status

| Gate | Status after this record |
|---|---|
| G-1 Specification approval | **Met** — V1.0 PO APPROVED |
| G-2 Production assets PO-approved | **Pending** — basis A-01 – A-09 approved; revisions under §4 not yet authorized, produced or approved |
| G-3 Bangers font with OFL text | **Met** — `docs/design/approved/fonts/Bangers-Regular.ttf` (Bangers Regular, Version 2.100) and `OFL.txt` (SIL OFL 1.1) committed on `docs/rps-010-specification` |
| G-4 Implementation authorization | **NOT granted** |

## 6. Approved asset basis (SHA-256 at approval)

| File | SHA-256 |
|---|---|
| `docs/design/approved/A-01-Background/A-01a-background-landscape-1672x941.png` | `1317144f1145c710ea34b9e2511a588197b0a806a196b1ad15f0615c4af3ba5c` |
| `docs/design/approved/A-01-Background/A-01b-background-portrait-941x1672.png` | `e3fa32a82d472bff5267d6b497bba0dd4e463b5f509b706ddd638ebdf0b5a02f` |
| `docs/design/approved/A-02-to-A-09/A-02-Logo/A-02-logo-lockup.svg` | `4b1534fb822258d87848e5903caa6e866bd6867297878e239fbf130e2b9e5833` |
| `docs/design/approved/A-02-to-A-09/A-03-Player-Hand/A-03-player-scissors-blue.svg` | `a7ec052b6c50b05fbd78285ca1fedf9022cfdbb049b3ba47666d9e51982c3889` |
| `docs/design/approved/A-02-to-A-09/A-04-Computer-Hand/A-04-computer-rock-red.svg` | `3ddfd77aada6e127a1ae5031de6725d9948a5de2da597662c57403fefcd96c62` |
| `docs/design/approved/A-02-to-A-09/A-05-Brand-Badge/A-05-brand-badge.svg` | `5b48830ea5ac4f8c760cd80d450242c6151cb1521c53cb641c8c3ead70527304` |
| `docs/design/approved/A-02-to-A-09/A-06-Help/A-06-help.svg` | `05baf5fbd01259be2dbdd11afc8844c7229137949e90b57cc1a80241fdee0130` |
| `docs/design/approved/A-02-to-A-09/A-07-Button-Icons/A-07-gear.svg` | `06780cb2cf199a117edcb4df48cf5eeb49ff659baae3db0abc4d914057d4b8ef` |
| `docs/design/approved/A-02-to-A-09/A-07-Button-Icons/A-07-play.svg` | `ce0b21e538571f725ac75e6d7404a7137f13fa8963ef70891bd8a9531b6725cd` |
| `docs/design/approved/A-02-to-A-09/A-08-Mode-Strip/A-08-01-single-round.svg` | `47b4db0d494c6cef49f309a1affb01262d3d7c85cce4ecd46c3a97bbac93ea34` |
| `docs/design/approved/A-02-to-A-09/A-08-Mode-Strip/A-08-02-best-of.svg` | `74f58d2b233a08a5824aa6737877148fa90a32a89ffc715dfc0ade7a08afc393` |
| `docs/design/approved/A-02-to-A-09/A-08-Mode-Strip/A-08-03-endless.svg` | `f1f1d28b699d5e9b40b3cd099412100f9d4977867179833e0e33de5dde41de23` |
| `docs/design/approved/A-02-to-A-09/A-08-Mode-Strip/A-08-04-play-computer.svg` | `1a74bf5991e26ee30d2895e9c8594627d4b8ec5d33c1f8f08e150e0e83e9a260` |
| `docs/design/approved/A-02-to-A-09/A-09-Decorative/A-09-burst-large.svg` | `3d3cc46a3d8909663a1dbac3d72e46bfb4e89f937a7fbb97472f96f96c2553e8` |
| `docs/design/approved/A-02-to-A-09/A-09-Decorative/A-09-cloud-large.svg` | `9254ff406bb457e3929d407b914f99ba22f89446e88373578e0c9915f7c65be0` |
| `docs/design/approved/A-02-to-A-09/A-09-Decorative/A-09-star-large.svg` | `86edcf61861026389d289747ab311716e37fe8f849f15a4f5f18529929b0958a` |
| `docs/design/approved/fonts/Bangers-Regular.ttf` | `1f9bcc5a779979918a0b8bbff38c87378040f0e52a45eecd47be7b2c6da363c2` |
| `docs/design/approved/fonts/OFL.txt` | `860fba9b576360e57affcdd94994c70bf06da151415b3cf283d27e8c8354d1cc` |
| `docs/design/drafts/A-02-to-A-05/A-02-to-A-05-approved-concept-reference.png` (reference only) | `b5120f3ece786d019c1be6239853f54c6401c67af8718c810e09a66049939457` |

The SVG files and `OFL.txt` use CRLF line endings in the working tree; with `core.autocrlf=true` Git stores them with LF, so the hashes above apply to a Windows checkout. PNG and TTF hashes are platform-independent.

Excluded and left untracked (P-6): the 14 SVG files under `docs/design/drafts/A-02-to-A-09/`, byte-identical to the approved basis.

## 7. Authorization status

- Artwork revision (variants, mirroring, SVG text conversion): **NOT authorized** — requires a separate authorization (P-8).
- Feature branch `feat/rps-010-landing-v3`: **NOT created** — only after C4 is produced and PO-approved (P-7).
- Push or merge of `docs/rps-010-specification`: **NOT authorized** (P-11).
- Source implementation IMP-01 – IMP-07: **NOT authorized. G-4 is NOT granted.**

**END — RPS-010-DR-01 V1.0.**
