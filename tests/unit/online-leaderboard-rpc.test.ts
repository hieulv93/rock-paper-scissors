import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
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

/**
 * F-01, PO Ranking policy 2026-12-21: Quick Match is the Ranked Mode, Private Room the Casual Mode. These checks read the
 * definitions in effect after every migration (the last CREATE of each function). They pin the SQL text only; the
 * behaviour against a database is verified by supabase/tests/ranking_result_verification.sql and ws08_verification.sql.
 */
describe("F-01 Ranked Mode: the leaderboard counts completed Quick Matches only", () => {
  const DIR = resolve(process.cwd(), "supabase/migrations");
  const FILES = readdirSync(DIR).filter((file) => /^\d{14}_.*\.sql$/.test(file)).sort();
  const sqlOf = (file: string) => readFileSync(join(DIR, file), "utf8").replace(/\r/g, "");
  /** The function's full definition (from CREATE to the closing $$;) as written in one migration, or null. */
  const definitionIn = (sql: string, fn: string) => {
    const start = sql.search(new RegExp(`^create (?:or replace )?function public\\.${fn}\\(`, "m"));
    return start < 0 ? null : sql.slice(start, sql.indexOf("$$;", start) + 3);
  };
  /** Every migration that defines the function, oldest first. */
  const history = (fn: string) =>
    FILES.flatMap((file) => {
      const definition = definitionIn(sqlOf(file), fn);
      return definition ? [{ file, definition }] : [];
    });
  const current = (fn: string) => history(fn).at(-1)!;
  const previous = (fn: string) => history(fn).at(-2)!;
  const FILTER = "      and m.source_type = 'quick_match'                -- Ranked Mode only: Quick Match (PO 2026-12-21)\n";
  const ANCHOR = "    where m.status = 'completed'\n";
  const cte = (definition: string) =>
    definition.slice(definition.indexOf("with valid_matches as ("), definition.indexOf("page_rows as ("));

  const online = current("rps_get_online_leaderboard");
  const guest = current("rps_get_public_leaderboard");

  it("both functions are last defined by the F-01 migration", () => {
    expect(online.file).toBe("20261227000000_ranked_quick_match_leaderboard.sql");
    expect(guest.file).toBe("20261227000000_ranked_quick_match_leaderboard.sql");
  });

  it("counts only completed Quick Matches with exactly two distinct players in seats 1 and 2 (AC-01 to AC-05, AC-09)", () => {
    for (const { definition } of [online, guest]) {
      const valid = definition.slice(definition.indexOf("with valid_matches as ("), definition.indexOf("stats as ("));
      expect(valid).toContain(ANCHOR + FILTER + "      and m.completed_at is not null\n");
      expect(valid).toContain("and (m.winner_seat is null or m.winner_seat in (1, 2))");
      expect(valid).toMatch(
        /having count\(\*\) = 2\s+and count\(distinct mp\.rps_user_id\) = 2\s+and count\(distinct mp\.seat\) = 2\s+and bool_and\(mp\.seat in \(1, 2\)\)/,
      );
      // No other source is ever let in: Private Room, Direct Challenge and anything later stay outside the ranking.
      expect(definition.match(/source_type/g)).toHaveLength(1);
      expect(definition).not.toMatch(/'private_room'|'direct_challenge'/);
    }
  });

  it("keeps W/D/L, the threshold of 10 and the ranking order Wins, Draws, then Losses (AC-06 to AC-08)", () => {
    for (const { definition } of [online, guest]) {
      expect(definition).toContain("count(*) filter (where v.winner_seat = mp.seat)                                as wins");
      expect(definition).toContain("count(*) filter (where v.winner_seat is null)                                  as draws");
      expect(definition).toContain(
        "count(*) filter (where v.winner_seat is not null and v.winner_seat <> mp.seat) as losses",
      );
      expect(definition).toContain("where s.wins + s.draws + s.losses >= 10");
      // Losses ASC once Wins and Draws are equal is the approved W-L DESC; rank() gives competition ranking.
      expect(definition).toContain("rank() over (order by s.wins desc, s.draws desc, s.losses asc) as player_rank");
      expect(definition).toContain("order by r.wins desc, r.draws desc, r.losses asc, r.rps_user_id");
      expect(definition).toContain("order by p.wins desc, p.draws desc, p.losses asc, p.rps_user_id)");
      expect(definition).not.toMatch(/order by[^\n]*win_?rate/i);
    }
  });

  it("applies the same Ranked filtering and ranking in the guest and signed-in functions (AC-10)", () => {
    expect(cte(guest.definition).length).toBeGreaterThan(500);
    expect(cte(guest.definition)).toBe(cte(online.definition));
  });

  it("changes nothing but that one condition, so WS-09's avatarKey and the guest output stay (AC-11)", () => {
    const before = previous("rps_get_online_leaderboard");
    expect(before.file).toBe("20261219000000_ws09_online_presence.sql");
    expect(online.definition).toBe(before.definition.replace(ANCHOR, ANCHOR + FILTER));
    expect(online.definition).toContain(
      "'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end,",
    );
    expect(online.definition).not.toContain("avatarObjectName");

    const guestBefore = previous("rps_get_public_leaderboard");
    expect(guestBefore.file).toBe("20261218000000_public_leaderboard.sql");
    expect(guest.definition).toBe(
      guestBefore.definition
        .replace("create function public.rps_get_public_leaderboard(", "create or replace function public.rps_get_public_leaderboard(")
        .replace(ANCHOR, ANCHOR + FILTER),
    );
  });

  it("is forward-only and leaves grants, tables and data alone", () => {
    const sql = sqlOf("20261227000000_ranked_quick_match_leaderboard.sql");
    const code = sql.replace(/--.*$/gm, "");
    expect(code).not.toMatch(/^\s*(grant|revoke|alter|drop|insert|update|delete|truncate)\b/im);
    expect(code).not.toMatch(/create (table|index|policy|trigger)/i);
    expect([...code.matchAll(/create or replace function public\.(\w+)/g)].map((m) => m[1])).toEqual([
      "rps_get_online_leaderboard",
      "rps_get_public_leaderboard",
    ]);
    expect(code.match(/^begin;$/gm)).toHaveLength(1);
    expect(code.match(/^commit;$/gm)).toHaveLength(1);
  });
});
