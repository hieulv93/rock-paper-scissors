import type { LeaderboardEntryView, LeaderboardPlayerRecord, PublicLeaderboardView } from "./server-api";

/**
 * WS-08 WP-05 browser helpers for `GET /api/online/leaderboard` (Technical Design V1.1 §8.5, §11). The client only reads
 * the server's response: ranking, qualification and Win Rate are computed in the database and never recomputed here.
 * Signed avatar URLs live in component state only; nothing is written to browser storage.
 */

export const LEADERBOARD_PATH = "/online/leaderboard";
export const LEADERBOARD_PAGE_SIZES = [25, 50] as const;
export type LeaderboardPageSize = (typeof LEADERBOARD_PAGE_SIZES)[number];
export const LEADERBOARD_DEFAULT_PAGE_SIZE: LeaderboardPageSize = 25;
/** Approved qualification threshold (PO-WS08-03): eligible completed Online matches for an official rank. */
export const LEADERBOARD_QUALIFYING_MATCHES = 10;
/** Scheduled refresh margin before the earliest avatar URL expiry (PO-WS08-15). */
export const LEADERBOARD_REFRESH_MARGIN_MS = 60_000;

/** One page as the API returns it: `currentPlayer` only for a signed-in player, never for a guest. */
export type LeaderboardPage = PublicLeaderboardView & { currentPlayer?: LeaderboardPlayerRecord };

export type LeaderboardResponse =
  | { ok: true; leaderboard: LeaderboardPage }
  | { ok: false; code: string };

/** One leaderboard page. A network failure or an unreadable body is reported as a code, never as data. */
export async function fetchLeaderboard(
  page: number,
  pageSize: number,
  fetchImpl: typeof fetch = fetch,
): Promise<LeaderboardResponse> {
  try {
    const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    const response = await fetchImpl(`/api/online/leaderboard?${query}`, { cache: "no-store" });
    const body = (await response.json().catch(() => null)) as
      | { leaderboard?: LeaderboardPage; error?: { code?: unknown } }
      | null;
    if (response.ok && body?.leaderboard && Array.isArray(body.leaderboard.entries)) {
      return { ok: true, leaderboard: body.leaderboard };
    }
    const code = body?.error?.code;
    return { ok: false, code: typeof code === "string" ? code : "SERVER_ERROR" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** Display-only Win Rate: the server's value with one decimal place, or `—` when undefined (never `0.0%`). */
export function formatWinRate(winRate: number | null): string {
  return typeof winRate === "number" && Number.isFinite(winRate) ? `${winRate.toFixed(1)}%` : "—";
}

/**
 * Milliseconds until the scheduled refresh (Design V1.1 §11.4 #2/#3): one minute before the earliest non-null
 * `avatarUrlExpiresAt` of the latest response; null when the page has no signed avatar.
 */
export function leaderboardRefreshDelay(
  entries: readonly Pick<LeaderboardEntryView, "avatarUrl" | "avatarUrlExpiresAt">[],
  now: number = Date.now(),
  marginMs: number = LEADERBOARD_REFRESH_MARGIN_MS,
): number | null {
  let earliest: number | null = null;
  for (const entry of entries) {
    if (!entry.avatarUrl || !entry.avatarUrlExpiresAt) continue;
    const at = Date.parse(entry.avatarUrlExpiresAt);
    const value = Number.isNaN(at) ? now : at;
    if (earliest === null || value < earliest) earliest = value;
  }
  return earliest === null ? null : Math.max(0, earliest - marginMs - now);
}

/** True while a signed URL may still be used: the server's expiry is authoritative (§11.4 #10). */
export function isAvatarUrlUsable(entry: Pick<LeaderboardEntryView, "avatarUrl" | "avatarUrlExpiresAt">, now = Date.now()) {
  if (!entry.avatarUrl || !entry.avatarUrlExpiresAt) return false;
  const at = Date.parse(entry.avatarUrlExpiresAt);
  return !Number.isNaN(at) && at > now;
}

/**
 * Where the caller's rank lies relative to the page shown, without identifying any row (PO-WS08-18: no
 * current-player marker; Display Names are not unique). "outside" only when the rank is certainly not on this page.
 */
export function personalRankPlacement(
  rank: number | null,
  entries: readonly Pick<LeaderboardEntryView, "rank">[],
): "unranked" | "outside" | "within" {
  if (rank === null) return "unranked";
  if (entries.length === 0) return "outside";
  const first = entries[0].rank;
  const last = entries[entries.length - 1].rank;
  return rank < first || rank > last ? "outside" : "within";
}
