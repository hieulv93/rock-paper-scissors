import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { createServerSupabase } from "../supabase/server";
import { getCurrentRpsUserId } from "../server-api";
import { authErrorMessages, identityUnavailableMessage } from "./messages";
import { OnlineErrorScreen } from "./online-error-screen";
import { SessionRecheck } from "./session-recheck";
import { Leaderboard } from "./leaderboard";

/**
 * WS-08 WP-05 Leaderboard page body. Open to guests (PO decision 2026-12-15, replaces PO-WS08-01): signed out → the same
 * ranking without personal statistics. Signed in → the session is validated with the Auth server (getUser) and the RPS
 * identity resolved, as for the Online Lobby; no RPS identity → the Lobby's identity message. The data itself is read by
 * the client from `GET /api/online/leaderboard`, which decides again what the caller may read: hiding UI is never the
 * authorization. No RPS User ID, auth ID or Storage path is rendered. The keys remount the list when the player signs in
 * or out, so no personal data carries over.
 */
export async function LeaderboardScreen() {
  const supabase = await createServerSupabase();
  if (!supabase) return <OnlineErrorScreen message={authErrorMessages.not_configured} />;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return (
      <>
        <LandingBackground />
        <Leaderboard key="guest" guest />
        <SessionRecheck rendered="signed-out" stamp={crypto.randomUUID()} />
      </>
    );
  }

  const rpsUser = await getCurrentRpsUserId(supabase);
  if (!rpsUser.ok || !rpsUser.data) {
    return (
      <>
        <OnlineErrorScreen message={identityUnavailableMessage} testId="online-identity-problem" />
        <SessionRecheck rendered="unknown" stamp={crypto.randomUUID()} />
      </>
    );
  }

  return (
    <>
      {/* Computer Mode's background artwork, as on the Lobby and Profile Settings. */}
      <LandingBackground />
      <Leaderboard key="player" />
      <SessionRecheck rendered="signed-in" stamp={crypto.randomUUID()} />
    </>
  );
}
