import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, leaveQuickMatch } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Leave a running Quick Match: the opponent wins by forfeit. Only the explicit user action, as for a room (rooms use
 * `/api/online/rooms/[roomId]/leave`, whose answer this one resembles, without a room). A finished match keeps its result.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/leave">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await leaveQuickMatch(supabase, matchId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: null, match: result.data, accepted: true });
}
