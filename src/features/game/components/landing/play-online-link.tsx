import Image from "next/image";
import Link from "next/link";
import { homepageV3, landingAssets } from "./landing-assets";

/**
 * The Landing's main action: the entry to the Online area. A navigation link, not a game control: Computer Mode state is
 * untouched. Prefetch is off so Landing never requests Online routes (and never reaches Supabase) unless the player
 * chooses PLAY ONLINE.
 */
export function PlayOnlineLink() {
  return (
    <div className="landing-play-wrap">
      {/* Decorative rays, desktop only. Plain <img>: a static SVG. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...homepageV3.playBurst} alt="" aria-hidden="true" className="landing-play-wrap__burst" />
      <Link href="/online" prefetch={false} className="landing-control landing-play">
        <Image {...landingAssets.play} alt="" aria-hidden="true" className="landing-play__icon" loading="eager" />
        <span>Play Online</span>
      </Link>
    </div>
  );
}
