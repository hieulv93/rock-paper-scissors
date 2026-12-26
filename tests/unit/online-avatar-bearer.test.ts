import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";
import {
  AuthApiError,
  AuthRetryableFetchError,
  AuthSessionMissingError,
  AuthUnknownError,
} from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));

/**
 * Avatar Upload Phase 1 (Technical Design V1.0 rev. 3, Sections 5 and 10): `POST /api/online/profile/avatar` with a
 * Supabase access token in `Authorization: Bearer`. Two separate fake clients — the Bearer client made by
 * `createClient` and the Cookie client made by `createServerSupabase` — record every call, so each test can prove which
 * authentication path ran, and that nothing (Auth, database, body) happened before the earlier checks.
 */
type RpcResult = { data: unknown; error: { message: string; code?: string } | null };
type Client = "bearer" | "cookie";

const TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0LXVzZXIifQ.c2lnbmF0dXJlLWZvci10ZXN0cw";
const SERVICE_ROLE_KEY = "service-role-key-that-must-never-be-used";
const PUBLISHABLE_KEY = "sb_publishable_test_key";
const SUPABASE_URL = "https://project.supabase.co";

const fake = vi.hoisted(() => ({
  configured: true,
  identity: "mapped" as "mapped" | "unmapped",
  getUser: null as null | (() => Promise<unknown>),
  failUpload: false,
  commit: "ok" as "ok" | "superseded" | "lost",
  avatarPath: null as string | null,
  calls: [] as string[],
}));

const objectName = "v1/00000000-0000-4000-8000-000000000001";

function record() {
  return { displayName: "Player-A1B2C3D4", avatarPath: fake.avatarPath, updatedAt: "2026-12-26T00:00:00.000Z" };
}

function rpcFor(client: Client) {
  return vi.fn(async (fn: string): Promise<RpcResult> => {
    fake.calls.push(`${client}:rpc:${fn}`);
    switch (fn) {
      case "rps_current_user_id":
        return { data: fake.identity === "mapped" ? "internal-rps-user-id" : null, error: null };
      case "rps_begin_avatar_upload":
        return { data: { objectName, expiresAt: "2026-12-26T00:10:00.000Z" }, error: null };
      case "rps_commit_avatar_upload":
        if (fake.commit === "superseded") return { data: null, error: { message: "AVATAR_UPLOAD_SUPERSEDED", code: "P0001" } };
        // Case B: the database commits, but its answer never reaches the server.
        fake.avatarPath = objectName;
        if (fake.commit === "lost") throw new TypeError("fetch failed");
        return { data: record(), error: null };
      case "rps_abandon_avatar_upload":
        return { data: null, error: null };
      case "rps_cleanup_my_avatars":
        return { data: [], error: null };
      default:
        return { data: null, error: { message: "unknown function" } };
    }
  });
}

function storageFor(client: Client) {
  const bucket = {
    upload: vi.fn(async (name: string) => {
      fake.calls.push(`${client}:storage:upload`);
      return fake.failUpload ? { data: null, error: { message: "storage unavailable" } } : { data: { path: name }, error: null };
    }),
    remove: vi.fn(async () => ({ data: [], error: null })),
    createSignedUrl: vi.fn(async (name: string, ttl: number) => ({
      data: { signedUrl: `${SUPABASE_URL}/storage/v1/object/sign/rps-avatars/${name}?token=t${ttl}` },
      error: null,
    })),
  };
  return { from: vi.fn(() => bucket), bucket };
}

const bearerStorage = storageFor("bearer");
const bearerClient = {
  auth: {
    getUser: vi.fn(async (jwt?: string) => {
      fake.calls.push("bearer:auth:getUser");
      expect(jwt).toBe(TOKEN);
      if (fake.getUser) return fake.getUser();
      return { data: { user: { id: "auth-user-id" } }, error: null };
    }),
  },
  rpc: rpcFor("bearer"),
  storage: { from: bearerStorage.from },
};

