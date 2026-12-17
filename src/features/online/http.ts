import { NextResponse, type NextRequest } from "next/server";
import { ONLINE_ERRORS, onlineErrorBody, type OnlineErrorCode } from "./errors";

/**
 * Rejects cross-site state-changing requests (CSRF). Browsers send Origin on POST; a missing or foreign Origin fails.
 * Compared with the Host the browser addressed (not nextUrl, which the dev server may normalize to "localhost").
 */
export function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/**
 * 303 redirect to a same-origin path with a RELATIVE Location. The browser resolves it against the origin it actually
 * used (localhost or a LAN address), never the dev server's bind address (`-H 0.0.0.0` makes request.url 0.0.0.0).
 * `path` must already be a validated same-origin path (see safeNextPath / authErrorRedirectPath).
 */
export function seeOther(path: string) {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "private, no-store" },
  });
}

export function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

export function jsonError(code: OnlineErrorCode) {
  const response = jsonNoStore(onlineErrorBody(code), ONLINE_ERRORS[code]);
  if (code === "RATE_LIMITED") response.headers.set("Retry-After", "60"); // the limit is per minute
  return response;
}

export function forbiddenOrigin() {
  console.warn("[online-security] request from a foreign or missing Origin refused");
  return jsonNoStore({ error: { code: "FORBIDDEN_ORIGIN" } }, 403);
}
