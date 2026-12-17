import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { confirmQuickMatch, isSearchId } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/**
 * Quick Match START MATCH. `{ pairId }` is the found pair on the player's screen, so a late press never starts a match
 * with another opponent. The match is created once, when both players have pressed and are connected.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matchmaking/[requestId]/start">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { requestId } = await ctx.params;
  const body = (await readJsonBody(request)) as { pairId?: unknown } | null;
  const pairId = body?.pairId;
  if (!isSearchId(requestId) || !isSearchId(pairId)) return jsonError("INVALID_SEARCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await confirmQuickMatch(supabase, requestId, pairId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ search: result.data });
}
