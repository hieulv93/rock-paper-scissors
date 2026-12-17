/**
 * Response headers of every page and API route (next.config.ts).
 *
 * The pages are prerendered and cached, so scripts cannot carry a nonce: Next.js' own inline scripts need
 * 'unsafe-inline'. The policy still stops framing, foreign scripts, plugins, a changed base URL, and forms and requests
 * to any other site. Google sign-in is a full page navigation, which a CSP does not restrict.
 *
 *   Supabase   session refresh and Realtime (https, wss), signed avatar images
 *   blob:      the chosen photo's preview, and the worker that converts HEIC photos
 *
 * HTTPS itself is enforced by Vercel (redirect and HSTS); `upgrade-insecure-requests` would break testing on phones
 * over http://<LAN-IP>.
 */
export function securityHeaders(supabaseUrl: string | undefined, development: boolean) {
  const supabase = supabaseUrl && URL.canParse(supabaseUrl) ? new URL(supabaseUrl) : null;
  const origin = supabase ? ` ${supabase.origin}` : "";
  const socket = supabase ? ` ${supabase.origin.replace(/^http/, "ws")}` : "";

  const policy = [
    "default-src 'self'",
    // React and hot reloading use eval and a web socket in development only.
    `script-src 'self' 'unsafe-inline'${development ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' blob: data:${origin}`,
    "font-src 'self'",
    `connect-src 'self' blob:${origin}${socket}${development ? " ws:" : ""}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  return [
    { key: "Content-Security-Policy", value: policy },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" }, // browsers without frame-ancestors
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  ];
}
