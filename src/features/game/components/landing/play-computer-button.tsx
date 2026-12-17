import type { MouseEvent } from "react";
import Image from "next/image";
import { landingAssets } from "./landing-assets";

/** Starts a Computer Mode match with the current Game Options in one activation (the former PLAY NOW). */
export function PlayComputerButton({ onClick }: { onClick: (event: MouseEvent<HTMLButtonElement>) => void }) {
  return (
    <button type="button" className="landing-control landing-computer" onClick={onClick}>
      <Image {...landingAssets.modePlayComputer} alt="" aria-hidden="true" className="landing-computer__icon" loading="eager" />
      <span>Play vs Computer</span>
    </button>
  );
}
