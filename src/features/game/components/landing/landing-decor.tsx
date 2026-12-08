import Image from "next/image";
import { landingAssets } from "./landing-assets";

/** A-09 stars and clouds (RPS-010 E10). Decorative; positioned clear of every control (UX-07). */
export function LandingDecor() {
  return (
    <div className="landing-decor" aria-hidden="true">
      <Image {...landingAssets.star} alt="" className="landing-decor__star-a" data-decorative="decor" />
      <Image {...landingAssets.star} alt="" className="landing-decor__star-b" data-decorative="decor" />
      <Image {...landingAssets.cloud} alt="" className="landing-decor__cloud-a" data-decorative="decor" />
      <Image {...landingAssets.cloud} alt="" className="landing-decor__cloud-b" data-decorative="decor" />
    </div>
  );
}
