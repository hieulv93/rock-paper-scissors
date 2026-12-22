"use client";

import { ONLINE_HOME_PATH } from "../redirect";
import { useOAuthSignIn } from "../oauth-sign-in";
import { GoogleLogo } from "./provider-logos";

/**
 * WS-01 Google Login. Starts the Supabase OAuth (PKCE) flow (startOAuthSignIn); the code is exchanged server-side in
 * /auth/callback, which returns the player to `next` (re-validated there) — the Online Lobby unless a room page asked
 * for sign-in.
 */
export function GoogleSignInButton({ next = ONLINE_HOME_PATH, disabled = false }: { next?: string; disabled?: boolean }) {
  const { pending, failed, signIn } = useOAuthSignIn("google", next);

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
