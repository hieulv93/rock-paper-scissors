export type DomainErrorCode =
  | "MATCH_NOT_STARTED"
  | "MATCH_ALREADY_FINISHED"
  | "INVALID_MOVE"
  | "INVALID_STATE_TRANSITION"
  | "INVALID_CONFIGURATION"
  | "INVALID_MATCH_STATE";

export interface DomainError {
  code: DomainErrorCode;
  message: string;
}

export type DomainResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: DomainError };

export function success<T>(value: T): DomainResult<T> {
  return { ok: true, value };
}

export function failure<T>(code: DomainErrorCode, message: string): DomainResult<T> {
  return { ok: false, error: { code, message } };
}

export function isFailure<T>(result: DomainResult<T>): result is { ok: false; error: DomainError } {
  return !result.ok;
}
