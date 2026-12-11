import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isRoomId, leaveRoom } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-06: voluntary departure ("Leave room"), the explicit user action only — never sent on unload, refresh or lost
 * connection. Closes the room; an active match ends by forfeit. Takes only the room id; the caller, their seat and the
 * result are derived inside the database, which applies the departure exactly once (repeats return the same state).
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/online/rooms/[roomId]/leave">) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const { roomId } = await ctx.params;
  if (!isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await leaveRoom(supabase, roomId);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore(result.data);
}
