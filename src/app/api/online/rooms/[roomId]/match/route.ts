import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isRoomId, startOnlineMatch } from "@/features/online/server-api";
import { forbiddenOrigin, jsonError, jsonNoStore, isSameOrigin } from "@/features/online/http";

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
