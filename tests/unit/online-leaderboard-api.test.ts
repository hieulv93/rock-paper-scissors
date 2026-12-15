import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));

/**
 * WS-08 WP-04 GET /api/online/leaderboard against a mocked Supabase client. These tests prove the route and server
 * orchestration (validation, RPC arguments, error mapping, wrapper, whitelist, avatar fallback). They do not prove the
 * database ranking, grants or Storage RLS, which need the authorized runtime verification (Gate B-2).
 */
type RpcResult = { data: unknown; error: { message: string; code?: string } | null };

const NAME_A = "v1/aaaaaaaa-0000-4000-8000-000000000001";
const NAME_B = "v1/bbbbbbbb-0000-4000-8000-000000000002";
const NOW = new Date("2026-12-15T10:00:00.000Z");
const EXPIRES = "2026-12-15T10:15:00.000Z";

const fake = vi.hoisted(() => ({
  configured: true,
  session: true,
  identity: "mapped" as "mapped" | "guest" | "unmapped",
  rpcError: null as { message: string; code?: string } | null,
  signFails: false,
  calls: [] as Array<{ fn: string; args: unknown }>,
}));

function record(page: number, pageSize: number) {
  const all = [
    { rank: 1, displayName: "Ann", avatarObjectName: NAME_A, wins: 20, draws: 5, losses: 3, eligibleMatches: 28, winRate: 87 },
    { rank: 2, displayName: "Bo", avatarObjectName: null, wins: 20, draws: 4, losses: 2, eligibleMatches: 26, winRate: 90.9 },
    { rank: 2, displayName: "Cy", avatarObjectName: NAME_B, wins: 20, draws: 4, losses: 2, eligibleMatches: 26, winRate: 90.9 },
    { rank: 4, displayName: "Di", avatarObjectName: null, wins: 0, draws: 10, losses: 0, eligibleMatches: 10, winRate: null },
  ];
  const entries = all.slice((page - 1) * pageSize, page * pageSize);
  return {
    page,
    pageSize,
    totalRankedPlayers: all.length,
    totalPages: Math.ceil(all.length / pageSize),
    entries,
    // The caller (9 matches) is below the 10-match threshold: statistics, no rank. Fields the RPC must never send are
    // added to prove the server whitelist drops them.
    currentPlayer: { rank: null, wins: 6, draws: 1, losses: 2, eligibleMatches: 9, winRate: 75, rpsUserId: "internal-me" },
    rpsUserId: "internal-page",
  };
}

async function rpc(fn: string, args?: Record<string, unknown>): Promise<RpcResult> {
  fake.calls.push({ fn, args });
  // PostgREST's message for a missing EXECUTE grant names the called function.
  if (fake.identity === "guest") return { data: null, error: { message: `permission denied for function ${fn}`, code: "42501" } };
  if (fake.identity === "unmapped") return { data: null, error: { message: "IDENTITY_NOT_MAPPED", code: "P0001" } };
  if (fake.rpcError) return { data: null, error: fake.rpcError };
  if (fn === "rps_get_public_leaderboard") {
    return { data: record(args?.p_page as number, args?.p_page_size as number), error: null };
  }
  if (fn !== "rps_get_online_leaderboard") return { data: null, error: { message: "unknown function" } };
  return { data: record(args?.p_page as number, args?.p_page_size as number), error: null };
}

const createSignedUrls = vi.fn(async (names: string[], ttl: number) => {
  if (fake.signFails) return { data: null, error: { message: "storage unavailable" } };
  return {
    data: names.map((name) => ({
      error: null,
      path: name,
      signedURL: null,
      signedUrl: `https://project.supabase.co/storage/v1/object/sign/rps-avatars/${name}?token=t${ttl}`,
    })),
    error: null,
  };
});
const from = vi.fn(() => ({ createSignedUrls }));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () => 
    fake.configured
      ? {
          auth: { getSession: async () => ({ data: { session: fake.session ? {} : null }, error: null }) },
          rpc: vi.fn(rpc),
          storage: { from },
        }
      : null,
}));

import { GET } from "@/app/api/online/leaderboard/route";
import { LEADERBOARD_MAX_PAGE, parseLeaderboardQuery } from "@/features/online/server-api";

const ORIGIN = "http://localhost:3000";

function get(query = "") {
  return GET(new NextRequest(`${ORIGIN}/api/online/leaderboard${query}`));
}

async function json(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return response.json();
}

