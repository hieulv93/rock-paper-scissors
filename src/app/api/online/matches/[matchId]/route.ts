import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getOnlineMatchState, isMatchId } from "@/features/online/server-api";
import { jsonError, jsonNoStore } from "@/features/online/http";

/** WS-03A: retrieve the authenticated participant's viewer-specific match state. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]">) {
  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getOnlineMatchState(supabase, matchId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
