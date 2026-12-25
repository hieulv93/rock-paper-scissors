import Link from "next/link";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { DATA_DELETION_PATH, PRIVACY_POLICY_PATH, TERMS_PATH } from "@/features/legal/legal-links";
import { createServerSupabase } from "../supabase/server";
import { isFacebookLoginEnabled } from "../facebook-login-flag";
import { getCurrentRpsUserId } from "../server-api";
import { parseAuthErrorCode, safeNextPath } from "../redirect";
import { LobbyNav } from "./lobby-nav";
import { identityUnavailableMessage } from "./messages";
import { OnlinePlayers } from "./online-players";
import { LoginScreen } from "./login-screen";
import { ProfileSummary } from "./profile-summary";
import { RoomLobby } from "./room-lobby";
import { SessionRecheck } from "./session-recheck";
import { SignOutForm } from "./sign-out-form";

type OnlineHomeProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/**
 * The way out of Online, at /online only. Login and account problems show this; the Lobby has the round button in its
 * corner instead. Not in the shared /online layout, so no other Online screen and no loading state can show it; those lead
 * back to the Lobby (BackToLobby).
 */
function BackToComputerMode() {
  return (
    <footer className="online-footer">
      <Link href="/" prefetch={false} className="online-action online-action--nav">
        Back to Computer Mode
      </Link>
      {/* Public legal pages, reachable from the sign-in screen (Meta / Google sign-in review). */}
      <nav aria-label="Legal" className="online-footer__legal">
        <Link href={PRIVACY_POLICY_PATH} prefetch={false}>
          Privacy Policy
        </Link>
        <Link href={TERMS_PATH} prefetch={false}>
          Terms of Service
        </Link>
        <Link href={DATA_DELETION_PATH} prefetch={false}>
          Data Deletion
        </Link>
      </nav>
    </footer>
  );
}

/**
 * Online entry (approved Multiplayer Entry UX): signed out → Login Screen; signed in → the Online Lobby directly
 * (no dashboard or profile step). The Lobby shows the player's avatar, Display Name and online status with the links to
 * RPS RANKING and Profile Settings. The session is validated with the Auth server (getUser), never trusted from client
 * storage alone. No email address, provider profile data or RPS User ID is displayed: the RPS User ID is internal
 * application data. It is still resolved here so a session without a valid RPS identity never reaches the Lobby.
 */
export async function OnlineHome({ searchParams }: OnlineHomeProps) {
  const params = await searchParams;
  const authError = parseAuthErrorCode(typeof params.auth_error === "string" ? params.auth_error : null);
  const next = safeNextPath(typeof params.next === "string" ? params.next : null);
  // Read at request time (searchParams above makes this render dynamic); OFF unless the server switch is set.
  const facebookEnabled = isFacebookLoginEnabled();

  const supabase = await createServerSupabase();
  if (!supabase)
    return (
      <>
        <LoginScreen configured={false} authError={authError} next={next} facebookEnabled={facebookEnabled} />
        <BackToComputerMode />
      </>
    );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <>
        <LoginScreen configured authError={authError} next={next} facebookEnabled={facebookEnabled} />
        <SessionRecheck rendered="signed-out" stamp={crypto.randomUUID()} />
        <BackToComputerMode />
      </>
    );
  }

  const rpsUser = await getCurrentRpsUserId(supabase);
  if (!rpsUser.ok || !rpsUser.data) {
    return (
      <>
        <section aria-label="Account problem" className="online-card" data-testid="online-identity-problem">
          <p role="alert" className="online-error">
            {identityUnavailableMessage}
          </p>
          <SignOutForm />
          <SessionRecheck rendered="unknown" stamp={crypto.randomUUID()} />
        </section>
        <BackToComputerMode />
      </>
    );
  }

  return (
    <div className="online-lobby-layout" data-testid="online-signed-in">
      {/* Computer Mode's background artwork for the Lobby / Join screens only; the Login screen keeps its gradient. */}
      <LandingBackground />
      <RoomLobby header={<ProfileSummary />} nav={<LobbyNav />} />
      <OnlinePlayers />
      <SessionRecheck rendered="signed-in" stamp={crypto.randomUUID()} />
    </div>
  );
}
