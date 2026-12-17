"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig, SESSION_COOKIE_OPTIONS } from "../config";

/** Browser Supabase client (PKCE flow, cookie storage). Returns null when Online is not configured. */
export function createBrowserSupabase() {
  const config = getSupabasePublicConfig();
  if (!config) return null;
  return createBrowserClient(config.url, config.key, { cookieOptions: SESSION_COOKIE_OPTIONS });
}
