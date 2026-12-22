"use client";

import { useState } from "react";
import { createBrowserSupabase } from "./supabase/browser";
import { AUTH_CALLBACK_PATH, AUTH_NEXT_COOKIE, AUTH_NEXT_MAX_AGE_SECONDS, safeNextPath } from "./redirect";

/** The OAuth providers RPS can map (rps_user_identities.provider). */
export type OAuthProvider = "google" | "facebook";

/**
 * Provider-specific authorization parameters. Google: select_account lets testers choose between distinct synthetic
 * Google accounts on each login. Facebook: none; the requested permissions are Supabase's own defaults, nothing extra.
 */
const PROVIDER_QUERY_PARAMS: Record<OAuthProvider, Record<string, string> | undefined> = {
  google: { prompt: "select_account" },
  facebook: undefined,
};

type BrowserSupabase = NonNullable<ReturnType<typeof createBrowserSupabase>>;

/**
 * WS-01 OAuth (PKCE) start, shared by every provider. The code is exchanged server-side in /auth/callback, which
 * resolves the RPS identity and returns the player to `next` (re-validated there).
 * redirectTo is exactly `<current origin>/auth/callback` (localhost or LAN, never hardcoded) so it matches the
 * Supabase Redirect URL allow list; the return path goes in a short-lived cookie read only by the callback.
 * No provider profile data (email, name, picture) is read here or anywhere in the app.
 */
export function startOAuthSignIn(supabase: BrowserSupabase, provider: OAuthProvider, next: string) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie =
    `${AUTH_NEXT_COOKIE}=${encodeURIComponent(safeNextPath(next))}; Path=${AUTH_CALLBACK_PATH}; ` +
    `Max-Age=${AUTH_NEXT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  const redirectTo = `${window.location.origin}${AUTH_CALLBACK_PATH}`;
  const queryParams = PROVIDER_QUERY_PARAMS[provider];
  return supabase.auth.signInWithOAuth({
    provider,
    options: queryParams ? { redirectTo, queryParams } : { redirectTo },
  });
}

/**
 * Button state for a provider sign-in: `pending` disables the button from the first click until the browser leaves
 * (so a double click starts one flow), `failed` shows a retryable error when the flow cannot start.
 */
export function useOAuthSignIn(provider: OAuthProvider, next: string) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signIn() {
    const supabase = createBrowserSupabase();
    if (!supabase) {
      setFailed(true);
      return;
    }
    setPending(true);
    setFailed(false);
    const { error } = await startOAuthSignIn(supabase, provider, next);
    if (error) {
      setPending(false);
      setFailed(true);
    }
  }

  return { pending, failed, signIn };
}
