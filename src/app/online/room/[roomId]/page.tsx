import { Suspense } from "react";
import { NoFooterPageStyle } from "@/features/online/components/no-footer-page-style";
import { RoomScreen } from "@/features/online/components/room-screen";

export default function OnlineRoomPage({ params }: PageProps<"/online/room/[roomId]">) {
  return (
    <Suspense fallback={<p className="online-note"><NoFooterPageStyle />Loading room…</p>}>
      <RoomScreen params={params} />
    </Suspense>
  );
}
