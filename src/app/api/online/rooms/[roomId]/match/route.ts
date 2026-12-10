import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getRoomMatch, isRoomId, startOnlineMatch } from "@/features/online/server-api";
import { forbiddenOrigin, jsonError, jsonNoStore, isSameOrigin } from "@/features/online/http";

/**
 * WS-03C: the room's latest match (active or completed) for a member, or `{ match: null }` when none exists yet.
 * Non-members get ROOM_NOT_FOUND, the same answer as for a missing room.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]/match">) {
  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getRoomMatch(supabase, roomId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data ?? null });
}

/** WS-03A: start or retrieve the active match for a full Private Room. */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]/match">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await startOnlineMatch(supabase, roomId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ match: result.data });
}
