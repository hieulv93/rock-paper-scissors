/**
 * Fixed error codes raised by the WS-01/WS-02 database functions (see supabase/migrations) and their HTTP mapping.
 * Unknown database errors are reported as SERVER_ERROR without detail so internal messages never reach clients.
 */
export const ONLINE_ERRORS = {
  NOT_AUTHENTICATED: 401,
  IDENTITY_NOT_MAPPED: 403,
  IDENTITY_COLLISION: 409,
  UNLINKED_IDENTITY: 409,
  UNSUPPORTED_PROVIDER: 403,
  INVALID_CODE: 400,
  INVALID_ROOM_ID: 400,
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  NOT_CONFIGURED: 503,
  SERVER_ERROR: 500,
} as const;

export type OnlineErrorCode = keyof typeof ONLINE_ERRORS;

export function toOnlineErrorCode(message: string | null | undefined): OnlineErrorCode {
  const code = (message ?? "").trim();
  return code in ONLINE_ERRORS && code !== "SERVER_ERROR" ? (code as OnlineErrorCode) : "SERVER_ERROR";
}

export function onlineErrorBody(code: OnlineErrorCode) {
  return { error: { code } };
}
