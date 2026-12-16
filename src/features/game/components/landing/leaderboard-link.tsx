import Link from "next/link";

/**
 * WS-08 WP-05 Landing entry to the Online Leaderboard: a secondary action next to PLAY ONLINE, in the same treatment
 * (never competing with PLAY NOW). A navigation link only: Computer Mode state is untouched, and prefetch is off so the
 * Landing never requests Online routes (or reaches Supabase) unless the player chooses it. Guests see the same
 * ranking without personal statistics; the server and API decide what each visitor may read.
 */
export function LeaderboardLink() {
  return (
    <Link href="/online/leaderboard" prefetch={false} className="landing-control landing-leaderboard">
      <TrophyIcon />
      <span>RPS RANKING</span>
    </Link>
  );
}

/** The trophy of the top navigation: the same page. In portrait it is the only Ranking entry (globals.css). */
export function RankingNavLink() {
  return (
    <Link href="/online/leaderboard" prefetch={false} className="landing-control landing-nav__button" aria-label="Ranking">
      <TrophyIcon className="landing-nav__icon" />
    </Link>
  );
}

/** Decorative trophy in the Landing's comic style (gold cup, navy outline). Also used by the Online Lobby's RPS RANKING. */
export function TrophyIcon({ className = "landing-leaderboard__icon" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path
        d="M14 6h20v6h7v4c0 6-4.5 10.5-10.3 11.4A10 10 0 0 1 27 31.6V36h5a3 3 0 0 1 3 3v3H13v-3a3 3 0 0 1 3-3h5v-4.4a10 10 0 0 1-3.7-4.2C11.5 26.5 7 22 7 16v-4h7V6Z"
        fill="#ffc400"
        stroke="#0b1f4d"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M14 16H11c0 3.6 2 6.3 4.6 7.6M34 16h3c0 3.6-2 6.3-4.6 7.6" fill="none" stroke="#0b1f4d" strokeWidth="3" />
      <path d="M19 11v9" stroke="#fff75a" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
