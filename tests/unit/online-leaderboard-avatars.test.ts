import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { AVATAR_BUCKET, AVATAR_URL_TTL_SECONDS, signAvatarUrls } from "@/features/online/avatar-storage";
import {
  toLeaderboardView,
  type LeaderboardEntryRecord,
  type LeaderboardRecord,
  type OnlineResult,
} from "@/features/online/server-api";
import type { ServerSupabase } from "@/features/online/supabase/server";

/**
 * WS-08 WP-03 avatar URL enrichment, against a mocked Storage client. These tests prove the server orchestration only
 * (batching, TTL, fallback, response whitelisting); they do not prove Storage RLS, which needs Gate B verification.
 */
const NAME_A = "v1/aaaaaaaa-0000-4000-8000-000000000001";
const NAME_B = "v1/bbbbbbbb-0000-4000-8000-000000000002";
const NAME_C = "v1/cccccccc-0000-4000-8000-000000000003";
const NOW = new Date("2026-12-14T10:00:00.000Z");
const EXPIRES = new Date(NOW.getTime() + 900_000).toISOString();

type SignedItem = { error: string | null; path: string | null; signedURL: string | null; signedUrl: string | null };
type BatchResponse = { data: SignedItem[]; error: null } | { data: null; error: { message: string } };

const url = (name: string) => `https://project.supabase.co/storage/v1/object/sign/${AVATAR_BUCKET}/${name}?token=t`;
const ok = (name: string): SignedItem => ({ error: null, path: name, signedURL: null, signedUrl: url(name) });
const denied = (name: string | null): SignedItem => ({
  error: "Either the object does not exist or you do not have access to it",
  path: name,
  signedURL: null,
  signedUrl: null,
});

let respond: (names: string[]) => Promise<BatchResponse>;
const createSignedUrls = vi.fn((names: string[], ...rest: [ttl: number]) => (void rest, respond(names)));
const from = vi.fn((bucket: string) => (void bucket, { createSignedUrls }));
const supabase = { storage: { from } } as unknown as ServerSupabase;

function entry(rank: number, displayName: string, avatarObjectName: string | null): LeaderboardEntryRecord {
  return { rank, displayName, avatarObjectName, wins: 30 - rank, draws: 2, losses: rank, eligibleMatches: 32, winRate: 90.6 };
}

function result(entries: LeaderboardEntryRecord[]): OnlineResult<LeaderboardRecord> {
  return {
    ok: true,
    data: {
      page: 1,
      pageSize: 25,
      totalRankedPlayers: entries.length,
      totalPages: 1,
      entries,
      currentPlayer: { rank: 2, wins: 28, draws: 2, losses: 2, eligibleMatches: 32, winRate: 93.3 },
    },
  };
}

