import Image from "next/image";
import type { Ref } from "react";
import { landingAssets } from "./landing-assets";

interface HelpButtonProps {
  onClick: () => void;
  expanded: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** The single Landing utility control (RPS-010 Q4, CI-01). */
export function HelpButton({ onClick, expanded, ref }: HelpButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="landing-control landing-help"
      aria-label="Help"
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
    >
      <Image {...landingAssets.help} alt="" aria-hidden="true" loading="eager" />
      <span className="landing-help__glyph" aria-hidden="true">
        ?
      </span>
    </button>
  );
}
