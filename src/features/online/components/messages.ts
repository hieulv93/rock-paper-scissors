import type { AuthErrorCode } from "../redirect";

export const authErrorMessages: Record<AuthErrorCode, string> = {
  cancelled: "Sign-in was cancelled. You are not signed in.",
  provider_error: "The login provider reported an error. Please try again.",
  missing_code: "The sign-in response was incomplete. Please try again.",
  exchange_failed: "The sign-in could not be completed. Please try again.",
  not_configured: "Online sign-in is not available in this environment.",
  identity_collision:
    "This login identity conflicts with another RPS account. Nothing was linked or merged, and you have been signed out.",
  unlinked_identity:
    "This account has a login identity that was not explicitly linked. For your safety you have been signed out; nothing was merged.",
  unsupported_provider: "This login provider is not supported. You have been signed out.",
  identity_error: "Your RPS identity could not be resolved. You have been signed out.",
};

export const identityUnavailableMessage =
  "Your RPS identity could not be resolved for this session. Please sign out and sign in again.";

export const roomErrorMessages: Record<string, string> = {
  NOT_AUTHENTICATED: "Please sign in first.",
  IDENTITY_NOT_MAPPED: "Your RPS identity is not available. Please sign out and sign in again.",
  INVALID_CODE: "Enter the 8-character room code.",
  ROOM_NOT_FOUND: "Room not found.",
  ROOM_FULL: "That room already has two players.",
  NOT_CONFIGURED: "Online play is not configured in this environment.",
  FORBIDDEN_ORIGIN: "Request rejected.",
};

export function roomErrorMessage(code: string | undefined): string {
  return (code && roomErrorMessages[code]) || "Something went wrong. Please try again.";
}
