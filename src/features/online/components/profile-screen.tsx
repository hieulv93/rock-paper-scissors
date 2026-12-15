import Link from "next/link";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { createServerSupabase } from "../supabase/server";
import { getCurrentRpsUserId } from "../server-api";
import { authErrorMessages, identityUnavailableMessage } from "./messages";
import { NoFooterPageStyle } from "./no-footer-page-style";
import { OnlineErrorScreen } from "./online-error-screen";
import { ProfileSettings } from "./profile-settings";

export const PROFILE_PATH = "/online/profile";

/**
 * WS-07A.3 Profile Settings page body. Only for the authenticated Online context: the session is validated with the
 * Auth server (getUser) and the RPS identity resolved, exactly as for the Online Lobby, before any profile UI renders.
 * Signed out → a sign-in link that returns here; no RPS identity → the Lobby's identity message. The profile itself is
 * read by the client from `GET /api/online/profile`, which checks the session again. No RPS User ID, auth ID or
 * Storage path is rendered.
 */
export async function ProfileScreen() {
  const supabase = await createServerSupabase();
  if (!supabase) return <p className="online-card online-note">{authErrorMessages.not_configured}</p>;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return (
      <p className="online-card online-note" data-testid="profile-sign-in-required">
        <NoFooterPageStyle />
        Please{" "}
        <Link href={`/online?next=${encodeURIComponent(PROFILE_PATH)}`} prefetch={false}>
          sign in
        </Link>{" "}
        to edit your profile. You will come back here afterwards.
      </p>
    );
  }

  const rpsUser = await getCurrentRpsUserId(supabase);
  if (!rpsUser.ok || !rpsUser.data) {
    return <OnlineErrorScreen message={identityUnavailableMessage} testId="online-identity-problem" />;
  }

  return (
    <>
      {/* Computer Mode's background artwork, as on the Lobby. */}
      <LandingBackground />
      <ProfileSettings />
    </>
  );
}
