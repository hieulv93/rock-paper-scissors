import Link from "next/link";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { createServerSupabase } from "../supabase/server";
import { getCurrentRpsUserId } from "../server-api";
import { LEADERBOARD_PATH } from "../leaderboard-client";
import { authErrorMessages, identityUnavailableMessage } from "./messages";
import { Leaderboard } from "./leaderboard";

/**
 * WS-08 WP-05 Leaderboard page body. Signed-in Online players only (PO-WS08-01): the session is validated with the Auth
 * server (getUser) and the RPS identity resolved, exactly as for the Online Lobby and Profile Settings, before the
 * Leaderboard renders. Signed out → a sign-in link that returns here; no RPS identity → the Lobby's identity message.
 * The data itself is read by the client from `GET /api/online/leaderboard`, which checks the session again: hiding UI is
 * never the authorization. No RPS User ID, auth ID or Storage path is rendered.
 */
export async function LeaderboardScreen() {
  const supabase = await createServerSupabase();
  if (!supabase) return <p className="online-card online-note">{authErrorMessages.not_configured}</p>;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return (
      <p className="online-card online-card--light leaderboard-sign-in" data-testid="leaderboard-sign-in-required">
        Please{" "}
        <Link href={`/online?next=${encodeURIComponent(LEADERBOARD_PATH)}`} prefetch={false}>
          sign in
        </Link>{" "}
        to see RPS RANKING. You will come back here afterwards.
      </p>
    );
  }

  const rpsUser = await getCurrentRpsUserId(supabase);
  if (!rpsUser.ok || !rpsUser.data) {
    return (
      <p role="alert" className="online-error" data-testid="online-identity-problem">
        {identityUnavailableMessage}
      </p>
    );
  }

  return (
    <>
      {/* Computer Mode's background artwork, as on the Lobby and Profile Settings. */}
      <LandingBackground />
      <Leaderboard />
    </>
  );
}
