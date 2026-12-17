import { Suspense } from "react";
import { MatchScreen } from "@/features/online/components/match-screen";

export default function OnlineMatchPage({ params }: PageProps<"/online/match/[matchId]">) {
  return (
    <Suspense fallback={<p className="online-note">Loading match…</p>}>
      <MatchScreen params={params} />
    </Suspense>
  );
}
