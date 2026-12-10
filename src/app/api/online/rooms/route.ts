import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { createPrivateRoom } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/** WS-02 CreatePrivateRoom. The creator is derived from the validated session; the body is ignored. */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await createPrivateRoom(supabase);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ room: result.data }, 201);
}
