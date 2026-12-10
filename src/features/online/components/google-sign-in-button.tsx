"use client";

import { useState } from "react";
import { createBrowserSupabase } from "../supabase/browser";
import {
  AUTH_CALLBACK_PATH,
  AUTH_NEXT_COOKIE,
  AUTH_NEXT_MAX_AGE_SECONDS,
  ONLINE_HOME_PATH,
  safeNextPath,
} from "../redirect";
import { GoogleLogo } from "./provider-logos";

/**
 * WS-01 Google Login. Starts the Supabase OAuth (PKCE) flow; the code is exchanged server-side in /auth/callback,
 * which returns the player to `next` (re-validated there) — the Online Lobby unless a room page asked for sign-in.
 */
export function GoogleSignInButton({ next = ONLINE_HOME_PATH, disabled = false }: { next?: string; disabled?: boolean }) {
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
    // redirectTo is exactly `<current origin>/auth/callback` (localhost or LAN, never hardcoded) so it matches the
    // Supabase Redirect URL allow list; the return path goes in a short-lived cookie read only by the callback.
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie =
      `${AUTH_NEXT_COOKIE}=${encodeURIComponent(safeNextPath(next))}; Path=${AUTH_CALLBACK_PATH}; ` +
      `Max-Age=${AUTH_NEXT_MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
    const redirectTo = `${window.location.origin}${AUTH_CALLBACK_PATH}`;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      // select_account lets testers choose between distinct synthetic Google accounts on each login.
      options: { redirectTo, queryParams: { prompt: "select_account" } },
    });
    if (error) {
      setPending(false);
      setFailed(true);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={signIn}
        disabled={pending || disabled}
        className="online-button online-button--provider"
        data-testid="google-sign-in"
      >
        <GoogleLogo className="online-provider-logo" />
        <span>{pending ? "Redirecting to Google…" : "Continue with Google"}</span>
      </button>
      {failed ? (
        <p role="alert" className="online-error">
          Google sign-in could not start. Please try again.
        </p>
      ) : null}
    </div>
  );
}
