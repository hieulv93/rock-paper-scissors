import type { RoundResult } from "@/features/game/types/domain";

/**
 * Quick Play session statistics (presentation only). A session lives as long as the Quick Play view is mounted:
 * it starts at zero, survives PLAY AGAIN, and ends with Back to Home or a page reload. Nothing is stored.
 *
 * One list is the single source of truth: one entry per completed round, newest first, keyed by the existing
 * `Round.id` and holding the Engine's `round.result`. The totals, the win rate and the recent-results row are all
 * derived from it, so they can never disagree.
 */
export interface SessionEntry {
  roundId: string;
  result: RoundResult;
}

export const RECENT_RESULTS_LIMIT = 10;

export interface SessionSummary {
  played: number;
  wins: number;
  losses: number;
  draws: number;
  /** Wins / Played × 100, rounded to one decimal; 0 when nothing has been played. */
  winRate: number;
  /** Up to RECENT_RESULTS_LIMIT entries, newest first. */
  recent: SessionEntry[];
}

/** Adds a completed round once: an entry whose round id is already recorded is ignored. */
export function recordRound(entries: SessionEntry[], roundId: string, result: RoundResult): SessionEntry[] {
  if (entries.some((entry) => entry.roundId === roundId)) return entries;
  return [{ roundId, result }, ...entries];
}

export function summarizeSession(entries: SessionEntry[]): SessionSummary {
  let wins = 0;
  let losses = 0;
  let draws = 0;
  for (const { result } of entries) {
    if (result === "win") wins += 1;
    else if (result === "lose") losses += 1;
    else draws += 1;
  }
  const played = wins + losses + draws;
  const winRate = played === 0 ? 0 : Math.round((wins / played) * 1000) / 10;
  return { played, wins, losses, draws, winRate, recent: entries.slice(0, RECENT_RESULTS_LIMIT) };
}

/** "58.3%", "50%", "0%": one decimal at most. */
export function formatWinRate(winRate: number) {
  return `${Number(winRate.toFixed(1))}%`;
}
