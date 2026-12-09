/**
 * PO-approved RPS-010 production artwork (RPS-010-DR-01 V1.1), served byte-identical from
 * public/images/landing/. Files must not be edited; see the decision record for hashes.
 * RPS-015 background groups BG-02 – BG-04 are byte-identical to the candidates in
 * docs/design/drafts/RPS-015-Background-Groups/ (hashes in its README); BG-01 is A-01a.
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

/** RPS-010 §5.1: the desktop composition applies at >= 768px wide in landscape; otherwise portrait artwork. */
export const DESKTOP_COMPOSITION_MEDIA = "(min-width: 768px) and (orientation: landscape)";

/** RPS-015 §6: BG-02 when the desktop composition applies and the viewport aspect ratio is >= 1.90 (landscape phones included). */
export const WIDESCREEN_BACKGROUND_MEDIA = `${DESKTOP_COMPOSITION_MEDIA} and (min-aspect-ratio: 19/10)`;

/** RPS-015 §6: BG-03 for the tablet-portrait composition (>= 768px wide, portrait). All other viewports use BG-04. */
export const TABLET_PORTRAIT_MEDIA = "(min-width: 768px) and (orientation: portrait)";
