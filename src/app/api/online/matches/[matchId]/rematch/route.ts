import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { changeRematch, getRematchState, isMatchId, isRematchAction, isRematchId } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/** WS-05: the rematch state of a completed match, for either participant. Read-only (never creates anything). */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/rematch">) {
  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getRematchState(supabase, matchId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ rematch: result.data });
}

/**
 * WS-05: `{ action: "request" }` or `{ action: "accept" | "decline" | "cancel", requestId }`. Only these fields are read;
 * the caller, their seat and role are derived from the session inside the database, which enforces every rule.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/matches/[matchId]/rematch">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { matchId } = await ctx.params;
  if (!isMatchId(matchId)) return jsonError("INVALID_MATCH_ID");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_REMATCH_ACTION");
  }
  const action = (body as { action?: unknown } | null)?.action;
  if (!isRematchAction(action)) return jsonError("INVALID_REMATCH_ACTION");
  const requestId = (body as { requestId?: unknown } | null)?.requestId;
  if (action !== "request" && !isRematchId(requestId)) return jsonError("INVALID_REMATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await changeRematch(supabase, matchId, action, action === "request" ? undefined : (requestId as string));
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ rematch: result.data });
}
