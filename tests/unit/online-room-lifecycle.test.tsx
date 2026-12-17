import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const fake = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => fake }));
vi.mock("next/link", () => ({
  default: ({ onNavigate, prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean; onNavigate?: unknown }) => (
    <a {...props} data-prefetch={String(prefetch)} data-guarded={String(Boolean(onNavigate))} />
  ),
}));

import { RematchPanel } from "@/features/online/components/rematch-panel";
import { RoomLobby } from "@/features/online/components/room-lobby";
import { RoomView } from "@/features/online/components/room-view";
import { timeLeft } from "@/features/online/match-clock";
import type { MatchStateView, RematchStateView, RoomStateView } from "@/features/online/server-api";

const ROOM_ID = "11111111-2222-4333-8444-555555555555";
const MATCH_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const ROOM = `/api/online/rooms/${ROOM_ID}`;
const iso = (ms: number) => new Date(ms).toISOString();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Call = { url: string; method: string; body: unknown };
let calls: Call[];
let routes: Record<string, () => Response>;
const count = (url: string) => calls.filter((call) => call.url === url).length;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  routes = {};
  fake.push.mockReset();
  fake.replace.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return routes[url]?.() ?? json({}, 500);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** A waiting room with a lifecycle; the server clock is 90 seconds ahead of the device. */
function room(overrides: Partial<RoomStateView> = {}): RoomStateView {
  const now = Date.now() + 90_000;
  return {
    roomId: ROOM_ID, joinCode: "ABCD2345", status: "waiting", stateVersion: 1, matchFormat: "best_of_3", createdAt: "", updatedAt: "",
    viewerSeat: 1, members: [{ seat: 1, isViewer: true, joinedAt: "" }],
    syncRequired: true, serverNow: iso(now), expiresAt: iso(now + 125_000), ...overrides,
  };
}
const full = (overrides: Partial<RoomStateView> = {}) =>
  room({
    status: "full", stateVersion: 2,
    members: [{ seat: 1, isViewer: true, joinedAt: "" }, { seat: 2, isViewer: false, joinedAt: "" }],
    ...overrides,
  });
const answer = (value: RoomStateView | null, extra: object = {}) => json({ room: value, match: null, removed: false, ...extra });

