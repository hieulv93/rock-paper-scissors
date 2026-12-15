import Image from "next/image";
import { BRAND_NAME, brandAssets } from "@/features/brand/brand-assets";

/** Rendered width of .landing-brand (globals.css): 360u in the desktop composition, 340u otherwise, at least 120px. */
const SIZES =
  "(min-width: 768px) and (orientation: landscape) max(120px, min(360px, 21.6vw, 38.3vh)), max(120px, min(36.2vw, 20.4vh))";

/**
 * Static "RPS ARENA" brand mark in the Landing header. Not interactive (RPS-010 Q8). The official horizontal logo
 * (PNG Master v1) at the header's existing box width and its own 3:1 aspect ratio. The lettering is part of the
 * artwork; the whole mark keeps its single accessible image named "RPS ARENA".
 */
export function BrandBadge() {
  return (
    <div className="landing-brand" role="img" aria-label={BRAND_NAME}>
      {/* A-05 rollback: <ResponsiveWebPImage variants={brandBadgeWebP} width={landingAssets.brandBadge.width} height={landingAssets.brandBadge.height} />
          followed by <span className="landing-brand__text" aria-hidden="true">RPS ARENA</span> */}
      <Image {...brandAssets.horizontal} alt="" sizes={SIZES} loading="eager" />
    </div>
  );
}
