"use client";

import { createBrowserClient } from "@supabase/ssr";
import { getSupabasePublicConfig } from "../config";

/** Browser Supabase client (PKCE flow, cookie storage). Returns null when Online is not configured. */
export function createBrowserSupabase() {
  const config = getSupabasePublicConfig();
  if (!config) return null;
  return createBrowserClient(config.url, config.key);
}
