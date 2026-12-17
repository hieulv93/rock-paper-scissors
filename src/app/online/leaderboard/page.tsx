import type { Metadata } from "next";
import { Suspense } from "react";
import { LeaderboardScreen } from "@/features/online/components/leaderboard-screen";

export const metadata: Metadata = {
  title: "RPS RANKING – RPS ARENA Online",
  robots: { index: false, follow: false },
};

/** WS-08 WP-05 Online Leaderboard, reached from the Landing, the Online Lobby or its URL. Guests and signed-in players. */
/**
 * Returning within this time (seconds) shows the screen at once, without waiting for the server; SessionRecheck then
 * checks the session and the components read their data again. Rooms and matches never set this.
 */
export const unstable_dynamicStaleTime = 900;

export default function OnlineLeaderboardPage() {
  return (
    <Suspense fallback={<p className="online-note">Loading RPS RANKING…</p>}>
      <LeaderboardScreen />
    </Suspense>
  );
}
