/**
 * Public Supabase settings for the WS-01/WS-02 POC (non-production `rps-arena-dev` only).
 *
 * Only the project URL and the publishable (anon) key are used: both are public by design and protected by RLS.
 * The service-role key is read only in supabase/avatar-lookup.ts, on the server. When the values are missing, Online
 * features report "not configured" and Computer Mode is unaffected (it never touches this module).
 *
 * Each variable is read as a literal `process.env.NEXT_PUBLIC_*` expression so Next.js can inline it at build time.
 */
export type SupabasePublicConfig = {
  url: string;
  key: string;
};

/**
 * Session cookies only over HTTPS in production. They cannot be HttpOnly: the browser client needs the session for
 * Realtime. Plain http:// on a LAN address is used with the development server only.
 */
export const SESSION_COOKIE_OPTIONS = { secure: process.env.NODE_ENV === "production" };

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) return null;
  return { url, key };
}
