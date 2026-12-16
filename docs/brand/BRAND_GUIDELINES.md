# RPS ARENA Brand Guidelines (Web)

**Sources of truth**

- **Logos:** [`RPS-ARENA-PNG-Master-v1/`](RPS-ARENA-PNG-Master-v1/), the high-resolution PNG Master v1. It supplies the full, horizontal, stacked and mono logos.
- **Mark, circular icon, app icon and browser icons:** [`RPS Arena Official Logo Assets Sheet.png`](RPS%20Arena%20Official%20Logo%20Assets%20Sheet.png), Official Logo Assets v1.0, PO **APPROVED**. The PNG Master versions of these are not in production yet (see section 1.1).

Both sources must stay unchanged. Do not redesign, redraw or reinterpret the logo.

## 1. Logo variants

| Variant | File | Format / size (px) | Source | Use |
|---|---|---|---|---|
| Full logo (primary) | `public/brand/logo-full.png` | PNG, transparent, 1800 × 1731 | PNG Master v1 | Primary brand use (not used by a screen yet) |
| Horizontal logo | `public/brand/logo-horizontal.png` | PNG, transparent, 2400 × 800 | PNG Master v1 | Header / navbar (Landing header, Online header) |
| Stacked logo | `public/brand/logo-stacked.png` | PNG, transparent, 1200 × 1154 | PNG Master v1 | Compact layouts (not used by a screen yet) |
| Mono logo | `public/brand/logo-mono.png` | PNG, transparent, greyscale, 1200 × 1154 | PNG Master v1 | Monochrome contexts (not used by a screen yet) |
| Logo mark | `public/brand/logo-mark.png` | PNG, transparent, 218 × 132 | Sheet v1.0 | Icon only (hands + burst, no wordmark) |
| Circular icon | `public/brand/logo-circle.png` | PNG, transparent, 512 × 512 | Sheet v1.0 | Brand avatar outside the app (for example a social or store profile; not used by a screen) |
| Brand Avatar Mark | `public/brand/avatar-mark.png` | PNG, transparent, 512 × 512 | Fist from PNG Master v1 | Default player avatar (no text). PO APPROVED 2026-12-16 |
| App icon | `public/brand/app-icon-512.png` | PNG, opaque, full-bleed, 512 × 512 | Sheet v1.0 | Mobile / PWA icon. Platforms apply the corner mask |
| Favicon | `src/app/favicon.ico` | ICO 16 / 32 / 48 | Sheet v1.0 | Browser tab |
| Favicon PNG | `src/app/icon.png`, `public/brand/favicon-32.png` | PNG 128 × 128, 32 × 32 | Sheet v1.0 | Modern browsers, reuse |
| Apple touch icon | `src/app/apple-icon.png` | PNG, opaque, 180 × 180 | Sheet v1.0 | iOS home screen |

The four PNG Master logos in `public/brand/` are byte-identical copies of the package files.

In code, reference the logos only through `src/features/brand/brand-assets.ts` (`brandAssets`, `BRAND_NAME`). Next.js emits the `<link>` tags for the icons in `src/app/` automatically.

**Delivery.** The masters are 0.7–2.3 MB each. Render them with `next/image`, an accurate `sizes` and no `unoptimized`. The browser then downloads a resized WebP that matches its screen (for example 23 KB, 50 KB and 103 KB for the Online header at 1×, 2× and 3×). Do not link to a master directly from a page.

### 1.1 PNG Master v1 files not in production

| Package file | Reason |
|---|---|
| `logo-mark-DRAFT.png` | Marked DRAFT. The crop cuts through the wordmark |
| `logo-circle.png` | The white ring is present on the blue half only and missing on the red half |
| `app-icon-1024.png` | The white outline is cut flat at the left and right burst tips, and a thin dark contour line shows inside it |
| `favicon-16.png`, `favicon-32.png` | Derived from the app icon without optical simplification. "RPS" is not readable at these sizes. The current favicon is |
| `favicon-48.png`, `favicon-128.png` | Usable on their own, but kept out so that every browser icon shows the same artwork |
| `asset-contact-sheet.png` | Preview only |

Corrected versions need PO approval before they replace the Sheet v1.0 files.

**SVG status.** No vector source exists. Both sources are raster. A faithful vector cannot be made from them without redrawing the artwork, and an SVG that only wraps the PNG is not allowed. SVG files need the designer's vector masters.

## 2. Colours

| Token | CSS variable (`src/app/globals.css`) | Value |
|---|---|---|
| Primary Blue | `--brand-blue` | `#0D6EFD` |
| Primary Red | `--brand-red` | `#FF383B` |
| Accent Yellow | `--brand-yellow` | `#FFC400` |
| Text / Outline | `--brand-ink` | `#0B1E4B` |
| Background | `--brand-white` | `#FFFFFF` |

