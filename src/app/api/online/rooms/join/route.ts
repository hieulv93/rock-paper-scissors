import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { joinPrivateRoom, normalizeJoinCode } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-02 JoinPrivateRoom by join code (sent in the body, never in a URL). Only `code` is read from the request;
 * the joining player is derived from the validated session. Seat assignment and the two-player limit are enforced
 * atomically in the database.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_CODE");
  }
  const code = normalizeJoinCode((body as { code?: unknown } | null)?.code);
  if (!code) return jsonError("INVALID_CODE");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await joinPrivateRoom(supabase, code);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: result.data });
}
