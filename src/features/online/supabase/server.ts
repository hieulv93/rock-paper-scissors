import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getSupabasePublicConfig } from "../config";

/**
 * Request-scoped Supabase client for Server Components, Route Handlers and Server Functions.
 * The session lives in HTTP-only-capable auth cookies managed by @supabase/ssr; tokens are never logged or returned.
 * Returns null when Online is not configured.
 */
export async function createServerSupabase() {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  const cookieStore = await cookies();

  return createServerClient(config.url, config.key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Server Components cannot set cookies. The proxy refreshes the session on Online routes instead.
        }
      },
    },
  });
}

export type ServerSupabase = NonNullable<Awaited<ReturnType<typeof createServerSupabase>>>;
