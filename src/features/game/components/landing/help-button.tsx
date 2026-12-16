import type { Ref } from "react";

interface HelpButtonProps {
  onClick: () => void;
  expanded: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** Opens Help; one of the icons of the top navigation. */
export function HelpButton({ onClick, expanded, ref }: HelpButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="landing-control landing-nav__button"
      aria-label="Help"
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
    >
      <span className="landing-nav__glyph" aria-hidden="true">
        ?
      </span>
    </button>
  );
}
