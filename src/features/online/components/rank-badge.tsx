import Image from "next/image";

const base = "/images/achievements";

/** Achievement emblem of each top rank: Champion (crown), Elite (star energy), Rising Legend (flame wings). */
const RANK_BADGES: Readonly<Record<number, string>> = {
  1: `${base}/rank-1-champion.svg`,
  2: `${base}/rank-2-elite.svg`,
  3: `${base}/rank-3-rising-legend.svg`,
};

/**
 * Top 3 achievement icon over the upper-right corner of a RPS RANKING avatar. `rank` is the server's rank, never a list
 * position, so tied players share the same icon; any other rank renders nothing. Decorative: the row already states the
 * rank. Positioned absolutely by `.leaderboard__rank-badge` (online.css), so it never changes the row's layout.
 */
export function RankBadge({ rank }: { rank: number }) {
  const src = RANK_BADGES[rank];
  if (!src) return null;
  return (
    <Image
      src={src}
      alt=""
      width={48}
      height={48}
      loading="eager"
      className="leaderboard__rank-badge"
      data-testid="rank-badge"
      data-rank={rank}
    />
  );
}
