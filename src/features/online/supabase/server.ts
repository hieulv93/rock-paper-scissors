import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { getSupabasePublicConfig, SESSION_COOKIE_OPTIONS } from "../config";

/**
 * Request-scoped Supabase client for Server Components, Route Handlers and Server Functions.
 * The session lives in HTTP-only-capable auth cookies managed by @supabase/ssr; tokens are never logged or returned.
 * Returns null when Online is not configured.
 */
export async function createServerSupabase() {
  const config = getSupabasePublicConfig();
  if (!config) return null;

  // User-specific: wait for an incoming request before creating the client. Supabase Auth reads the clock (Date.now())
  // while it loads the session, which Cache Components forbids during prerendering; callers render inside <Suspense>,
  // so the static shell is still prerendered and only the session-dependent part runs at request time.
  await connection();

  const cookieStore = await cookies();

  return createServerClient(config.url, config.key, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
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
