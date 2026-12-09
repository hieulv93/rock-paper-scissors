import Image from "next/image";
import { landingAssets } from "./landing-assets";

/**
 * Static "RPS ARENA" brand badge (A-05). Not interactive (RPS-010 Q8). The badge artwork is an image and the
 * lettering is HTML text over it; the whole badge keeps its single accessible image named "RPS ARENA".
 */
export function BrandBadge() {
  return (
    <div className="landing-brand" role="img" aria-label="RPS ARENA">
      <Image {...landingAssets.brandBadge} alt="" loading="eager" />
      <span className="landing-brand__text" aria-hidden="true">
        RPS ARENA
      </span>
    </div>
  );
}
