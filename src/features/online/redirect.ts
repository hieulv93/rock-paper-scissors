export const ONLINE_HOME_PATH = "/online";

/** OAuth return route. redirectTo is exactly `<browser origin>/auth/callback` (no query string). */
export const AUTH_CALLBACK_PATH = "/auth/callback";

/**
 * The post-login return path travels in this short-lived cookie (scoped to the callback path) instead of a `?next=`
 * query on redirectTo: Supabase matches redirectTo against the Redirect URL allow list as a whole URL, so an added
 * query makes an exact entry such as `http://<lan-ip>:3000/auth/callback` fail and Supabase falls back to the Site URL.
 * The callback re-validates the value with safeNextPath and clears the cookie.
 */
export const AUTH_NEXT_COOKIE = "rps_auth_next";
export const AUTH_NEXT_MAX_AGE_SECONDS = 600;

/** Admin Dashboard. Signing in from it returns there; who may see it is decided by the database, not by this path. */
export const ADMIN_HOME_PATH = "/admin";

/** The app areas a sign-in may return to. Each is matched exactly, or followed by `/` or `?` (so `/onlinex` is not). */
const RETURN_AREAS = [ONLINE_HOME_PATH, ADMIN_HOME_PATH] as const;

/**
 * Post-login destination guard. Only same-origin paths inside the Online area or the Admin Dashboard are accepted, so
 * the OAuth callback cannot be turned into an open redirect (`//evil.example`, `/\evil.example`, absolute URLs, other
 * app areas). Returning to /admin grants nothing: the page and the database check Admin on every request.
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw) return ONLINE_HOME_PATH;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return ONLINE_HOME_PATH;
  if (/[\u0000-\u001f]/.test(raw)) return ONLINE_HOME_PATH;
  if (!RETURN_AREAS.some((area) => raw === area || raw.startsWith(`${area}/`) || raw.startsWith(`${area}?`))) {
    return ONLINE_HOME_PATH;
  }
  return raw;
}

/** Login failure reasons shown on the Online page. Values are fixed codes; provider error text is never echoed. */
export const AUTH_ERROR_CODES = [
  "cancelled",
  "provider_error",
  "missing_code",
  "exchange_failed",
  "not_configured",
  "identity_collision",
  "unlinked_identity",
  "unsupported_provider",
  "identity_error",
] as const;

export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

export function parseAuthErrorCode(raw: string | null | undefined): AuthErrorCode | null {
  return AUTH_ERROR_CODES.find((code) => code === raw) ?? null;
}

export function authErrorRedirectPath(code: AuthErrorCode): string {
  return `${ONLINE_HOME_PATH}?auth_error=${code}`;
}
