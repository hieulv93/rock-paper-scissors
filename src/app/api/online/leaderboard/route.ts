import { connection, type NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getOnlineLeaderboard, getPublicLeaderboard, parseLeaderboardQuery } from "@/features/online/server-api";
import { jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-08 WP-04 GetOnlineLeaderboard: `GET /api/online/leaderboard?page=&pageSize=` (Technical Design V1.1 §8.5).
 * Responds `{ leaderboard: { page, pageSize, totalRankedPlayers, totalPages, entries, currentPlayer } }` with signed
 * avatar URLs and never an internal identifier or Storage object name; errors are `{ error: { code } }`. Every response
 * is `Cache-Control: private, no-store`. Guests (PO decision 2026-12-15) get the same ranking without `currentPlayer`.
 */
export async function GET(request: NextRequest) {
  // Request-time only: the response is per player and carries short-lived signed URLs.
  await connection();

  const query = parseLeaderboardQuery(request.nextUrl.searchParams);
  if (!query.ok) return jsonError(query.code);

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  // Chooses the read only, never grants access: the unverified cookie session is not trusted for anything else. The
  // database derives a signed-in caller itself, and a guest can execute only the public function.
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const result = session
    ? await getOnlineLeaderboard(supabase, query.page, query.pageSize)
    : await getPublicLeaderboard(supabase, query.page, query.pageSize);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ leaderboard: result.data });
}
