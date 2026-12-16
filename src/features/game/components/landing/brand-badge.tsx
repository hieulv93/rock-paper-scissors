import { BRAND_NAME } from "@/features/brand/brand-assets";
import { homepageV3 } from "./landing-assets";

/** Static "RPS ARENA" crown badge in the Landing header (approved Landing Screen V3). Not interactive (RPS-010 Q8). */
export function BrandBadge() {
  return (
    <div className="landing-brand">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...homepageV3.badge} alt={BRAND_NAME} decoding="async" loading="eager" />
    </div>
  );
}
