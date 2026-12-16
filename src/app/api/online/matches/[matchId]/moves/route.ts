import type { NextRequest } from "next/server";
import { isMove } from "@/features/game/engine/rules";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, isRoundAttempt, isRoundNumber, submitOnlineMove } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-03B SubmitMove, extended by WS-04. Only `move` and the optional `round` are read from the body; any user, seat,
 * opponent or result field is ignored. The submitting participant and seat are derived from the validated session
 * inside the database, which also enforces one immutable move per participant per round and keeps the opponent's move
 * hidden until the round is resolved.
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
  // WS-04: optional round the move is for (Main Round or Tie-break). Omitted = the current round. The database rejects
  // any round that is not current.
  const round = (body as { round?: unknown } | null)?.round;
  if (round !== undefined && !isRoundNumber(round)) return jsonError("ROUND_NOT_ACTIVE");
  // Phase 1: the attempt of a timed round, so a late move of the first attempt never counts in the replay.
  const attempt = (body as { attempt?: unknown } | null)?.attempt;
  if (attempt !== undefined && !isRoundAttempt(attempt)) return jsonError("ROUND_NOT_ACTIVE");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await submitOnlineMove(supabase, matchId, move, round, attempt);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
