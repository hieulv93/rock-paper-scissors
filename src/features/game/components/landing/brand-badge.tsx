import Image from "next/image";
import { landingAssets } from "./landing-assets";

/** Static "RPS ARENA" brand badge (A-05). Not interactive (RPS-010 Q8). */
export function BrandBadge() {
  return (
    <div className="landing-brand">
      <Image {...landingAssets.brandBadge} alt="RPS ARENA" loading="eager" />
    </div>
  );
}
