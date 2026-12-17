import Image from "next/image";
import { landingAssets } from "./landing-assets";

export function GameOptionsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="landing-control landing-options" onClick={onClick}>
      <Image {...landingAssets.gear} alt="" aria-hidden="true" className="landing-options__icon" loading="eager" />
      <span>Game Options</span>
    </button>
  );
}
