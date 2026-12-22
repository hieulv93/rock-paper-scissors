/**
 * Facebook Login POC switch. OFF unless the server-only variable RPS_FACEBOOK_LOGIN_POC is exactly "on", so a
 * deployment without it (Production today) keeps the "Coming soon" option after a merge. It is not NEXT_PUBLIC_: it is
 * never inlined into browser code and is read at request time by the dynamically rendered Online home.
 * This only shows or hides the button; whether Facebook sign-in works is decided by the Supabase Facebook provider.
 */
export function isFacebookLoginEnabled(): boolean {
  return process.env.RPS_FACEBOOK_LOGIN_POC === "on";
}
