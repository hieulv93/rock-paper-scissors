import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isSearchId, syncQuickMatchSearch } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Quick Match: what the open search page sends at short intervals. It shows that the player is connected, applies what is
 * overdue (the end of the search, a pair that was not started) and pairs waiting players; safe to repeat.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matchmaking/[requestId]/sync">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { requestId } = await ctx.params;
  if (!isSearchId(requestId)) return jsonError("INVALID_SEARCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await syncQuickMatchSearch(supabase, requestId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ search: result.data });
}
