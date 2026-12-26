import "server-only";

import { createClient, isAuthApiError, isAuthSessionMissingError } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "../config";

/**
 * Avatar Upload Phase 1 (Technical Design V1.0 rev. 3, Section 5): Supabase Bearer authentication for native clients
 * (Android), which have no Web session cookies. Used only by the avatar upload route; the Cookie flow is unchanged.
 *
 * The access token is the only credential: it is validated by Supabase Auth (`auth.getUser(token)`), and every later
 * database and Storage call carries the same token, so `auth.uid()` in each RPC and policy is the validated user. The
 * JWT is never decoded here, no user id is read from the request, and the token and the raw header are never logged,
 * returned or stored. Only the public URL and publishable key are used: never the service-role key, never cookies.
 */

/**
 * The request's Authorization header: absent, one well-formed Bearer credential, or present but unusable. An unusable
 * header is never treated as absent: an explicit credential decides alone (no Cookie fallback).
 */
export type AuthorizationHeader = { kind: "absent" } | { kind: "bearer"; token: string } | { kind: "invalid" };

/**
 * `Bearer <token68>` (RFC 6750 / RFC 7235): scheme case-insensitive, exactly one space, a non-empty token without
 * whitespace or commas. Repeated headers are joined with ", " by the Fetch API, so duplicates are rejected as well.
 */
const BEARER = /^bearer ([A-Za-z0-9\-._~+/]+=*)$/i;

export function parseAuthorizationHeader(value: string | null): AuthorizationHeader {
  if (value === null) return { kind: "absent" };
  const match = BEARER.exec(value);
  return match ? { kind: "bearer", token: match[1] } : { kind: "invalid" };
}

/**
 * A request-scoped client that sends the player's access token on every PostgREST and Storage request. It reads no
 * cookies and keeps no session (no persistence, no refresh, no URL detection). Null when Online is not configured.
 */
export function createBearerSupabase(token: string) {
  const config = getSupabasePublicConfig();
  if (!config) return null;
  return createClient(config.url, config.key, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

export type BearerSupabase = NonNullable<ReturnType<typeof createBearerSupabase>>;

/**
 * Whether a Supabase Auth failure is a definitive rejection of the token (401) rather than an Auth outage (500).
 *
 * In @supabase/auth-js 2.120 (`lib/fetch.js` handleError), Auth's own 4xx answers become `AuthApiError` with that
 * status, and `session_not_found` becomes `AuthSessionMissingError` (status 400). Network failures and 5xx answers are
 * `AuthRetryableFetchError`, unreadable answers `AuthUnknownError`: those, 408 / 429 (transient), and anything else
 * are not a verdict on the token.
 */
export function isAuthRejection(error: unknown): boolean {
  if (isAuthSessionMissingError(error)) return true;
  if (!isAuthApiError(error)) return false;
  const status = error.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/**
 * Validates the token with Supabase Auth. Never throws and never reports details: the result is only the application
 * code. The returned user is not used as the identity; the database derives the caller from the same token.
 */
export async function verifyBearerToken(
  supabase: BearerSupabase,
  token: string,
): Promise<{ ok: true } | { ok: false; code: "NOT_AUTHENTICATED" | "SERVER_ERROR" }> {
  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error) return { ok: false, code: isAuthRejection(error) ? "NOT_AUTHENTICATED" : "SERVER_ERROR" };
    if (!data?.user) return { ok: false, code: "NOT_AUTHENTICATED" };
    return { ok: true };
  } catch {
    return { ok: false, code: "SERVER_ERROR" };
  }
}
