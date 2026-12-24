import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

type RpcResult = { data: unknown; error: { message: string; code?: string } | null };

const fake = vi.hoisted(() => ({
  configured: true,
  exchangeError: null as null | { message: string },
  rpc: vi.fn<(fn: string, args?: Record<string, unknown>) => Promise<RpcResult>>(),
  exchangeCodeForSession: vi.fn(),
  signOut: vi.fn(),
}));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () =>
    fake.configured
      ? {
          rpc: fake.rpc,
          auth: { exchangeCodeForSession: fake.exchangeCodeForSession, signOut: fake.signOut },
        }
      : null,
}));

import { GET as callback } from "@/app/auth/callback/route";
import { POST as signOutRoute } from "@/app/auth/sign-out/route";
import { POST as createRoom } from "@/app/api/online/rooms/route";
import { POST as joinRoom } from "@/app/api/online/rooms/join/route";
import { GET as roomState } from "@/app/api/online/rooms/[roomId]/route";
import { GET as roomMatch, POST as startMatch } from "@/app/api/online/rooms/[roomId]/match/route";
import { GET as matchState } from "@/app/api/online/matches/[matchId]/route";
import { POST as submitMove } from "@/app/api/online/matches/[matchId]/moves/route";
import { GET as rematchState, POST as changeRematch } from "@/app/api/online/matches/[matchId]/rematch/route";
import { POST as leaveRoomRoute } from "@/app/api/online/rooms/[roomId]/leave/route";
import { safeNextPath, parseAuthErrorCode } from "@/features/online/redirect";
import { normalizeJoinCode, isRoomId } from "@/features/online/room-code";
import { toOnlineErrorCode } from "@/features/online/errors";
import { getSupabasePublicConfig } from "@/features/online/config";
import { config as proxyConfig, proxy } from "@/proxy";

const ORIGIN = "http://localhost:3000";
const ROOM_ID = "11111111-2222-4333-8444-555555555555";
const room = {
  roomId: ROOM_ID,
  joinCode: "ABCD2345",
  status: "waiting",
  stateVersion: 1,
  createdAt: "2026-12-10T00:00:00Z",
  updatedAt: "2026-12-10T00:00:00Z",
  viewerSeat: 1,
  members: [{ seat: 1, isViewer: true, joinedAt: "2026-12-10T00:00:00Z" }],
};

function get(path: string) {
  return new NextRequest(`${ORIGIN}${path}`);
}

function post(path: string, body?: unknown, origin: string | null = ORIGIN) {
  const headers = new Headers({ "content-type": "application/json", host: new URL(ORIGIN).host });
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}

function location(response: Response) {
  const value = response.headers.get("location");
  if (!value) return null;
  const url = new URL(value, ORIGIN);
  return url.pathname + url.search;
}

function ctx(roomId: string) {
  return { params: Promise.resolve({ roomId }) } as RouteContext<"/api/online/rooms/[roomId]">;
}

beforeEach(() => {
  fake.configured = true;
  fake.rpc.mockReset();
  fake.exchangeCodeForSession.mockReset().mockImplementation(async () => ({ error: fake.exchangeError }));
  fake.signOut.mockReset().mockResolvedValue({ error: null });
  fake.exchangeError = null;
});

