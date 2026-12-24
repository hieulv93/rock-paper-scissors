import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig, SESSION_COOKIE_OPTIONS } from "@/features/online/config";

/**
 * WS-01 session refresh for the Online area and the Admin Dashboard only. Computer Mode routes are not matched, so the guest game never
 * depends on Supabase, network or cookies. Authorization is NOT decided here: every Online route handler and page
 * re-validates the session, and the database functions enforce identity and room membership.
 */
export async function proxy(request: NextRequest) {
  const config = getSupabasePublicConfig();
  if (!config) return NextResponse.next({ request });

  let response = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.key, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        // Responses that refresh auth cookies must not be cached by any shared cache.
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });

  // Refreshes an expiring session. Do not add logic between client creation and this call.
  await supabase.auth.getClaims();

  return response;
}

export const config = {
  matcher: ["/online/:path*", "/auth/:path*", "/api/online/:path*", "/admin/:path*"],
};
