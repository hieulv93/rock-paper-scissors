import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { resolveRpsIdentity } from "@/features/online/server-api";
import { seeOther } from "@/features/online/http";
import {
  AUTH_CALLBACK_PATH,
  AUTH_NEXT_COOKIE,
  authErrorRedirectPath,
  safeNextPath,
  type AuthErrorCode,
} from "@/features/online/redirect";

const identityFailures: Partial<Record<string, AuthErrorCode>> = {
  IDENTITY_COLLISION: "identity_collision",
  UNLINKED_IDENTITY: "unlinked_identity",
  UNSUPPORTED_PROVIDER: "unsupported_provider",
};

/** Relative 303 (works for localhost and LAN origins); always clears the one-shot return-path cookie. */
function redirectTo(path: string) {
  const response = seeOther(path);
  response.cookies.set(AUTH_NEXT_COOKIE, "", { path: AUTH_CALLBACK_PATH, maxAge: 0 });
  return response;
}

/**
 * WS-01 OAuth (PKCE) callback. Exchanges the one-time code for a cookie session, then resolves the stable RPS User ID.
 * Provider error text, codes and tokens are never echoed into the redirect URL or logs; only fixed error codes are.
 * Any identity-integrity failure signs the session out so a rejected identity is never left signed in.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  // Return path: the sign-in button's cookie (current flow) or a legacy `next` query; validated either way.
  const next = safeNextPath(params.get("next") ?? request.cookies.get(AUTH_NEXT_COOKIE)?.value);

  const providerError = params.get("error");
  if (providerError) {
    return redirectTo(authErrorRedirectPath(providerError === "access_denied" ? "cancelled" : "provider_error"));
  }

  const code = params.get("code");
  if (!code) return redirectTo(authErrorRedirectPath("missing_code"));

  const supabase = await createServerSupabase();
  if (!supabase) return redirectTo(authErrorRedirectPath("not_configured"));

  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
  if (exchangeError) return redirectTo(authErrorRedirectPath("exchange_failed"));

  const identity = await resolveRpsIdentity(supabase);
  if (!identity.ok) {
    await supabase.auth.signOut({ scope: "local" });
    return redirectTo(authErrorRedirectPath(identityFailures[identity.code] ?? "identity_error"));
  }

  return redirectTo(next);
}
