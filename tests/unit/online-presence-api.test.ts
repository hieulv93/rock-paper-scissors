import { beforeEach, describe, expect, it, vi } from "vitest";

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
              createSignedUrls: async (names: string[]) => ({
                data: names.map((path) => ({ error: null, path, signedUrl: `https://storage.example/${path}?token=t` })),
                error: null,
              }),
            }),
          },
        }
      : null,
}));

import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/online/presence/route";

beforeEach(() => {
  Object.assign(db, { configured: true, error: null, players: [], calls: [] });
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

  it("returns whitelisted fields with a signed avatar and never the Storage object name", async () => {
    const name = "v1/bbbbbbbb-0000-4000-8000-000000000002";
    db.players = [
      { key: KEY_B, displayName: "Bo", avatarObjectName: name, status: "in_match", rpsUserId: "internal", roomId: "secret" },
    ];
    const body = await (await post({ keys: [KEY_B, KEY_B] })).json();
    expect(body).toEqual({
      players: [
        {
          key: KEY_B,
          displayName: "Bo",
          status: "in_match",
          avatarUrl: `https://storage.example/${name}?token=t`,
          avatarUrlExpiresAt: expect.any(String),
        },
      ],
    });
    expect(db.calls).toEqual([{ fn: "rps_get_online_players", args: { p_keys: [KEY_B] } }]);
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
