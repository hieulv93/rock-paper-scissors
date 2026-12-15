import Link from "next/link";
import { LandingBackground } from "@/features/game/components/landing/landing-background";
import { createServerSupabase } from "../supabase/server";
import { getRoomMatch, getRoomState, isRoomId } from "../server-api";
import { authErrorMessages, roomErrorMessage } from "./messages";
import { NoFooterPageStyle } from "./no-footer-page-style";
import { OnlineErrorScreen } from "./online-error-screen";
import { RoomView } from "./room-view";

/** WS-02 room page body. Membership is checked by the database for this session before anything is rendered. */
export async function RoomScreen({ params }: { params: Promise<{ roomId: string }> }) {
  const { roomId } = await params;

  const supabase = await createServerSupabase();
  if (!supabase) return <p className="online-card online-note">{authErrorMessages.not_configured}</p>;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    // Return here after login. Only the room id travels in the URL (it grants nothing without membership); join codes
    // never do. The callback re-validates the path.
    const signInHref = isRoomId(roomId) ? `/online?next=${encodeURIComponent(`/online/room/${roomId}`)}` : "/online";
    return (
      <p className="online-card online-note" data-testid="room-sign-in-required">
        <NoFooterPageStyle />
        Please{" "}
        <Link href={signInHref} prefetch={false}>
          sign in
        </Link>{" "}
        to open this room. You will come back here afterwards.
      </p>
    );
  }

  const result = isRoomId(roomId) ? await getRoomState(supabase, roomId) : null;
  if (!result || !result.ok) {
    return (
      <OnlineErrorScreen message={roomErrorMessage(result ? result.code : "ROOM_NOT_FOUND")} testId="room-unavailable" />
    );
  }

  // Re-entry: recover the room's existing match (active or completed) on the server render. A failed read falls back to
  // the client, which retries before ever starting a match. WS-06: a closed room shows its last match (if any).
  const match = result.data.status !== "waiting" ? await getRoomMatch(supabase, roomId) : null;

  return (
    <>
      {/* Computer Mode's background artwork for the Private Room and Online match. */}
      <LandingBackground />
      <RoomView initialRoom={result.data} initialMatch={match?.ok ? match.data : null} />
    </>
  );
}
