import { BRAND_NAME } from "@/features/brand/brand-assets";
import { HOMEPAGE_DESKTOP_MEDIA, homepageLogo, srcSetOf } from "./landing-assets";

/** Width of the logo on screen (globals.css .landing-brand), so the browser picks the file for its size and pixel density. */
const DESKTOP_SIZES = "max(120px, min(25vw, 44.5vh, max(418px, 15.8vw)))";
const MOBILE_SIZES = "max(118px, min(39.6vw, 20.7vh))";

/** Static "RPS ARENA" crown logo in the Landing header (approved Landing Screen V3). Not interactive (RPS-010 Q8). */
export function BrandBadge() {
  const { desktop, mobile, width, height } = homepageLogo;
  return (
    <div className="landing-brand">
      <picture>
        <source media={HOMEPAGE_DESKTOP_MEDIA} srcSet={srcSetOf(desktop)} sizes={DESKTOP_SIZES} width={width} height={height} />
        <img src={mobile[0].src} srcSet={srcSetOf(mobile)} sizes={MOBILE_SIZES} width={width} height={height} alt={BRAND_NAME} decoding="async" loading="eager" />
      </picture>
    </div>
  );
}
