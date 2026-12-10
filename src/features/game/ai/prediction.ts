import type { Move } from "@/features/game/types/domain";
import type { AiMemoryRound } from "./memory";
import { orderedMoves } from "./random";

/**
 * Shared, pure prediction helpers. Every predictor looks only at completed rounds `rounds[0 .. end)`; the round being
 * decided is never available to it.
 */

export type MoveWeights = Record<Move, number>;
type Shift = 0 | 1 | 2;

const INDEX: Record<Move, number> = { rock: 0, paper: 1, scissors: 2 };

/** The move that beats `move`. */
export const counterOf: Record<Move, Move> = { rock: "paper", paper: "scissors", scissors: "rock" };

export function emptyWeights(): MoveWeights {
  return { rock: 0, paper: 0, scissors: 0 };
}

/** Relative step from one move to another: 0 same, 1 the move that beats it, 2 the move it beats. */
export function shiftBetween(from: Move, to: Move): Shift {
  return ((INDEX[to] - INDEX[from] + 3) % 3) as Shift;
}

export function applyShift(from: Move, shift: number): Move {
  return orderedMoves()[(INDEX[from] + shift) % 3];
}

/** Round outcome from the Player's point of view. */
export function outcomeOf(round: AiMemoryRound): "win" | "lose" | "draw" {
  if (round.playerMove === round.computerMove) return "draw";
  return counterOf[round.computerMove] === round.playerMove ? "win" : "lose";
}

/** The highest-weight move, or null when there is no evidence. Exact ties resolve in fixed Rock → Paper → Scissors order. */
export function strongest(weights: MoveWeights): Move | null {
  let best: Move | null = null;
  for (const move of orderedMoves()) {
    if (weights[move] > 0 && (best === null || weights[move] > weights[best])) best = move;
  }
  return best;
}

/** Recency-weighted frequency of the Player's moves in rounds[start .. end). */
export function frequencyWeights(rounds: readonly AiMemoryRound[], start: number, end: number, decay: number): MoveWeights {
  const weights = emptyWeights();
  for (let index = Math.max(0, start); index < end; index += 1) {
    weights[rounds[index].playerMove] += decay ** (end - 1 - index);
  }
  return weights;
}

/**
 * Recency-weighted order-`order` transitions: what the Player played after the same `order` moves as their latest
 * ones, within rounds[start .. end). The latest context itself is not an observation.
 */
export function transitionWeights(rounds: readonly AiMemoryRound[], start: number, end: number, order: 1 | 2, decay: number): MoveWeights {
  const weights = emptyWeights();
  if (end < order + 1) return weights;
  for (let index = Math.max(0, start); index + order < end; index += 1) {
    let matches = true;
    for (let offset = 0; offset < order; offset += 1) {
      if (rounds[index + offset].playerMove !== rounds[end - order + offset].playerMove) {
        matches = false;
        break;
      }
    }
    if (matches) weights[rounds[index + order].playerMove] += decay ** (end - 1 - (index + order));
  }
  return weights;
}

/**
 * How the Player changes their own move after a round with the same outcome as the latest one (captures
 * win-stay / lose-shift and cycles). Returns the predicted next move, or null without evidence.
 */
export function predictByOutcomeShift(rounds: readonly AiMemoryRound[], start: number, end: number, decay: number): Move | null {
  if (end < 2) return null;
  const context = outcomeOf(rounds[end - 1]);
  const shifts = [0, 0, 0];
  for (let index = Math.max(0, start); index + 1 < end; index += 1) {
    if (outcomeOf(rounds[index]) === context) {
      shifts[shiftBetween(rounds[index].playerMove, rounds[index + 1].playerMove)] += decay ** (end - 1 - (index + 1));
    }
  }
  return predictedFromShifts(shifts, rounds[end - 1].playerMove);
}

/** How the Player answers the Computer's previous move (e.g. "play what beats the Computer's last move"). */
export function predictByReaction(rounds: readonly AiMemoryRound[], start: number, end: number, decay: number): Move | null {
  if (end < 2) return null;
  const shifts = [0, 0, 0];
  for (let index = Math.max(0, start); index + 1 < end; index += 1) {
    shifts[shiftBetween(rounds[index].computerMove, rounds[index + 1].playerMove)] += decay ** (end - 1 - (index + 1));
  }
  return predictedFromShifts(shifts, rounds[end - 1].computerMove);
}

function predictedFromShifts(shifts: number[], from: Move): Move | null {
  let best = -1;
  for (let shift = 0; shift < 3; shift += 1) {
    if (shifts[shift] > 0 && (best === -1 || shifts[shift] > shifts[best])) best = shift;
  }
  return best === -1 ? null : applyShift(from, best);
}
