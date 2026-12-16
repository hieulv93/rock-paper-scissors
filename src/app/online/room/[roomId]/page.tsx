import { Suspense } from "react";
import { RoomScreen } from "@/features/online/components/room-screen";

export default function OnlineRoomPage({ params }: PageProps<"/online/room/[roomId]">) {
  return (
    <Suspense fallback={<p className="online-note">Loading room…</p>}>
      <RoomScreen params={params} />
    </Suspense>
  );
}
