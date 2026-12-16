import { createServerSupabase } from "@/features/online/supabase/server";
import { getMyActivity } from "@/features/online/server-api";
import { jsonError, jsonNoStore } from "@/features/online/http";

/**
 * Online MVP Phase 2: the room or match the caller is in now, for "Return" and "Leave" in the Lobby; null without one,
 * while the room lifecycle is off, and before its migration. Read-only.
 */
export async function GET() {
  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await getMyActivity(supabase);
  if (result.ok) return jsonNoStore({ activity: result.data.activity });
  if (result.code === "FEATURE_OFF") return jsonNoStore({ activity: null });
  return jsonError(result.code);
}
