"use client";

import { ONLINE_HOME_PATH } from "../redirect";
import { useOAuthSignIn } from "../oauth-sign-in";
import { FacebookLogo } from "./provider-logos";

/**
 * Facebook Login (PD-11, POC behind the RPS_FACEBOOK_LOGIN_POC switch). Same Supabase OAuth (PKCE) flow and
 * /auth/callback as Google; the RPS identity is resolved there by the same rules (no automatic link or merge, PD-12).
 * Only Supabase's default Facebook permissions are requested, and no Facebook profile data is read or stored.
 */
export function FacebookSignInButton({ next = ONLINE_HOME_PATH, disabled = false }: { next?: string; disabled?: boolean }) {
  const { pending, failed, signIn } = useOAuthSignIn("facebook", next);

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        onClick={signIn}
        disabled={pending || disabled}
        className="online-button online-button--provider"
        data-testid="facebook-sign-in"
      >
        <FacebookLogo className="online-provider-logo" />
        <span>{pending ? "Redirecting to Facebook…" : "Continue with Facebook"}</span>
      </button>
      {failed ? (
        <p role="alert" className="online-error">
          Facebook sign-in could not start. Please try again.
        </p>
      ) : null}
    </div>
  );
}
