import "server-only";

import type { ServerSupabase } from "@/features/online/supabase/server";
import { sanitizeDbMessage } from "@/features/online/rpc-error";
import type { AdminRange } from "./admin-range";
import { classifyAdminError, parseAdminDashboard, parseAdminLive, parseAdminUserPage, type AdminResult } from "./admin-data";
import { USERS_PAGE_SIZE } from "./admin-users";

export type { AdminDashboard, AdminErrorCode, AdminLive, AdminResult, AdminUserPage, AdminUserRow } from "./admin-data";

/**
 * Admin data. Every function runs with the signed-in player's own session (no service-role key): the database checks
 * Admin first and answers ADMIN_REQUIRED to everybody else, so this module only reads what an Admin is allowed to read.
 *  - Dashboard and live activity (migration 20261228000000_admin_dashboard.sql): counts only, no name, e-mail, code or
 *    move.
 *  - User directory (migration 20261229000000_admin_user_directory.sql): one page of users with their RPS User ID,
 *    e-mail and registration time, returned to an Admin only.
 */

async function callAdminRpc<T>(
  supabase: ServerSupabase,
  fn: string,
  args: Record<string, unknown> | undefined,
  parse: (raw: unknown) => T,
): Promise<AdminResult<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const code = classifyAdminError(fn, error);
    if (code === "SERVER_ERROR") {
      console.error(
        `[admin-rpc] ${fn} failed: sqlstate=${sanitizeDbMessage(error.code) || "none"} message="${sanitizeDbMessage(error.message)}"`,
      );
    }
    return { ok: false, code };
  }
  try {
    return { ok: true, data: parse(data) };
  } catch {
    console.error(`[admin-rpc] ${fn} returned an unexpected shape`);
    return { ok: false, code: "SERVER_ERROR" };
  }
}

export function getAdminDashboard(supabase: ServerSupabase, range: AdminRange) {
  return callAdminRpc(supabase, "rps_admin_dashboard", { p_range: range }, (raw) => parseAdminDashboard(raw, range));
}

export function getAdminLive(supabase: ServerSupabase) {
  return callAdminRpc(supabase, "rps_admin_live", undefined, parseAdminLive);
}

/**
 * One page of the Admin user directory (F-03). The search text is sent as a function argument (never put into SQL
 * text); the database trims it, compares it case-insensitively and checks Admin before reading any user.
 */
export function getAdminUsers(supabase: ServerSupabase, { search, page }: { search: string; page: number }) {
  const asked = { limit: USERS_PAGE_SIZE, offset: (page - 1) * USERS_PAGE_SIZE };
  return callAdminRpc(
    supabase,
    "rps_admin_list_users",
    { p_search: search, p_limit: asked.limit, p_offset: asked.offset },
    (raw) => parseAdminUserPage(raw, asked),
  );
}
