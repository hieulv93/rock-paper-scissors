import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const fake = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => fake }));

import { OnlineMatch } from "@/features/online/components/online-match";
import { RoomLobby } from "@/features/online/components/room-lobby";
import { elapsedTime } from "@/features/online/match-clock";
import type { MatchStateView, QuickMatchView } from "@/features/online/server-api";

const ID = "11111111-2222-4333-8444-555555555555";
const PAIR = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const MATCH_ID = "77777777-7777-4888-9999-aaaaaaaaaaaa";
const START = "/api/online/matchmaking";
const SEARCH = `${START}/${ID}`;
const ACTIVITY = "/api/online/activity";
const SKEW = 90_000; // the server clock is ahead of the device
const iso = (ms: number) => new Date(ms).toISOString();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let calls: { url: string; method: string; body: unknown }[];
let routes: Record<string, () => Response | Promise<Response>>;
let created: number;
const count = (key: string) => calls.filter((call) => `${call.method} ${call.url}` === key).length;
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

const view = (overrides: Partial<QuickMatchView> = {}): QuickMatchView => ({
  requestId: ID, status: "searching", stateVersion: 1, createdAt: iso(created), expiresAt: iso(created + 180_000),
  serverNow: iso(Date.now() + SKEW), failedPairs: 0, matchId: null, pair: null, ...overrides,
});
const pairedView = (overrides: Partial<NonNullable<QuickMatchView["pair"]>> = {}, stateVersion = 2) =>
  view({
    status: "paired", stateVersion,
    pair: {
      pairId: PAIR, startBy: iso(Date.now() + SKEW + 15_000), viewerStarted: false, opponentStarted: false,
      opponent: { displayName: "Player8246", avatarUrl: null, avatarUrlExpiresAt: null }, ...overrides,
    },
  });
const answer = (make: () => QuickMatchView) => () => json({ search: make() });

