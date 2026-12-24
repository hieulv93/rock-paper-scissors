import "server-only";

import { notFound, redirect } from "next/navigation";
import { createServerSupabase, type ServerSupabase } from "@/features/online/supabase/server";
import { ONLINE_HOME_PATH } from "@/features/online/redirect";

export type AdminSession = { supabase: ServerSupabase; email: string | null };

/** A usable e-mail for display, or null: never "undefined", "null" or an empty string. */
export function displayEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim();
  return email === "" ? null : email;
}

/**
 * The signed-in visitor of an Admin page, validated with the Auth server (getUser), never trusted from cookies alone.
 * Signed out → the Online sign-in, returning to `returnPath` (safeNextPath accepts the /admin area). Online not
 * configured → page not found. This does NOT decide Admin: every Admin function checks rps_admins itself, and the page
 * shows "page not found" when it refuses. Only the e-mail of the Auth user is taken from the session: no token,
 * provider data or metadata leaves this function.
 */
export async function getAdminSession(returnPath: string): Promise<AdminSession> {
  const supabase = await createServerSupabase();
  if (!supabase) notFound();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`${ONLINE_HOME_PATH}?next=${encodeURIComponent(returnPath)}`);

  return { supabase, email: displayEmail(user.email) };
}
