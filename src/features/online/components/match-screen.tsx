import Link from "next/link";
import { redirect } from "next/navigation";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { createServerSupabase } from "../supabase/server";
import { getOnlineMatchState, isMatchId } from "../server-api";
import { authErrorMessages, matchErrorMessage } from "./messages";
import { OnlineErrorScreen } from "./online-error-screen";
import { OnlineMatch } from "./online-match";

/**
 * Quick Match page body: a match without a room, in the same match screen as a Private Room match. The database checks for
 * this session that the caller is one of the two players. A Private Room match belongs to its room page.
 */
export async function MatchScreen({ params }: { params: Promise<{ matchId: string }> }) {
  const { matchId } = await params;

  const supabase = await createServerSupabase();
  if (!supabase) return <OnlineErrorScreen message={authErrorMessages.not_configured} />;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const signInHref = isMatchId(matchId) ? `/online?next=${encodeURIComponent(`/online/match/${matchId}`)}` : "/online";
    return (
      <p className="online-card online-note" data-testid="match-sign-in-required">
        Please{" "}
        <Link href={signInHref} prefetch={false}>
          sign in
        </Link>{" "}
        to open this match. You will come back here afterwards.
      </p>
    );
  }

  const result = isMatchId(matchId) ? await getOnlineMatchState(supabase, matchId) : null;
  if (!result || !result.ok) {
    return (
      <OnlineErrorScreen message={matchErrorMessage(result ? result.code : "MATCH_NOT_FOUND")} testId="match-unavailable" />
    );
  }
  if (result.data.roomId) redirect(`/online/room/${result.data.roomId}`);

  return (
    <>
      <LandingBackground />
      <OnlineMatch initialMatch={result.data} />
    </>
  );
}