beforeEach(() => {
  vi.useFakeTimers();
  created = Date.now() + SKEW;
  calls = [];
  routes = {
    [`GET ${ACTIVITY}`]: () => json({ activity: null }),
    [`POST ${START}`]: () => json({ search: view() }, 201),
    [`POST ${SEARCH}/sync`]: answer(() => view()),
  };
  fake.push.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return routes[`${method} ${url}`]?.() ?? json({}, 500);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openSearch() {
  render(<RoomLobby />);
  await tick(0);
  fireEvent.click(screen.getByTestId("quick-match-search"));
  await tick(0);
}

describe("Quick Match", () => {
  it("formats the time searched, never beyond the end", () => {
    const at = (seconds: number) => elapsedTime(iso(0), iso(180_000), seconds * 1000);
    expect([at(24), at(-3), at(200), elapsedTime(iso(0), iso(1), null)]).toEqual(["00:24", "00:00", "03:00", null]);
  });

  it("sends one request for several presses, and shows the server's time", async () => {
    render(<RoomLobby />);
    await tick(0);
    const button = screen.getByTestId("quick-match-search");
    fireEvent.click(button);
    fireEvent.click(button);
    await tick(0);
    expect(count(`POST ${START}`)).toBe(1);
    expect(screen.getByRole("heading", { name: "Searching for opponent" })).toBeVisible();
    expect(screen.queryByTestId("online-lobby")).toBeNull();
    await tick(24_000);
    expect(screen.getByTestId("quick-match-time")).toHaveTextContent("00:24");
    expect(count(`POST ${SEARCH}/sync`)).toBe(13); // at once, then every 2 seconds
  });

  it("opens the running search after a reload, or when the server refuses a second one", async () => {
    const running = () => json({ activity: { kind: "search", roomId: null, matchId: null, requestId: ID } });
    created -= 60_000;
    routes[`GET ${ACTIVITY}`] = running;
    render(<RoomLobby />);
    await tick(0);
    await tick(0);
    expect(screen.getByTestId("quick-match-time")).toHaveTextContent("01:00");
    expect(count(`POST ${START}`)).toBe(0);
    cleanup();

    routes[`GET ${ACTIVITY}`] = () => json({ activity: null });
    render(<RoomLobby />);
    await tick(0);
    routes[`GET ${ACTIVITY}`] = running;
    routes[`POST ${START}`] = () => json({ error: { code: "ALREADY_ACTIVE" } }, 409);
    fireEvent.click(screen.getByTestId("quick-match-search"));
    await tick(0);
    expect(screen.getByTestId("quick-match")).toBeVisible();
  });

  it("CANCEL cancels on the server once and returns to the Lobby; a late answer does not bring the search back", async () => {
    await openSearch();
    let release = () => {};
    routes[`POST ${SEARCH}/sync`] = () => new Promise((resolve) => (release = () => resolve(json({ search: pairedView({}, 1) }))));
    await tick(2000);
    routes[`DELETE ${SEARCH}`] = answer(() => view({ status: "cancelled", stateVersion: 2 }));
    const cancel = screen.getByTestId("quick-match-cancel");
    fireEvent.click(cancel);
    fireEvent.click(cancel);
    await tick(0);
    release();
    await tick(0);
    expect(count(`DELETE ${SEARCH}`)).toBe(1);
    expect(screen.getByTestId("quick-match-notice")).toHaveTextContent("Your search was cancelled.");
    expect(screen.getByTestId("quick-match-search")).toBeEnabled();
  });

  it("a failed CANCEL says so and keeps the search", async () => {
    await openSearch();
    routes[`DELETE ${SEARCH}`] = () => Promise.reject(new Error("offline"));
    fireEvent.click(screen.getByTestId("quick-match-cancel"));
    await tick(0);
    expect(screen.getByTestId("quick-match-error")).toHaveTextContent("Connection problem");
    expect(screen.getByTestId("quick-match-cancel")).toBeEnabled();
  });

  it.each([
    ["expired", "No opponent was found within 3 minutes"],
    ["dropped", "not started in time"],
  ] as const)("%s: explains it and offers a new search", async (status, text) => {
    await openSearch();
    routes[`POST ${SEARCH}/sync`] = answer(() => view({ status, stateVersion: 3 }));
    await tick(2000);
    expect(screen.getByTestId("quick-match-notice")).toHaveTextContent(text);
    fireEvent.click(screen.getByTestId("quick-match-search"));
    await tick(0);
    expect(count(`POST ${START}`)).toBe(2);
  });

  it("Match Found: START MATCH is sent once for this pair, and only the server opens the match", async () => {
    await openSearch();
    routes[`POST ${SEARCH}/sync`] = answer(() => pairedView());
    await tick(2000);
    expect(screen.getByRole("heading", { name: "Match found!" })).toBeVisible();
    expect(screen.getByTestId("quick-match-opponent")).toHaveTextContent("Player8246");

    routes[`POST ${SEARCH}/start`] = answer(() => pairedView({ viewerStarted: true }, 3));
    const button = screen.getByTestId("quick-match-start");
    fireEvent.click(button);
    fireEvent.click(button);
    await tick(0);
    expect(calls.filter((call) => call.url === `${SEARCH}/start`).map((call) => call.body)).toEqual([{ pairId: PAIR }]);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("Waiting for opponent…");
    await tick(3000); // older answers keep arriving
    expect(button).toHaveTextContent("Waiting for opponent…");
    expect(fake.push).not.toHaveBeenCalled();

    routes[`POST ${SEARCH}/sync`] = answer(() => view({ status: "matched", stateVersion: 4, matchId: MATCH_ID }));
    await tick(1000);
    expect(fake.push).toHaveBeenCalledExactlyOnceWith(`/online/match/${MATCH_ID}`);
    const before = calls.length;
    await tick(5000);
    expect(calls).toHaveLength(before);
  });

  it("the opponent did not start: searching again, and it says why", async () => {
    await openSearch();
    routes[`POST ${SEARCH}/sync`] = answer(() => pairedView());
    await tick(2000);
    routes[`POST ${SEARCH}/sync`] = answer(() => view({ stateVersion: 5, failedPairs: 1 }));
    await tick(1000);
    expect(screen.getByTestId("quick-match-requeued")).toHaveTextContent("Still searching");
  });

  it("is honest when it is switched off or not in the database yet; friends can still play", async () => {
    routes[`POST ${START}`] = () => json({ error: { code: "FEATURE_OFF" } }, 409);
    await openSearch();
    expect(screen.getByRole("alert")).toHaveTextContent("Quick Match is not available right now");
    expect(screen.getByTestId("create-room")).toBeEnabled();
  });

  it("too many searches: says to wait, does not ask again by itself, and everything stays usable", async () => {
    routes[`POST ${START}`] = () => json({ error: { code: "RATE_LIMITED" } }, 429);
    await openSearch();
    expect(screen.getByRole("alert")).toHaveTextContent("Too many searches in a short time. Wait a minute, then try again.");
    await tick(10_000);
    expect(count(`POST ${START}`)).toBe(1);
    expect(screen.getByTestId("quick-match-search")).toBeEnabled();
    expect(screen.getByTestId("create-room")).toBeEnabled();
  });

  it("a running Quick Match is returned to and left without a room", async () => {
    routes[`GET ${ACTIVITY}`] = () => json({ activity: { kind: "match", roomId: null, matchId: MATCH_ID } });
    routes[`POST /api/online/matches/${MATCH_ID}/leave`] = () => json({ room: null, match: { matchId: MATCH_ID }, accepted: true });
    render(<RoomLobby />);
    await tick(0);
    expect(screen.getByTestId("activity-return")).toHaveAttribute("href", `/online/match/${MATCH_ID}`);
    expect(screen.getByTestId("quick-match-search")).toBeDisabled();
    fireEvent.click(screen.getByTestId("leave-room"));
    routes[`GET ${ACTIVITY}`] = () => json({ activity: null });
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(screen.queryByTestId("online-activity")).toBeNull();
  });
});

describe("Quick Match result", () => {
  const match = (overrides: Partial<MatchStateView> = {}): MatchStateView => ({
    matchId: MATCH_ID, sourceType: "quick_match", roomId: null, status: "completed", stateVersion: 9, viewerSeat: 1, matchFormat: "best_of_3",
    currentRound: 1, rounds: [], players: [], viewerMoveSubmitted: false, opponentMoveSubmitted: false, moves: null, winnerSeat: 1,
    endReason: "forfeit", forfeitedSeat: 2, createdAt: "", startedAt: "", completedAt: "", ...overrides,
  });

  it("speaks of the match, not of a room, and offers a new search instead of a rematch", async () => {
    render(<OnlineMatch initialMatch={match()} />);
    expect(screen.getByTestId("match-forfeit")).toHaveTextContent("Your opponent left the match. You win by forfeit!");
    expect(screen.queryByTestId("rematch-request")).toBeNull();
    expect(screen.getByTestId("match-back-to-lobby")).toHaveAttribute("href", "/online");
    fireEvent.click(screen.getByTestId("match-find-new"));
    await tick(0);
    expect(count(`POST ${START}`)).toBe(1);
    expect(fake.push).toHaveBeenCalledExactlyOnceWith("/online");
  });

  it("leaving a running match forfeits it and opens the Lobby", async () => {
    routes[`POST /api/online/matches/${MATCH_ID}/leave`] = () =>
      json({ room: null, match: match({ forfeitedSeat: 1, winnerSeat: 2 }), accepted: true });
    render(<OnlineMatch initialMatch={match({ status: "in_progress", winnerSeat: null, endReason: undefined, forfeitedSeat: null })} />);
    fireEvent.click(screen.getByTestId("match-back-to-lobby"));
    expect(screen.getByTestId("leave-room-confirm")).toHaveTextContent("Leave the match? It ends now and you lose by forfeit.");
    fireEvent.click(screen.getByTestId("leave-room-confirm-button"));
    await tick(0);
    expect(fake.push).toHaveBeenCalledExactlyOnceWith("/online");
  });
});
