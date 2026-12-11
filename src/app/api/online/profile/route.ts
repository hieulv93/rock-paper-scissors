import { connection, type NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { getMyProfile, updateMyProfile } from "@/features/online/server-api";
import { validateDisplayName } from "@/features/online/display-name";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * WS-07A.1 GetMyProfile: the signed-in player's own Display Name, avatar path and last update. The player is derived
 * from the validated session; no RPS User ID is accepted or returned.
 */
export async function GET() {
  // Request-time only. With Cache Components a GET handler that reads no runtime data is prerendered at build, which
  // would happen here whenever Online is not configured at build time (createServerSupabase returns before it reads
  // the request).
  await connection();

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getMyProfile(supabase);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ profile: result.data });
}

/**
 * WS-07A.1 UpdateMyProfile: `{ "displayName": string }`; no other body field is read. The name is validated here
 * (including R1 malformed UTF-16) before any database call, and again by the database, which only ever updates the
 * caller's own row.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_DISPLAY_NAME");
  }
  const name = validateDisplayName((body as { displayName?: unknown } | null)?.displayName);
  if (!name.ok) return jsonError("INVALID_DISPLAY_NAME");

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await updateMyProfile(supabase, name.value);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ profile: result.data });
}
