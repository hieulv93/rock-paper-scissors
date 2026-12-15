import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const admin = vi.hoisted(() => ({ names: [] as { avatarKey: string; objectName: string }[], calls: [] as unknown[] }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      admin.calls.push({ fn, args });
      return { data: admin.names, error: null };
    },
  }),
}));

import { toLeaderboardView, type LeaderboardRecord } from "@/features/online/server-api";
import type { ServerSupabase } from "@/features/online/supabase/server";

/**
 * Private avatar object names must not be reachable through any RPC a client may execute. These checks read the
 * migrations as text; supabase/tests/ws09_verification.sql proves the same against the database, as each role.
 */
const DIR = resolve(process.cwd(), "supabase/migrations");
const MIGRATIONS = readdirSync(DIR)
  .filter((file) => /^\d{14}_.*\.sql$/.test(file))
  .sort()
  .map((file) => ({ file, sql: readFileSync(join(DIR, file), "utf8").replace(/\r/g, "").replace(/--.*$/gm, "") }));

/** The last definition of every function, and the roles that may execute it after all migrations. */
const bodies = new Map<string, string>();
const grants = new Map<string, Set<string>>();
for (const { sql } of MIGRATIONS) {
  const statement =
    /create (?:or replace )?function public\.(\w+)[\s\S]*?as \$\$([\s\S]*?)\$\$;|^(grant|revoke) execute on function([^;]*?)\b(?:to|from)\b([^;]*);/gm;
  for (const [, name, body, verb, functions, roles] of sql.matchAll(statement)) {
    if (name) {
      bodies.set(name, body);
      continue;
    }
    for (const [, fn] of functions.matchAll(/public\.(\w+)/g)) {
      const current = grants.get(fn) ?? new Set<string>();
      for (const role of roles.split(",").map((r) => r.trim())) {
        if (verb === "grant") current.add(role);
        else current.delete(role);
      }
      grants.set(fn, current);
    }
  }
}
const clientCallable = (fn: string) => ["public", "anon", "authenticated"].some((role) => grants.get(fn)?.has(role));

describe("avatar object names in client-executable RPCs", () => {
  it("only the caller's own profile and upload functions, and boolean policy helpers, touch them", () => {
    const touching = [...bodies]
      .filter(([, body]) => /object_?name|rps_profile_record|'[^']*',\s*\w+\.avatar_path/i.test(body))
      .map(([name]) => name)
      .filter(clientCallable);
    expect(touching.sort()).toEqual([
      "rps_abandon_avatar_upload",
      "rps_avatar_can_delete",
      "rps_avatar_can_insert",
      "rps_avatar_can_read",
      "rps_avatar_can_read_shared",
      "rps_begin_avatar_upload",
      "rps_cleanup_my_avatars",
      "rps_commit_avatar_upload",
      "rps_get_my_profile",
      "rps_remove_my_avatar",
      "rps_update_my_profile",
    ]);
  });

  it.each(["rps_get_online_players", "rps_get_online_leaderboard"])("%s returns an avatar key instead", (fn) => {
    const body = bodies.get(fn)!;
    expect(clientCallable(fn)).toBe(true);
    expect(body).toContain("'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end");
    expect(body.match(/avatar_path/g)).toHaveLength(1); // the null check above
    expect(body).not.toContain("avatarObjectName");
  });

  it("resolves keys to object names for service_role only", () => {
    expect([...grants.get("rps_get_avatar_object_names")!]).toEqual(["service_role"]);
    expect([...grants.get("rps_avatar_key")!]).toEqual([]);
  });

  it("documents a Presence rollback that keeps the avatar protection", () => {
    const sql = readFileSync(join(DIR, "20261219000000_ws09_online_presence.sql"), "utf8").replace(/\r/g, "");
    const rollback = sql.slice(sql.indexOf("-- ROLLBACK (manual"));
    const statements = rollback.split("\n").filter((line) => /^--\s+(create|alter|grant|revoke|drop) /i.test(line));
    expect(statements).toHaveLength(7);
    expect(statements.filter((line) => !/^--   drop (policy|function|index) /.test(line))).toEqual([]);
    expect(statements.join("\n")).not.toMatch(/avatar|leaderboard/);
    expect(rollback).toContain("Never restore rps_get_online_leaderboard");
  });

  it("changes nothing else in the WS-08 leaderboard function", () => {
    const body = (file: string) => {
      const { sql } = MIGRATIONS.find((m) => m.file.startsWith(file))!;
      const start = sql.indexOf("function public.rps_get_online_leaderboard(p_page");
      return sql.slice(start, sql.indexOf("$$;", start));
    };
    const original = body("20261216010000");
    expect(original).toContain("'avatarObjectName', u.avatar_path,");
    expect(body("20261219000000")).toBe(
      original.replace(
        "'avatarObjectName', u.avatar_path,",
        "'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end,",
      ),
    );
  });
});

describe("signed-in leaderboard after the WS-09 migration", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "server-secret");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("still returns signed avatars, resolved from avatar keys on the server", async () => {
    const avatarKey = "dddddddd-0000-4000-8000-000000000004";
    const name = "v1/cccccccc-0000-4000-8000-000000000003";
    admin.names = [{ avatarKey, objectName: name }];
    const stats = { wins: 10, draws: 0, losses: 0, eligibleMatches: 10, winRate: 100 };
    const record: LeaderboardRecord = {
      page: 1,
      pageSize: 25,
      totalRankedPlayers: 2,
      totalPages: 1,
      entries: [
        { rank: 1, displayName: "Ann", avatarKey, ...stats },
        { rank: 1, displayName: "Bo", avatarKey: null, ...stats },
      ],
      currentPlayer: { rank: 1, ...stats },
    };
    const createSignedUrls = async (names: string[]) => ({
      data: names.map((path) => ({ error: null, path, signedUrl: `https://storage.example/${path}?token=t` })),
      error: null,
    });
    const supabase = { storage: { from: () => ({ createSignedUrls }) } } as unknown as ServerSupabase;

    const view = await toLeaderboardView(supabase, { ok: true, data: record });
    if (!view.ok) throw new Error("unexpected error");
    expect(view.data.entries.map((e) => e.avatarUrl)).toEqual([`https://storage.example/${name}?token=t`, null]);
    expect(JSON.stringify(view)).not.toMatch(/avatarKey|ObjectName|dddddddd/);
    expect(admin.calls).toEqual([{ fn: "rps_get_avatar_object_names", args: { p_avatar_keys: [avatarKey] } }]);
  });
});