describe("WS-01 OAuth callback", () => {
  it("exchanges the code, resolves the RPS identity once and redirects to the Online home", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });

    const response = await callback(get("/auth/callback?code=one-time-code&next=/online"));

    expect(fake.exchangeCodeForSession).toHaveBeenCalledExactlyOnceWith("one-time-code");
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_resolve_identity", undefined);
    expect(response.status).toBe(303);
    expect(location(response)).toBe("/online");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(fake.signOut).not.toHaveBeenCalled();
  });

  it("treats a provider access_denied as a cancelled login without exchanging anything", async () => {
    const response = await callback(get("/auth/callback?error=access_denied&error_description=User+cancelled"));
    expect(location(response)).toBe("/online?auth_error=cancelled");
    expect(fake.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("never echoes provider error text into the redirect", async () => {
    const response = await callback(get("/auth/callback?error=server_error&error_description=%3Cscript%3E"));
    expect(location(response)).toBe("/online?auth_error=provider_error");
  });

  it.each([
    ["identity guard rejection while linking", "Error+creating+identity"],
    ["provider account without an email", "Error+getting+user+email+from+external+provider"],
  ])("Supabase %s stays the generic provider_error (same machine fields; text never read)", async (_case, text) => {
    const response = await callback(
      get(`/auth/callback?error=server_error&error_code=unexpected_failure&error_description=${text}`),
    );
    expect(location(response)).toBe("/online?auth_error=provider_error");
    expect(fake.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it("rejects a missing code and a failed exchange", async () => {
    expect(location(await callback(get("/auth/callback")))).toBe("/online?auth_error=missing_code");
    fake.exchangeError = { message: "invalid grant" };
    expect(location(await callback(get("/auth/callback?code=stale")))).toBe("/online?auth_error=exchange_failed");
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["IDENTITY_COLLISION", "identity_collision"],
    ["UNLINKED_IDENTITY", "unlinked_identity"],
    ["UNSUPPORTED_PROVIDER", "unsupported_provider"],
    ["something internal", "identity_error"],
  ])("PD-12: identity failure %s signs the session out and reports %s", async (dbError, code) => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: dbError } });

    const response = await callback(get("/auth/callback?code=c"));

    expect(fake.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(location(response)).toBe(`/online?auth_error=${code}`);
  });

  it("blocks open redirects through the next parameter", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    for (const next of ["https://evil.example", "//evil.example", "/\\evil.example", "/", "/api/online/rooms"]) {
      const response = await callback(get(`/auth/callback?code=c&next=${encodeURIComponent(next)}`));
      expect(location(response)).toBe("/online");
    }
  });

  it("reports not_configured when Supabase settings are absent", async () => {
    fake.configured = false;
    expect(location(await callback(get("/auth/callback?code=c")))).toBe("/online?auth_error=not_configured");
  });

  it("redirects with a relative Location, so LAN and localhost browsers stay on their own origin (never 0.0.0.0)", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    for (const origin of ["http://localhost:3000", "http://192.168.110.169:3000", "http://0.0.0.0:3000"]) {
      const success = await callback(new NextRequest(`${origin}/auth/callback?code=c`));
      expect(success.headers.get("location")).toBe("/online");
      const failure = await callback(new NextRequest(`${origin}/auth/callback`));
      expect(failure.headers.get("location")).toBe("/online?auth_error=missing_code");
    }
  });

  it("returns to the validated path from the callback cookie and clears the cookie", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    const request = new NextRequest(`${ORIGIN}/auth/callback?code=c`, {
      headers: { cookie: `rps_auth_next=${encodeURIComponent(`/online/room/${ROOM_ID}`)}` },
    });

    const response = await callback(request);

    expect(location(response)).toBe(`/online/room/${ROOM_ID}`);
    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("rps_auth_next=;");
    expect(setCookie).toContain("Path=/auth/callback");
    expect(setCookie).toMatch(/Max-Age=0/i);
  });

  it("Admin Dashboard: a sign-in started from /admin returns to /admin (cookie and legacy next), with its period", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    for (const next of ["/admin", "/admin?range=30d"]) {
      const request = new NextRequest(`${ORIGIN}/auth/callback?code=c`, {
        headers: { cookie: `rps_auth_next=${encodeURIComponent(next)}` },
      });
      expect(location(await callback(request))).toBe(next);
      expect(location(await callback(get(`/auth/callback?code=c&next=${encodeURIComponent(next)}`)))).toBe(next);
    }
  });

  it("Admin Dashboard: look-alike and smuggled /admin paths are still refused", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    for (const next of ["/administrator", "/admin-panel", "//admin", "/\\admin", "https://evil.example/admin", "/admin\u0000"]) {
      const request = new NextRequest(`${ORIGIN}/auth/callback?code=c`, {
        headers: { cookie: `rps_auth_next=${encodeURIComponent(next)}` },
      });
      expect(location(await callback(request))).toBe("/online");
    }
  });

  it("Admin Dashboard: a failed sign-in from /admin never reaches /admin", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "IDENTITY_COLLISION" } });
    const request = new NextRequest(`${ORIGIN}/auth/callback?code=c`, { headers: { cookie: "rps_auth_next=%2Fadmin" } });
    expect(location(await callback(request))).toBe("/online?auth_error=identity_collision");
  });

  it("rejects an unsafe return path from the callback cookie", async () => {
    fake.rpc.mockResolvedValue({ data: "rps-user-1", error: null });
    for (const next of ["https://evil.example", "//evil.example", "/api/online/rooms"]) {
      const request = new NextRequest(`${ORIGIN}/auth/callback?code=c`, {
        headers: { cookie: `rps_auth_next=${encodeURIComponent(next)}` },
      });
      expect(location(await callback(request))).toBe("/online");
    }
  });
});

describe("WS-01 sign-out", () => {
  it("signs out this browser session and returns to the Online home", async () => {
    const response = await signOutRoute(post("/auth/sign-out"));
    expect(fake.signOut).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/online");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("rejects cross-site sign-out requests", async () => {
    expect((await signOutRoute(post("/auth/sign-out", undefined, "https://evil.example"))).status).toBe(403);
    expect((await signOutRoute(post("/auth/sign-out", undefined, null))).status).toBe(403);
    expect(fake.signOut).not.toHaveBeenCalled();
  });
});

