/**
 * Official RPS ARENA brand assets (Official Logo Assets Sheet v1.0, PO approved). Single source for brand asset paths
 * and intrinsic sizes in the Web app; see docs/brand/BRAND_GUIDELINES.md for usage rules.
 *
 * The files in public/brand/ are raster exports cut from the approved sheet (scripts/brand/export-brand-assets.mjs) at
 * the sheet's native resolution. Always render them at their own aspect ratio (width/height below); never stretch.
 * Browser icons (favicon.ico, icon.png, apple-icon.png) live in src/app/ and are emitted by Next.js metadata.
 */
const base = "/brand";

export const brandAssets = {
  /** Primary logo: Landing / primary brand use. */
  full: { src: `${base}/logo-full.png`, width: 456, height: 392 },
  /** Header / navbar. */
  horizontal: { src: `${base}/logo-horizontal.png`, width: 434, height: 124 },
  /** Compact layouts. */
  stacked: { src: `${base}/logo-stacked.png`, width: 180, height: 155 },
  /** Icon only (hands + burst, no wordmark). */
  mark: { src: `${base}/logo-mark.png`, width: 218, height: 132 },
  /** Single-colour contexts. */
  mono: { src: `${base}/logo-mono.png`, width: 173, height: 155 },
  /** Circular icon (brand avatar). Never a substitute for a player's own or default avatar. */
  circle: { src: `${base}/logo-circle.png`, width: 512, height: 512 },
  /** App / PWA icon, full-bleed square (platforms apply their own mask). */
  appIcon: { src: `${base}/app-icon-512.png`, width: 512, height: 512 },
} as const;

/** Accessible name of every logo variant. */
export const BRAND_NAME = "RPS ARENA";
