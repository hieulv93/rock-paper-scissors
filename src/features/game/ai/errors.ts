export const AI_INPUT_ERROR_CODE = "INVALID_AI_INPUT" as const;

export type AIInputErrorCode = typeof AI_INPUT_ERROR_CODE;

export class AIInputError extends Error {
  readonly code: AIInputErrorCode = AI_INPUT_ERROR_CODE;

  constructor(message: string) {
    super(message);
    this.name = "AIInputError";
  }
}
