
import type { Difficulty, GameMode } from "@/features/game/types/domain";

const modes: { value: GameMode; label: string; detail: string }[] = [
  { value: "single", label: "Single Round", detail: "One round decides the match." },
  { value: "best_of_3", label: "Best of 3", detail: "First to 2 wins." },
  { value: "best_of_5", label: "Best of 5", detail: "First to 3 wins." },
  { value: "endless", label: "Endless", detail: "Play until you end the match." },
];

const difficulties: { value: Difficulty; label: string; detail: string }[] = [
  { value: "easy", label: "Easy", detail: "A relaxed opponent." },
  { value: "normal", label: "Normal", detail: "A balanced opponent." },
  { value: "hard", label: "Hard", detail: "An adaptive opponent." },
];

interface MatchSetupProps {
  mode: GameMode | null;
  difficulty: Difficulty | null;
  onModeChange: (mode: GameMode) => void;
  onDifficultyChange: (difficulty: Difficulty) => void;
  onStart: () => void;
  onBackHome: () => void;
}

export function MatchSetup({
  mode,
  difficulty,
  onModeChange,
  onDifficultyChange,
  onStart,
  onBackHome,
}: MatchSetupProps) {
  return (
    <section
      data-current-mode={mode ?? "null"}
      data-current-difficulty={difficulty ?? "null"}
      className="game-card mx-auto w-full max-w-3xl p-5 sm:p-8"
      aria-labelledby="setup-heading"
    >
      <p className="eyebrow">New match</p>

      <h1
        id="setup-heading"
        className="mt-1 font-display text-3xl font-normal tracking-wide text-slate-950 sm:text-4xl"
      >
        Game Options
      </h1>

      <p className="mt-3 max-w-xl text-slate-600">
        Choose a match format and computer difficulty, then make your move.
      </p>

      <fieldset className="mt-8">
        <legend className="text-lg font-semibold text-slate-900">
          Game mode
        </legend>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {modes.map((option) => {
            const inputId = `game-mode-${option.value}`;

            return (
              <label
                key={option.value}
                htmlFor={inputId}
                className="choice-card"
              >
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

                <span className="block font-semibold text-slate-950">
                  {option.label}
                </span>

                <span className="mt-1 block text-sm text-slate-600">
                  {option.detail}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <fieldset className="mt-7">
        <legend className="text-lg font-semibold text-slate-900">
          Difficulty
        </legend>

        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {difficulties.map((option) => {
            const inputId = `difficulty-${option.value}`;

            return (
              <label
                key={option.value}
                htmlFor={inputId}
                className="choice-card"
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

                <span className="block font-semibold text-slate-950">
                  {option.label}
                </span>

                <span className="mt-1 block text-sm text-slate-600">
                  {option.detail}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <button
          className="primary-button w-full sm:w-auto"
          type="button"
          onClick={onStart}
          disabled={!mode || !difficulty}
        >
          Start game
        </button>

        <button
          className="secondary-button w-full sm:w-auto"
          type="button"
          onClick={onBackHome}
        >
          Back to Home
        </button>
      </div>
    </section>
  );
}
