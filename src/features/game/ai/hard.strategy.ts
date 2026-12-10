import type { Move } from "@/features/game/types/domain";
import { frequencyWeights, predictByOutcomeShift, predictByReaction, strongest, transitionWeights } from "./prediction";
import { chooseByTactics, type Predictor, type TacticOptions } from "./tactics";
import type { AiInput } from "./types";

/** Rounds each predictor looks back over, and how fast older evidence fades. */
const PREDICTOR_WINDOW = 20;
const PREDICTOR_DECAY = 0.9;
export const HARD_RANDOM_RATE = 0.1;

/** Habits, sequences and reactions: each guesses the Player's next move from completed rounds only. */
const predictors: readonly Predictor[] = [
  // Habit: recency-weighted favourite move.
  (rounds, end) => strongest(frequencyWeights(rounds, end - PREDICTOR_WINDOW, end, PREDICTOR_DECAY)),
  // Sequences: what followed the latest one / two moves.
  (rounds, end) => strongest(transitionWeights(rounds, end - PREDICTOR_WINDOW, end, 1, PREDICTOR_DECAY)),
  (rounds, end) => strongest(transitionWeights(rounds, end - PREDICTOR_WINDOW, end, 2, PREDICTOR_DECAY)),
  // Reactions: how the Player changes after a win / loss / draw, and how they answer the Computer's last move.
  (rounds, end) => predictByOutcomeShift(rounds, end - PREDICTOR_WINDOW, end, PREDICTOR_DECAY),
  (rounds, end) => predictByReaction(rounds, end - PREDICTOR_WINDOW, end, PREDICTOR_DECAY),
];

const HARD_TACTICS: TacticOptions = {
  predictors,
  scoringWindow: 24,
  scoreDecay: 0.85,
  minConfidence: 1,
  randomRate: HARD_RANDOM_RATE,
};

/**
 * Hard: five predictors (habit, order-1 / order-2 sequences, reaction to the round outcome, reaction to the
 * Computer's previous move) with prediction feedback over the last 24 rounds. It plays the tactic with the best recent
 * record, switches when that tactic starts losing, plays random without a reliable edge, and plays 10 % random moves
 * regardless. Learning starts from the second completed round; there is no fixed warm-up.
 */
export function chooseHardMove(input: AiInput): Move {
  return chooseByTactics(input.memory.rounds, HARD_TACTICS, input.random);
}
