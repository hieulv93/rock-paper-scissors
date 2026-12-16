/**
 * Official RPS ARENA brand assets. Single source for brand asset paths and intrinsic sizes in the Web app; see
 * docs/brand/BRAND_GUIDELINES.md for usage rules, and for the package files intentionally not in production.
 *
 * full, horizontal, stacked and mono are byte-identical copies of the PO-approved PNG Master v1
 * (docs/brand/RPS-ARENA-PNG-Master-v1/); never edit them. They are large (0.7 – 2.3 MB), so render them with next/image
 * and an accurate `sizes` (no `unoptimized`): the browser then downloads only the resolution its screen needs.
 * mark, circle and appIcon are still the exports from the Logo Assets Sheet v1.0 (scripts/brand/export-brand-assets.mjs).
 * Always render a logo at its own aspect ratio (width/height below); never stretch.
 * Browser icons (favicon.ico, icon.png, apple-icon.png) live in src/app/ and are emitted by Next.js metadata.
 */
const base = "/brand";

export const brandAssets = {
  /** Primary logo: primary brand use (the Landing hero keeps its A-02 artwork, RPS-010). PNG Master v1. */
  full: { src: `${base}/logo-full.png`, width: 1800, height: 1731 },
  /** Header / navbar. PNG Master v1. */
  horizontal: { src: `${base}/logo-horizontal.png`, width: 2400, height: 800 },
  /** Compact layouts. PNG Master v1. */
  stacked: { src: `${base}/logo-stacked.png`, width: 1200, height: 1154 },
  /** Monochrome contexts. PNG Master v1. */
  mono: { src: `${base}/logo-mono.png`, width: 1200, height: 1154 },
  /** Icon only (hands + burst, no wordmark). Sheet v1.0: the PNG Master v1 mark is a DRAFT. */
  mark: { src: `${base}/logo-mark.png`, width: 218, height: 132 },
  /**
   * Brand Avatar Mark (fist, no text): the default player avatar (profile-avatar.tsx), readable at 24px. Cut from the PNG
   * Master v1 full logo (scripts/brand/export-avatar-mark.mjs). Never replaces a player's own photo.
   */
  avatarMark: { src: `${base}/avatar-mark.png`, width: 512, height: 512 },
  /** Circular icon: brand avatar outside the app (for example a social profile). Sheet v1.0. */
  circle: { src: `${base}/logo-circle.png`, width: 512, height: 512 },
  /** App / PWA icon, full-bleed square (platforms apply their own mask). Sheet v1.0. */
  appIcon: { src: `${base}/app-icon-512.png`, width: 512, height: 512 },
} as const;

/** Accessible name of every logo variant. */
export const BRAND_NAME = "RPS ARENA";
