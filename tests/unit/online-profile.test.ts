import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
// connection() only marks the GET handler as request-time (never prerendered); outside Next.js there is no request
// scope, so it is a no-op here. Everything else from next/server is the real implementation.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));

type RpcResult = { data: unknown; error: { message: string; code?: string } | null };

const fake = vi.hoisted(() => ({
  configured: true,
  rpc: vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<RpcResult>>(),
}));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () => (fake.configured ? { rpc: fake.rpc } : null),
}));

import { GET, POST } from "@/app/api/online/profile/route";
import {
  countCodePoints,
  normalizeDisplayName,
  validateDisplayName,
} from "@/features/online/display-name";

const ORIGIN = "http://localhost:3000";

/** What the database RPCs return (server-only shape; avatarPath is the internal object name). */
const record = { displayName: "Player-A1B2C3D4", avatarPath: null, updatedAt: "2026-12-14T00:00:00Z" };
/** What the API returns (WS-07A.2 D2): no avatarPath; a signed avatar URL, null for the default avatar. */
const profile = { displayName: "Player-A1B2C3D4", avatarUrl: null, avatarUrlExpiresAt: null, updatedAt: "2026-12-14T00:00:00Z" };

function post(body?: unknown, origin: string | null = ORIGIN) {
  const headers = new Headers({ "content-type": "application/json", host: new URL(ORIGIN).host });
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}/api/online/profile`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ error: { code } });
}

beforeEach(() => {
  fake.configured = true;
  fake.rpc.mockReset();
});

/**
 * Shared validation vectors. supabase/tests/ws07a1_verification.sql (WS07A1-V) checks the SAME inputs against the
 * database functions; keep both lists synchronized. `null` = rejected.
 */
const SHARED_VECTORS: Array<[label: string, input: string, expected: string | null]> = [
  // 3–20 code-point boundaries
  ["3 code points", "abc", "abc"],
  ["20 code points", "a".repeat(20), "a".repeat(20)],
  ["2 code points", "ab", null],
  ["21 code points", "a".repeat(21), null],
  ["2 code points after trimming", "  ab  ", null],
  ["20 code points after trimming", `  ${"a".repeat(20)}\u3000`, "a".repeat(20)],
  ["default name format", "Player-A1B2C3D4", "Player-A1B2C3D4"],
  // Vietnamese and combining marks (NFC)
  ["Vietnamese precomposed", "Vi\u1EC7t", "Vi\u1EC7t"],
  ["Vietnamese decomposed → NFC", "Vie\u0323\u0302t", "Vi\u1EC7t"],
  ["Vietnamese full name", "Nguy\u1EC5n V\u0103n A", "Nguy\u1EC5n V\u0103n A"],
  ["combining mark composes to 2 code points", "A\u0301b", null],
  ["stacked combining marks count individually", "q\u0301\u0302", "q\u0301\u0302"],
  ["one combining mark: 2 code points", "q\u0301", null],
  // Emoji and supplementary characters
  ["3 emoji (6 UTF-16 units)", "\u{1F600}".repeat(3), "\u{1F600}".repeat(3)],
  ["20 emoji", "\u{1F600}".repeat(20), "\u{1F600}".repeat(20)],
  ["21 emoji", "\u{1F600}".repeat(21), null],
  ["CJK Extension B", "\u{20000}\u{20001}\u{20002}", "\u{20000}\u{20001}\u{20002}"],
  ["ZWJ family emoji (5 code points)", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"],
  ["ZWJ between letters", "a\u200Db\u200Dc", "a\u200Db\u200Dc"],
  ["ZWNJ is not restricted", "ab\u200Cc", "ab\u200Cc"],
  // Whitespace normalization
  ["repeated spaces collapse", "a  b   c", "a b c"],
  ["ideographic spaces collapse", "A\u3000\u3000B", "A B"],
  ["NBSP and space collapse", "A\u00A0\u00A0 B", "A B"],
  ["en/em/thin spaces collapse", "A\u2002\u2003\u2009B", "A B"],
  ["BOM is whitespace", "\uFEFFabc\uFEFF", "abc"],
  ["only spaces", "     ", null],
  ["empty", "", null],
  // Control characters and line breaks (rejected, never collapsed)
  ["tab", "ab\tc", null],
  ["line feed", "ab\nc", null],
  ["CRLF", "ab\r\nc", null],
  ["leading line feed", "\nabc", null],
  ["NEL U+0085", "ab\u0085c", null],
  ["DEL U+007F", "ab\u007Fc", null],
  ["ESC U+001B", "ab\u001Bc", null],
  ["U+009F", "ab\u009Fc", null],
  ["line separator U+2028", "ab\u2028c", null],
  ["paragraph separator U+2029", "ab\u2029c", null],
  // Q2: bidi controls, bidi isolates, zero-width space
  ["bidi U+202A", "\u202Aabc", null],
  ["bidi U+202E", "abc\u202E", null],
  ["bidi isolate U+2066", "\u2066abc", null],
  ["bidi isolate U+2067", "ab\u2067c", null],
  ["bidi isolate U+2069", "abc\u2069", null],
  ["zero-width space U+200B", "ab\u200Bc", null],
];

describe("WS-07A.1 Display Name rules", () => {
  it.each(SHARED_VECTORS)("%s", (_label, input, expected) => {
    const result = validateDisplayName(input);
    if (expected === null) {
      expect(result).toEqual({ ok: false });
    } else {
      expect(result).toEqual({ ok: true, value: expected });
    }
  });

  it("counts Unicode code points, not UTF-16 code units", () => {
    expect(countCodePoints("\u{1F600}".repeat(3))).toBe(3);
    expect("\u{1F600}".repeat(3).length).toBe(6);
    expect(countCodePoints("Hi \u{1F600}")).toBe(4);
    expect("Hi \u{1F600}".length).toBe(5);
    expect(countCodePoints("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}")).toBe(5);
    expect(countCodePoints("")).toBe(0);
  });

  it("accepts a name mixing emoji and ordinary characters by its code-point count", () => {
    expect(validateDisplayName("Hi \u{1F600}")).toEqual({ ok: true, value: "Hi \u{1F600}" });
    // 19 letters + 1 emoji = 20 code points (21 UTF-16 units): accepted; one more letter is 21: rejected.
    expect(validateDisplayName(`${"a".repeat(19)}\u{1F600}`).ok).toBe(true);
    expect(validateDisplayName(`${"a".repeat(20)}\u{1F600}`).ok).toBe(false);
  });

  it("R1: rejects a lone high surrogate", () => {
    expect(validateDisplayName("ab\uD800c")).toEqual({ ok: false });
    expect(validateDisplayName("abc\uD83D")).toEqual({ ok: false });
    expect(normalizeDisplayName("ab\uD800c")).toBeNull();
  });

  it("R1: rejects a lone low surrogate", () => {
    expect(validateDisplayName("ab\uDC00c")).toEqual({ ok: false });
    expect(validateDisplayName("\uDE00abc")).toEqual({ ok: false });
  });

  it("R1: accepts a valid high/low surrogate pair", () => {
    expect(validateDisplayName("ab\u{1F600}")).toEqual({ ok: true, value: "ab\u{1F600}" });
    // Reversed halves are two lone surrogates.
    expect(validateDisplayName("ab\uDE00\uD83D")).toEqual({ ok: false });
  });

  it("rejects non-string input", () => {
    for (const value of [undefined, null, 123, true, ["abc"], { name: "abc" }]) {
      expect(validateDisplayName(value)).toEqual({ ok: false });
    }
  });

  it("is idempotent: a canonical name normalizes to itself", () => {
    for (const [, , expected] of SHARED_VECTORS) {
      if (expected !== null) expect(normalizeDisplayName(expected)).toBe(expected);
    }
  });
});

describe("WS-07A.1 GET /api/online/profile", () => {
  it("returns the caller's own profile, no-store, from the session-derived RPC", async () => {
    fake.rpc.mockResolvedValue({ data: record, error: null });

    const response = await GET();

    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_get_my_profile", undefined);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ profile });
  });

  it("never returns fields beyond the profile whitelist (no RPS User ID)", async () => {
    fake.rpc.mockResolvedValue({ data: { ...record, rpsUserId: "internal-id", email: "x" }, error: null });

    const body = await (await GET()).json();

    expect(body).toEqual({ profile });
    expect(JSON.stringify(body)).not.toContain("internal-id");
  });

  it("maps a guest (no EXECUTE grant) to 401 NOT_AUTHENTICATED", async () => {
    // PostgREST's message for a missing EXECUTE grant names the called function.
    fake.rpc.mockResolvedValue({
      data: null,
      error: { message: "permission denied for function rps_get_my_profile", code: "42501" },
    });
    await expectError(await GET(), 401, "NOT_AUTHENTICATED");
  });

  it("maps an unmapped identity to 403 IDENTITY_NOT_MAPPED", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "IDENTITY_NOT_MAPPED" } });
    await expectError(await GET(), 403, "IDENTITY_NOT_MAPPED");
  });

  it("hides unknown database errors as SERVER_ERROR", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "relation does not exist" } });
    await expectError(await GET(), 500, "SERVER_ERROR");
  });

  it("reports NOT_CONFIGURED without Supabase settings", async () => {
    fake.configured = false;
    await expectError(await GET(), 503, "NOT_CONFIGURED");
  });
});

describe("WS-07A.1 POST /api/online/profile", () => {
  it("sends only the canonical name (no user identifier) and returns the updated profile", async () => {
    const updated = { ...profile, displayName: "Vi\u1EC7t Nam" };
    fake.rpc.mockResolvedValue({ data: { ...record, displayName: updated.displayName }, error: null });

    const response = await POST(post({ displayName: "  Vie\u0323\u0302t \u3000 Nam ", rpsUserId: "someone-else" }));

    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_update_my_profile", { p_display_name: "Vi\u1EC7t Nam" });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ profile: updated });
  });

  it("rejects a missing Origin (CSRF) without calling the database", async () => {
    await expectError(await POST(post({ displayName: "abc" }, null)), 403, "FORBIDDEN_ORIGIN");
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("rejects a foreign Origin (CSRF) without calling the database", async () => {
    await expectError(await POST(post({ displayName: "abc" }, "https://evil.example")), 403, "FORBIDDEN_ORIGIN");
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["no body", undefined],
    ["non-JSON body", "not json"],
    ["JSON null", "null"],
    ["missing displayName", {}],
    ["numeric displayName", { displayName: 123 }],
    ["null displayName", { displayName: null }],
    ["too short", { displayName: "ab" }],
    ["too long", { displayName: "a".repeat(21) }],
    ["line break", { displayName: "ab\ncd" }],
    ["bidi override", { displayName: "abc\u202E" }],
    ["zero-width space", { displayName: "ab\u200Bc" }],
  ])("rejects %s with 400 INVALID_DISPLAY_NAME and no RPC call", async (_label, body) => {
    await expectError(await POST(post(body)), 400, "INVALID_DISPLAY_NAME");
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["lone high surrogate", '{"displayName":"ab\\ud800c"}'],
    ["lone low surrogate", '{"displayName":"ab\\udc00c"}'],
  ])("R1: rejects a %s with 400 INVALID_DISPLAY_NAME (never SERVER_ERROR) and no RPC call", async (_label, raw) => {
    const response = await POST(post(raw));
    await expectError(response, 400, "INVALID_DISPLAY_NAME");
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("R1: accepts a valid surrogate pair sent as JSON escapes", async () => {
    fake.rpc.mockResolvedValue({ data: { ...record, displayName: "ab\u{1F600}" }, error: null });

    const response = await POST(post('{"displayName":"ab\\ud83d\\ude00"}'));

    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_update_my_profile", { p_display_name: "ab\u{1F600}" });
  });

  it("allows duplicate names: the API applies no uniqueness rule", async () => {
    fake.rpc.mockResolvedValue({ data: record, error: null });
    expect((await POST(post({ displayName: "Player-A1B2C3D4" }))).status).toBe(200);
    expect((await POST(post({ displayName: "Player-A1B2C3D4" }))).status).toBe(200);
  });

  it("maps the database's own INVALID_DISPLAY_NAME to 400", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "INVALID_DISPLAY_NAME" } });
    await expectError(await POST(post({ displayName: "abc" })), 400, "INVALID_DISPLAY_NAME");
  });

  it("maps a guest to 401 and an unmapped identity to 403", async () => {
    fake.rpc.mockResolvedValueOnce({
      data: null,
      error: { message: "permission denied for function rps_update_my_profile", code: "42501" },
    });
    await expectError(await POST(post({ displayName: "abc" })), 401, "NOT_AUTHENTICATED");
    fake.rpc.mockResolvedValueOnce({ data: null, error: { message: "IDENTITY_NOT_MAPPED" } });
    await expectError(await POST(post({ displayName: "abc" })), 403, "IDENTITY_NOT_MAPPED");
  });

  it("strips non-whitelisted fields from the update response", async () => {
    fake.rpc.mockResolvedValue({ data: { ...record, rpsUserId: "internal-id" }, error: null });
    expect(await (await POST(post({ displayName: "abc" }))).json()).toEqual({ profile });
  });

  it("reports NOT_CONFIGURED after validation when Supabase is not configured", async () => {
    fake.configured = false;
    await expectError(await POST(post({ displayName: "abc" })), 503, "NOT_CONFIGURED");
  });
});
