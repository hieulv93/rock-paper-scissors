import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

/** Quick Match API against a mocked Supabase client (queue rules: supabase/tests/quick_match_verification.sql). */
vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ configured: true, rpc: vi.fn(), names: new Map<string, string>() }));
vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () =>
    fake.configured
      ? {
          rpc: fake.rpc,
          storage: {
            from: () => ({
              createSignedUrls: async (names: string[]) => ({
                data: names.map((path) => ({ error: null, path, signedUrl: "https://storage.example/signed" })),
                error: null,
              }),
            }),
          },
        }
      : null,
}));
vi.mock("@/features/online/supabase/avatar-lookup", () => ({ lookupAvatarObjectNames: async () => fake.names }));

import { POST as start } from "@/app/api/online/matchmaking/route";
import { DELETE as cancel } from "@/app/api/online/matchmaking/[requestId]/route";
import { POST as confirm } from "@/app/api/online/matchmaking/[requestId]/start/route";
import { POST as sync } from "@/app/api/online/matchmaking/[requestId]/sync/route";
import { POST as leave } from "@/app/api/online/matches/[matchId]/leave/route";

const REQUEST = "11111111-2222-4333-8444-555555555555";
const PAIR = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const KEY = "bbbbbbbb-0000-4000-8000-000000000002";
const OBJECT = "v1/cccccccc-0000-4000-8000-000000000003";
const request = (method: string, body?: unknown, origin = "http://localhost:3000") =>
  new NextRequest("http://localhost:3000/api/online/matchmaking", {
    method,
    headers: { host: "localhost:3000", origin },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (requestId = REQUEST) => ({ params: Promise.resolve({ requestId }) });
const searching = {
  requestId: REQUEST, status: "searching", stateVersion: 1, createdAt: "a", expiresAt: "b", serverNow: "c", failedPairs: 0, matchId: null, pair: null,
};
const paired = {
  ...searching, status: "paired",
  pair: { pairId: PAIR, startBy: "d", viewerStarted: false, opponentStarted: true, opponent: { displayName: "Ana", avatarKey: KEY } },
};

beforeEach(() => {
  fake.configured = true;
  fake.rpc.mockReset().mockResolvedValue({ data: searching, error: null });
  fake.names = new Map([[KEY, OBJECT]]);
});

const routes: [string, (origin?: string) => Promise<Response>][] = [
  ["start", (origin) => start(request("POST", {}, origin))],
  ["sync", (origin) => sync(request("POST", {}, origin), ctx())],
  ["confirm", (origin) => confirm(request("POST", { pairId: PAIR }, origin), ctx())],
  ["cancel", (origin) => cancel(request("DELETE", undefined, origin), ctx())],
  ["leave", (origin) => leave(request("POST", {}, origin), { params: Promise.resolve({ matchId: PAIR }) })],
];

describe("Quick Match routes", () => {
  it.each(routes)("%s: refuses other sites, missing configuration and guests; FEATURE_OFF before the migration", async (_name, call) => {
    expect((await call("https://evil.example")).status).toBe(403);
    expect(fake.rpc).not.toHaveBeenCalled();
    fake.configured = false;
    expect((await call()).status).toBe(503);
    fake.configured = true;
    fake.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
    const off = await call();
    expect([off.status, await off.json()]).toEqual([409, { error: { code: "FEATURE_OFF" } }]);
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "NOT_AUTHENTICATED" } });
    expect((await call()).status).toBe(401);
  });

  it("sends only the request and pair IDs; a client cannot name a player or an opponent", async () => {
    const extra = { userId: "x", opponentId: "y" };
    const started = await start(request("POST", extra));
    expect([started.status, await started.json()]).toEqual([201, { search: searching }]);
    expect(started.headers.get("cache-control")).toContain("no-store");
    await sync(request("POST", extra), ctx());
    await confirm(request("POST", { ...extra, pairId: PAIR }), ctx());
    await cancel(request("DELETE"), ctx());
    expect(fake.rpc.mock.calls).toEqual([
      ["rps_search_start", {}],
      ["rps_search_sync", { p_request_id: REQUEST }],
      ["rps_search_confirm", { p_request_id: REQUEST, p_pair_id: PAIR }],
      ["rps_search_cancel", { p_request_id: REQUEST }],
    ]);
  });

  it("rejects malformed IDs before the database", async () => {
    const answers = [
      await sync(request("POST"), ctx("nope")),
      await cancel(request("DELETE"), ctx("nope")),
      await confirm(request("POST", { pairId: "nope" }), ctx()),
      await confirm(request("POST", {}), ctx()),
    ];
    for (const answer of answers) {
      expect(answer.status).toBe(400);
      expect(await answer.json()).toEqual({ error: { code: "INVALID_SEARCH_ID" } });
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("maps a duplicate search and an unknown or foreign search", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ALREADY_ACTIVE" } });
    expect((await start(request("POST"))).status).toBe(409);
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "SEARCH_NOT_FOUND" } });
    expect((await sync(request("POST"), ctx())).status).toBe(404);
  });

  it("answers too many searches with 429 and when to try again", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "RATE_LIMITED" } });
    const answer = await start(request("POST"));
    expect([answer.status, answer.headers.get("Retry-After")]).toEqual([429, "60"]);
    expect(await answer.json()).toEqual({ error: { code: "RATE_LIMITED" } });
  });

  it("returns the opponent's name and a signed photo, never the avatar key, object name or unknown fields", async () => {
    fake.rpc.mockResolvedValue({ data: { ...paired, rps_user_id: "secret" }, error: null });
    const text = await (await sync(request("POST"), ctx())).text();
    expect(JSON.parse(text).search.pair.opponent).toEqual({
      displayName: "Ana", avatarUrl: "https://storage.example/signed", avatarUrlExpiresAt: expect.any(String),
    });
    for (const secret of [KEY, OBJECT, "avatarKey", "secret"]) expect(text).not.toContain(secret);
    fake.names = new Map();
    const plain = await (await sync(request("POST"), ctx())).json();
    expect(plain.search.pair.opponent.avatarUrl).toBeNull();
  });
});