const cookieStorage = storageFor("cookie");
const cookieClient = { rpc: rpcFor("cookie"), storage: { from: cookieStorage.from } };

const createClient = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@supabase/supabase-js")>()),
  createClient,
}));

const createServerSupabase = vi.hoisted(() => vi.fn());
vi.mock("@/features/online/supabase/server", () => ({ createServerSupabase }));

vi.mock("@/features/online/config", () => ({
  SESSION_COOKIE_OPTIONS: { secure: false },
  getSupabasePublicConfig: () => (fake.configured ? { url: SUPABASE_URL, key: PUBLISHABLE_KEY } : null),
}));

import { POST } from "@/app/api/online/profile/avatar/route";
import { isAuthRejection, parseAuthorizationHeader } from "@/features/online/supabase/bearer";

const ORIGIN = "http://localhost:3000";

let png: Uint8Array<ArrayBuffer>;
let jpeg: Uint8Array<ArrayBuffer>;
let wide: Uint8Array<ArrayBuffer>;
let apng: Uint8Array<ArrayBuffer>;
const logged: string[] = [];

/** A PNG with an `acTL` chunk before its first IDAT: an animated PNG (APNG) to the server. */
function withAnimationChunk(source: Uint8Array): Uint8Array<ArrayBuffer> {
  const ihdrEnd = 8 + 4 + 4 + 13 + 4; // signature + IHDR (length, type, 13 data bytes, CRC)
  const acTL = new Uint8Array([0, 0, 0, 8, 0x61, 0x63, 0x54, 0x4c, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
  const out = new Uint8Array(source.length + acTL.length);
  out.set(source.subarray(0, ihdrEnd), 0);
  out.set(acTL, ihdrEnd);
  out.set(source.subarray(ihdrEnd), ihdrEnd + acTL.length);
  return out;
}

beforeAll(async () => {
  const square = () => sharp({ create: { width: 300, height: 300, channels: 3, background: "#3366cc" } });
  png = new Uint8Array(await square().png().toBuffer());
  jpeg = new Uint8Array(await square().jpeg().toBuffer());
  wide = new Uint8Array(
    await sharp({ create: { width: 300, height: 200, channels: 3, background: "#3366cc" } }).png().toBuffer(),
  );
  apng = withAnimationChunk(png);
});

beforeEach(() => {
  Object.assign(fake, {
    configured: true,
    identity: "mapped",
    getUser: null,
    failUpload: false,
    commit: "ok",
    avatarPath: null,
    calls: [],
  });
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", SERVICE_ROLE_KEY);
  createClient.mockReset();
  createClient.mockImplementation(() => {
    fake.calls.push("bearer:create");
    return bearerClient;
  });
  createServerSupabase.mockReset();
  createServerSupabase.mockImplementation(async () => {
    fake.calls.push("cookie:create");
    return fake.configured ? cookieClient : null;
  });
  bearerClient.auth.getUser.mockClear();
  logged.length = 0;
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(" "));
    });
  }
});

afterEach(() => {
  // Security: no log line ever contains the access token or the raw header (Technical Design Section 17).
  for (const line of logged) {
    expect(line).not.toContain(TOKEN);
    expect(line.toLowerCase()).not.toContain("bearer ");
  }
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

type UploadOptions = {
  type?: string | null;
  origin?: string | null;
  length?: number;
  authorization?: string | string[] | null;
  cookie?: boolean;
};

/**
 * The body as a stream whose reads are recorded, to prove when (and whether) the route reads it. A zero high-water
 * mark keeps the stream from pulling ahead: `pull` runs only when the route actually reads.
 */
function tracked(bytes: Uint8Array<ArrayBuffer>) {
  return new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        fake.calls.push("body:read");
        controller.enqueue(bytes);
        controller.close();
      },
    },
    { highWaterMark: 0 },
  );
}

