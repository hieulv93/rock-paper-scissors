import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { NextRequest } from "next/server";

/** Web security baseline: headers, body limits, cross-site requests, room code limit answers, logging. Mocked database. */
vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/features/online/supabase/server", () => ({ createServerSupabase: async () => ({ rpc: fake.rpc }) }));

import { POST as createRoom } from "@/app/api/online/rooms/route";
import { POST as joinRoom } from "@/app/api/online/rooms/join/route";
import { POST as presence } from "@/app/api/online/presence/route";
import { profileErrorMessage, roomErrorMessage } from "@/features/online/components/messages";
import { JSON_MAX_BYTES, readJsonBody } from "@/features/online/request-body";
import { securityHeaders } from "@/security-headers";

const post = (body: string, origin: string | null = "https://rps.example") =>
  new NextRequest("https://rps.example/api/online/x", {
    method: "POST",
    headers: { host: "rps.example", ...(origin === null ? {} : { origin }) },
    body,
  });
let warn: MockInstance<typeof console.warn>;

beforeEach(() => {
  fake.rpc.mockReset().mockResolvedValue({ data: { roomId: "r" }, error: null });
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("security headers", () => {
  const read = (url?: string, development = false) =>
    Object.fromEntries(securityHeaders(url, development).map(({ key, value }) => [key, value]));

  it("stops framing, foreign scripts, sniffing and foreign form targets", () => {
    const headers = read("https://project.supabase.co");
    const policy = headers["Content-Security-Policy"].split("; ");
    for (const rule of ["default-src 'self'", "script-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"])
      expect(policy).toContain(rule);
    expect(headers["Content-Security-Policy"]).not.toMatch(/unsafe-eval|\*/);
    expect(headers).toMatchObject({ "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "strict-origin-when-cross-origin" });
  });

  it("allows this Supabase project only: requests, Realtime and signed avatars", () => {
    const policy = read("https://project.supabase.co/")["Content-Security-Policy"];
    expect(policy).toContain("connect-src 'self' blob: https://project.supabase.co wss://project.supabase.co;");
    expect(policy).toContain("img-src 'self' blob: data: https://project.supabase.co;");
  });

  it.each([undefined, "", "not a url"])("keeps a valid policy when the project is %j", (url) => {
    expect(read(url)["Content-Security-Policy"]).toContain("connect-src 'self' blob:;");
  });
});

describe("request bodies", () => {
  it("reads JSON; missing, malformed and oversized bodies are null", async () => {
    expect(await readJsonBody(post('{"code":"12345"}'))).toEqual({ code: "12345" });
    for (const body of ["", "{", JSON.stringify("x".repeat(JSON_MAX_BYTES))]) expect(await readJsonBody(post(body))).toBeNull();
  });

  it("holds the largest legitimate request: 200 presence keys", async () => {
    fake.rpc.mockResolvedValue({ data: [], error: null });
    const keys = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    expect((await presence(post(JSON.stringify({ keys })))).status).toBe(200);
  });

  it("an oversized body never reaches the database", async () => {
    const response = await joinRoom(post(JSON.stringify({ code: "12345", pad: "x".repeat(JSON_MAX_BYTES) })));
    expect([response.status, (await response.json()).error.code]).toEqual([400, "INVALID_CODE"]);
    expect(fake.rpc).not.toHaveBeenCalled();
  });
});

describe("every state-changing route", () => {
  const root = join(process.cwd(), "src/app");
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => /route\.ts$/.test(file));
  const mutations = files.flatMap((file) =>
    [...readFileSync(join(root, file), "utf8").matchAll(/export async function (POST|PUT|PATCH|DELETE)\((.*)\) \{\r?\n(.*)/g)].map((m) => [m[1], file, m[3]] as const),
  );

  // Avatar Upload Phase 1 (Technical Design V1.0 rev. 3, Section 5.1, PO-approved): the avatar upload also accepts a
  // Supabase Bearer token from the Android app, which sends no Origin. It is the only exception and is checked below.
  const avatarUpload = (method: string, file: string) =>
    method === "POST" && file.replace(/\\/g, "/") === "api/online/profile/avatar/route.ts";

  it("is found by this test", () => expect(mutations.length).toBeGreaterThanOrEqual(16));
  it.each(mutations.filter(([method, file]) => !avatarUpload(method, file)))("%s %s checks the Origin first", (_method, _file, firstLine) => {
    expect(firstLine.trim()).toBe("if (!isSameOrigin(request)) return forbiddenOrigin();");
  });

  it("POST profile/avatar is the only exception: header checks, then Bearer, or the Origin check before the Cookie session", () => {
    expect(mutations.filter(([method, file]) => avatarUpload(method, file))).toHaveLength(1);
    const source = readFileSync(join(root, "api/online/profile/avatar/route.ts"), "utf8").replace(/\r\n/g, "\n");
    const start = source.indexOf("export async function POST(request: NextRequest) {\n");
    const end = source.indexOf("\n}\n", start);
    expect(start).toBeGreaterThanOrEqual(0);
    const statements = source
      .slice(start, end)
      .split("\n")
      .slice(1)
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("//"));
    const at = (line: string) => {
      const index = statements.indexOf(line);
      expect(index, line).toBeGreaterThanOrEqual(0);
      return index;
    };

    // 1–2: Content-Type and declared Content-Length are the first statements, before any authentication processing.
    expect(statements.slice(0, 4)).toEqual([
      'const declaredType = parseAvatarContentType(request.headers.get("content-type"));',
      'if (!declaredType) return jsonError("AVATAR_UNSUPPORTED_TYPE");',
      'const declaredLength = Number(request.headers.get("content-length") ?? "0");',
      'if (declaredLength > AVATAR_MAX_INPUT_BYTES) return jsonError("AVATAR_TOO_LARGE");',
    ]);
    const authorization = at('const authorization = parseAuthorizationHeader(request.headers.get("authorization"));');
    expect(authorization).toBe(4);

    // 3: any Authorization header selects the Bearer path; a malformed one is refused, never treated as absent.
    const bearer = at('if (authorization.kind !== "absent") {');
    const invalid = at('if (authorization.kind === "invalid") return jsonError("NOT_AUTHENTICATED");');
    const cookieBranch = at("} else {");
    expect(authorization < bearer && bearer < invalid && invalid < cookieBranch).toBe(true);

    // Without Authorization: the exact same-origin check, immediately before the Cookie session is created.
    const origin = at("if (!isSameOrigin(request)) return forbiddenOrigin();");
    const cookie = at("supabase = await createServerSupabase();");
    expect([origin, cookie]).toEqual([cookieBranch + 1, cookieBranch + 2]);
    expect(statements.filter((line) => line.includes("isSameOrigin("))).toHaveLength(1);
    expect(statements.filter((line) => line.includes("createServerSupabase("))).toHaveLength(1);
  });

  it.each(["https://evil.example", "null", null])("refuses Origin %j, and logs it without its value", async (origin) => {
    expect((await createRoom(post("{}", origin))).status).toBe(403);
    expect(fake.rpc).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledExactlyOnceWith("[online-security] request from a foreign or missing Origin refused");
  });
});

describe("limits decided by the database", () => {
  it.each([
    ["ROOM_NOT_FOUND", 404],
    ["ROOM_CLOSED", 409],
    ["ROOM_FULL", 409],
    ["ALREADY_ACTIVE", 409],
    ["INVALID_CODE", 400],
    ["some internal text", 500],
  ])("a refused room code answered as data: %s → %i, the same as a raised error", async (error, status) => {
    const answers = [];
    for (const answer of [{ data: { error }, error: null }, { data: null, error: { code: "P0001", message: error } }]) {
      vi.spyOn(console, "error").mockImplementation(() => {});
      fake.rpc.mockResolvedValue(answer);
      const response = await joinRoom(post('{"code":"12345"}'));
      answers.push([response.status, await response.json()]);
    }
    expect(answers[0]).toEqual([status, { error: { code: status === 500 ? "SERVER_ERROR" : error } }]);
    expect(answers[1]).toEqual(answers[0]);
  });

  it.each([["join", joinRoom], ["create", createRoom]] as const)("%s: RATE_LIMITED is 429, logged without the code or player", async (_name, route) => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "RATE_LIMITED" } });
    const response = await route(post('{"code":"54321"}'));
    expect([response.status, response.headers.get("Retry-After")]).toEqual([429, "60"]);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0][0]).toContain("code=RATE_LIMITED");
    expect(warn.mock.calls[0][0]).not.toContain("54321");
  });

  it("is explained to the player", () => {
    expect(roomErrorMessage("RATE_LIMITED")).toMatch(/Too many attempts/);
    expect(profileErrorMessage("RATE_LIMITED")).toMatch(/many times/);
  });
});
