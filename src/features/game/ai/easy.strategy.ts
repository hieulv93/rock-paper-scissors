import type { Move } from "@/features/game/types/domain";
import { selectRandomMove } from "./random";
import type { AiInput } from "./types";

export function chooseEasyMove(input: AiInput): Move {
  return selectRandomMove(input.random);
}
