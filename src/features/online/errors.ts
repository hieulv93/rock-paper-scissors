/**
 * Fixed error codes raised by the WS-01 – WS-06 database functions and their HTTP mapping.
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
  INVALID_MATCH_ID: 400,
  ROOM_NOT_FOUND: 404,
  ROOM_FULL: 409,
  ROOM_NOT_FULL: 409,
  MATCH_NOT_FOUND: 404,
  NOT_MATCH_PARTICIPANT: 404,
  NOT_ROOM_MEMBER: 404,
  MATCH_NOT_ACTIVE: 409,
  INVALID_MOVE: 400,
  MOVE_ALREADY_SUBMITTED: 409,
  ROUND_NOT_ACTIVE: 409,
  INVALID_MATCH_FORMAT: 400,
  // WS-05 Rematch.
  MATCH_NOT_COMPLETED: 409,
  REMATCH_NOT_AVAILABLE: 409,
  REMATCH_NOT_FOUND: 404,
  REMATCH_NOT_ALLOWED: 403,
  REMATCH_CANCELLED: 409,
  REMATCH_DECLINED: 409,
  REMATCH_ALREADY_CREATED: 409,
  INVALID_REMATCH_ACTION: 400,
  INVALID_REMATCH_ID: 400,
  // WS-06 Room lifecycle: the room was closed by a player leaving.
  ROOM_CLOSED: 409,
  // Online MVP Phase 1 Match clock: the round has not opened yet; a page loaded before the release cannot play a timed
  // match (404, because the old match page stops on 404); an old Leave request never ends a match (not 404, which that
  // page treats as a successful departure); the database does not have the function yet.
  ROUND_NOT_OPEN: 409,
  CLIENT_OUTDATED: 404,
  LEAVE_MATCH_REQUIRED: 409,
  FEATURE_OFF: 409,
  // Online MVP Phase 2 Room lifecycle: the player is already in a room or match; the opponent is disconnected, or is in
  // another room or match.
  ALREADY_ACTIVE: 409,
  OPPONENT_AWAY: 409,
  OPPONENT_BUSY: 409,
  // Quick Match: no such search of this player; the request or pair ID is malformed.
  SEARCH_NOT_FOUND: 404,
  // Too many searches, rooms, room codes or photo uploads in a short time. Decided by the database, per player.
  RATE_LIMITED: 429,
  INVALID_SEARCH_ID: 400,
  // WS-07A.1 Player Profile: the Display Name breaks the PO-confirmed rules (see display-name.ts).
  INVALID_DISPLAY_NAME: 400,
  // WS-07A.2 Avatar upload / private Storage.
  AVATAR_TOO_LARGE: 413,
  AVATAR_UNSUPPORTED_TYPE: 415,
  AVATAR_INVALID_IMAGE: 400,
  AVATAR_UPLOAD_FAILED: 502,
  AVATAR_UPLOAD_EXPIRED: 409,
  AVATAR_UPLOAD_SUPERSEDED: 409,
  AVATAR_UPLOAD_NOT_FOUND: 409,
  // WS-08 Leaderboard: page < 1, or page size outside 1-50 (raised by rps_get_online_leaderboard as well).
  INVALID_LEADERBOARD_PAGE: 400,
  INVALID_LEADERBOARD_PAGE_SIZE: 400,
  // WS-09 Presence: not a list of at most 200 presence keys (raised by rps_get_online_players as well).
  INVALID_PRESENCE_KEYS: 400,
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
