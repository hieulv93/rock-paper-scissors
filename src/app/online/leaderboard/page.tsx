import type { Metadata } from "next";
import { Suspense } from "react";
import { LeaderboardScreen } from "@/features/online/components/leaderboard-screen";

export const metadata: Metadata = {
  title: "RPS RANKING – RPS ARENA Online",
  robots: { index: false, follow: false },
};

/** WS-08 WP-05 Online Leaderboard, reached from the Landing, the Online Lobby or its URL. Guests and signed-in players. */
export default function OnlineLeaderboardPage() {
  return (
    <Suspense fallback={<p className="online-note">Loading RPS RANKING…</p>}>
      <LeaderboardScreen />
    </Suspense>
  );
}
