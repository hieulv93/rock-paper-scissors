import { Suspense } from "react";
import { OnlineHome } from "@/features/online/components/online-home";

export default function OnlinePage({ searchParams }: PageProps<"/online">) {
  return (
    <Suspense fallback={<p className="online-note">Loading…</p>}>
      <OnlineHome searchParams={searchParams} />
    </Suspense>
  );
}
