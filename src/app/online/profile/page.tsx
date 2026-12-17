import type { Metadata } from "next";
import { Suspense } from "react";
import { ProfileScreen } from "@/features/online/components/profile-screen";

export const metadata: Metadata = {
  title: "Profile settings – RPS ARENA Online (POC)",
  robots: { index: false, follow: false },
};

/** WS-07A.3 Profile Settings, reached from the Online Lobby (EDIT PROFILE). Signed-in Online players only. */
/**
 * Returning within this time (seconds) shows the screen at once, without waiting for the server; SessionRecheck then
 * checks the session and the components read their data again. Rooms and matches never set this.
 */
export const unstable_dynamicStaleTime = 900;

export default function OnlineProfilePage() {
  return (
    <Suspense fallback={<p className="online-note">Loading profile…</p>}>
      <ProfileScreen />
    </Suspense>
  );
}