beforeEach(() => {
  Object.assign(fake, { configured: true, session: true, identity: "mapped", rpcError: null, signFails: false, calls: [] });
  createSignedUrls.mockClear();
  from.mockClear();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WS-08 WP-04 GET /api/online/leaderboard – success", () => {
  it("returns the first page of 25 by default, wrapped in `leaderboard`, with signed avatars", async () => {
    const response = await get();
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(fake.calls).toEqual([{ fn: "rps_get_online_leaderboard", args: { p_page: 1, p_page_size: 25 } }]);
    expect(Object.keys(body)).toEqual(["leaderboard"]);
    expect(Object.keys(body.leaderboard).sort()).toEqual(
      ["currentPlayer", "entries", "page", "pageSize", "totalPages", "totalRankedPlayers"].sort(),
    );
    expect(body.leaderboard).toMatchObject({ page: 1, pageSize: 25, totalRankedPlayers: 4, totalPages: 1 });
    expect(body.leaderboard.entries.map((e: { displayName: string }) => e.displayName)).toEqual(["Ann", "Bo", "Cy", "Di"]);
    expect(body.leaderboard.entries[0]).toEqual({
      rank: 1,
      displayName: "Ann",
      avatarUrl: `https://project.supabase.co/storage/v1/object/sign/rps-avatars/${NAME_A}?token=t900`,
      avatarUrlExpiresAt: EXPIRES,
      wins: 20,
      draws: 5,
      losses: 3,
      eligibleMatches: 28,
      winRate: 87,
    });
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls).toHaveBeenCalledWith([NAME_A, NAME_B], 900);
  });

  it("passes page and pageSize through and keeps competition ranks and all-Draw rows as returned", async () => {
    const body = await json(await get("?page=2&pageSize=2"));

    expect(fake.calls[0].args).toEqual({ p_page: 2, p_page_size: 2 });
    expect(body.leaderboard).toMatchObject({ page: 2, pageSize: 2, totalRankedPlayers: 4, totalPages: 2 });
    expect(body.leaderboard.entries.map((e: { rank: number; displayName: string }) => [e.rank, e.displayName])).toEqual([
      [2, "Cy"],
      [4, "Di"],
    ]);
    expect(body.leaderboard.entries[1]).toMatchObject({ wins: 0, draws: 10, losses: 0, winRate: null });
  });

  it("accepts the maximum page size (50) and the largest page number", async () => {
    expect((await get("?pageSize=50")).status).toBe(200);
    expect((await get(`?page=${LEADERBOARD_MAX_PAGE}`)).status).toBe(200);
    expect(fake.calls.map((c) => c.args)).toEqual([
      { p_page: 1, p_page_size: 50 },
      { p_page: LEADERBOARD_MAX_PAGE, p_page_size: 25 },
    ]);
  });

  it("returns an empty list with the same totals for a page past the last page, without calling Storage", async () => {
    const response = await get("?page=3&pageSize=25");
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(body.leaderboard).toMatchObject({ page: 3, totalRankedPlayers: 4, totalPages: 1, entries: [] });
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("returns the caller's statistics independently of the page: statistics only, rank null below 10 matches", async () => {
    const first = await json(await get("?page=1&pageSize=1"));
    const later = await json(await get("?page=4&pageSize=1"));

    expect(first.leaderboard.currentPlayer).toEqual({ rank: null, wins: 6, draws: 1, losses: 2, eligibleMatches: 9, winRate: 75 });
    expect(later.leaderboard.currentPlayer).toEqual(first.leaderboard.currentPlayer);
  });

  it("never returns avatarObjectName, internal identifiers or a current-player marker", async () => {
    const body = await json(await get());
    for (const row of body.leaderboard.entries) {
      expect(Object.keys(row).sort()).toEqual(
        ["avatarUrl", "avatarUrlExpiresAt", "displayName", "draws", "eligibleMatches", "losses", "rank", "winRate", "wins"].sort(),
      );
    }
    expect(Object.keys(body.leaderboard.currentPlayer).sort()).toEqual(
      ["draws", "eligibleMatches", "losses", "rank", "winRate", "wins"].sort(),
    );
    const text = JSON.stringify(body);
    expect(text).not.toContain("avatarObjectName");
    expect(text).not.toContain("internal-");
    expect(text).not.toContain("isCurrentPlayer");
    // Object names appear only inside signed URLs, never as a value of their own.
    for (const row of body.leaderboard.entries) expect(Object.values(row)).not.toContain(NAME_A);
  });

  it("falls back to null avatar fields when batch signing fails, without failing the leaderboard", async () => {
    fake.signFails = true;
    const response = await get();
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(body.leaderboard.entries.map((e: { avatarUrl: unknown; avatarUrlExpiresAt: unknown }) => [e.avatarUrl, e.avatarUrlExpiresAt])).toEqual([
      [null, null],
      [null, null],
      [null, null],
      [null, null],
    ]);
  });
});

describe("WS-08 WP-04 GET /api/online/leaderboard – access and errors", () => {
  it("gives a guest the public ranking only: no caller, no avatar data, no internal field, no signing", async () => {
    fake.session = false;
    const response = await get("?page=1&pageSize=50");
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(fake.calls).toEqual([{ fn: "rps_get_public_leaderboard", args: { p_page: 1, p_page_size: 50 } }]);
    expect(Object.keys(body.leaderboard).sort()).toEqual(["entries", "page", "pageSize", "totalPages", "totalRankedPlayers"]);
    // The stub sends object names, a caller and internal ids on purpose: the whitelist must drop them.
    expect(body.leaderboard.entries[0]).toEqual({
      rank: 1,
      displayName: "Ann",
      avatarUrl: null,
      avatarUrlExpiresAt: null,
      wins: 20,
      draws: 5,
      losses: 3,
      eligibleMatches: 28,
      winRate: 87,
    });
    expect(JSON.stringify(body)).not.toMatch(/avatarObjectName|internal-|v1\//);
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("answers 401 NOT_AUTHENTICATED when the database refuses the signed-in read", async () => {
    fake.identity = "guest";
    const response = await get();

    expect(response.status).toBe(401);
    expect(await json(response)).toEqual({ error: { code: "NOT_AUTHENTICATED" } });
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("answers 403 IDENTITY_NOT_MAPPED to a signed-in user without a valid RPS identity", async () => {
    fake.identity = "unmapped";
    const response = await get();

    expect(response.status).toBe(403);
    expect(await json(response)).toEqual({ error: { code: "IDENTITY_NOT_MAPPED" } });
  });

  it("answers 503 NOT_CONFIGURED without Supabase settings", async () => {
    fake.configured = false;
    const response = await get();

    expect(response.status).toBe(503);
    expect(await json(response)).toEqual({ error: { code: "NOT_CONFIGURED" } });
  });

  it.each([
    ["0"],
    ["-1"],
    ["+1"],
    ["01"],
    ["1.5"],
    ["1e3"],
    ["abc"],
    [""],
    [" 1"],
    [String(LEADERBOARD_MAX_PAGE + 1)],
    ["99999999999"],
  ])("rejects page=%j with 400 INVALID_LEADERBOARD_PAGE before calling the database", async (value) => {
    const response = await get(`?page=${encodeURIComponent(value)}`);

    expect(response.status).toBe(400);
    expect(await json(response)).toEqual({ error: { code: "INVALID_LEADERBOARD_PAGE" } });
    expect(fake.calls).toEqual([]);
  });

  it.each([["0"], ["51"], ["-5"], ["25.0"], ["abc"], [""]])(
    "rejects pageSize=%j with 400 INVALID_LEADERBOARD_PAGE_SIZE before calling the database",
    async (value) => {
      const response = await get(`?pageSize=${encodeURIComponent(value)}`);

      expect(response.status).toBe(400);
      expect(await json(response)).toEqual({ error: { code: "INVALID_LEADERBOARD_PAGE_SIZE" } });
      expect(fake.calls).toEqual([]);
    },
  );

  it("rejects a repeated parameter instead of choosing one value", async () => {
    expect((await get("?page=1&page=2")).status).toBe(400);
    expect((await get("?pageSize=10&pageSize=20")).status).toBe(400);
    expect(fake.calls).toEqual([]);
  });

  it("maps the RPC's own bound errors to 400 (defence in depth for direct calls)", async () => {
    fake.rpcError = { message: "INVALID_LEADERBOARD_PAGE_SIZE", code: "P0001" };
    const response = await get();

    expect(response.status).toBe(400);
    expect(await json(response)).toEqual({ error: { code: "INVALID_LEADERBOARD_PAGE_SIZE" } });
  });

  it.each([
    [{ message: "relation does not exist", code: "42P01" }],
    [{ message: "permission denied for table rps_users", code: "42501" }],
  ])("reports other database failures as 500 SERVER_ERROR without details (%j)", async (error) => {
    fake.rpcError = error;
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await get();
    const body = await json(response);
    spy.mockRestore();

    expect(response.status).toBe(500);
    expect(body).toEqual({ error: { code: "SERVER_ERROR" } });
    expect(JSON.stringify(body)).not.toContain(error.message);
  });
});

describe("WS-08 WP-04 parseLeaderboardQuery", () => {
  it("uses the approved defaults and bounds", () => {
    expect(parseLeaderboardQuery(new URLSearchParams())).toEqual({ ok: true, page: 1, pageSize: 25 });
    expect(parseLeaderboardQuery(new URLSearchParams("page=7&pageSize=1"))).toEqual({ ok: true, page: 7, pageSize: 1 });
    expect(parseLeaderboardQuery(new URLSearchParams("page=0&pageSize=0"))).toEqual({ ok: false, code: "INVALID_LEADERBOARD_PAGE" });
    expect(parseLeaderboardQuery(new URLSearchParams("pageSize=51"))).toEqual({ ok: false, code: "INVALID_LEADERBOARD_PAGE_SIZE" });
  });

  it("ignores unrelated parameters and never reads a user identifier", () => {
    expect(parseLeaderboardQuery(new URLSearchParams("userId=x&rpsUserId=y"))).toEqual({ ok: true, page: 1, pageSize: 25 });
  });
});
