import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, syncOnlineMatch } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Online MVP Phase 1: applies the overdue deadlines of a timed match (opening, timeout, replay, cancellation) and returns
 * the caller's state. Sent by the visible page at short intervals; repeating it is safe. POST, because it can change the
 * match; the GET route never does.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/sync">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await syncOnlineMatch(supabase, matchId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
