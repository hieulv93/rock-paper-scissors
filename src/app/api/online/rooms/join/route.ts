import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { isRoomId, joinPrivateRoom, normalizeJoinCode, rejoinPrivateRoom } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/**
 * WS-02 JoinPrivateRoom by join code (sent in the body, never in a URL). Only `code` and `roomId` are read from the
 * request; the joining player is derived from the validated session. Seat assignment and the two-player limit are
 * enforced atomically in the database.
 *
 * PR-07: with a `roomId` the request is a Rejoin, only into that room. An invalid one is refused, never ignored: without it
 * the code could lead into another room.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const body = await readJsonBody(request);
  const { code: rawCode, roomId } = (body ?? {}) as { code?: unknown; roomId?: unknown };
  const code = normalizeJoinCode(rawCode);
  if (!code) return jsonError("INVALID_CODE");
  if (roomId !== undefined && !isRoomId(roomId)) return jsonError("INVALID_ROOM_ID");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await (roomId === undefined ? joinPrivateRoom(supabase, code) : rejoinPrivateRoom(supabase, roomId, code));
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: result.data });
}