function upload(
  bytes: Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>,
  { type = "image/png", origin = null, length, authorization = `Bearer ${TOKEN}`, cookie = false }: UploadOptions = {},
) {
  const headers = new Headers({ host: new URL(ORIGIN).host });
  if (type) headers.set("content-type", type);
  if (origin) headers.set("origin", origin);
  if (length !== undefined) headers.set("content-length", String(length));
  for (const value of authorization === null ? [] : [authorization].flat()) headers.append("authorization", value);
  if (cookie) headers.set("cookie", "sb-project-auth-token=base64-cookie-session");
  const body = bytes instanceof ReadableStream ? bytes : tracked(bytes);
  return new NextRequest(`${ORIGIN}/api/online/profile/avatar`, { method: "POST", headers, body, duplex: "half" } as ConstructorParameters<
    typeof NextRequest
  >[1]);
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  const text = await response.text();
  expect(text).not.toContain(TOKEN);
  expect(text.toLowerCase()).not.toContain("bearer");
  expect(JSON.parse(text)).toEqual({ error: { code } });
}

const bearerUpload = ["bearer:create", "bearer:auth:getUser", "bearer:rpc:rps_current_user_id", "body:read"];

describe("Authorization header parsing", () => {
  it("distinguishes an absent header from a present but unusable one", () => {
    expect(parseAuthorizationHeader(null)).toEqual({ kind: "absent" });
    expect(parseAuthorizationHeader(`Bearer ${TOKEN}`)).toEqual({ kind: "bearer", token: TOKEN });
    expect(parseAuthorizationHeader(`bearer ${TOKEN}`)).toEqual({ kind: "bearer", token: TOKEN });
    expect(parseAuthorizationHeader(`BEARER ${TOKEN}`)).toEqual({ kind: "bearer", token: TOKEN });
    for (const value of [
      "",
      "Bearer",
      "Bearer ",
      `Bearer  ${TOKEN}`,
      `Bearer\t${TOKEN}`,
      `Bearer ${TOKEN} extra`,
      `Bearer ${TOKEN}, Bearer ${TOKEN}`,
      `Bearer ${TOKEN},`,
      `Basic ${TOKEN}`,
      TOKEN,
      ` Bearer ${TOKEN}`,
    ]) {
      expect(parseAuthorizationHeader(value), JSON.stringify(value)).toEqual({ kind: "invalid" });
    }
  });

  it("treats only definitive Auth rejections as rejections, never an outage", () => {
    expect(isAuthRejection(new AuthApiError("invalid JWT", 401, "bad_jwt"))).toBe(true);
    expect(isAuthRejection(new AuthApiError("forbidden", 403, "bad_jwt"))).toBe(true);
    expect(isAuthRejection(new AuthApiError("user not found", 404, "user_not_found"))).toBe(true);
    expect(isAuthRejection(new AuthSessionMissingError())).toBe(true);
    expect(isAuthRejection(new AuthApiError("rate limited", 429, "over_request_rate_limit"))).toBe(false);
    expect(isAuthRejection(new AuthApiError("timeout", 408, undefined))).toBe(false);
    expect(isAuthRejection(new AuthApiError("internal", 500, undefined))).toBe(false);
    expect(isAuthRejection(new AuthRetryableFetchError("fetch failed", 0))).toBe(false);
    expect(isAuthRejection(new AuthRetryableFetchError("bad gateway", 502))).toBe(false);
    expect(isAuthRejection(new AuthUnknownError("unreadable", new SyntaxError("json")))).toBe(false);
    expect(isAuthRejection(new Error("network"))).toBe(false);
    expect(isAuthRejection(null)).toBe(false);
  });
});

