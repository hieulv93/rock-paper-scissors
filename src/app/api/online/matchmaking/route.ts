import type { NextRequest } from "next/server";
import { createServerSupabase } from "@/features/online/supabase/server";
import { startQuickMatchSearch } from "@/features/online/server-api";
import { forbiddenOrigin, isSameOrigin, jsonError, jsonNoStore } from "@/features/online/http";

/**
 * QUICK MATCH: start searching for a random opponent. The request has no content: the player comes from the session, and
 * the database alone decides who plays whom.
 */
export async function POST(request: NextRequest) {
  if (!isSameOrigin(request)) return forbiddenOrigin();

  const supabase = await createServerSupabase();
  if (!supabase) return jsonError("NOT_CONFIGURED");

  const result = await startQuickMatchSearch(supabase);
  if (!result.ok) return jsonError(result.code);
  return jsonNoStore({ search: result.data }, 201);
}
