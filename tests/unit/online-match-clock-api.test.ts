import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const fake = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/features/online/supabase/server", () => ({ createServerSupabase: async () => ({ rpc: fake.rpc }) }));

import { GET as getMatch } from "@/app/api/online/matches/[matchId]/route";
import { POST as submitMove } from "@/app/api/online/matches/[matchId]/moves/route";
import { POST as ready } from "@/app/api/online/matches/[matchId]/ready/route";
import { POST as sync } from "@/app/api/online/matches/[matchId]/sync/route";
import { POST as leave } from "@/app/api/online/rooms/[roomId]/leave/route";

const ORIGIN = "http://localhost:3000";
const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ROOM_ID = "11111111-2222-4333-8444-555555555555";
const timed = { matchId: MATCH_ID, status: "in_progress", roundAttempt: 1, syncRequired: true };

// One context fits every route: each reads only its own parameter.
const ctx = { params: Promise.resolve({ matchId: MATCH_ID, roomId: ROOM_ID }) };
const request = (method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`${ORIGIN}/api/online/x`, {
    method,
    headers: { host: "localhost:3000", origin: ORIGIN, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const missing = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };

beforeEach(() => {
  fake.rpc.mockReset();
  fake.rpc.mockResolvedValue({ data: timed, error: null });
});

describe("Phase 1 match clock routes", () => {
  it("sync passes only the match ID and returns the state", async () => {
    const response = await sync(request("POST"), ctx);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ match: timed });
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_sync_match", { p_match_id: MATCH_ID });
  });

  it("ready passes exactly the round and attempt of the page; both are required", async () => {
    expect((await ready(request("POST", { round: 2, attempt: 1, seat: 2, roundOpensAt: "x" }), ctx)).status).toBe(200);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_ready_next_round", { p_match_id: MATCH_ID, p_round: 2, p_attempt: 1 });
    fake.rpc.mockClear();
    for (const body of [undefined, {}, { round: 2 }, { attempt: 1 }, { round: 0, attempt: 1 }, { round: 2, attempt: 3 }, { round: "2", attempt: 1 }]) {
      expect((await ready(request("POST", body), ctx)).status).toBe(409);
    }
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([["sync", sync], ["ready", ready]] as const)("%s refuses other sites and malformed IDs before the database", async (_name, route) => {
    expect((await route(request("POST", { round: 2, attempt: 1 }, { origin: "https://evil.example" }), ctx)).status).toBe(403);
    expect((await route(request("POST", { round: 2, attempt: 1 }), { params: Promise.resolve({ matchId: "x" }) })).status).toBe(400);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it("before the migration the new routes answer FEATURE_OFF, not a server error", async () => {
    fake.rpc.mockResolvedValue(missing);
    const response = await sync(request("POST"), ctx);
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: { code: "FEATURE_OFF" } });
  });

  it("a move carries the attempt only when the page sends it", async () => {
    await submitMove(request("POST", { move: "rock", round: 2, attempt: 2 }), ctx);
    expect(fake.rpc).toHaveBeenLastCalledWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "rock", p_round: 2, p_attempt: 2 });
    await submitMove(request("POST", { move: "rock", round: 2 }), ctx);
    expect(fake.rpc).toHaveBeenLastCalledWith("rps_submit_move", { p_match_id: MATCH_ID, p_move: "rock", p_round: 2 });
    fake.rpc.mockClear();
    expect((await submitMove(request("POST", { move: "rock", round: 2, attempt: 0 }), ctx)).status).toBe(409);
    expect(fake.rpc).not.toHaveBeenCalled();
  });

  it.each([["ROUND_NOT_OPEN", 409], ["CLIENT_OUTDATED", 404]])("maps %s to %i", async (message, status) => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message } });
    const response = await submitMove(request("POST", { move: "rock" }), ctx);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code: message } });
  });

  it("GET is read-only and refuses a timed match to a page from before the release, with the 404 that stops it", async () => {
    const old = await getMatch(request("GET"), ctx);
    expect(old.status).toBe(404);
    expect(await old.json()).toEqual({ error: { code: "CLIENT_OUTDATED" } });
    expect((await getMatch(request("GET", undefined, { "x-rps-client": "2" }), ctx)).status).toBe(200);
    fake.rpc.mockResolvedValue({ data: { matchId: MATCH_ID, status: "in_progress" }, error: null });
    expect((await getMatch(request("GET"), ctx)).status).toBe(200);
    expect(fake.rpc.mock.calls.every(([fn]) => fn === "rps_get_match_state")).toBe(true);
  });
});

describe("Phase 1 Leave names the expected match", () => {
  const left = { accepted: true, room: { roomId: ROOM_ID }, match: null };

  it.each([[MATCH_ID], [null]])("passes %s to the checked function", async (expectedMatchId) => {
    fake.rpc.mockResolvedValue({ data: left, error: null });
    const response = await leave(request("POST", { expectedMatchId }), ctx);
    expect(await response.json()).toEqual(left);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_leave_room_checked", { p_room_id: ROOM_ID, p_expected_match_id: expectedMatchId });
  });

  it("falls back to the previous function only when the new one does not exist", async () => {
    fake.rpc.mockResolvedValueOnce(missing).mockResolvedValueOnce({ data: { room: {}, match: null }, error: null });
    expect((await leave(request("POST", { expectedMatchId: null }), ctx)).status).toBe(200);
    expect(fake.rpc.mock.calls.map(([fn]) => fn)).toEqual(["rps_leave_room_checked", "rps_leave_room"]);

    fake.rpc.mockReset();
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ROOM_NOT_FOUND" } });
    expect((await leave(request("POST", { expectedMatchId: null }), ctx)).status).toBe(404);
    expect(fake.rpc).toHaveBeenCalledTimes(1);
  });

  it("a page from before the release uses the previous function; its refusal is a 409, not a departure", async () => {
    fake.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "LEAVE_MATCH_REQUIRED" } });
    const response = await leave(request("POST", {}), ctx);
    expect(response.status).toBe(409);
    expect(fake.rpc).toHaveBeenCalledExactlyOnceWith("rps_leave_room", { p_room_id: ROOM_ID });
  });

  it("rejects a malformed expected match before the database", async () => {
    expect((await leave(request("POST", { expectedMatchId: "x" }), ctx)).status).toBe(400);
    expect(fake.rpc).not.toHaveBeenCalled();
  });
});
