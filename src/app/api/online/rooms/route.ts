import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { createPrivateRoom, isMatchFormat } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/**
 * WS-02 CreatePrivateRoom, extended by WS-04: the creator chooses the match format (`{ "matchFormat": "single" |
 * "best_of_3" | "best_of_5" }`, default Single Round). The creator is derived from the validated session; no other body
 * field is read. The database re-validates the format.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  // An empty or non-JSON body keeps the previous behaviour: a Single Round room.
  const body = await readJsonBody(request);
  const requested = (body as { matchFormat?: unknown } | null)?.matchFormat;
  if (requested !== undefined && !isMatchFormat(requested)) return jsonError("INVALID_MATCH_FORMAT");
  const matchFormat = requested ?? "single";

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await createPrivateRoom(supabase, matchFormat);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: result.data }, 201);
}
