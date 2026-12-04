import type { Move } from "@/features/game/types/domain";
import { selectRandomMove, orderedMoves } from "./random";
import type { AiInput, CompletedPlayerMove } from "./types";

const counters: Record<Move, Move> = {
  rock: "paper",
  paper: "scissors",
  scissors: "rock",
};

function chooseDeterministicPrediction(observations: readonly Move[]): Move {
  const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 };
  for (const move of observations) {
    counts[move] += 1;
  }

  const highest = Math.max(...orderedMoves().map((move) => counts[move]));
  const candidates = orderedMoves().filter((move) => counts[move] === highest);
  if (candidates.length === 1) {
    return candidates[0];
  }

  for (let index = observations.length - 1; index >= 0; index -= 1) {
    if (candidates.includes(observations[index])) {
      return observations[index];
    }
  }

  return candidates[0];
}

function chooseFrequencyPrediction(observations: readonly Move[]): Move {
  const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 };
  for (const move of observations) {
    counts[move] += 1;
  }

  const highest = Math.max(...orderedMoves().map((move) => counts[move]));
  return orderedMoves().find((move) => counts[move] === highest) as Move;
}

function orderTwoObservations(history: readonly CompletedPlayerMove[]): Move[] {
  const lastIndex = history.length - 1;
  const firstContextMove = history[lastIndex - 1].move;
  const secondContextMove = history[lastIndex].move;
  const observations: Move[] = [];

  for (let index = 0; index + 2 < history.length - 1; index += 1) {
    if (history[index].move === firstContextMove && history[index + 1].move === secondContextMove) {
      observations.push(history[index + 2].move);
    }
  }
  return observations;
}

function orderOneObservations(history: readonly CompletedPlayerMove[]): Move[] {
  const context = history[history.length - 1].move;
  const observations: Move[] = [];

  for (let index = 0; index + 1 < history.length; index += 1) {
    if (history[index].move === context) {
      observations.push(history[index + 1].move);
    }
  }
  return observations;
}

export function chooseHardMove(input: AiInput): Move {
  if (input.history.length < 4) {
    return selectRandomMove(input.random);
  }

  const orderTwo = orderTwoObservations(input.history);
  if (orderTwo.length >= 2) {
    return counters[chooseDeterministicPrediction(orderTwo)];
  }

  const orderOne = orderOneObservations(input.history);
  if (orderOne.length >= 2) {
    return counters[chooseDeterministicPrediction(orderOne)];
  }

  return counters[chooseFrequencyPrediction(input.history.map((entry) => entry.move))];
}