describe("WS-02 room API", () => {
  it("creates a room for the session user; the request body cannot choose the creator", async () => {
    fake.rpc.mockResolvedValue({ data: room, error: null });

    const response = await createRoom(post("/api/online/rooms", { rpsUserId: "spoofed", seat: 2 }));

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ room });
    // No format in the body: a Single Round room, created exactly as before WS-04 (database default format).
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_create_private_room", undefined);
  });

  it.each([
    ["single", undefined],
    ["best_of_3", { p_match_format: "best_of_3" }],
    ["best_of_5", { p_match_format: "best_of_5" }],
  ])("WS-04: creates a %s room with the creator's chosen format", async (matchFormat, args) => {
    fake.rpc.mockResolvedValue({ data: { ...room, matchFormat }, error: null });
    const response = await createRoom(post("/api/online/rooms", { matchFormat, rpsUserId: "spoofed" }));
    expect(response.status).toBe(201);
    // Single Round uses the database default, so it also works before the WS-04 migration.
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_create_private_room", args);
  });

  it("WS-04: rejects an unknown match format before the database; an empty body is Single Round", async () => {
    for (const matchFormat of ["best_of_7", "endless", 3, null]) {
      const response = await createRoom(post("/api/online/rooms", { matchFormat }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "INVALID_MATCH_FORMAT" } });
    }
    expect(fake.rpc).not.toHaveBeenCalled();

    fake.rpc.mockResolvedValue({ data: room, error: null });
    expect((await createRoom(post("/api/online/rooms"))).status).toBe(201);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_create_private_room", undefined);
  });

  it("joins with a normalized code and passes only the code to the database", async () => {
    fake.rpc.mockResolvedValue({ data: { ...room, status: "full" }, error: null });

    const response = await joinRoom(post("/api/online/rooms/join", { code: " abcd-2345 ", rpsUserId: "spoofed" }));

    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_join_private_room", { p_code: "ABCD2345" });
  });

  it("PR-07: a request with a room ID goes only to the checked Rejoin, never to a join by the code", async () => {
    const rejoin = (roomId: unknown) => joinRoom(post("/api/online/rooms/join", { code: "54321", roomId, rpsUserId: "spoofed" }));
    fake.rpc.mockResolvedValue({ data: { ...room, status: "full" }, error: null });
    expect((await rejoin(ROOM_ID)).status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_rejoin_private_room", { p_room_id: ROOM_ID, p_code: "54321" });

    // Refused: the room is over or its code belongs to another room; not this player's room; no such function yet.
    for (const [answer, status, code] of [
      [{ data: null, error: { code: "P0001", message: "ROOM_CLOSED" } }, 409, "ROOM_CLOSED"],
      [{ data: { error: "ROOM_CLOSED" }, error: null }, 409, "ROOM_CLOSED"],
      [{ data: null, error: { code: "P0001", message: "ROOM_NOT_FOUND" } }, 404, "ROOM_NOT_FOUND"],
      [{ data: null, error: { code: "PGRST202", message: "x" } }, 500, "SERVER_ERROR"],
    ] as const) {
      fake.rpc.mockResolvedValue(answer);
      const response = await rejoin(ROOM_ID);
      expect([response.status, await response.json()]).toEqual([status, { error: { code } }]);
    }
    expect(fake.rpc.mock.calls.every(([fn]) => fn === "rps_rejoin_private_room")).toBe(true);

    fake.rpc.mockClear();
    for (const roomId of [null, "", "not-a-uuid", 5]) {
      const response = await rejoin(roomId);
      expect([response.status, await response.json()]).toEqual([400, { error: { code: "INVALID_ROOM_ID" } }]);
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed join codes before reaching the database", async () => {
    for (const body of [{ code: "ABC" }, { code: "ABCD234O" }, { code: 12345678 }, {}, "not json"]) {
      const response = await joinRoom(post("/api/online/rooms/join", body));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "INVALID_CODE" } });
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([
    [{ message: "ROOM_FULL", code: "P0001" }, 409, "ROOM_FULL"],
    [{ message: "ROOM_NOT_FOUND", code: "P0001" }, 404, "ROOM_NOT_FOUND"],
    [{ message: "IDENTITY_NOT_MAPPED", code: "P0001" }, 403, "IDENTITY_NOT_MAPPED"],
    [{ message: "permission denied for function rps_join_private_room", code: "42501" }, 401, "NOT_AUTHENTICATED"],
    [{ message: 'relation "x" does not exist', code: "42P01" }, 500, "SERVER_ERROR"],
  ])("maps database error %j to HTTP %i / %s without leaking detail", async (error, status, code) => {
    fake.rpc.mockResolvedValue({ data: null, error });

    const response = await joinRoom(post("/api/online/rooms/join", { code: "ABCD2345" }));

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
  });

  it("returns room state only through the membership-checked function", async () => {
    fake.rpc.mockResolvedValue({ data: room, error: null });
    const response = await roomState(get(`/api/online/rooms/${ROOM_ID}`), ctx(ROOM_ID));
    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_get_room_state", { p_room_id: ROOM_ID });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("gives non-members the same answer as a missing room", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "ROOM_NOT_FOUND", code: "P0001" } });
    const response = await roomState(get(`/api/online/rooms/${ROOM_ID}`), ctx(ROOM_ID));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "ROOM_NOT_FOUND" } });
  });

  it("rejects malformed room ids and cross-site mutations", async () => {
    expect((await roomState(get("/api/online/rooms/not-a-uuid"), ctx("not-a-uuid"))).status).toBe(400);
    expect((await createRoom(post("/api/online/rooms", {}, "https://evil.example"))).status).toBe(403);
    expect((await joinRoom(post("/api/online/rooms/join", { code: "ABCD2345" }, null))).status).toBe(403);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("reports NOT_CONFIGURED (503) when Online is not configured", async () => {
    fake.configured = false;
    expect((await createRoom(post("/api/online/rooms"))).status).toBe(503);
  });
});

