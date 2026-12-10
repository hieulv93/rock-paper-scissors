import type { NextRequest } from "next/server";
import { isMove } from "@/features/game/engine/rules";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, submitOnlineMove } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-03B SubmitMove. Only `move` is read from the body; any user, seat, opponent or result field is ignored. The
 * submitting participant and seat are derived from the validated session inside the database, which also enforces
 * one immutable move per participant and keeps both moves hidden until the match is completed.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/moves">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_MOVE");
  }
  const move = (body as { move?: unknown } | null)?.move;
  if (!isMove(move)) return jsonError("INVALID_MOVE");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await submitOnlineMove(supabase, matchId, move);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