New brand-facing UI uses these variables. The approved RPS-010 Landing artwork keeps its own approved palette (`--landing-*`). Do not recolour it as part of brand work.

## 3. Typography

- **Bangers** (Google Fonts), SIL Open Font License 1.1. The licence is `src/app/fonts/OFL.txt` and the font is loaded locally as `--font-bangers` / `--font-display`. Use it for display text only.
- The **logo lettering is artwork**. It is part of the logo images and is not set in Bangers. Never retype the wordmark in a font.

## 4. Usage rules

- **No distortion.** Always render a logo at its own aspect ratio (fixed width with `height: auto`, or the width/height from `brandAssets`). Do not stretch, skew, rotate, recolour, crop, add effects or rearrange elements.
- **Backgrounds.** Every die-cut variant has its own white outline and reads on light, dark, blue/red split and busy backgrounds. Use the mono logo (greyscale, not a single flat colour) in monochrome contexts. The app icon is opaque; do not place it on a background as a logo.
- **Clear space.** Keep at least the height of the "A" in ARENA clear on every side.
- **Minimum size.** The horizontal logo is at least 120 CSS px wide, and the full / stacked / mono logos at least 96 CSS px wide. Below 64 px use the favicon tile, which reads at 16 px.
- **Maximum sharp size on 3× screens.** Horizontal 800 CSS px wide, full 600 CSS px, stacked and mono 400 CSS px. The Sheet v1.0 mark (218 px wide) is sharp only up to about 72 CSS px on 3×.
- **Avatars.** `avatar-mark.png` is the default avatar of a player without a photo. It replaces `logo-circle.png` (the default since the PO decision of 2026-12-15), whose lettering is unreadable at the 24–32 px of the player lists. It also stands in while a photo cannot be loaded. Never replace a photo the player uploaded. The default is display only: it is never uploaded or stored.

## 5. Export reference

The PNG Master v1 logos are copied from the package, not exported. `node scripts/brand/export-brand-assets.mjs` regenerates only the Sheet v1.0 files (mark, circular icon, app icon, browser icons). It uses the project's existing `sharp` dependency and never modifies the sheet. Method:

- **Die-cut variant** (mark): the sheet background is removed around the sticker's white outline. The script flood-fills from the crop edge, the neutral-white outline stops the fill, and the outline gets a 1 px anti-aliased edge. Artwork pixels are copied unchanged at native size.
- **App icon:** a full-bleed square cut inside the tile's blue/red field (sheet x 648–963, y 115–430), resized to 512 and 180. The sheet tile is 388 × 368, not square, and the presentation rim is left out. The 6 px corner specks are filled from the neighbouring background.
- **Circular icon:** the sheet disc is slightly elliptical (384 × 374). A true circle is cut inside it and the white ring is re-applied as a plain ring at the sheet's proportion.
- **Favicon:** the sheet's favicon tile (134 × 134), masked to its rounded rim.

The app icon (316 → 512 px) and the circular icon (352 → 482 px) are upscaled by 1.4–1.6× to reach the specified 512 px. They are slightly soft at full size and sharp at typical icon sizes (≤ 192 px).

`node scripts/brand/export-avatar-mark.mjs` regenerates only the **Brand Avatar Mark**. It cuts the fist, with its navy outline, out of the PNG Master v1 `logo-full.png` and scales it down; nothing is redrawn. The fist is the only hand in that logo that no lettering overlaps. The disc is plain `--brand-blue` / `--brand-red` without rays, with the circular icon's diagonal split and white ring. Three hands were tried and are not distinguishable at 24–32 px.

## 6. Web integration

| Location | Asset | Notes |
|---|---|---|
| Landing header (`brand-badge.tsx`) | Horizontal logo | Same box width as before. The 3:1 canvas makes it about 17% taller than the Sheet v1.0 export (3.5:1). Accessible name "RPS ARENA". A-05 files are kept for rollback |
| Landing hero (`landing-logo.tsx`) | None (A-02 artwork) | Keeps the RPS-010 approved A-02 "Rock Paper Scissors" lockup. PO decision 2026-12-15: the full logo does not replace it |
| Online header (`src/app/online/layout.tsx`), shared by Login, Lobby, Profile, Room and RPS RANKING | Horizontal logo + "ONLINE" | At most 18rem wide, 96 px tall (82 px before). h1 accessible name stays "RPS ARENA Online" |
| Default player avatar (`profile-avatar.tsx`): Lobby, Online players, Profile settings, RPS RANKING | Brand Avatar Mark | Rendered at 24 px (mobile ranking), 32 px (desktop ranking, Online players), 48 px (Lobby) and 92 / 128 px (Profile settings) |
| Browser | favicon.ico, icon.png, apple-icon.png | Next.js metadata file conventions |
| PWA | Not applicable | The app has no web manifest. `app-icon-512.png` is ready when PWA support is approved |