describe("WS-03A match routes", () => {
  const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
  const match = {
    matchId: MATCH_ID,
    sourceType: "private_room",
    roomId: ROOM_ID,
    status: "in_progress",
    stateVersion: 1,
    viewerSeat: 1,
    players: [
      { seat: 1, isViewer: true },
      { seat: 2, isViewer: false },
    ],
    viewerMoveSubmitted: false,
    opponentMoveSubmitted: false,
    moves: null,
    winnerSeat: null,
    createdAt: "2026-12-10T00:00:00Z",
    startedAt: "2026-12-10T00:00:00Z",
    completedAt: null,
  };
  const roomCtx = (roomId: string) =>
    ({ params: Promise.resolve({ roomId }) }) as RouteContext<"/api/online/rooms/[roomId]/match">;
  const matchCtx = (matchId: string) =>
    ({ params: Promise.resolve({ matchId }) }) as RouteContext<"/api/online/matches/[matchId]">;

  it("starts a match passing only the room id to the database", async () => {
    fake.rpc.mockResolvedValue({ data: match, error: null });
    const response = await startMatch(
      post(`/api/online/rooms/${ROOM_ID}/match`, { rpsUserId: "spoofed", seat: 2 }),
      roomCtx(ROOM_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ match });
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_start_match", { p_room_id: ROOM_ID });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it.each([
    ["ROOM_NOT_FULL", 409],
    ["ROOM_NOT_FOUND", 404],
  ])("maps start error %s to HTTP %i", async (code, status) => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: code, code: "P0001" } });
    const response = await startMatch(post(`/api/online/rooms/${ROOM_ID}/match`), roomCtx(ROOM_ID));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
  });

  it("rejects cross-site and malformed start requests before the database", async () => {
    expect((await startMatch(post(`/api/online/rooms/${ROOM_ID}/match`, {}, "https://evil.example"), roomCtx(ROOM_ID))).status).toBe(403);
    expect((await startMatch(post("/api/online/rooms/x/match"), roomCtx("x"))).status).toBe(400);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("reads match state only through the participant-checked function", async () => {
    fake.rpc.mockResolvedValue({ data: match, error: null });
    const response = await matchState(get(`/api/online/matches/${MATCH_ID}`), matchCtx(MATCH_ID));
    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_get_match_state", { p_match_id: MATCH_ID });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("gives non-participants the same answer as a missing match and rejects malformed ids", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { message: "MATCH_NOT_FOUND", code: "P0001" } });
    const response = await matchState(get(`/api/online/matches/${MATCH_ID}`), matchCtx(MATCH_ID));
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: { code: "MATCH_NOT_FOUND" } });

    fake.rpc.mockClear();
    const bad = await matchState(get("/api/online/matches/nope"), matchCtx("nope"));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: "INVALID_MATCH_ID" } });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  describe("WS-03C room match recovery", () => {
    it("returns the room's existing match through the member-checked function", async () => {
      const completed = { ...match, status: "completed", stateVersion: 3, winnerSeat: 2 };
      fake.rpc.mockResolvedValue({ data: completed, error: null });
      const response = await roomMatch(get(`/api/online/rooms/${ROOM_ID}/match`), roomCtx(ROOM_ID));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ match: completed });
      expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_get_room_match", { p_room_id: ROOM_ID });
      expect(response.headers.get("cache-control")).toContain("no-store");
    });

    it("returns { match: null } when the room has no match yet (and never starts one)", async () => {
      fake.rpc.mockResolvedValue({ data: null, error: null });
      const response = await roomMatch(get(`/api/online/rooms/${ROOM_ID}/match`), roomCtx(ROOM_ID));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ match: null });
      expect(fake.rpc).not.toHaveBeenCalledWith("rps_start_match", expect.anything());
    });

    it("gives non-members ROOM_NOT_FOUND and rejects malformed ids", async () => {
      fake.rpc.mockResolvedValue({ data: null, error: { message: "ROOM_NOT_FOUND", code: "P0001" } });
      const response = await roomMatch(get(`/api/online/rooms/${ROOM_ID}/match`), roomCtx(ROOM_ID));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: { code: "ROOM_NOT_FOUND" } });

      fake.rpc.mockClear();
      expect((await roomMatch(get("/api/online/rooms/x/match"), roomCtx("x"))).status).toBe(400);
      expect(fake.rpc).not.toHaveBeenCalled();
    });

    it("returns the resolved, completed state from the second submission", async () => {
      const resolved = {
        ...match,
        status: "completed",
        stateVersion: 3,
        viewerSeat: 2,
        viewerMoveSubmitted: true,
        viewerMove: "scissors",
        opponentMoveSubmitted: true,
        moves: [
          { seat: 1, move: "rock" },
          { seat: 2, move: "scissors" },
        ],
        winnerSeat: 1,
      };
      fake.rpc.mockResolvedValue({ data: resolved, error: null });
      const response = await submitMove(
        post(`/api/online/matches/${MATCH_ID}/moves`, { move: "scissors", winnerSeat: 2, status: "completed" }),
        { params: Promise.resolve({ matchId: MATCH_ID }) } as RouteContext<"/api/online/matches/[matchId]/moves">,
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ match: resolved });
      // Client-supplied result fields never reach the database.
      expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "scissors" });
    });
  });

  describe("WS-03B move submission", () => {
    const movesPath = `/api/online/matches/${MATCH_ID}/moves`;
    const movesCtx = (matchId: string) =>
      ({ params: Promise.resolve({ matchId }) }) as RouteContext<"/api/online/matches/[matchId]/moves">;
    const submitted = { ...match, stateVersion: 2, viewerMoveSubmitted: true };

    it("submits a valid move passing only the match id and move, ignoring identity, seat and result fields", async () => {
      fake.rpc.mockResolvedValue({ data: submitted, error: null });
      const response = await submitMove(
        post(movesPath, {
          move: "rock",
          rpsUserId: "spoofed",
          userId: "spoofed",
          seat: 2,
          opponentMove: "scissors",
          winnerSeat: 1,
          status: "completed",
        }),
        movesCtx(MATCH_ID),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ match: submitted });
      expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "rock" });
      expect(response.headers.get("cache-control")).toContain("no-store");
    });

    it.each(["paper", "scissors"])("accepts %s", async (move) => {
      fake.rpc.mockResolvedValue({ data: submitted, error: null });
      expect((await submitMove(post(movesPath, { move }), movesCtx(MATCH_ID))).status).toBe(200);
      expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: move });
    });

    it("WS-04: passes the round number when given and rejects invalid rounds before the database", async () => {
      fake.rpc.mockResolvedValue({ data: submitted, error: null });
      expect((await submitMove(post(movesPath, { move: "rock", round: 2 }), movesCtx(MATCH_ID))).status).toBe(200);
      expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "rock", p_round: 2 });

      fake.rpc.mockClear();
      // Not a positive integer that JSON / JavaScript represents exactly (2 ** 53 is past Number.MAX_SAFE_INTEGER).
      for (const round of [0, 1.5, "2", null, -1, 2 ** 53, Number.MAX_SAFE_INTEGER + 2, 1e300]) {
        const response = await submitMove(post(movesPath, { move: "rock", round }), movesCtx(MATCH_ID));
        expect(response.status).toBe(409);
        expect(await response.json()).toEqual({ error: { code: "ROUND_NOT_ACTIVE" } });
      }
      expect(fake.rpc).not.toHaveBeenCalled();
    });

    it("WS-04 Tie-break: passes Tie-break round numbers beyond the Main Rounds (no round limit) to the database", async () => {
      fake.rpc.mockResolvedValue({ data: submitted, error: null });
      for (const round of [6, 9, 32767, 32768, 40001, 2_147_483_648, Number.MAX_SAFE_INTEGER]) {
        fake.rpc.mockClear();
        expect((await submitMove(post(movesPath, { move: "paper", round }), movesCtx(MATCH_ID))).status).toBe(200);
        expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "paper", p_round: round });
      }
    });

    it("WS-04: maps ROUND_NOT_ACTIVE from the database to 409", async () => {
      fake.rpc.mockResolvedValue({ data: null, error: { message: "ROUND_NOT_ACTIVE", code: "P0001" } });
      const response = await submitMove(post(movesPath, { move: "rock", round: 1 }), movesCtx(MATCH_ID));
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: { code: "ROUND_NOT_ACTIVE" } });
    });

    it("rejects invalid or missing moves and malformed JSON before the database", async () => {
      for (const body of [{ move: "lizard" }, { move: "Rock" }, { move: " rock" }, { move: 1 }, { move: null }, {}, [], "not json"]) {
        const response = await submitMove(post(movesPath, body), movesCtx(MATCH_ID));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: { code: "INVALID_MOVE" } });
      }
      expect(fake.rpc).not.toHaveBeenCalled();
    });

    it("rejects cross-site, origin-less and malformed-id submissions before the database", async () => {
      expect((await submitMove(post(movesPath, { move: "rock" }, "https://evil.example"), movesCtx(MATCH_ID))).status).toBe(403);
      expect((await submitMove(post(movesPath, { move: "rock" }, null), movesCtx(MATCH_ID))).status).toBe(403);
      const bad = await submitMove(post("/api/online/matches/x/moves", { move: "rock" }), movesCtx("x"));
      expect(bad.status).toBe(400);
      expect(await bad.json()).toEqual({ error: { code: "INVALID_MATCH_ID" } });
      expect(fake.rpc).not.toHaveBeenCalled();
    });

    it.each([
      [{ message: "permission denied for function rps_submit_move", code: "42501" }, 401, "NOT_AUTHENTICATED"],
      [{ message: "IDENTITY_NOT_MAPPED", code: "P0001" }, 403, "IDENTITY_NOT_MAPPED"],
      // Non-participants receive the same answer as a missing match.
      [{ message: "MATCH_NOT_FOUND", code: "P0001" }, 404, "MATCH_NOT_FOUND"],
      [{ message: "MATCH_NOT_ACTIVE", code: "P0001" }, 409, "MATCH_NOT_ACTIVE"],
      [{ message: "INVALID_MOVE", code: "P0001" }, 400, "INVALID_MOVE"],
      [{ message: "MOVE_ALREADY_SUBMITTED", code: "P0001" }, 409, "MOVE_ALREADY_SUBMITTED"],
      [{ message: "MOVE_IMMUTABLE", code: "P0001" }, 500, "SERVER_ERROR"],
      [{ message: 'duplicate key value violates unique constraint "rps_match_moves_pkey"', code: "23505" }, 500, "SERVER_ERROR"],
    ])("maps database error %j to HTTP %i / %s without leaking detail", async (error, status, code) => {
      fake.rpc.mockResolvedValue({ data: null, error });
      const response = await submitMove(post(movesPath, { move: "paper" }), movesCtx(MATCH_ID));
      expect(response.status).toBe(status);
      const text = await response.text();
      expect(JSON.parse(text)).toEqual({ error: { code } });
      expect(text).not.toContain("paper");
    });

    it("passes the hidden database state through unchanged (no moves before completion)", async () => {
      const bothSubmitted = { ...match, stateVersion: 3, viewerMoveSubmitted: true, opponentMoveSubmitted: true };
      fake.rpc.mockResolvedValue({ data: bothSubmitted, error: null });
      const response = await submitMove(post(movesPath, { move: "scissors" }), movesCtx(MATCH_ID));
      const body = await response.json();
      expect(body).toEqual({ match: bothSubmitted });
      expect(body.match.moves).toBeNull();
      expect(body.match.status).toBe("in_progress");
    });
  });
});

