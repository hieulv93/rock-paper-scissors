import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getRoomState, isRoomId } from "@/features/online/server-api";
import { jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-02 GetRoomState. Members only: a non-member, guest or unknown room all receive the same ROOM_NOT_FOUND / 401
 * answer, so room identifiers cannot be probed for existence.
 */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]">) {
  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getRoomState(supabase, roomId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: result.data });
}
