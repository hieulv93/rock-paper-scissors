# RPS ARENA Brand Guidelines (Web)

**Source of truth:** [`RPS Arena Official Logo Assets Sheet.png`](RPS%20Arena%20Official%20Logo%20Assets%20Sheet.png), Official Logo Assets v1.0, PO **APPROVED**. The sheet is the reference and must stay unchanged. Do not redesign, redraw or reinterpret the logo.

## 1. Logo variants

| Variant | File | Format / size (px) | Use |
|---|---|---|---|
| Full logo (primary) | `public/brand/logo-full.png` | PNG, transparent, 456 × 392 | Landing and primary brand use |
| Horizontal logo | `public/brand/logo-horizontal.png` | PNG, transparent, 434 × 124 | Header / navbar (Landing header, Online header) |
| Stacked logo | `public/brand/logo-stacked.png` | PNG, transparent, 180 × 155 | Compact layouts |
| Logo mark | `public/brand/logo-mark.png` | PNG, transparent, 218 × 132 | Icon only (hands + burst, no wordmark) |
| Mono logo | `public/brand/logo-mono.png` | PNG, transparent, 173 × 155 | Single-colour contexts |
| Circular icon | `public/brand/logo-circle.png` | PNG, transparent, 512 × 512 | Brand avatar (for example a social or store profile) |
| App icon | `public/brand/app-icon-512.png` | PNG, opaque, full-bleed, 512 × 512 | Mobile / PWA icon. Platforms apply the corner mask |
| Favicon | `src/app/favicon.ico` | ICO 16 / 32 / 48 | Browser tab |
| Favicon PNG | `src/app/icon.png`, `public/brand/favicon-32.png` | PNG 128 × 128, 32 × 32 | Modern browsers, reuse |
| Apple touch icon | `src/app/apple-icon.png` | PNG, opaque, 180 × 180 | iOS home screen |

In code, reference the logos only through `src/features/brand/brand-assets.ts` (`brandAssets`, `BRAND_NAME`). Next.js emits the `<link>` tags for the icons in `src/app/` automatically. Mobile can reuse `public/brand/` as it is.

**SVG status.** The approved sheet is a 1536 × 1024 raster. It contains no vector source. The SVG filenames it lists (`logo-full.svg`, `logo-horizontal.svg`, `logo-stacked.svg`, `logo-mark.svg`, `favicon.svg`, `logo-mono.svg`) **have not been produced**. A faithful vector of the illustrated hands, gradients and custom lettering cannot be made from this raster without redrawing it, and an SVG that only wraps the PNG is not allowed. These files need the designer's vector masters (or a commissioned manual vectorisation approved against the sheet). Until then, use the PNG files above.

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
- **Backgrounds.** Every die-cut variant has its own white outline and reads on light, dark, blue/red split and busy backgrounds. Use the mono logo when only one colour is available. The app icon is opaque; do not place it on a background as a logo.
- **Clear space.** Keep at least the height of the "A" in ARENA clear on every side.
- **Minimum size.** The horizontal logo is at least 120 CSS px wide, and the full / stacked / mono logos at least 96 CSS px wide. Below 64 px use the favicon tile, which reads at 16 px.
- **Maximum sharp size.** The exports are at the sheet's native resolution. On 2× screens they are sharp up to about half their pixel width (horizontal ≈ 217 CSS px, full ≈ 228 CSS px). Larger use renders slightly soft until high-resolution masters are available.
- **Avatars.** Never replace a player's uploaded avatar or the approved default avatar (PO decision D6: neutral circle with initial, no artwork) with `logo-circle.png`.

## 5. Export reference

`node scripts/brand/export-brand-assets.mjs` regenerates every file above from the sheet. It uses the project's existing `sharp` dependency and never modifies the sheet. Method:

- **Die-cut variants** (full, horizontal, stacked, mark, mono): the sheet background is removed around each sticker's white outline. The script flood-fills from the crop edge, the neutral-white outline stops the fill, and the outline gets a 1 px anti-aliased edge. Artwork pixels are copied unchanged at native size.
- **App icon:** a full-bleed square cut inside the tile's blue/red field (sheet x 648–963, y 115–430), resized to 512 and 180. The sheet tile is 388 × 368, not square, and the presentation rim is left out. The 6 px corner specks are filled from the neighbouring background.
- **Circular icon:** the sheet disc is slightly elliptical (384 × 374). A true circle is cut inside it and the white ring is re-applied as a plain ring at the sheet's proportion.
- **Favicon:** the sheet's favicon tile (134 × 134), masked to its rounded rim.

The app icon (316 → 512 px) and the circular icon (352 → 482 px) are upscaled by 1.4–1.6× to reach the specified 512 px. They are slightly soft at full size and sharp at typical icon sizes (≤ 192 px).

## 6. Web integration

| Location | Asset | Notes |
|---|---|---|
| Landing header (`brand-badge.tsx`) | Horizontal logo | Replaces the A-05 badge in the same box. Aspect 3.50 vs 3.43, so the layout is unchanged. Accessible name "RPS ARENA". A-05 files are kept for rollback |
| Online header (`src/app/online/layout.tsx`), shared by Login, Lobby, Profile and Room | Horizontal logo + "ONLINE" | h1 accessible name stays "RPS ARENA Online" |
| Browser | favicon.ico, icon.png, apple-icon.png | Next.js metadata file conventions |
| PWA | Not applicable | The app has no web manifest. `app-icon-512.png` is ready when PWA support is approved |

The Landing hero keeps the approved A-02 "Rock Paper Scissors" title lockup (RPS-010). Using the full logo there needs a high-resolution master and a separate design decision.
