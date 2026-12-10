import type { Move } from "@/features/game/types/domain";
import type { AiMemoryRound } from "./memory";
import { applyShift, counterOf } from "./prediction";
import { readRandomValue, selectRandomCandidate, selectRandomMove } from "./random";
import type { RandomSource } from "./types";

/** Guesses the Player's next move from rounds[0 .. end) only, or null without evidence. */
export type Predictor = (rounds: readonly AiMemoryRound[], end: number) => Move | null;

export interface TacticOptions {
  predictors: readonly Predictor[];
  /** Completed rounds over which every tactic is replayed and scored. */
  scoringWindow: number;
  /** How fast old results fade (higher = slower adaptation). */
  scoreDecay: number;
  /** A tactic is trusted only at or above this decayed score; below it the move is random (no reliable edge). */
  minConfidence: number;
  /** Share of moves that are random even when confident, so the Computer is never fully predictable. */
  randomRate: number;
}

/**
 * A tactic plays a rotation of the counter to one predictor's guess: rotation 0 beats the guess; rotations 1 and 2
 * beat a Player who is one or two steps ahead of that counter. Scoring every rotation is how the Computer notices it
 * is being exploited and switches.
 */
const ROTATIONS = [0, 1, 2] as const;

function payoff(computerMove: Move, playerMove: Move): number {
  if (computerMove === playerMove) return 0;
  return counterOf[playerMove] === computerMove ? 1 : -1;
}

/**
 * Prediction feedback: every predictor × rotation tactic is replayed against the recent completed rounds (newest
 * weighted highest) and the tactic with the best recent record is played. Pure: uses only completed rounds and the
 * injected random source.
 */
export function chooseByTactics(rounds: readonly AiMemoryRound[], options: TacticOptions, random: RandomSource): Move {
  const end = rounds.length;
  const scores = options.predictors.map(() => [0, 0, 0]);

  for (let index = Math.max(1, end - options.scoringWindow); index < end; index += 1) {
    const actual = rounds[index].playerMove;
    options.predictors.forEach((predict, predictorIndex) => {
      const predicted = predict(rounds, index);
      for (const rotation of ROTATIONS) {
        const played = predicted === null ? null : applyShift(counterOf[predicted], rotation);
        const previous = scores[predictorIndex][rotation] * options.scoreDecay;
        scores[predictorIndex][rotation] = previous + (played === null ? 0 : payoff(played, actual));
      }
    });
  }

  let bestScore = -Infinity;
  let bestMoves: Move[] = [];
  options.predictors.forEach((predict, predictorIndex) => {
    const predicted = predict(rounds, end);
    if (predicted === null) return;
    for (const rotation of ROTATIONS) {
      const score = scores[predictorIndex][rotation];
      const move = applyShift(counterOf[predicted], rotation);
      if (score > bestScore + 1e-9) {
        bestScore = score;
        bestMoves = [move];
      } else if (Math.abs(score - bestScore) <= 1e-9 && !bestMoves.includes(move)) {
        bestMoves.push(move);
      }
    }
  });

  if (bestScore < options.minConfidence || readRandomValue(random) < options.randomRate) {
    return selectRandomMove(random);
  }
  return bestMoves.length === 1 ? bestMoves[0] : selectRandomCandidate(bestMoves, random);
}
