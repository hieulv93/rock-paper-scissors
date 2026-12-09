import Image from "next/image";
import { landingAssets } from "./landing-assets";

const items = [
  { label: "Single Round", icon: landingAssets.modeSingleRound },
  { label: "Best of 3 / 5", icon: landingAssets.modeBestOf },
  { label: "Endless", icon: landingAssets.modeEndless },
  { label: "Play vs Computer", icon: landingAssets.modePlayComputer },
] as const;

/** Informational only (RPS-010 Q3, AX-10): no button/radio semantics, not focusable, no selected state. */
export function ModeStrip() {
  return (
    <ul className="landing-strip" aria-label="Game modes" data-testid="mode-strip">
      {items.map((item) => (
        <li key={item.label} className="landing-strip__item">
          <Image {...item.icon} alt="" aria-hidden="true" className="landing-strip__icon" loading="eager" />
          <span className="landing-strip__label">{item.label}</span>
        </li>
      ))}
    </ul>
  );
}
