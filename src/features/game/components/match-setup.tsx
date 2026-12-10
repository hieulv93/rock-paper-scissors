import Image from "next/image";
import type { Difficulty, GameMode } from "@/features/game/types/domain";
import { landingAssets } from "./landing/landing-assets";

type IconAsset = (typeof landingAssets)[keyof typeof landingAssets];

// Icons reuse the approved Landing mode-strip artwork (A-08); Best of 3 / 5 share the crown with a round-count badge.
const modes: { value: GameMode; label: string; detail: string; icon: IconAsset; badge?: string }[] = [
  { value: "single", label: "Single Round", detail: "One round decides the match.", icon: landingAssets.modeSingleRound },
  { value: "best_of_3", label: "Best of 3", detail: "First to 2 wins.", icon: landingAssets.modeBestOf, badge: "3" },
  { value: "best_of_5", label: "Best of 5", detail: "First to 3 wins.", icon: landingAssets.modeBestOf, badge: "5" },
  { value: "endless", label: "Endless", detail: "Play until you end the match.", icon: landingAssets.modeEndless },
];

// `level` only drives the decorative 1 – 3 bar meter.
const difficulties: { value: Difficulty; label: string; detail: string; level: 1 | 2 | 3 }[] = [
  { value: "easy", label: "Easy", detail: "A relaxed opponent.", level: 1 },
  { value: "normal", label: "Normal", detail: "A balanced opponent.", level: 2 },
  { value: "hard", label: "Hard", detail: "An adaptive opponent.", level: 3 },
];

interface MatchSetupProps {
  mode: GameMode | null;
  difficulty: Difficulty | null;
  onModeChange: (mode: GameMode) => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
  onStart: () => void;
  onBackHome: () => void;
}

/**
 * Game Options (Comic Battle). Presentation only: each card is a <label> around a visually hidden native radio, so
 * the whole card is the touch / click target and the radio group keeps arrow-key navigation. Values, handlers and
 * the Start / Back actions are unchanged.
 */
export function MatchSetup({ mode, difficulty, onModeChange, onDifficultyChange, onStart, onBackHome }: MatchSetupProps) {
  return (
    <section
      data-current-mode={mode ?? "null"}
      data-current-difficulty={difficulty ?? "null"}
      className="options-panel"
      aria-labelledby="setup-heading"
    >
      <header className="options-panel__head">
        <p className="options-panel__eyebrow">New match</p>
        <h1 id="setup-heading" className="options-panel__title">
          Game Options
        </h1>
        <p className="options-panel__intro">Choose a match format and computer difficulty, then make your move.</p>
      </header>

      <fieldset className="options-group">
        <legend className="options-group__legend">Game mode</legend>
        <div className="options-modes">
          {modes.map((option) => {
            const inputId = `game-mode-${option.value}`;
            return (
              <label key={option.value} htmlFor={inputId} className="option-card option-card--mode">
                <input
                  id={inputId}
                  data-testid={`mode-${option.value}`}
                  className="sr-only"
                  type="radio"
                  name="game-mode"
                  value={option.value}
                  checked={mode === option.value}
                  onChange={() => onModeChange(option.value)}
                />
                <span className="option-card__icon" aria-hidden="true">
                  <Image {...option.icon} alt="" className="option-card__img" />
                  {option.badge && <span className="option-card__badge">{option.badge}</span>}
                </span>
                <span className="option-card__text">
                  <span className="option-card__name">{option.label}</span>
                  <span className="option-card__detail">{option.detail}</span>
                </span>
                <span className="option-card__check" aria-hidden="true" />
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="options-group">
        <legend className="options-group__legend">Difficulty</legend>
        <div className="options-difficulty">
          {difficulties.map((option) => {
            const inputId = `difficulty-${option.value}`;
            return (
              <label
                key={option.value}
                htmlFor={inputId}
                className={`option-card option-card--difficulty option-card--${option.value}`}
              >
                <input
                  id={inputId}
                  data-testid={`difficulty-${option.value}`}
                  className="sr-only"
                  type="radio"
                  name="difficulty"
                  value={option.value}
                  checked={difficulty === option.value}
                  onChange={() => onDifficultyChange(option.value)}
                />
                <span className="option-card__meter" aria-hidden="true" data-level={option.level}>
                  <span />
                  <span />
                  <span />
                </span>
                <span className="option-card__name">{option.label}</span>
                <span className="option-card__detail">{option.detail}</span>
                <span className="option-card__check" aria-hidden="true" />
              </label>
            );
          })}
        </div>
      </fieldset>


      <div className="options-actions">
        <button className="options-actions__start" type="button" onClick={onStart} disabled={!mode || !difficulty}>
          Start game
        </button>
        <button className="options-actions__back" type="button" onClick={onBackHome}>
          Back to Home
        </button>
      </div>
    </section>
  );
}
