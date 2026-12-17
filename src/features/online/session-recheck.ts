import type { SupabaseClient } from "@supabase/supabase-js";

/** What the server decided when it rendered a screen. "unknown": it could not tell (e.g. the identity read failed). */
export type ScreenSession = "signed-in" | "signed-out" | "unknown";

/** The browser's current user ID, from the session cookie only. Compared with an earlier one; never displayed. */
export async function localUserId(client: SupabaseClient): Promise<string | null> {
  const { data } = await client.auth.getSession();
  return data.session?.user.id ?? null;
}

/**
 * True when a screen the server rendered earlier must be rendered again. A signed-in screen is validated with the Auth
 * server (getUser), as the server did when it rendered it. A check that could not be made (offline, Auth server
 * unavailable) changes nothing: every API request is still checked by the server.
 */
export async function sessionChanged(client: SupabaseClient, rendered: ScreenSession, userId: string | null): Promise<boolean> {
  if (rendered === "unknown") return true;
  if ((await localUserId(client)) !== userId) return true;
  if (rendered === "signed-out") return false;
  const { data, error } = await client.auth.getUser();
  if (data.user) return data.user.id !== userId;
  const status = error?.status ?? 0;
  return status >= 400 && status < 500 && status !== 429;
}