describe("Online helpers", () => {
  it("safeNextPath keeps Online paths only", () => {
    expect(safeNextPath(null)).toBe("/online");
    expect(safeNextPath("/online/room/abc")).toBe("/online/room/abc");
    expect(safeNextPath("/online?x=1")).toBe("/online?x=1");
    expect(safeNextPath("/onlinex")).toBe("/online");
    expect(safeNextPath("/online\u0000")).toBe("/online");
  });

  it("safeNextPath also keeps the Admin Dashboard, and nothing that only looks like it", () => {
    expect(safeNextPath("/admin")).toBe("/admin");
    expect(safeNextPath("/admin?range=today")).toBe("/admin?range=today");
    expect(safeNextPath("/admin/")).toBe("/admin/");
    for (const raw of ["/administrator", "/adminx", "//admin", "/\\admin", "/admin\\x", "admin", "https://x.example/admin", "/admin\u001f"]) {
      expect(safeNextPath(raw)).toBe("/online");
    }
  });

  it("parses only known auth error codes", () => {
    expect(parseAuthErrorCode("cancelled")).toBe("cancelled");
    expect(parseAuthErrorCode("<script>")).toBeNull();
  });

  it("normalizes join codes and validates room ids", () => {
    expect(normalizeJoinCode("01234")).toBe("01234");
    expect(normalizeJoinCode("1234")).toBeNull();
    expect(normalizeJoinCode("123456")).toBeNull();
    expect(normalizeJoinCode("1234A")).toBeNull();
    // Rooms from before the numeric codes.
    expect(normalizeJoinCode("abcd 2345")).toBe("ABCD2345");
    expect(normalizeJoinCode("ABCD1234")).toBeNull(); // 1 is excluded from the alphabet
    expect(isRoomId(ROOM_ID)).toBe(true);
    expect(isRoomId("x")).toBe(false);
  });

  it("maps unknown messages to SERVER_ERROR", () => {
    expect(toOnlineErrorCode("ROOM_FULL")).toBe("ROOM_FULL");
    expect(toOnlineErrorCode("duplicate key value violates unique constraint")).toBe("SERVER_ERROR");
    expect(toOnlineErrorCode(undefined)).toBe("SERVER_ERROR");
  });
});

