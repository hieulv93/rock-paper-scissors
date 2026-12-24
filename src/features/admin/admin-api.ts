import "server-only";

import type { ServerSupabase } from "@/features/online/supabase/server";
import { sanitizeDbMessage } from "@/features/online/rpc-error";
import type { AdminRange } from "./admin-range";
import { classifyAdminError, parseAdminDashboard, parseAdminLive, type AdminResult } from "./admin-data";

export type { AdminDashboard, AdminErrorCode, AdminLive, AdminResult } from "./admin-data";

/**
 * Admin Dashboard data (migration 20261228000000_admin_dashboard.sql). Both functions run with the signed-in player's
 * own session (no service-role key): the database checks Admin first and answers ADMIN_REQUIRED to everybody else,
 * so this module only reads what an Admin is allowed to read. Counts only: no name, e-mail, code or move.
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
