import type { AuthErrorCode } from "../redirect";
import { authErrorMessages } from "./messages";
import { FacebookSignInButton } from "./facebook-sign-in-button";
import { GoogleSignInButton } from "./google-sign-in-button";

/**
 * Online Login Screen (approved Multiplayer Entry UX). Google is always active. Facebook (PD-11) is a POC behind
 * `facebookEnabled` (OFF by default): when OFF it is not shown at all, so Google is the only sign-in option (Facebook
 * Login is temporarily hidden until Meta Business Verification is resolved); when ON it is a real sign-in button using
 * the same OAuth flow as Google.
 * `next` is the already-validated Online path to return to after login (e.g. the room the player was opening).
 */
export function LoginScreen({
  configured,
  authError,
  next,
  facebookEnabled = false,
}: {
  configured: boolean;
  authError: AuthErrorCode | null;
  next: string;
  facebookEnabled?: boolean;
}) {
  return (
    <section aria-labelledby="login-heading" className="online-card online-card--light" data-testid="online-login">
      <h2 id="login-heading" className="online-subheading online-login__heading">
        Sign in to RPS ARENA
      </h2>
      <p className="online-login__lead">Choose an account to continue.</p>
      {authError ? (
        <p role="alert" className="online-error" data-testid="auth-error">
          {authErrorMessages[authError]}
        </p>
      ) : null}
      {!configured ? (
        <p className="online-status" data-testid="online-not-configured">
          {authErrorMessages.not_configured}
        </p>
      ) : null}
      <div className="online-providers">
        <GoogleSignInButton next={next} disabled={!configured} />
        {facebookEnabled ? <FacebookSignInButton next={next} disabled={!configured} /> : null}
      </div>
    </section>
  );
}
