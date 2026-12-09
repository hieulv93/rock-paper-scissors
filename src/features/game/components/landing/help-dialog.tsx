import { useEffect, useRef, type KeyboardEvent } from "react";

/** Help content derived only from frozen S1.1 V1.0.1 (RPS-010 §10). No external links. */
const helpSections = [
  { title: "Moves", text: "Rock beats Scissors. Scissors beats Paper. Paper beats Rock. Same move is a draw." },
  { title: "Single Round", text: "One round decides the match." },
  { title: "Best of 3", text: "First to 2 wins." },
  { title: "Best of 5", text: "First to 3 wins." },
  { title: "Endless", text: "Play until you end the match." },
  { title: "Draws", text: "Draws do not count as wins." },
  {
    title: "Difficulty",
    text: "Difficulty changes how the Computer plays; it does not change scoring or match-ending rules.",
  },
] as const;

const focusableSelector =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface HelpDialogProps {
  onClose: () => void;
}

/**
 * Compact in-app Help dialog (RPS-010 FR-21 – FR-24, AX-20 – AX-25). React-controlled role="dialog":
 * focus moves into the dialog on open, Tab stays inside it, Escape and Close dismiss it. The caller makes
 * the background inert and restores focus to the Help control.
 */
export function HelpDialog({ onClose }: HelpDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const containTab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Tab" || !panelRef.current) return;
    const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>(focusableSelector));
    if (focusable.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panelRef.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="help-overlay" data-testid="help-overlay">
      <div
        ref={panelRef}
        className="help-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-heading"
        tabIndex={-1}
        onKeyDown={containTab}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="help-heading" className="text-2xl font-bold text-slate-950">
            Help
          </h2>
          <button type="button" className="secondary-button" onClick={onClose}>
            Close
          </button>
        </div>
        <dl className="mt-3 grid gap-3">
          {helpSections.map((section) => (
            <div key={section.title}>
              <dt className="font-semibold text-slate-950">{section.title}</dt>
              <dd className="text-slate-700">{section.text}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
