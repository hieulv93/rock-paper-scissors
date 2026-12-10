import type { Move } from "@/features/game/types/domain";
import { frequencyWeights, strongest, transitionWeights } from "./prediction";
import { chooseByTactics, type Predictor, type TacticOptions } from "./tactics";
import type { AiInput } from "./types";

/** Only the most recent rounds count, newest weighted highest: stale habits fade quickly. */
const NORMAL_WINDOW = 12;
const NORMAL_DECAY = 0.8;
export const NORMAL_RANDOM_RATE = 0.3;

const predictors: readonly Predictor[] = [
  // Recent favourite move.
  (rounds, end) => strongest(frequencyWeights(rounds, end - NORMAL_WINDOW, end, NORMAL_DECAY)),
  // What the Player played after their latest move.
  (rounds, end) => strongest(transitionWeights(rounds, end - NORMAL_WINDOW, end, 1, NORMAL_DECAY)),
];

const NORMAL_TACTICS: TacticOptions = {
  predictors,
  scoringWindow: 12,
  scoreDecay: 0.8,
  minConfidence: 1,
  randomRate: NORMAL_RANDOM_RATE,
};

/**
 * Normal: reads recent habits only — the recency-weighted favourite move and what followed the latest move — with the
 * same prediction feedback as Hard on a shorter memory, so a Player cannot farm a fixed counter. 30 % of its moves are
 * random, so it challenges without predicting every move. It does not model reactions to outcomes or to the
 * Computer's moves (Hard does).
 */
export function chooseNormalMove(input: AiInput): Move {
  return chooseByTactics(input.memory.rounds, NORMAL_TACTICS, input.random);
}
