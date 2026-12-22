import type { AuthErrorCode } from "../redirect";

/** PD-12 rejections reported by rps_resolve_identity (fixed codes after a successful exchange; PO-approved wording). */
const identityRejectedMessage =
  "This sign-in can't be used with your RPS ARENA account. Nothing was linked or merged, and you have been signed out. Sign in with the method you used before.";

/**
 * provider_error stays one generic message (PO-approved Option A): Supabase Auth reports an identity-guard rejection, a
 * provider account without an email and any other internal failure with the same fields (error=server_error,
 * error_code=unexpected_failure), so they cannot be told apart without reading provider text, which is never read or
 * shown. The wording is therefore true in every case and also points a blocked player to their original sign-in method.
 */
export const authErrorMessages: Record<AuthErrorCode, string> = {
  cancelled: "Sign-in was cancelled. You are not signed in.",
  provider_error:
    "Sign-in could not be completed. Please try again. If you already play RPS ARENA with another sign-in method (for example Google), use that method — accounts are never linked automatically.",
  missing_code: "The sign-in response was incomplete. Please try again.",
  exchange_failed: "The sign-in could not be completed. Please try again.",
  not_configured: "Online sign-in is not available in this environment.",
  identity_collision: identityRejectedMessage,
  unlinked_identity: identityRejectedMessage,
  unsupported_provider: "This login provider is not supported. You have been signed out.",
  identity_error: "Your RPS identity could not be resolved. You have been signed out.",
};

export const identityUnavailableMessage =
  "Your RPS identity could not be resolved for this session. Please sign out and sign in again.";

export const roomErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Please sign in first.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  INVALID_CODE: "Enter the 5-digit room code.",
  ROOM_NOT_FOUND: "Room not found.",
  ROOM_FULL: "That room already has two players.",
  ROOM_CLOSED: "This room is closed.",
  ALREADY_ACTIVE: "You are already in another room or match. Return to it or leave it first.",
  LEAVE_MATCH_REQUIRED: "A match is running in this room. Reload the page, then leave.",
  RATE_LIMITED: "Too many attempts in a short time. Wait a minute, then try again.",
  INVALID_MATCH_FORMAT: "Choose Single Round, Best of 3 or Best of 5.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
};

export function roomErrorMessage(code: string | undefined): string {
  return (code && roomErrorMessages[code]) || "Something went wrong. Please try again.";
}

/** Quick Match: messages for the stable error codes of a search. */
export const quickMatchErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Your session has ended. Please sign in again.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  FEATURE_OFF: "Quick Match is not available right now. You can still play with a friend.",
  ALREADY_ACTIVE: "You are already in a room or match. Return to it or leave it first.",
  RATE_LIMITED: "Too many searches in a short time. Wait a minute, then try again.",
  SEARCH_NOT_FOUND: "That search no longer exists. Please search again.",
  MATCH_NOT_FOUND: "Match not found.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
  NETWORK_ERROR: "Connection problem. Please try again.",
};

export function quickMatchErrorMessage(code: string | undefined): string {
  return (code && quickMatchErrorMessages[code]) || "Something went wrong. Please try again.";
}

export const matchErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Please sign in first.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  MATCH_NOT_FOUND: "Match not found.",
  ROOM_NOT_FOUND: "Room not found.",
  ROOM_NOT_FULL: "Waiting for your opponent to join.",
  MATCH_NOT_ACTIVE: "This match is no longer accepting moves.",
  INVALID_MOVE: "Choose Rock, Paper or Scissors.",
  MOVE_ALREADY_SUBMITTED: "Your move is already locked in.",
  ROUND_NOT_ACTIVE: "That round is no longer open.",
  ROUND_NOT_OPEN: "The round has not started yet.",
  CLIENT_OUTDATED: "RPS ARENA was updated. Reload the page to continue this match.",
  ROOM_CLOSED: "This room is closed.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
};

export function matchErrorMessage(code: string | undefined): string {
  return (code && matchErrorMessages[code]) || "Something went wrong. Please try again.";
}

