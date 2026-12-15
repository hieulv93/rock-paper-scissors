import "server-only";

import { createClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "../config";
import { classifyRpcError, logRpcFailure } from "../rpc-error";

/**
 * The only privileged database access of this application: avatar keys -> private Storage object names, through
 * rps_get_avatar_object_names (WS-09 migration), which only service_role may execute. Browsers can call every RPC
 * granted to `authenticated` themselves, so those return avatar keys and never an object name.
 *
 * The service-role key bypasses RLS. It is read here only, from a variable without the NEXT_PUBLIC_ prefix, and the
 * client made with it never leaves this module, so nothing else can be done with it. Signing still uses the caller's
 * session client (avatar-storage.ts).
 *
 * Call it only with keys returned by an RPC that has just validated the caller's session, never with request input.
 * Object names must not be returned to clients. Never throws: without a key or after a failure the result is empty and
 * the default avatar is shown.
 */
export async function lookupAvatarObjectNames(
  avatarKeys: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const keys = [...new Set(avatarKeys.filter((key): key is string => typeof key === "string"))];
  if (keys.length === 0) return names;

  const config = getSupabasePublicConfig();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!config || !serviceRoleKey) {
    console.error("[online-avatar] SUPABASE_SERVICE_ROLE_KEY is not set: other players show the default avatar");
    return names;
  }

  try {
    // No session: never reads or stores cookies, and no user token can replace the service-role key.
    const admin = createClient(config.url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const fn = "rps_get_avatar_object_names";
    const { data, error } = await admin.rpc(fn, { p_avatar_keys: keys });
    if (error) {
      const code = classifyRpcError(fn, error);
      logRpcFailure(fn, error, code);
      return names;
    }
    if (!Array.isArray(data)) return names;
    for (const item of data as { avatarKey?: unknown; objectName?: unknown }[]) {
      if (typeof item?.avatarKey === "string" && typeof item.objectName === "string") {
        names.set(item.avatarKey, item.objectName);
      }
    }
    // Counts only: never log keys or object names.
    if (names.size < keys.length) console.warn(`[online-avatar] lookup resolved ${names.size} of ${keys.length} avatar keys`);
  } catch {
    console.error("[online-avatar] avatar lookup failed");
  }
  return names;
}
