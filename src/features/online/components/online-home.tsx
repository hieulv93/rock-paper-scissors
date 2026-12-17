import Link from "next/link";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { TrophyIcon } from "@/features/game/components/landing/leaderboard-link";
import { createServerSupabase } from "../supabase/server";
import { getCurrentRpsUserId } from "../server-api";
import { LEADERBOARD_PATH } from "../leaderboard-client";
import { parseAuthErrorCode, safeNextPath } from "../redirect";
import { identityUnavailableMessage } from "./messages";
import { OnlinePlayers } from "./online-players";
import { LoginScreen } from "./login-screen";
import { ProfileSummary } from "./profile-summary";
import { RoomLobby } from "./room-lobby";
import { SessionRecheck } from "./session-recheck";
import { SignOutForm } from "./sign-out-form";

type OnlineHomeProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * The way out of Online, at /online only (Lobby, or Login when signed out). Rendered here and not in the shared /online
 * layout, so no other Online screen and no loading state can show it; those lead back to the Lobby (BackToLobby).
 */
function BackToComputerMode() {
  return (
    <footer className="online-footer">
      <Link href="/" prefetch={false} className="online-action online-action--nav">
        Back to Computer Mode
      </Link>
    </footer>
  );
}

/**
 * Online entry (approved Multiplayer Entry UX): signed out → Login Screen; signed in → the Online Lobby directly
 * (no dashboard or profile step). WS-07A.3: the Lobby shows the player's avatar and Display Name with EDIT PROFILE,
 * which opens Profile Settings. The session is validated with the Auth server (getUser), never trusted from client
 * storage alone. No email address, provider profile data or RPS User ID is displayed: the RPS User ID is internal
 * application data. It is still resolved here so a session without a valid RPS identity never reaches the Lobby.
 */
export async function OnlineHome(props: OnlineHomeProps) {
  // Both appear together, once the session is known.
  const screen = await onlineHomeScreen(props);
  return (
    <>
      {screen}
      <BackToComputerMode />
    </>
  );
}

async function onlineHomeScreen({ searchParams }: OnlineHomeProps) {
  const params = await searchParams;
  const authError = parseAuthErrorCode(typeof params.auth_error === "string" ? params.auth_error : null);
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);

  const supabase = await createServerSupabase();
  if (!supabase) return <LoginScreen configured={false} authError={authError} next={next} />;

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <>
        <LoginScreen configured authError={authError} next={next} />
        <SessionRecheck rendered="signed-out" stamp={crypto.randomUUID()} />
      </>
    );
  }

  const rpsUser = await getCurrentRpsUserId(supabase);
  if (!rpsUser.ok || !rpsUser.data) {
    return (
      <section aria-label="Account problem" className="online-card" data-testid="online-identity-problem">
        <p role="alert" className="online-error">
          {identityUnavailableMessage}
        </p>
        <SignOutForm />
        <SessionRecheck rendered="unknown" stamp={crypto.randomUUID()} />
      </section>
    );
  }

  return (
    <div className="online-lobby-layout" data-testid="online-signed-in">
      {/* Computer Mode's background artwork for the Lobby / Join screens only; the Login screen keeps its gradient. */}
      <LandingBackground />
      <RoomLobby
        header={<ProfileSummary />}
        footer={
          <>
            {/* WS-08 WP-05: entry point to the Online Leaderboard, below the two room actions. */}
            <Link
              href={LEADERBOARD_PATH}
              className="leaderboard-entry"
              aria-label="RPS RANKING"
              aria-describedby="open-leaderboard-description"
              data-testid="open-leaderboard"
            >
              <TrophyIcon className="leaderboard-entry__icon" />
              <span className="leaderboard-entry__text">
                RPS RANKING
                <span id="open-leaderboard-description" className="leaderboard-entry__description">
                  View top players and rankings
                </span>
              </span>
              <svg className="leaderboard-entry__chevron" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <SignOutForm className="online-lobby__account" />
          </>
        }
      />
      {/* Beside the Lobby on desktop, below it on tablet and mobile (online.css). */}
      <OnlinePlayers />
      <SessionRecheck rendered="signed-in" stamp={crypto.randomUUID()} />
    </div>
  );
}