describe("Phase 2 room page", () => {
  it("formats the time left", () => {
    expect([timeLeft(iso(125_000), 0), timeLeft(iso(59_001), 0), timeLeft(iso(0), 5), timeLeft(null, 0), timeLeft(iso(1), null)]).toEqual(["2:05", "1:00", "0:00", null, null]);
  });

  it("asks only through the sync route, at once and every 2 seconds, and counts down by the server clock", async () => {
    const value = room();
    routes[`${ROOM}/sync`] = () => answer({ ...value, serverNow: iso(Date.now() + 90_000) });
    render(<RoomView initialRoom={value} />);
    await tick(0);
    expect(calls).toEqual([{ url: `${ROOM}/sync`, method: "POST", body: undefined }]);
    expect(screen.getByTestId("room-expiry")).toHaveTextContent("2:05");
    await tick(10_000);
    expect(count(`${ROOM}/sync`)).toBe(6);
    expect(calls).toHaveLength(6);
    expect(screen.getByTestId("room-expiry")).toHaveTextContent("1:55");
  });

  it("says when its requests do not get through, not for a single lost one, and goes on by itself", async () => {
    const value = room();
    let down = false;
    routes[`${ROOM}/sync`] = () => {
      if (down) throw new TypeError("Failed to fetch");
      return answer(value);
    };
    render(<RoomView initialRoom={value} />);
    await tick(0);
    down = true;
    await tick(2000);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
    await tick(2000);
    expect(screen.getByTestId("connection-lost")).toHaveTextContent("Connection problem. Trying again");
    expect(screen.getByTestId("room-state")).toBeVisible();
    down = false;
    await tick(2000);
    expect(screen.queryByTestId("connection-lost")).toBeNull();
  });

  it("shows a reconnecting opponent, then that the seat was lost, and never starts the match itself", async () => {
    let value = full({ opponentConnection: "reconnecting", opponentReconnectBy: iso(Date.now() + 90_000 + 12_000) });
    routes[`${ROOM}/sync`] = () => answer(value);
    render(<RoomView initialRoom={value} />);
    await tick(0);
    expect(screen.getByTestId("room-match-status")).toHaveTextContent("Your opponent is reconnecting…");
    expect(screen.getByTestId("room-opponent-away")).toHaveTextContent("They lose the seat in 0:12");
    value = room({ stateVersion: 3 });
    await tick(1000);
    expect(screen.getByTestId("room-opponent-dropped")).toHaveTextContent(
      "You are the HostOpponent disconnected. Share room code to invite them back.",
    );
    expect(count(`${ROOM}/match`)).toBe(0);
  });

  it("opens the match the server started", async () => {
    const match = {
      matchId: MATCH_ID, sourceType: "private_room", roomId: ROOM_ID, status: "in_progress", stateVersion: 1, viewerSeat: 1,
      players: [], viewerMoveSubmitted: false, opponentMoveSubmitted: false, moves: null, winnerSeat: null, createdAt: "", startedAt: "", completedAt: null,
    } satisfies MatchStateView;
    routes[`${ROOM}/sync`] = () => answer(full(), { match });
    render(<RoomView initialRoom={room()} />);
    await tick(0);
    expect(screen.getByTestId("online-match")).toBeVisible();
  });

  it("a removed player stops asking and comes back only with Rejoin", async () => {
    routes[`${ROOM}/sync`] = () => answer(null, { removed: true });
    routes["/api/online/rooms/join"] = () => json({ error: { code: "ROOM_FULL" } }, 409);
    render(<RoomView initialRoom={full()} />);
    await tick(0);
    expect(screen.getByTestId("room-removed")).toHaveTextContent("lost your seat");
    await tick(10_000);
    expect(calls).toHaveLength(1);

    fireEvent.click(screen.getByTestId("room-rejoin"));
    await tick(0);
    expect(calls.at(-1)).toEqual({ url: "/api/online/rooms/join", method: "POST", body: { code: "ABCD2345", roomId: ROOM_ID } });
    expect(screen.getByTestId("room-rejoin-error")).toHaveTextContent("already has two players");

    routes["/api/online/rooms/join"] = () => json({ room: full({ stateVersion: 5, viewerSeat: 2 }) });
    routes[`${ROOM}/sync`] = () => answer(full({ stateVersion: 5, viewerSeat: 2 }));
    fireEvent.click(screen.getByTestId("room-rejoin"));
    await tick(0);
    expect(screen.getByTestId("room-seat")).toHaveTextContent("Player 2");
  });

  it("PR-07: Rejoin never opens another room, whether the server refuses or answers with one", async () => {
    routes[`${ROOM}/sync`] = () => answer(null, { removed: true });
    routes["/api/online/rooms/join"] = () => json({ error: { code: "ROOM_CLOSED" } }, 409);
    render(<RoomView initialRoom={full()} />);
    await tick(0);
    fireEvent.click(screen.getByTestId("room-rejoin"));
    await tick(0);
    expect(screen.getByTestId("room-rejoin-error")).toHaveTextContent("This room is closed.");

    routes["/api/online/rooms/join"] = () => json({ room: full({ roomId: "99999999-2222-4333-8444-555555555555" }) });
    fireEvent.click(screen.getByTestId("room-rejoin"));
    await tick(0);
    expect(screen.getByTestId("room-removed")).toBeVisible();
    expect(screen.getByTestId("room-rejoin-error")).toBeVisible();
  });

  it("treats a sync answered with 404 as a lost seat, and an expired waiting room opens the Lobby at once", async () => {
    routes[`${ROOM}/sync`] = () => json({ error: { code: "ROOM_NOT_FOUND" } }, 404);
    render(<RoomView initialRoom={room()} />);
    await tick(0);
    expect(screen.getByTestId("room-removed")).toBeVisible();
    cleanup();

    routes[`${ROOM}/sync`] = () => answer(room({ status: "closed", stateVersion: 2, closeReason: "waiting_expired", syncRequired: undefined, expiresAt: undefined }));
    routes[`${ROOM}/match`] = () => json({ match: null });
    render(<RoomView initialRoom={room()} />);
    await tick(0);
    expect(screen.queryByTestId("room-closed")).toBeNull();
    expect(fake.replace).toHaveBeenCalledExactlyOnceWith("/online");
    const before = calls.length;
    await tick(10_000);
    expect(calls).toHaveLength(before);
    expect(fake.replace).toHaveBeenCalledExactlyOnceWith("/online");
  });
});

