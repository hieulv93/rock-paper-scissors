/**
 * PO-approved RPS-010 production artwork (RPS-010-DR-01 V1.1), served byte-identical from
 * public/images/landing/. Files must not be edited; see the decision record for hashes.
 * RPS-015 background groups BG-02 – BG-04 are the approved responsive backgrounds, served byte-identical
 * from public/images/landing/; BG-01 is A-01a.
 *
 * Typography refactor: A-02, A-05 and A-06 are served as "-artwork" derivatives — the approved file with
 * only its lettering removed (every other element byte-identical). The lettering is rendered as HTML text
 * at the original font, size, colour, outline and position (landing-logo.tsx, brand-badge.tsx,
 * help-button.tsx); the approved originals stay in place, unchanged.
 */
const base = "/images/landing";

export const landingAssets = {
  backgroundLandscape: { src: `${base}/A-01a-background-landscape-1672x941.png`, width: 1672, height: 941 },
  backgroundPortrait: { src: `${base}/A-01b-background-portrait-941x1672.png`, width: 941, height: 1672 },
  backgroundWidescreen: { src: `${base}/BG-02-desktop-widescreen-3840x1600.png`, width: 3840, height: 1600 },
  backgroundTabletPortrait: { src: `${base}/BG-03-tablet-portrait-2048x2732.png`, width: 2048, height: 2732 },
  backgroundMobilePortrait: { src: `${base}/BG-04-mobile-portrait-1290x2796.png`, width: 1290, height: 2796 },
  logoDesktop: { src: `${base}/A-02-logo-lockup-desktop-artwork.svg`, width: 479, height: 470 },
  logoMobile: { src: `${base}/A-02-logo-lockup-mobile-artwork.svg`, width: 479, height: 470 },
  playerHandDesktop: { src: `${base}/A-03-player-scissors-blue-desktop.svg`, width: 435, height: 400 },
  playerHandMobile: { src: `${base}/A-03-player-scissors-blue-mobile.svg`, width: 419, height: 385 },
  computerHandDesktop: { src: `${base}/A-04-computer-rock-red-desktop.svg`, width: 363, height: 340 },
  computerHandMobile: { src: `${base}/A-04-computer-rock-red-mobile.svg`, width: 412, height: 385 },
  brandBadge: { src: `${base}/A-05-brand-badge-artwork.svg`, width: 326, height: 95 },
  help: { src: `${base}/A-06-help-artwork.svg`, width: 512, height: 512 },
  gear: { src: `${base}/A-07-gear.svg`, width: 512, height: 512 },
  play: { src: `${base}/A-07-play.svg`, width: 512, height: 512 },
  modeSingleRound: { src: `${base}/A-08-01-single-round.svg`, width: 512, height: 512 },
  modeBestOf: { src: `${base}/A-08-02-best-of.svg`, width: 512, height: 512 },
  modeEndless: { src: `${base}/A-08-03-endless.svg`, width: 512, height: 512 },
  modePlayComputer: { src: `${base}/A-08-04-play-computer.svg`, width: 512, height: 512 },
  cloud: { src: `${base}/A-09-cloud-large.svg`, width: 512, height: 512 },
  star: { src: `${base}/A-09-star-large.svg`, width: 512, height: 512 },
} as const;

/**
 * RPS-017: responsive WebP lossless rasters of A-02 – A-06, rendered by Chromium directly from the SVG master
 * entries above (unchanged) at the widths below, sized to the largest measured CSS width × DPR per composition
 * (desktop up to 2x, tablet portrait 2x, mobile 3x). Desktop variants come from the desktop SVG; tablet and
 * mobile variants from the mobile (portrait) SVG, which those compositions use. A-05 / A-06 / A-02 sources are
 * the "-artwork" SVGs (lettering stays HTML). Rollback to SVG: restore the <Image> / <ArtDirectedImage> lines kept
 * as comments in brand-badge.tsx, help-button.tsx, landing-logo.tsx and character-hand.tsx.
 */
