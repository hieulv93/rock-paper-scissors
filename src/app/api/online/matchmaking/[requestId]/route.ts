import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { cancelQuickMatchSearch, isSearchId } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Quick Match CANCEL, safe to repeat. Either this or the start of the match comes first: if the match already exists, the
 * answer is "matched" with its ID and nothing was cancelled.
 */
export async function DELETE(request: NextRequest, ctx: RouteContext<"/api/online/matchmaking/[requestId]">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { requestId } = await ctx.params;
  if (!isSearchId(requestId)) return jsonError("INVALID_SEARCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await cancelQuickMatchSearch(supabase, requestId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ search: result.data });
}