async function view(entries: LeaderboardEntryRecord[]) {
  const out = await toLeaderboardView(supabase, result(entries));
  if (!out.ok) throw new Error(`unexpected ${out.code}`);
  return out.data;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  respond = async (names) => ({ data: names.map(ok), error: null });
  createSignedUrls.mockClear();
  from.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("WS-08 WP-03 batch avatar signing", () => {
  it("signs the whole page in one createSignedUrls request on the private bucket with a 900-second TTL", async () => {
    const data = await view([entry(1, "Ann", NAME_A), entry(2, "Bo", NAME_B), entry(3, "Cy", NAME_C)]);

    expect(AVATAR_URL_TTL_SECONDS).toBe(900);
    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("rps-avatars");
    expect(createSignedUrls).toHaveBeenCalledWith([NAME_A, NAME_B, NAME_C], 900);
    expect(data.entries.map((e) => [e.avatarUrl, e.avatarUrlExpiresAt])).toEqual([
      [url(NAME_A), EXPIRES],
      [url(NAME_B), EXPIRES],
      [url(NAME_C), EXPIRES],
    ]);
  });

  it("returns avatarUrl/avatarUrlExpiresAt and never the object name or any unlisted field", async () => {
    const raw = result([entry(1, "Ann", NAME_A)]);
    if (!raw.ok) throw new Error("fixture");
    // Fields the RPC must never return; the server still forwards only the whitelisted ones.
    Object.assign(raw.data, { rpsUserId: "internal-page" });
    Object.assign(raw.data.entries[0], { rpsUserId: "internal-entry", authUserId: "auth" });
    Object.assign(raw.data.currentPlayer, { rpsUserId: "internal-me" });

    const out = await toLeaderboardView(supabase, raw);
    if (!out.ok) throw new Error("unexpected error");

    expect(Object.keys(out.data).sort()).toEqual(
      ["currentPlayer", "entries", "page", "pageSize", "totalPages", "totalRankedPlayers"].sort(),
    );
    expect(Object.keys(out.data.entries[0]).sort()).toEqual(
      ["avatarUrl", "avatarUrlExpiresAt", "displayName", "draws", "eligibleMatches", "losses", "rank", "winRate", "wins"].sort(),
    );
    expect(Object.keys(out.data.currentPlayer).sort()).toEqual(
      ["draws", "eligibleMatches", "losses", "rank", "winRate", "wins"].sort(),
    );
    const json = JSON.stringify(out.data);
    expect(json).not.toContain("avatarObjectName");
    expect(json).not.toContain("internal");
    expect(json).not.toContain("auth");
    // The object name appears only inside the signed URL path, never as a field of its own.
    expect(Object.values(out.data.entries[0])).not.toContain(NAME_A);
  });

  it("preserves ranking statistics and the caller's own statistics unchanged", async () => {
    const input = [entry(1, "Ann", NAME_A), entry(1, "Bo", null), entry(3, "Cy", NAME_C)];
    const data = await view(input);

    expect(data).toMatchObject({ page: 1, pageSize: 25, totalRankedPlayers: 3, totalPages: 1 });
    const withoutAvatar = <T extends object>(row: T, ...keys: string[]) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
    expect(data.entries.map((e) => withoutAvatar(e, "avatarUrl", "avatarUrlExpiresAt"))).toEqual(
      input.map((e) => withoutAvatar(e, "avatarObjectName")),
    );
    expect(data.currentPlayer).toEqual({ rank: 2, wins: 28, draws: 2, losses: 2, eligibleMatches: 32, winRate: 93.3 });
  });

  it("gives null avatar fields to a player without a custom avatar and never sends null to Storage", async () => {
    const data = await view([entry(1, "Ann", null), entry(2, "Bo", NAME_B)]);

    expect(createSignedUrls).toHaveBeenCalledWith([NAME_B], 900);
    expect(data.entries[0]).toMatchObject({ avatarUrl: null, avatarUrlExpiresAt: null });
    expect(data.entries[1]).toMatchObject({ avatarUrl: url(NAME_B), avatarUrlExpiresAt: EXPIRES });
  });

  it("makes no Storage request when no entry has an avatar (including an empty page)", async () => {
    expect((await view([entry(1, "Ann", null)])).entries[0].avatarUrl).toBeNull();
    expect((await view([])).entries).toEqual([]);
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("never sends a malformed object name to Storage", async () => {
    const data = await view([entry(1, "Ann", "../other-bucket/secret"), entry(2, "Bo", "v1/not-a-uuid"), entry(3, "Cy", NAME_C)]);

    expect(createSignedUrls).toHaveBeenCalledWith([NAME_C], 900);
    expect(data.entries.map((e) => e.avatarUrl)).toEqual([null, null, url(NAME_C)]);
  });

  it("an individually denied avatar (owner-only policy) becomes null; the others stay signed", async () => {
    respond = async (names) => ({ data: names.map((n) => (n === NAME_B ? denied(n) : ok(n))), error: null });
    const data = await view([entry(1, "Ann", NAME_A), entry(2, "Bo", NAME_B), entry(3, "Cy", NAME_C)]);

    expect(data.entries.map((e) => [e.avatarUrl, e.avatarUrlExpiresAt])).toEqual([
      [url(NAME_A), EXPIRES],
      [null, null],
      [url(NAME_C), EXPIRES],
    ]);
  });

  it("matches results by returned path, not position, and ignores unrequested or incomplete items", async () => {
    respond = async () => ({
      data: [
        ok(NAME_C), // out of order
        { error: null, path: NAME_B, signedURL: null, signedUrl: null }, // no URL
        ok("v1/dddddddd-0000-4000-8000-000000000004"), // never requested
        denied(null), // error without a path
        ok(NAME_A),
      ],
      error: null,
    });
    const data = await view([entry(1, "Ann", NAME_A), entry(2, "Bo", NAME_B), entry(3, "Cy", NAME_C)]);

    expect(data.entries.map((e) => e.avatarUrl)).toEqual([url(NAME_A), null, url(NAME_C)]);
  });

  it("a whole-batch Storage error gives every entry null avatar fields without failing the leaderboard", async () => {
    respond = async () => ({ data: null, error: { message: "storage unavailable" } });
    const out = await toLeaderboardView(supabase, result([entry(1, "Ann", NAME_A), entry(2, "Bo", NAME_B)]));

    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.data.entries.map((e) => [e.displayName, e.avatarUrl, e.avatarUrlExpiresAt])).toEqual([
      ["Ann", null, null],
      ["Bo", null, null],
    ]);
  });

  it("a thrown Storage request (network failure) also falls back instead of failing", async () => {
    respond = async () => {
      throw new Error("fetch failed");
    };
    const out = await toLeaderboardView(supabase, result([entry(1, "Ann", NAME_A)]));

    expect(out.ok).toBe(true);
    if (out.ok) expect(out.data.entries[0]).toMatchObject({ rank: 1, avatarUrl: null, avatarUrlExpiresAt: null });
  });

  it("a malformed Storage response falls back instead of failing", async () => {
    respond = async () => ({ data: "unexpected", error: null }) as unknown as BatchResponse;
    const data = await view([entry(1, "Ann", NAME_A)]);

    expect(data.entries[0].avatarUrl).toBeNull();
  });

  it("skips malformed items (non-string URL or path) and keeps well-formed ones", async () => {
    respond = async () =>
      ({
        data: [
          { error: null, path: NAME_A, signedURL: null, signedUrl: { href: "not-a-string" } },
          { error: null, path: [NAME_B], signedURL: null, signedUrl: url(NAME_B) },
          null,
          ok(NAME_C),
        ],
        error: null,
      }) as unknown as BatchResponse;
    const data = await view([entry(1, "Ann", NAME_A), entry(2, "Bo", NAME_B), entry(3, "Cy", NAME_C)]);

    expect(data.entries.map((e) => e.avatarUrl)).toEqual([null, null, url(NAME_C)]);
    expect(JSON.stringify(data)).not.toContain("not-a-string");
  });

  it("passes an RPC error through unchanged without calling Storage", async () => {
    const out = await toLeaderboardView(supabase, { ok: false, code: "NOT_AUTHENTICATED" });

    expect(out).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(from).not.toHaveBeenCalled();
  });

  it("signs a repeated object name once", async () => {
    const map = await signAvatarUrls(supabase, [NAME_A, NAME_A, null]);

    expect(createSignedUrls).toHaveBeenCalledWith([NAME_A], 900);
    expect([...map]).toEqual([[NAME_A, { url: url(NAME_A), expiresAt: EXPIRES }]]);
  });
});

describe("WS-08 WP-03 credentials", () => {
  it("references the service-role key only in the server-only avatar lookup (WS-09 security fix)", () => {
    const dir = resolve(process.cwd(), "src");
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(
      (f) => f.isFile() && /\.tsx?$/.test(f.name),
    );
    expect(files.length).toBeGreaterThan(0);
    const sources = files.map((f) => ({ name: f.name, source: readFileSync(join(f.parentPath, f.name), "utf8") }));
    const matching = (pattern: RegExp) => sources.filter((f) => pattern.test(f.source)).map((f) => f.name);
    expect(matching(/SERVICE_ROLE|service_role|serviceRole/)).toEqual(["avatar-lookup.ts"]);
    expect(matching(/supabase\/avatar-lookup"/)).toEqual(["server-api.ts"]);
    expect(matching(/NEXT_PUBLIC_\w*(SERVICE|SECRET)/)).toEqual([]);
    const lookup = sources.find((f) => f.name === "avatar-lookup.ts")!.source;
    expect(lookup.startsWith('import "server-only";')).toBe(true);
    expect([...lookup.matchAll(/^export .*$/gm)].map((m) => m[0])).toEqual([
      "export async function lookupAvatarObjectNames(",
    ]);
  });
});