describe("Supabase configuration and proxy", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("reads only public settings and prefers the publishable key", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(getSupabasePublicConfig()).toBeNull();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    expect(getSupabasePublicConfig()).toEqual({ url: "https://example.supabase.co", key: "anon" });
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "publishable";
    expect(getSupabasePublicConfig()?.key).toBe("publishable");
  });

  it("runs only on Online routes, never on Computer Mode", () => {
    // The Admin Dashboard is matched too, so its session is refreshed like Online's; Computer Mode routes never are.
    expect(proxyConfig.matcher).toEqual(["/online/:path*", "/auth/:path*", "/api/online/:path*", "/admin/:path*"]);
    expect(proxyConfig.matcher.some((pattern) => pattern === "/" || pattern.startsWith("/:"))).toBe(false);
  });

  it("passes requests through untouched when Online is not configured", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const response = await proxy(get("/online"));
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});

describe("WS-05 rematch routes", () => {
  const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
  const REQUEST_ID = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
  const path = `/api/online/matches/${MATCH_ID}/rematch`;
  const rematchCtx = (matchId: string) =>
    ({ params: Promise.resolve({ matchId }) }) as RouteContext<"/api/online/matches/[matchId]/rematch">;
  const pending = {
    sourceMatchId: MATCH_ID,
    requestId: REQUEST_ID,
    status: "pending",
    requestedByViewer: true,
    newMatchId: null,
    createdAt: "2026-12-11T00:00:00Z",
    updatedAt: "2026-12-11T00:00:00Z",
  };

  it("reads the rematch state with only the match id (never creates anything)", async () => {
    fake.rpc.mockResolvedValue({ data: pending, error: null });
    const response = await rematchState(get(path), rematchCtx(MATCH_ID));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rematch: pending });
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_get_rematch_state", { p_match_id: MATCH_ID });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("requests a rematch passing only the match id, ignoring identity, seat and status fields", async () => {
    fake.rpc.mockResolvedValue({ data: pending, error: null });
    const response = await changeRematch(
      post(path, { action: "request", requestId: REQUEST_ID, rpsUserId: "spoofed", seat: 2, status: "accepted" }),
      rematchCtx(MATCH_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ rematch: pending });
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_request_rematch", { p_match_id: MATCH_ID });
  });

  it.each([
    ["accept", "rps_accept_rematch"],
    ["decline", "rps_decline_rematch"],
    ["cancel", "rps_cancel_rematch"],
  ])("%s passes the match id and request id to %s", async (action, fn) => {
    fake.rpc.mockResolvedValue({ data: pending, error: null });
    const response = await changeRematch(post(path, { action, requestId: REQUEST_ID, newMatchId: "spoofed" }), rematchCtx(MATCH_ID));
    expect(response.status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith(fn, { p_match_id: MATCH_ID, p_request_id: REQUEST_ID });
  });

  it("rejects unknown actions, missing or malformed request ids and malformed JSON before the database", async () => {
    for (const body of [{ action: "start" }, { action: "Accept" }, { action: null }, {}, [], "not json", null]) {
      const response = await changeRematch(post(path, body ?? "null"), rematchCtx(MATCH_ID));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "INVALID_REMATCH_ACTION" } });
    }
    for (const action of ["accept", "decline", "cancel"]) {
      for (const requestId of [undefined, null, "", "x", 1, `${REQUEST_ID}x`]) {
        const response = await changeRematch(post(path, { action, requestId }), rematchCtx(MATCH_ID));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: { code: "INVALID_REMATCH_ID" } });
      }
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("rejects cross-site, origin-less and malformed-id calls before the database", async () => {
    expect((await changeRematch(post(path, { action: "request" }, "https://evil.example"), rematchCtx(MATCH_ID))).status).toBe(403);
    expect((await changeRematch(post(path, { action: "request" }, null), rematchCtx(MATCH_ID))).status).toBe(403);
    for (const response of [
      await changeRematch(post("/api/online/matches/x/rematch", { action: "request" }), rematchCtx("x")),
      await rematchState(get("/api/online/matches/x/rematch"), rematchCtx("x")),
    ]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: { code: "INVALID_MATCH_ID" } });
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("answers NOT_CONFIGURED without Supabase", async () => {
    fake.configured = false;
    expect((await rematchState(get(path), rematchCtx(MATCH_ID))).status).toBe(503);
    expect((await changeRematch(post(path, { action: "request" }), rematchCtx(MATCH_ID))).status).toBe(503);
  });

  it.each([
    [{ message: "permission denied for function rps_accept_rematch", code: "42501" }, 401, "NOT_AUTHENTICATED"],
    [{ message: "IDENTITY_NOT_MAPPED", code: "P0001" }, 403, "IDENTITY_NOT_MAPPED"],
    // Non-participants receive the same answer as a missing match.
    [{ message: "MATCH_NOT_FOUND", code: "P0001" }, 404, "MATCH_NOT_FOUND"],
    [{ message: "MATCH_NOT_COMPLETED", code: "P0001" }, 409, "MATCH_NOT_COMPLETED"],
    [{ message: "REMATCH_NOT_AVAILABLE", code: "P0001" }, 409, "REMATCH_NOT_AVAILABLE"],
    [{ message: "REMATCH_NOT_FOUND", code: "P0001" }, 404, "REMATCH_NOT_FOUND"],
    [{ message: "REMATCH_NOT_ALLOWED", code: "P0001" }, 403, "REMATCH_NOT_ALLOWED"],
    [{ message: "REMATCH_CANCELLED", code: "P0001" }, 409, "REMATCH_CANCELLED"],
    [{ message: "REMATCH_DECLINED", code: "P0001" }, 409, "REMATCH_DECLINED"],
    [{ message: "REMATCH_ALREADY_CREATED", code: "P0001" }, 409, "REMATCH_ALREADY_CREATED"],
    [{ message: "REMATCH_IMMUTABLE", code: "P0001" }, 500, "SERVER_ERROR"],
    [{ message: 'duplicate key value violates unique constraint "rps_match_rematches_one_pending_idx"', code: "23505" }, 500, "SERVER_ERROR"],
  ])("maps database error %j to HTTP %i / %s without leaking detail", async (error, status, code) => {
    fake.rpc.mockResolvedValue({ data: null, error });
    const response = await changeRematch(post(path, { action: "accept", requestId: REQUEST_ID }), rematchCtx(MATCH_ID));
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: { code } });
    expect(text).not.toContain("rps_");
  });
});