/** WS-05 Rematch: concise messages for the stable rematch error codes (database text is never shown). */
export const rematchErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Please sign in first.",
  MATCH_NOT_FOUND: "Match not found.",
  MATCH_NOT_COMPLETED: "A rematch is available once the match is over.",
  REMATCH_NOT_AVAILABLE: "A rematch is not available for this match.",
  REMATCH_NOT_FOUND: "That rematch request no longer exists.",
  REMATCH_NOT_ALLOWED: "That rematch request changed. Please check again.",
  REMATCH_CANCELLED: "Your opponent cancelled the rematch request.",
  REMATCH_DECLINED: "The rematch request was declined.",
  REMATCH_ALREADY_CREATED: "The rematch has already started.",
  ROOM_CLOSED: "The room is closed. No rematch is possible.",
  OPPONENT_AWAY: "Your opponent is not connected right now. You can accept when they are back.",
  OPPONENT_BUSY: "Your opponent is already in another room or match.",
  ALREADY_ACTIVE: "You are already in another room or match. Leave it first to play a rematch here.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
};

export function rematchErrorMessage(code: string | undefined): string {
  return (code && rematchErrorMessages[code]) || "Something went wrong. Please try again.";
}

/**
 * WS-07A.3 Profile Settings: messages for the stable profile and avatar error codes, plus the client-side
 * NETWORK_ERROR. Database or Storage text is never shown.
 */
export const profileErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Your session has ended. Please sign in again.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  INVALID_DISPLAY_NAME:
    "Use 3–20 characters. Line breaks, tabs and other invisible control characters are not allowed.",
  RATE_LIMITED: "You have changed your photo many times. Try again in an hour.",
  AVATAR_UNSUPPORTED_TYPE: "Choose a JPEG, PNG, WebP or HEIC photo.",
  // Only the processed square is limited to 2 MB; a large original photo is resized, not rejected.
  AVATAR_TOO_LARGE: "The photo is still larger than 2 MB after resizing. Choose another photo.",
  AVATAR_INVALID_IMAGE: "That image could not be used. Choose a still image at least 128 × 128 pixels.",
  // Client-side image processing (avatar-client.ts).
  AVATAR_SOURCE_TOO_LARGE: "That file is too large to open (over 40 MB). Choose a smaller photo.",
  AVATAR_HEIC_CONVERSION_FAILED:
    "This HEIC photo could not be converted on this device. Choose a JPEG or PNG photo, or try another browser.",
  AVATAR_PROCESSING_FAILED: "The photo could not be prepared for upload. Please try again or choose another photo.",
  AVATAR_UPLOAD_FAILED: "The photo could not be uploaded. Your current avatar is unchanged. Please try again.",
  AVATAR_UPLOAD_EXPIRED: "The upload took too long. Your current avatar is unchanged. Please try again.",
  AVATAR_UPLOAD_SUPERSEDED: "Your avatar was changed elsewhere. Please check it and try again.",
  AVATAR_UPLOAD_NOT_FOUND: "The upload could not be completed. Your current avatar is unchanged. Please try again.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
  NETWORK_ERROR: "Could not reach RPS ARENA. Check your connection and try again.",
};

export function profileErrorMessage(code: string | undefined): string {
  return (code && profileErrorMessages[code]) || "Something went wrong. Please try again.";
}

/** WS-08 Leaderboard: fixed messages for the API's stable error codes (database or Storage text is never shown). */
export const leaderboardErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Your session has ended. Please sign in again to see RPS RANKING.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  INVALID_LEADERBOARD_PAGE: "That RPS RANKING page does not exist.",
  INVALID_LEADERBOARD_PAGE_SIZE: "That page size is not available.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  NETWORK_ERROR: "Could not reach RPS ARENA. Check your connection and try again.",
};

export function leaderboardErrorMessage(code: string | undefined): string {
  return (code && leaderboardErrorMessages[code]) || "RPS RANKING could not be loaded. Please try again.";
}
