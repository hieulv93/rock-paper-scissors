import { getImageProps } from "next/image";
import { DESKTOP_COMPOSITION_MEDIA, landingAssets } from "./landing-assets";

/** A-01 background (decorative, full-bleed): landscape artwork for the desktop composition, portrait otherwise. */
export function LandingBackground() {
  const common = { alt: "", sizes: "100vw" };
  const {
    props: { srcSet: landscapeSrcSet },
  } = getImageProps({ ...common, ...landingAssets.backgroundLandscape });
  const {
    props: { srcSet: portraitSrcSet, ...rest },
  } = getImageProps({ ...common, ...landingAssets.backgroundPortrait });

  return (
    <div className="landing-bg" aria-hidden="true" data-decorative="background">
      <picture>
        <source media={DESKTOP_COMPOSITION_MEDIA} srcSet={landscapeSrcSet} sizes="100vw" />
        <img {...rest} srcSet={portraitSrcSet} alt="" />
      </picture>
    </div>
  );
}