describe("WS-06 leave room route", () => {
  const path = `/api/online/rooms/${ROOM_ID}/leave`;
  const leaveCtx = (roomId: string) =>
    ({ params: Promise.resolve({ roomId }) }) as RouteContext<"/api/online/rooms/[roomId]/leave">;
  const left = {
    room: { ...room, status: "closed", closedAt: "2026-12-11T00:02:00Z", closedBySeat: 1 },
    match: { matchId: "66666666-7777-4888-9999-aaaaaaaaaaaa", status: "completed", endReason: "forfeit", forfeitedSeat: 1, winnerSeat: 2 },
  };

  it("passes only the room id to the database, ignoring identity, seat and result fields", async () => {
    fake.rpc.mockResolvedValue({ data: left, error: null });
    const response = await leaveRoomRoute(
      post(path, { rpsUserId: "spoofed", seat: 2, winnerSeat: 1, endReason: "normal", forfeitedSeat: 2 }),
      leaveCtx(ROOM_ID),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(left);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_leave_room", { p_room_id: ROOM_ID });
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("works without a body (the action itself is the request)", async () => {
    fake.rpc.mockResolvedValue({ data: left, error: null });
    expect((await leaveRoomRoute(post(path), leaveCtx(ROOM_ID))).status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_leave_room", { p_room_id: ROOM_ID });
  });

  it("rejects cross-site, origin-less and malformed-id requests before the database", async () => {
    expect((await leaveRoomRoute(post(path, {}, "https://evil.example"), leaveCtx(ROOM_ID))).status).toBe(403);
    expect((await leaveRoomRoute(post(path, {}, null), leaveCtx(ROOM_ID))).status).toBe(403);
    const bad = await leaveRoomRoute(post("/api/online/rooms/x/leave", {}), leaveCtx("x"));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: "INVALID_ROOM_ID" } });
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("answers NOT_CONFIGURED without Supabase", async () => {
    fake.configured = false;
    expect((await leaveRoomRoute(post(path, {}), leaveCtx(ROOM_ID))).status).toBe(503);
  });

  it.each([
    [{ message: "permission denied for function rps_leave_room", code: "42501" }, 401, "NOT_AUTHENTICATED"],
    [{ message: "IDENTITY_NOT_MAPPED", code: "P0001" }, 403, "IDENTITY_NOT_MAPPED"],
    // Non-members receive the same answer as a missing room.
    [{ message: "ROOM_NOT_FOUND", code: "P0001" }, 404, "ROOM_NOT_FOUND"],
    [{ message: "ROOM_CLOSED", code: "P0001" }, 409, "ROOM_CLOSED"],
    [{ message: "MATCH_IMMUTABLE", code: "P0001" }, 500, "SERVER_ERROR"],
    [{ message: 'new row for relation "rps_matches" violates check constraint "rps_matches_forfeit_check"', code: "23514" }, 500, "SERVER_ERROR"],
  ])("maps database error %j to HTTP %i / %s without leaking detail", async (error, status, code) => {
    fake.rpc.mockResolvedValue({ data: null, error });
    const response = await leaveRoomRoute(post(path, {}), leaveCtx(ROOM_ID));
    expect(response.status).toBe(status);
    const text = await response.text();
    expect(JSON.parse(text)).toEqual({ error: { code } });
    expect(text).not.toContain("rps_");
  });
});
