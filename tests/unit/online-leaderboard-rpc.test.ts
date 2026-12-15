import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { ONLINE_ERRORS, toOnlineErrorCode } from "@/features/online/errors";
import {
  LEADERBOARD_DEFAULT_PAGE_SIZE,
  LEADERBOARD_MAX_PAGE_SIZE,
  type LeaderboardEntryRecord,
  type LeaderboardPlayerRecord,
  type LeaderboardRecord,
} from "@/features/online/server-api";

// These tests pin the contract between the migration and the application: the record types below, the error codes,
// and the migration's signature, bounds and fields. The WP-04 wrapper and route are tested in online-leaderboard-api.

// Complete fixtures: `satisfies Required<...>` makes the compiler reject a missing or an extra field, so the key lists
// below always match the TypeScript contract exactly.
const entry = {
  rank: 2,
  displayName: "Bo",
  avatarObjectName: "v1/3f6e2a1c-8b7d-4e5f-9a0b-1c2d3e4f5a6b",
  wins: 20,
  draws: 4,
  losses: 2,
  eligibleMatches: 26,
  winRate: 90.9,
} satisfies Required<Omit<LeaderboardEntryRecord, "avatarKey">>; // WS-09 replaces avatarObjectName by avatarKey
const currentPlayer = {
  rank: null,
  wins: 3,
  draws: 1,
  losses: 2,
  eligibleMatches: 6,
  winRate: 60,
} satisfies Required<LeaderboardPlayerRecord>;
const record = {
  page: 1,
  pageSize: 25,
  totalRankedPlayers: 1,
  totalPages: 1,
  entries: [entry],
  currentPlayer,
} satisfies Required<LeaderboardRecord>;

const MIGRATION = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261216010000_ws08_online_leaderboard.sql"),
  "utf8",
);
/** The function body only (between the function's $$ delimiters). */
const BODY = MIGRATION.slice(
  MIGRATION.indexOf("create function public.rps_get_online_leaderboard"),
  MIGRATION.indexOf("$$;", MIGRATION.indexOf("create function public.rps_get_online_leaderboard")),
);
/** Every camelCase JSON key the function builds: `'key', value` pairs inside jsonb_build_object(...). */
const SQL_KEYS = new Set([...BODY.matchAll(/'([a-z][A-Za-z]*)',\s/g)].map((m) => m[1]));

describe("WS-08 rps_get_online_leaderboard application contract", () => {
  it("takes only the page arguments: no user identifier can be sent", () => {
    expect(MIGRATION).toContain(
      "create function public.rps_get_online_leaderboard(p_page integer default 1, p_page_size integer default 25)",
    );
  });

  it("keeps the approved page-size bounds (default 25, maximum 50)", () => {
    expect(LEADERBOARD_DEFAULT_PAGE_SIZE).toBe(25);
    expect(LEADERBOARD_MAX_PAGE_SIZE).toBe(50);
  });

  it.each([
    ["NOT_AUTHENTICATED", "NOT_AUTHENTICATED", 401],
    ["IDENTITY_NOT_MAPPED", "IDENTITY_NOT_MAPPED", 403],
    ["INVALID_LEADERBOARD_PAGE", "INVALID_LEADERBOARD_PAGE", 400],
    ["INVALID_LEADERBOARD_PAGE_SIZE", "INVALID_LEADERBOARD_PAGE_SIZE", 400],
    [" INVALID_LEADERBOARD_PAGE_SIZE ", "INVALID_LEADERBOARD_PAGE_SIZE", 400],
    ["column m.winner_seat does not exist", "SERVER_ERROR", 500],
  ] as const)("maps database error %j to %s (HTTP %i) without detail", (message, code, status) => {
    expect(toOnlineErrorCode(message)).toBe(code);
    expect(ONLINE_ERRORS[code]).toBe(status);
  });

  it("knows every error the function raises as an application error code", () => {
    const raised = [...BODY.matchAll(/raise exception '([A-Z_]+)'/g)].map((m) => m[1]);
    expect(raised.sort()).toEqual(["INVALID_LEADERBOARD_PAGE", "INVALID_LEADERBOARD_PAGE_SIZE"]);
    // rps_require_user() raises these two for unauthenticated and unmapped callers.
    for (const code of [...raised, "NOT_AUTHENTICATED", "IDENTITY_NOT_MAPPED"]) {
      expect(toOnlineErrorCode(code)).toBe(code);
    }
  });
});

