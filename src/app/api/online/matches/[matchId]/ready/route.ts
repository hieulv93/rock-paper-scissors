import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, isRoundAttempt, isRoundNumber, readyNextRound } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/**
 * Online MVP Phase 1 Next Round: `{ round, attempt }` name the round that waits to open, as shown when the player pressed
 * the button. The database ignores them once that round has opened, so a late request can never mark a later round.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/ready">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const body = (await readJsonBody(request)) as { round?: unknown; attempt?: unknown } | null;
  const round = body?.round;
  const attempt = body?.attempt;
  if (!isRoundNumber(round) || !isRoundAttempt(attempt)) return jsonError("ROUND_NOT_ACTIVE");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await readyNextRound(supabase, matchId, round, attempt);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