const raster = `${base}/webp`;
export const brandBadgeWebP = {
  desktop: `${raster}/A-05-brand-badge-artwork-desktop-720px.webp`, // 720 × 210
  tablet: `${raster}/A-05-brand-badge-artwork-tablet-560px.webp`, // 560 × 163
  mobile: `${raster}/A-05-brand-badge-artwork-mobile-488px.webp`, // 488 × 142
} as const;
export const helpWebP = {
  desktop: `${raster}/A-06-help-artwork-desktop-168px.webp`, // 168 × 168
  tablet: `${raster}/A-06-help-artwork-tablet-152px.webp`, // 152 × 152
  mobile: `${raster}/A-06-help-artwork-mobile-136px.webp`, // 136 × 136
} as const;
export const logoWebP = {
  desktop: `${raster}/A-02-logo-lockup-artwork-desktop-960px.webp`, // 960 × 942, A-02 desktop artwork SVG
  tablet: `${raster}/A-02-logo-lockup-artwork-tablet-816px.webp`, // 816 × 801, A-02 mobile artwork SVG
  mobile: `${raster}/A-02-logo-lockup-artwork-mobile-944px.webp`, // 944 × 926, A-02 mobile artwork SVG
} as const;
export const playerHandWebP = {
  desktop: `${raster}/A-03-player-scissors-blue-desktop-832px.webp`, // 832 × 765, A-03 desktop SVG
  tablet: `${raster}/A-03-player-scissors-blue-tablet-696px.webp`, // 696 × 640, A-03 mobile SVG
  mobile: `${raster}/A-03-player-scissors-blue-mobile-600px.webp`, // 600 × 551, A-03 mobile SVG
} as const;
export const computerHandWebP = {
  desktop: `${raster}/A-04-computer-rock-red-desktop-728px.webp`, // 728 × 682, A-04 desktop SVG
  tablet: `${raster}/A-04-computer-rock-red-tablet-680px.webp`, // 680 × 635, A-04 mobile SVG
  mobile: `${raster}/A-04-computer-rock-red-mobile-592px.webp`, // 592 × 553, A-04 mobile SVG
} as const;

/**
 * Homepage artwork, rebuilt as vectors from the approved Landing Screen V3 references
 * (docs/design/approved/landing-screen-v3), in three layers: the shared comic background, one PNG composition per device
 * (characters, cloud, burst and crown, without lettering) and the ROCK PAPER SCISSORS lettering as SVG. A PNG and its SVG
 * have the same frame, so they always line up; Mobile has its own drawing and is not a crop of Desktop. The arms run past
 * the reference's frame, so that screens of other shapes never show where they end.
 */
export const homepageArtwork = {
  desktop: {
    width: 2672,
    height: 1098,
    png: [
      { src: `${base}/homepage-artwork-desktop-2672px.png`, width: 2672 },
      { src: `${base}/homepage-artwork-desktop-5344px.png`, width: 5344 },
    ],
    lettering: `${base}/homepage-lettering-desktop.svg`,
  },
  mobile: {
    width: 1441,
    height: 1078,
    png: [
      { src: `${base}/homepage-artwork-mobile-2162px.png`, width: 2162 },
      { src: `${base}/homepage-artwork-mobile-2882px.png`, width: 2882 },
    ],
    lettering: `${base}/homepage-lettering-mobile.svg`,
  },
} as const;

/** The homepage's desktop composition (globals.css): also on small landscape phones. */
export const HOMEPAGE_DESKTOP_MEDIA = "(min-width: 560px) and (orientation: landscape)";

/**
 * The RPS ARENA logo of the homepage header: transparent PNGs, each rendered at its final size from the vector master
 * homepage-logo.svg (redrawn from the approved Landing Screen V3 reference, never enlarged from it). The larger file of
 * each device covers its largest size on screen at 3x.
 */
export const homepageLogo = {
  width: 1280,
  height: 376,
  desktop: [
    { src: `${base}/homepage-logo-desktop-1280px.png`, width: 1280 },
    { src: `${base}/homepage-logo-desktop-2560px.png`, width: 2560 },
  ],
  mobile: [
    { src: `${base}/homepage-logo-mobile-640px.png`, width: 640 },
    { src: `${base}/homepage-logo-mobile-1280px.png`, width: 1280 },
  ],
} as const;

/** `srcSet` of files with width descriptors. */
export const srcSetOf = (files: readonly { src: string; width: number }[]) => files.map((file) => `${file.src} ${file.width}w`).join(", ");

export const homepageV3 = {
  playBurst: { src: `${base}/homepage-play-burst.svg`, width: 1120, height: 300 },
} as const;

/** RPS-010 §5.1: the desktop composition applies at >= 768px wide in landscape; otherwise portrait artwork. */
export const DESKTOP_COMPOSITION_MEDIA = "(min-width: 768px) and (orientation: landscape)";

/** RPS-015 §6: BG-02 when the desktop composition applies and the viewport aspect ratio is >= 1.90 (landscape phones included). */
export const WIDESCREEN_BACKGROUND_MEDIA = `${DESKTOP_COMPOSITION_MEDIA} and (min-aspect-ratio: 19/10)`;

/** RPS-015 §6: BG-03 for the tablet-portrait composition (>= 768px wide, portrait). All other viewports use BG-04. */
export const TABLET_PORTRAIT_MEDIA = "(min-width: 768px) and (orientation: portrait)";
