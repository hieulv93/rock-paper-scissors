import type { Ref } from "react";

interface HelpButtonProps {
  onClick: () => void;
  expanded: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Opens Help; the only control of the header. */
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
      <span className="landing-help__glyph" aria-hidden="true">
        ?
      </span>
    </button>
  );
}
