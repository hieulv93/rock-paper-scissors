import type { Move } from "@/features/game/types/domain";
import { selectRandomCandidate, selectRandomMove, orderedMoves } from "./random";
import type { AiInput } from "./types";

const counters: Record<Move, Move> = {
  rock: "paper",
  paper: "scissors",
  scissors: "rock",
};

export function chooseNormalMove(input: AiInput): Move {
  if (input.history.length === 0) {
    return selectRandomMove(input.random);
  }

  const counts: Record<Move, number> = { rock: 0, paper: 0, scissors: 0 };
  for (const entry of input.history) {
    counts[entry.move] += 1;
  }

  const highest = Math.max(...orderedMoves().map((move) => counts[move]));
  const candidates = orderedMoves().filter((move) => counts[move] === highest);
  const predicted = candidates.length === 1 ? candidates[0] : selectRandomCandidate(candidates, input.random);
  return counters[predicted];
}
