/**
 * PO-approved RPS-010 production artwork (RPS-010-DR-01 V1.1), served byte-identical from
 * public/images/landing/. Files must not be edited; see the decision record for hashes.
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
