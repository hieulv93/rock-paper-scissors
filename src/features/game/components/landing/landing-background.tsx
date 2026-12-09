import { getImageProps } from "next/image";
import { DESKTOP_COMPOSITION_MEDIA, TABLET_PORTRAIT_MEDIA, WIDESCREEN_BACKGROUND_MEDIA, landingAssets } from "./landing-assets";

/*
 * `sizes` per group: object-fit: cover is height-limited when the viewport is narrower than the artwork, so the
 * displayed width is then (artwork aspect ratio × viewport height) rather than 100vw. Giving the browser that
 * width avoids picking a too-small srcset candidate; every value still contains 100vw, so next/image generates
 * the same deviceSizes-based srcset (640 – 3840w) as before. BG-01 keeps its existing "100vw".
 */
const SIZES = {
  widescreen: "(min-aspect-ratio: 12/5) 100vw, 240vh", // BG-02, 2.4 : 1
  desktop: "100vw", // BG-01, unchanged
  tabletPortrait: "(min-aspect-ratio: 2048/2732) 100vw, 75vh", // BG-03, ≈ 3 : 4
  mobilePortrait: "(max-aspect-ratio: 1290/2796) 46.14vh, 100vw", // BG-04, ≈ 9 : 19.5
} as const;

/**
 * Landing background (decorative, full-bleed), RPS-015 §6 — the first matching source wins:
 *   BG-02 widescreen (desktop composition and aspect ratio >= 1.90, landscape phones included)
 *   BG-01 desktop standard (existing A-01a, unchanged)
 *   BG-03 tablet portrait (>= 768px wide, portrait)
 *   BG-04 mobile portrait (all other viewports)
 * Only the selected source is downloaded. Foreground layout and scaling are unaffected (CSS unchanged).
 */
export function LandingBackground() {
  const srcSetOf = (asset: (typeof landingAssets)[keyof typeof landingAssets], sizes: string) =>
    getImageProps({ alt: "", sizes, ...asset }).props.srcSet;
  const {
    props: { srcSet: mobileSrcSet, ...rest },
  } = getImageProps({ alt: "", sizes: SIZES.mobilePortrait, ...landingAssets.backgroundMobilePortrait });

  return (
    <div className="landing-bg" aria-hidden="true" data-decorative="background">
      <picture>
        <source
          media={WIDESCREEN_BACKGROUND_MEDIA}
          srcSet={srcSetOf(landingAssets.backgroundWidescreen, SIZES.widescreen)}
          sizes={SIZES.widescreen}
        />
        <source
          media={DESKTOP_COMPOSITION_MEDIA}
          srcSet={srcSetOf(landingAssets.backgroundLandscape, SIZES.desktop)}
          sizes={SIZES.desktop}
        />
        <source
          media={TABLET_PORTRAIT_MEDIA}
          srcSet={srcSetOf(landingAssets.backgroundTabletPortrait, SIZES.tabletPortrait)}
          sizes={SIZES.tabletPortrait}
        />
        <img {...rest} srcSet={mobileSrcSet} alt="" />
      </picture>
    </div>
  );
}