describe("Phase 2 result page", () => {
  const REMATCH = `/api/online/matches/${MATCH_ID}/rematch`;
  const state = (overrides: Partial<RematchStateView> = {}): RematchStateView => ({
    sourceMatchId: MATCH_ID, requestId: null, status: "none", requestedByViewer: null, newMatchId: null, createdAt: null, updatedAt: null,
    roomClosed: false, closedByViewer: null, syncRequired: true, serverNow: iso(Date.now()), roomExpiresAt: iso(Date.now() + 180_000), requesterAway: false,
    ...overrides,
  });

  it("shows that the player is here every 2 seconds, and when the room closes", async () => {
    const value = state();
    routes[REMATCH] = () => json({ rematch: { ...value, serverNow: iso(Date.now()) } });
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} />);
    await tick(0);
    expect(screen.getByTestId("rematch-expiry")).toHaveTextContent("Room closes in 3:00");
    await tick(8000);
    expect(count(`/api/online/matches/${MATCH_ID}/sync`)).toBe(5);
    expect(screen.getByTestId("rematch-expiry")).toHaveTextContent("Room closes in 2:52");
  });

  it("sends nothing new without a lifecycle", async () => {
    routes[REMATCH] = () => json({ rematch: state({ syncRequired: undefined, roomExpiresAt: undefined, serverNow: undefined, requesterAway: undefined }) });
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} />);
    await tick(6000);
    expect(new Set(calls.map((call) => call.url))).toEqual(new Set([REMATCH]));
    expect(screen.queryByTestId("rematch-expiry")).toBeNull();
  });

  it("Accept waits until the inviter is back", async () => {
    const asked = { status: "pending" as const, requestId: "77777777-7777-4777-8777-777777777777", requestedByViewer: false };
    routes[REMATCH] = () => json({ rematch: state({ ...asked, requesterAway: true }) });
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} />);
    await tick(0);
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("is reconnecting");
    expect(screen.getByTestId("rematch-accept")).toBeDisabled();
    routes[REMATCH] = () => json({ rematch: state(asked) });
    await tick(1000);
    expect(screen.getByTestId("rematch-accept")).toBeEnabled();
  });

  const SYNC = `/api/online/matches/${MATCH_ID}/sync`;

  it("an expired room is closed on the server first, then the Lobby opens once without a message", async () => {
    routes[REMATCH] = () => json({ rematch: state({ roomClosed: true, roomExpired: true, syncRequired: undefined }) });
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} opponentSeat={2} />);
    await tick(0); // the sync fails: not confirmed
    expect(fake.replace).not.toHaveBeenCalled();
    routes[SYNC] = () => json({ match: {} });
    await tick(3000);
    expect(calls.slice(-3).map((call) => call.url)).toEqual([REMATCH, SYNC, REMATCH]);
    expect(screen.queryByTestId("rematch-message")).toBeNull();
    const before = calls.length;
    await tick(10_000);
    expect(fake.replace).toHaveBeenCalledExactlyOnceWith("/online");
    expect(calls).toHaveLength(before);
  });

  it("a rematch accepted at the last moment wins over the expiry", async () => {
    let accepted = false;
    routes[REMATCH] = () =>
      json({ rematch: accepted ? state({ status: "accepted", newMatchId: "88888888-7777-4777-8777-777777777777" }) : state({ roomClosed: true, roomExpired: true, syncRequired: undefined }) });
    routes[SYNC] = () => {
      accepted = true;
      return json({ match: {} });
    };
    render(<RematchPanel matchId={MATCH_ID} roomId={ROOM_ID} opponentSeat={2} />);
    await tick(0);
    expect(screen.getByTestId("rematch-message")).toHaveTextContent("Starting rematch");
    expect(fake.replace).not.toHaveBeenCalled();
  });
});

describe("Phase 2 Lobby: one activity at a time", () => {
  it("offers Return or Leave and blocks a second activity until the first has ended", async () => {
    routes["/api/online/activity"] = () => json({ activity: { kind: "match", roomId: ROOM_ID, matchId: MATCH_ID } });
    routes[`${ROOM}/leave`] = () => json({ accepted: true, room: room({ status: "closed" }), match: null });
    render(<RoomLobby />);
    await tick(0);
    expect(screen.getByTestId("activity-return")).toHaveAttribute("href", `/online/room/${ROOM_ID}`);
    expect(screen.getByTestId("quick-match-search")).toBeDisabled();
    expect(screen.getByTestId("create-room")).toBeDisabled();
    expect(screen.getByTestId("join-room")).toBeDisabled();

    expect(screen.getByTestId("online-activity")).toHaveTextContent(/^In matchReturn to matchLeave match$/);

    fireEvent.click(screen.getByTestId("leave-room"));
    expect(screen.getByTestId("leave-room-confirm")).toHaveTextContent("you lose by forfeit");
    routes["/api/online/activity"] = () => json({ activity: null });
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(calls.find((call) => call.url === `${ROOM}/leave`)?.body).toEqual({ expectedMatchId: MATCH_ID });
    expect(screen.queryByTestId("online-activity")).toBeNull();
    expect(screen.getByTestId("create-room")).toBeEnabled();
  });

  it("shows the activity when the server refuses a second one", async () => {
    routes["/api/online/activity"] = () => json({ activity: null });
    render(<RoomLobby />);
    await tick(0);
    routes["/api/online/activity"] = () => json({ activity: { kind: "room", roomId: ROOM_ID, matchId: null } });
    routes["/api/online/rooms"] = () => json({ error: { code: "ALREADY_ACTIVE" } }, 409);
    fireEvent.click(screen.getByTestId("create-room"));
    await tick(0);
    expect(screen.getByRole("alert")).toHaveTextContent("already in another room or match");
    expect(screen.getByTestId("activity-return")).toHaveTextContent("Return to room");
    expect(fake.push).not.toHaveBeenCalled();
  });
});
