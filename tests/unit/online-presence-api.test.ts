import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));

/** WS-09 presence API against a mocked Supabase client (database rules: supabase/tests/ws09_verification.sql). */
const KEY_A = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY_B = "bbbbbbbb-0000-4000-8000-000000000002";

const db = vi.hoisted(() => ({
  configured: true,
  error: null as null | { message: string; code?: string },
  players: [] as unknown[],
  calls: [] as { fn: string; args: unknown }[],
  /** The service-role client: what it was created with, what it was asked, and the private names it knows. */
  adminKeys: [] as string[],
  adminCalls: [] as { fn: string; args: unknown }[],
  adminError: null as null | { message: string; code?: string },
  objectNames: [] as { avatarKey: string; objectName: string }[],
  signError: null as null | { message: string; status: number; statusCode: string },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, key: string) => {
    db.adminKeys.push(key);
    return {
      rpc: async (fn: string, args: unknown) => {
        db.adminCalls.push({ fn, args });
        return db.adminError ? { data: null, error: db.adminError } : { data: db.objectNames, error: null };
      },
    };
  },
}));
vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () =>
    db.configured
      ? {
          rpc: async (fn: string, args: unknown) => {
            db.calls.push({ fn, args });
            if (db.error) return { data: null, error: db.error };
            return { data: fn === "rps_get_my_presence_key" ? "aaaaaaaa-0000-4000-8000-000000000001" : db.players, error: null };
          },
          storage: {
            from: () => ({
              createSignedUrls: async (names: string[]) =>
                db.signError
                  ? { data: null, error: db.signError }
                  : {
                      data: names.map((path) => ({ error: null, path, signedUrl: `https://storage.example/${path}?token=t` })),
                      error: null,
                    },
            }),
          },
        }
      : null,
}));

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/online/presence/route";

beforeEach(() => {
  Object.assign(db, { configured: true, error: null, players: [], calls: [] });
  Object.assign(db, { adminKeys: [], adminCalls: [], adminError: null, objectNames: [], signError: null });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-secret");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("WS-09 /api/online/presence", () => {
  const url = "http://localhost:3000/api/online/presence";
  const post = (body: unknown, origin = "http://localhost:3000") =>
    POST(new NextRequest(url, { method: "POST", body: JSON.stringify(body), headers: { origin, host: "localhost:3000" } }));

  it("returns the caller's key; no user identifier is accepted or sent", async () => {
    const response = await GET();
    expect(await response.json()).toEqual({ key: KEY_A });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(db.calls).toEqual([{ fn: "rps_get_my_presence_key", args: undefined }]);
  });

  const NAME = "v1/cccccccc-0000-4000-8000-000000000003";
  const AVATAR_KEY = "dddddddd-0000-4000-8000-000000000004";
  const bo = { key: KEY_B, displayName: "Bo", avatarKey: AVATAR_KEY, status: "in_match" };

  it("returns whitelisted fields with a signed avatar; no object name, avatar key or secret as a field", async () => {
    db.players = [{ ...bo, rpsUserId: "internal", roomId: "secret" }];
    db.objectNames = [{ avatarKey: AVATAR_KEY, objectName: NAME }];
    const body = await (await post({ keys: [KEY_B, KEY_B] })).json();
    expect(body).toEqual({
      players: [
        {
          key: KEY_B,
          displayName: "Bo",
          status: "in_match",
          avatarUrl: `https://storage.example/${NAME}?token=t`,
          avatarUrlExpiresAt: expect.any(String),
        },
      ],
    });
    expect(db.calls).toEqual([{ fn: "rps_get_online_players", args: { p_keys: [KEY_B] } }]);
    // The name is only ever part of the signed URL itself.
    const rest = JSON.stringify(body).replace(body.players[0].avatarUrl, "");
    for (const secret of ["v1/", "objectName", "avatarKey", AVATAR_KEY, "server-secret"]) expect(rest).not.toContain(secret);
    expect(Date.parse(body.players[0].avatarUrlExpiresAt) - Date.now()).toBeGreaterThan(14 * 60_000);
    // Privileged lookup: with the service-role key, and only for the keys the caller's own RPC returned.
    expect(db.adminKeys).toEqual(["server-secret"]);
    expect(db.adminCalls).toEqual([{ fn: "rps_get_avatar_object_names", args: { p_avatar_keys: [AVATAR_KEY] } }]);
  });

  it("makes no privileged lookup before the caller is accepted, nor when nobody has a custom avatar", async () => {
    db.players = [bo];
    for (const error of [
      { message: "permission denied for function rps_get_online_players", code: "42501" },
      { message: "NOT_AUTHENTICATED" },
      { message: "IDENTITY_NOT_MAPPED" },
    ]) {
      db.error = error;
      const response = await post({ keys: [KEY_B] });
      expect([401, 403]).toContain(response.status);
      expect(Object.keys(await response.json())).toEqual(["error"]);
    }
    db.error = null;
    db.players = [{ ...bo, avatarKey: null }];
    expect((await (await post({ keys: [KEY_B] })).json()).players[0]).toMatchObject({ displayName: "Bo", avatarUrl: null });
    expect(db.adminKeys).toEqual([]);
  });

  it("keeps the list working with default avatars when the key is missing or the lookup fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.players = [bo];
    const expected = { players: [{ key: KEY_B, displayName: "Bo", status: "in_match", avatarUrl: null, avatarUrlExpiresAt: null }] };
    db.adminError = { message: "boom" };
    expect(await (await post({ keys: [KEY_B] })).json()).toEqual(expected);
    db.adminKeys = [];
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    expect(await (await post({ keys: [KEY_B] })).json()).toEqual(expected);
    expect(db.adminKeys).toEqual([]); // never falls back to another key
    expect(JSON.stringify(log.mock.calls)).not.toContain("server-secret");
  });

  it("logs an unresolved key and a failed signing with counts and codes only", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    db.players = [bo];
    expect((await (await post({ keys: [KEY_B] })).json()).players[0].avatarUrl).toBeNull();
    expect(warn.mock.calls).toEqual([["[online-avatar] lookup resolved 0 of 1 avatar keys"]]);

    db.objectNames = [{ avatarKey: AVATAR_KEY, objectName: NAME }];
    db.signError = { message: `denied ${NAME}`, status: 400, statusCode: "403" };
    expect((await (await post({ keys: [KEY_B] })).json()).players[0].avatarUrl).toBeNull();
    expect(error.mock.calls).toEqual([["[online-avatar] signing 1 avatars failed: status=400 code=403"]]);
  });

  it("refuses guests, unmapped accounts, other origins and malformed keys", async () => {
    db.error = { message: "permission denied for function rps_get_online_players", code: "42501" };
    expect((await post({ keys: [] })).status).toBe(401);
    db.error = { message: "IDENTITY_NOT_MAPPED" };
    expect((await post({ keys: [] })).status).toBe(403);
    expect((await GET()).status).toBe(403);
    db.calls = [];
    expect((await post({ keys: [] }, "https://evil.example")).status).toBe(403);
    for (const keys of [undefined, "x", ["x"], [KEY_B.toUpperCase()], Array(201).fill(KEY_B)]) {
      expect((await post({ keys })).status).toBe(400);
    }
    expect(db.calls).toEqual([]);
  });
});
