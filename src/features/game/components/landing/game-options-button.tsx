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

/** The gear of the top navigation: the same Game Options as the button below PLAY NOW. */
export function SettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="landing-control landing-nav__button" aria-label="Settings" onClick={onClick}>
      <Image {...landingAssets.gear} alt="" aria-hidden="true" loading="eager" />
    </button>
  );
}
