import Link from "next/link";

/**
 * Landing entry to the Online area (approved Multiplayer Entry UX). A navigation link, not a game control: Computer
 * Mode state is untouched. Prefetch is off so Landing never requests Online routes (and never reaches Supabase) unless
 * the player chooses PLAY ONLINE.
 */
export function PlayOnlineLink() {
  return (
    <Link href="/online" prefetch={false} className="landing-control landing-online">
      <span>Play Online</span>
    </Link>
  );
}
