import type { Metadata } from "next";
import { Suspense } from "react";
import { NoFooterPageStyle } from "@/features/online/components/no-footer-page-style";
import { ProfileScreen } from "@/features/online/components/profile-screen";

export const metadata: Metadata = {
  title: "Profile settings – RPS ARENA Online (POC)",
  robots: { index: false, follow: false },
};

/** WS-07A.3 Profile Settings, reached from the Online Lobby (EDIT PROFILE). Signed-in Online players only. */
export default function OnlineProfilePage() {
  return (
    <Suspense fallback={<p className="online-note"><NoFooterPageStyle />Loading profile…</p>}>
      <ProfileScreen />
    </Suspense>
  );
}
