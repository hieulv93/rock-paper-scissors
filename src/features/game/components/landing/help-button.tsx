import type { Ref } from "react";
import { helpWebP, landingAssets } from "./landing-assets";
import { ResponsiveWebPImage } from "./responsive-webp-image";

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
      {/* RPS-017. SVG rollback: <Image {...landingAssets.help} alt="" aria-hidden="true" loading="eager" /> */}
      <ResponsiveWebPImage variants={helpWebP} width={landingAssets.help.width} height={landingAssets.help.height} ariaHidden />
      <span className="landing-help__glyph" aria-hidden="true">
        ?
      </span>
    </button>
  );
}
