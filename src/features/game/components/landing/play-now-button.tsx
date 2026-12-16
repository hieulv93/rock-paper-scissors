import type { MouseEvent } from "react";
import Image from "next/image";
import { homepageV3, landingAssets } from "./landing-assets";

export function PlayNowButton({ onClick }: { onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <div className="landing-play-wrap">
      {/* Decorative rays, desktop only. Plain <img>: a static SVG. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img {...homepageV3.playBurst} alt="" aria-hidden="true" className="landing-play-wrap__burst" />
      <button type="button" className="landing-control landing-play" onClick={onClick}>
        <Image {...landingAssets.play} alt="" aria-hidden="true" className="landing-play__icon" loading="eager" />
        <span>Play Now</span>
      </button>
    </div>
  );
}
