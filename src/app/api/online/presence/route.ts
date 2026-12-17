import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getMyPresenceKey, getOnlinePlayers, parsePresenceKeys } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";
import { readJsonBody } from "@/features/online/request-body";

/** WS-09: the caller's own opaque presence key (`{ key }`), under which this browser joins the presence channel. */
export async function GET() {
  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getMyPresenceKey(supabase);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ key: result.data });
}

/**
 * WS-09: name, signed avatar URL and authoritative status of the connected players whose keys are sent (`{ players }`).
 * Read-only; POST only because up to 200 keys do not belong in a URL. Signed-in players only (enforced by the database).
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const body = (await readJsonBody(request)) as { keys?: unknown } | null;
  const keys = parsePresenceKeys(body?.keys);
  if (!keys) return jsonError("INVALID_PRESENCE_KEYS");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getOnlinePlayers(supabase, keys);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ players: result.data });
}
