import { brandBadgeWebP, landingAssets } from "./landing-assets";
import { ResponsiveWebPImage } from "./responsive-webp-image";

/**
 * Static "RPS ARENA" brand badge (A-05). Not interactive (RPS-010 Q8). The badge artwork is an image and the
 * lettering is HTML text over it; the whole badge keeps its single accessible image named "RPS ARENA".
 */
export function BrandBadge() {
  return (
    <div className="landing-brand" role="img" aria-label="RPS ARENA">
      {/* RPS-017. SVG rollback: <Image {...landingAssets.brandBadge} alt="" loading="eager" /> */}
      <ResponsiveWebPImage variants={brandBadgeWebP} width={landingAssets.brandBadge.width} height={landingAssets.brandBadge.height} />
      <span className="landing-brand__text" aria-hidden="true">
        RPS ARENA
      </span>
    </div>
  );
}