describe("WS-08 migration matches the TypeScript contract", () => {
  it("builds exactly the approved camelCase fields and nothing else", () => {
    const expected = new Set([...Object.keys(record), ...Object.keys(entry), ...Object.keys(currentPlayer)]);
    expect([...SQL_KEYS].sort()).toEqual([...expected].sort());
  });

  it("returns no identifier, pagination key or rejected field", () => {
    for (const forbidden of ["isCurrentPlayer", "rpsUserId", "userId", "authUserId", "matchId", "id", "email"]) {
      expect(SQL_KEYS.has(forbidden)).toBe(false);
    }
    // rps_users.id orders tied players only; it is never put into the JSON or the rank() window.
    expect(BODY).not.toMatch(/'[a-zA-Z]+',\s*(?:p|r|u|s)\.(?:rps_user_)?id\b/);
    expect(BODY).toMatch(/rank\(\) over \(order by s\.wins desc, s\.draws desc, s\.losses asc\)/);
  });

  it("uses the same page-size bounds as the application", () => {
    expect(BODY).toContain(`p_page_size integer default ${LEADERBOARD_DEFAULT_PAGE_SIZE}`);
    expect(BODY).toContain(`p_page_size > ${LEADERBOARD_MAX_PAGE_SIZE}`);
    expect(BODY).toContain("p_page integer default 1");
    expect(BODY).toContain("raise exception 'INVALID_LEADERBOARD_PAGE';");
    expect(BODY).toContain("raise exception 'INVALID_LEADERBOARD_PAGE_SIZE';");
  });

  it("derives the caller from the session and grants EXECUTE to authenticated only", () => {
    expect(BODY).toContain("public.rps_require_user()");
    expect(BODY).toMatch(/security definer\s+set search_path = ''/);
    expect(MIGRATION).toContain(
      "revoke execute on function public.rps_get_online_leaderboard(integer, integer) from public, anon, authenticated;",
    );
    expect(MIGRATION).toContain(
      "grant execute on function public.rps_get_online_leaderboard(integer, integer) to authenticated;",
    );
    expect(MIGRATION).not.toMatch(/grant execute on function public\.rps_get_online_leaderboard[^;]*\banon\b/);
  });
});

describe("public (guest) leaderboard migration", () => {
  const PUBLIC = readFileSync(resolve(process.cwd(), "supabase/migrations/20261218000000_public_leaderboard.sql"), "utf8");
  const start = PUBLIC.indexOf("create function public.rps_get_public_leaderboard");
  const PUBLIC_BODY = PUBLIC.slice(start, PUBLIC.indexOf("$$;", start));
  const ranking = (sql: string) =>
    sql.slice(sql.indexOf("with valid_matches as ("), sql.indexOf("(select count(*) from ranked)")).replace(/\r/g, "");

  it("uses exactly the ranking of rps_get_online_leaderboard", () => {
    expect(ranking(PUBLIC_BODY).length).toBeGreaterThan(500);
    expect(ranking(PUBLIC_BODY)).toBe(ranking(BODY));
  });

  it("returns only public fields: no caller, avatar object name or identifier", () => {
    const keys = [...PUBLIC_BODY.matchAll(/'([a-z][A-Za-z]*)',\s/g)].map((m) => m[1]).sort();
    expect(keys).toEqual(
      ["displayName", "draws", "eligibleMatches", "entries", "losses", "page", "pageSize", "rank", "totalPages", "totalRankedPlayers", "winRate", "wins"],
    );
    expect(PUBLIC_BODY).not.toMatch(/avatar|currentPlayer|rps_require_user/);
  });

  it("is granted to anon only and leaves the signed-in function's grants alone", () => {
    const grants = [...PUBLIC.matchAll(/^grant [^;]+;/gm)].map((m) => m[0]);
    expect(grants).toEqual(["grant execute on function public.rps_get_public_leaderboard(integer, integer) to anon;"]);
  });
});