describe("Avatar Upload Phase 1: Bearer authentication", () => {
  it.each([
    ["PNG", "image/png"],
    ["JPEG", "image/jpeg"],
  ])("accepts a valid Bearer %s without Origin or cookies, through the existing pipeline", async (_label, type) => {
    const response = await POST(upload(type === "image/png" ? png : jpeg, { type }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Object.keys(body.profile).sort()).toEqual(["avatarUrl", "avatarUrlExpiresAt", "displayName", "updatedAt"]);
    expect(body.profile.avatarUrl).toMatch(/^https:\/\/project\.supabase\.co\/storage\/v1\/object\/sign\/rps-avatars\/v1\//);
    expect(JSON.stringify(body)).not.toContain(TOKEN);

    expect(fake.calls).toEqual([
      ...bearerUpload,
      "bearer:rpc:rps_begin_avatar_upload",
      "bearer:storage:upload",
      "bearer:rpc:rps_commit_avatar_upload",
      "bearer:rpc:rps_cleanup_my_avatars",
    ]);
    expect(createServerSupabase).not.toHaveBeenCalled();

    // The existing Sharp normalization ran: a 512 × 512 WebP, stored with the Bearer client.
    const [name, bytes, options] = bearerStorage.bucket.upload.mock.calls.at(-1) as unknown as [string, Uint8Array, object];
    expect(name).toBe(objectName);
    expect(options).toEqual({ contentType: "image/webp", upsert: false, cacheControl: "900" });
    const meta = await sharp(Buffer.from(bytes)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 512, 512]);
  });

  it("creates the Bearer client with the publishable key only, the token header and no session", async () => {
    await POST(upload(png));
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith(SUPABASE_URL, PUBLISHABLE_KEY, {
      global: { headers: { Authorization: `Bearer ${TOKEN}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    expect(JSON.stringify(createClient.mock.calls)).not.toContain(SERVICE_ROLE_KEY);
  });

  it.each([
    ["an invalid token (AuthApiError 401)", () => new AuthApiError("invalid JWT", 401, "bad_jwt")],
    ["a refused token (AuthApiError 403)", () => new AuthApiError("token is expired", 403, "bad_jwt")],
    ["a deleted user (AuthApiError 404)", () => new AuthApiError("user not found", 404, "user_not_found")],
    ["an ended session (session_not_found)", () => new AuthSessionMissingError()],
  ])("rejects %s with 401 before any database call or body read", async (_label, error) => {
    fake.getUser = async () => ({ data: { user: null }, error: error() });
    await expectError(await POST(upload(png)), 401, "NOT_AUTHENTICATED");
    expect(fake.calls).toEqual(["bearer:create", "bearer:auth:getUser"]);
  });

  it("rejects a successful Auth answer without a user with 401", async () => {
    fake.getUser = async () => ({ data: { user: null }, error: null });
    await expectError(await POST(upload(png)), 401, "NOT_AUTHENTICATED");
    expect(fake.calls).toEqual(["bearer:create", "bearer:auth:getUser"]);
  });

  it.each([
    ["Auth unreachable (AuthRetryableFetchError, no status)", async () => ({ data: { user: null }, error: new AuthRetryableFetchError("fetch failed", 0) })],
    ["Auth 503 (AuthRetryableFetchError)", async () => ({ data: { user: null }, error: new AuthRetryableFetchError("unavailable", 503) })],
    ["an unreadable Auth answer (AuthUnknownError)", async () => ({ data: { user: null }, error: new AuthUnknownError("unreadable", new SyntaxError("json")) })],
    ["Auth rate limiting (AuthApiError 429)", async () => ({ data: { user: null }, error: new AuthApiError("rate limited", 429, "over_request_rate_limit") })],
    ["a thrown transport error", async () => Promise.reject(new TypeError("fetch failed"))],
  ])("reports %s as 500 SERVER_ERROR, never as an invalid token", async (_label, answer) => {
    fake.getUser = answer;
    await expectError(await POST(upload(png)), 500, "SERVER_ERROR");
    expect(fake.calls).toEqual(["bearer:create", "bearer:auth:getUser"]);
  });

  it.each([
    ["Basic scheme", `Basic ${TOKEN}`],
    ["missing token", "Bearer"],
    ["empty token", "Bearer "],
    ["empty header", ""],
    ["two spaces", `Bearer  ${TOKEN}`],
    ["whitespace inside the token", `Bearer ${TOKEN.slice(0, 10)} ${TOKEN.slice(10)}`],
    ["comma-joined values", `Bearer ${TOKEN}, Bearer ${TOKEN}`],
    ["duplicated headers", [`Bearer ${TOKEN}`, `Bearer ${TOKEN}`]],
  ])("rejects a malformed Authorization header (%s) with 401 without calling Auth", async (_label, authorization) => {
    await expectError(await POST(upload(png, { authorization })), 401, "NOT_AUTHENTICATED");
    expect(fake.calls).toEqual([]);
    expect(createServerSupabase).not.toHaveBeenCalled();
  });

  it("never falls back to a valid Cookie session: invalid Bearer + same-origin cookies is 401", async () => {
    for (const authorization of ["Bearer", `Basic ${TOKEN}`]) {
      await expectError(await POST(upload(png, { authorization, origin: ORIGIN, cookie: true })), 401, "NOT_AUTHENTICATED");
    }
    fake.getUser = async () => ({ data: { user: null }, error: new AuthApiError("invalid JWT", 401, "bad_jwt") });
    await expectError(await POST(upload(png, { origin: ORIGIN, cookie: true })), 401, "NOT_AUTHENTICATED");
    expect(createServerSupabase).not.toHaveBeenCalled();
    expect(fake.calls.filter((call) => call.startsWith("cookie:"))).toEqual([]);
  });

  it("uses the Bearer identity when Bearer and cookies are both present", async () => {
    const response = await POST(upload(png, { origin: "https://evil.example", cookie: true }));
    expect(response.status).toBe(200);
    expect(createServerSupabase).not.toHaveBeenCalled();
    expect(fake.calls.slice(0, 3)).toEqual(["bearer:create", "bearer:auth:getUser", "bearer:rpc:rps_current_user_id"]);
    expect(fake.calls.every((call) => call.startsWith("bearer:") || call === "body:read")).toBe(true);
  });

  it("reports NOT_CONFIGURED (503) without Supabase settings and does not fall back to cookies", async () => {
    fake.configured = false;
    await expectError(await POST(upload(png, { origin: ORIGIN, cookie: true })), 503, "NOT_CONFIGURED");
    expect(createClient).not.toHaveBeenCalled();
    expect(createServerSupabase).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([]);
  });
});

describe("Avatar Upload Phase 1: request processing order (Section 5.1)", () => {
  it.each([
    ["no content type", null],
    ["GIF", "image/gif"],
    ["SVG", "image/svg+xml"],
  ])("Bearer + %s: 415 before Auth, database or body", async (_label, type) => {
    await expectError(await POST(upload(png, { type })), 415, "AVATAR_UNSUPPORTED_TYPE");
    expect(fake.calls).toEqual([]);
  });

  it("Bearer + declared Content-Length over 2 MiB: 413 before Auth, database or body", async () => {
    await expectError(await POST(upload(png, { length: 2 * 1024 * 1024 + 1 })), 413, "AVATAR_TOO_LARGE");
    expect(fake.calls).toEqual([]);
  });

  it("malformed Authorization + unsupported type: the header checks come first (415)", async () => {
    await expectError(await POST(upload(png, { type: "image/gif", authorization: "Basic x" })), 415, "AVATAR_UNSUPPORTED_TYPE");
  });

  it("cross-site Cookie request + unsupported type: 415, nothing created or read", async () => {
    for (const origin of [null, "https://evil.example"]) {
      await expectError(await POST(upload(png, { type: "image/gif", origin, authorization: null, cookie: true })), 415, "AVATAR_UNSUPPORTED_TYPE");
    }
    expect(fake.calls).toEqual([]);
  });

  it("cross-site Cookie request + declared Content-Length over 2 MiB: 413, nothing created or read", async () => {
    const response = await POST(
      upload(png, { length: 2 * 1024 * 1024 + 1, origin: "https://evil.example", authorization: null, cookie: true }),
    );
    await expectError(response, 413, "AVATAR_TOO_LARGE");
    expect(fake.calls).toEqual([]);
  });

  it("cross-site Cookie request with a valid type and size: 403 FORBIDDEN_ORIGIN, nothing created or read", async () => {
    for (const origin of [null, "https://evil.example"]) {
      await expectError(await POST(upload(png, { origin, authorization: null, cookie: true })), 403, "FORBIDDEN_ORIGIN");
    }
    expect(fake.calls).toEqual([]);
    expect(createServerSupabase).not.toHaveBeenCalled();
  });

  it("same-origin Cookie request without Authorization: the existing Cookie path, unchanged", async () => {
    const response = await POST(upload(png, { origin: ORIGIN, authorization: null, cookie: true }));
    expect(response.status).toBe(200);
    expect(createClient).not.toHaveBeenCalled();
    expect(fake.calls).toEqual([
      "cookie:create",
      "cookie:rpc:rps_current_user_id",
      "body:read",
      "cookie:rpc:rps_begin_avatar_upload",
      "cookie:storage:upload",
      "cookie:rpc:rps_commit_avatar_upload",
      "cookie:rpc:rps_cleanup_my_avatars",
    ]);
  });
});

describe("Avatar Upload Phase 1: identity, image and upload with Bearer", () => {
  it("an unmapped identity: 403 IDENTITY_NOT_MAPPED before the body is read", async () => {
    fake.identity = "unmapped";
    await expectError(await POST(upload(png)), 403, "IDENTITY_NOT_MAPPED");
    expect(fake.calls).toEqual(["bearer:create", "bearer:auth:getUser", "bearer:rpc:rps_current_user_id"]);
  });

  it("a streamed body over 2 MiB without a declared length: 413, nothing reserved", async () => {
    const chunk = new Uint8Array(512 * 1024);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i++) controller.enqueue(chunk);
        controller.close();
      },
    });
    await expectError(await POST(upload(body)), 413, "AVATAR_TOO_LARGE");
    expect(fake.calls).toEqual(["bearer:create", "bearer:auth:getUser", "bearer:rpc:rps_current_user_id"]);
  });

  it.each([
    ["a corrupt image", () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]), "image/png", 400, "AVATAR_INVALID_IMAGE"],
    ["a non-square image", () => wide, "image/png", 400, "AVATAR_INVALID_IMAGE"],
    ["an animated PNG", () => apng, "image/png", 400, "AVATAR_INVALID_IMAGE"],
    ["a PNG declared as JPEG", () => png, "image/jpeg", 415, "AVATAR_UNSUPPORTED_TYPE"],
  ])("keeps the existing image validation: %s", async (_label, bytes, type, status, code) => {
    await expectError(await POST(upload(bytes() as Uint8Array<ArrayBuffer>, { type })), status, code);
    expect(fake.calls).toEqual(bearerUpload);
  });

  it("a Storage upload failure stays 502 AVATAR_UPLOAD_FAILED; nothing is committed", async () => {
    fake.failUpload = true;
    await expectError(await POST(upload(png)), 502, "AVATAR_UPLOAD_FAILED");
    expect(fake.calls).toContain("bearer:rpc:rps_abandon_avatar_upload");
    expect(fake.calls).not.toContain("bearer:rpc:rps_commit_avatar_upload");
    expect(fake.avatarPath).toBeNull();
  });

  it("a refused commit keeps its existing error (409 AVATAR_UPLOAD_SUPERSEDED) and abandons the reservation", async () => {
    fake.commit = "superseded";
    await expectError(await POST(upload(png)), 409, "AVATAR_UPLOAD_SUPERSEDED");
    expect(fake.calls).toContain("bearer:rpc:rps_abandon_avatar_upload");
    expect(fake.avatarPath).toBeNull();
  });

  it("Case B: a commit whose answer is lost stays 500 SERVER_ERROR, although the avatar was committed", async () => {
    fake.commit = "lost";
    await expectError(await POST(upload(png)), 500, "SERVER_ERROR");
    expect(fake.avatarPath).toBe(objectName); // committed in the database: the client must treat 500 as unknown
  });
});
