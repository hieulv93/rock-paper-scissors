import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isRoomId, syncRoom } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Online MVP Phase 2: applies the overdue deadlines of a Private Room (expiry, reconnect time), records that the caller
 * is connected, starts the match when both players are, and returns `{ room, match, removed }`. Sent by the open room
 * page at short intervals; repeating it is safe. POST, because it changes the room; the GET routes never do.
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]/sync">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await syncRoom(supabase, roomId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore(result.data);
}
