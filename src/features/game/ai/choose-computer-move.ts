import type { Move } from "@/features/game/types/domain";
import { chooseEasyMove } from "./easy.strategy";
import { chooseHardMove } from "./hard.strategy";
import { chooseNormalMove } from "./normal.strategy";
import { validateAiInput } from "./validation";
import type { AiInput } from "./types";

export function chooseComputerMove(input: AiInput): Move {
  validateAiInput(input);

  switch (input.difficulty) {
    case "easy":
      return chooseEasyMove(input);
    case "normal":
      return chooseNormalMove(input);
    case "hard":
      return chooseHardMove(input);
  }
}
