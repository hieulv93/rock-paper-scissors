import Image from "next/image";
import { BRAND_NAME, brandAssets } from "@/features/brand/brand-assets";

/**
 * Static "RPS ARENA" brand mark in the Landing header. Not interactive (RPS-010 Q8). Brand Standardization – Web: the
 * official horizontal logo (Logo Assets Sheet v1.0) replaces the A-05 badge at the same box width; its aspect ratio
 * (434 × 124) is within 2% of A-05's (326 × 95), so the header layout is unchanged. The lettering is part of the
 * artwork; the whole mark keeps its single accessible image named "RPS ARENA".
 */
export function BrandBadge() {
  return (
    <div className="landing-brand" role="img" aria-label={BRAND_NAME}>
      {/* A-05 rollback: <ResponsiveWebPImage variants={brandBadgeWebP} width={landingAssets.brandBadge.width} height={landingAssets.brandBadge.height} />
          followed by <span className="landing-brand__text" aria-hidden="true">RPS ARENA</span> */}
      <Image {...brandAssets.horizontal} alt="" unoptimized loading="eager" />
    </div>
  );
}
