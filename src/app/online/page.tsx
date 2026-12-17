import { Suspense } from "react";
import { OnlineHome } from "@/features/online/components/online-home";

/**
 * Returning within this time (seconds) shows the screen at once, without waiting for the server; SessionRecheck then
 * checks the session and the components read their data again. Rooms and matches never set this.
 */
export const unstable_dynamicStaleTime = 900;

export default function OnlinePage({ searchParams }: PageProps<"/online">) {
  return (
    <Suspense fallback={<p className="online-note">Loading…</p>}>
      <OnlineHome searchParams={searchParams} />
    </Suspense>
  );
}
