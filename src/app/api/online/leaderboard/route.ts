import { connection, type NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getOnlineLeaderboard, parseLeaderboardQuery } from "@/features/online/server-api";
import { jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-08 WP-04 GetOnlineLeaderboard: `GET /api/online/leaderboard?page=&pageSize=` (Technical Design V1.1 §8.5).
 * Signed-in Online players only; the caller is derived from the validated session inside the database. Responds
 * `{ leaderboard: { page, pageSize, totalRankedPlayers, totalPages, entries, currentPlayer } }` with signed avatar URLs
 * and never an internal identifier or Storage object name; errors are `{ error: { code } }`. Every response is
 * `Cache-Control: private, no-store`.
 */
export async function GET(request: NextRequest) {
  // Request-time only: the response is per player and carries short-lived signed URLs.
  await connection();

  const query = parseLeaderboardQuery(request.nextUrl.searchParams);
  if (!query.ok) return jsonError(query.code);

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getOnlineLeaderboard(supabase, query.page, query.pageSize);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ leaderboard: result.data });
}
