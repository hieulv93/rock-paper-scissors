import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getOnlineMatchState, isMatchId } from "@/features/online/server-api";
import { CLIENT_VERSION_HEADER } from "@/features/online/room-code";
import { jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-03A: retrieve the authenticated participant's viewer-specific match state. Read-only: an overdue deadline is applied
 * by the sync route, never here. Phase 1: a timed match is refused to a page loaded before the match clock existed.
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]">) {
  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getOnlineMatchState(supabase, matchId);
  if (!result.ok) return jsonError(result.code);
  if (result.data.roundAttempt !== undefined && !request.headers.get(CLIENT_VERSION_HEADER)) {
    return jsonError("CLIENT_OUTDATED");
  }
  return jsonNoStore({ match: result.data });
}
