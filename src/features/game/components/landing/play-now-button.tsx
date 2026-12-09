import type { MouseEvent } from "react";
import Image from "next/image";
import { landingAssets } from "./landing-assets";

export function PlayNowButton({ onClick }: { onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button type="button" className="landing-control landing-play" onClick={onClick}>
      <Image {...landingAssets.play} alt="" aria-hidden="true" className="landing-play__icon" loading="eager" />
      <span>Play Now</span>
    </button>
  );
}
