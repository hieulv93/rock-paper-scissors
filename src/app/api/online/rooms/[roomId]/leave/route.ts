import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isMatchId, isRoomId, leaveRoom } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/**
 * WS-06: voluntary departure ("Leave room"), the explicit user action only — never sent on unload, refresh or lost
 * connection. Closes the room; an active match ends by forfeit. Takes only the room id; the caller, their seat and the
 * result are derived inside the database, which applies the departure exactly once (repeats return the same state).
 *
 * Phase 1: `expectedMatchId` in the body is the match the page shows, or null for a room without one; the room is left
 * only if that is still true (`accepted: false` otherwise). A page loaded before the release does not send it.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]/leave">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const body = (await readJsonBody(request)) as { expectedMatchId?: unknown } | null;
  const expected = body?.expectedMatchId;
  if (expected !== undefined && expected !== null && !isMatchId(expected)) return jsonError("INVALID_MATCH_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await leaveRoom(supabase, roomId, expected);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore(result.data);
}
