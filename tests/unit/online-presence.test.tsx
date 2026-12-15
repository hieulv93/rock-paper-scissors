import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Activity, StrictMode, type ReactNode } from "react";

/**
 * WS-09 Online Player Presence against an in-memory Realtime stand-in that aggregates connections by presence key, as
 * Supabase does. These tests prove the client lifecycle and the Lobby section (API route: online-presence-api.test.ts). Channel authorization and
 * the status rules are database behaviour: supabase/tests/ws09_verification.sql.
 */
const KEY_A = "aaaaaaaa-0000-4000-8000-000000000001";
const KEY_B = "bbbbbbbb-0000-4000-8000-000000000002";
const KEY_C = "cccccccc-0000-4000-8000-000000000003";

type State = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

class FakeRealtime {
  connections: { key: string; meta: unknown; client: FakeClient | null }[] = [];
  clients: FakeClient[] = [];
  refuse = false;
  sync() {
    for (const client of this.clients) for (const channel of client.channels) channel.onSync?.();
  }
  join(key: string, place: unknown = "lobby") {
    const connection = { key, meta: { activity: 0, place }, client: null };
    this.connections.push(connection);
    this.sync();
    return () => {
      this.connections = this.connections.filter((c) => c !== connection);
      this.sync();
    };
  }
}

class FakeChannel {
  onSync?: () => void;
  onState?: (state: State) => void;
  constructor(
    readonly client: FakeClient,
    readonly topic: string,
    readonly config: { private: boolean; presence: { key: string } },
  ) {}
  on(_type: string, _filter: unknown, callback: () => void) {
    this.onSync = callback;
    return this;
  }
  subscribe(callback: (state: State) => void) {
    this.onState = callback;
    queueMicrotask(() => callback(this.client.server.refuse ? "CHANNEL_ERROR" : "SUBSCRIBED"));
    return this;
  }
  async track(meta: unknown) {
    this.client.tracked.push(meta);
    if (this.client.answer !== "ok") return this.client.answer;
    this.drop();
    this.client.server.connections.push({ key: this.config.presence.key, meta, client: this.client });
    this.client.server.sync();
    return "ok";
  }
  drop() {
    this.client.server.connections = this.client.server.connections.filter((c) => c.client !== this.client);
  }
  presenceState() {
    const state: Record<string, unknown[]> = {};
    for (const { key, meta } of this.client.server.connections) (state[key] ??= []).push(meta);
    return state;
  }
}

class FakeClient {
  channels: FakeChannel[] = [];
  opened: FakeChannel[] = [];
  tracked: unknown[] = [];
  answer = "ok";
  session: { user: { id: string } } | null = { user: { id: "auth-a" } };
  constructor(readonly server: FakeRealtime) {
    server.clients.push(this);
  }
  auth = { getSession: async () => ({ data: { session: this.session } }) };
  realtime = { setAuth: vi.fn(async () => undefined) };
  channel(topic: string, { config }: { config: FakeChannel["config"] }) {
    const channel = new FakeChannel(this, topic, config);
    this.channels.push(channel);
    this.opened.push(channel);
    return channel;
  }
  async removeChannel(channel: FakeChannel) {
    this.channels = this.channels.filter((c) => c !== channel);
    channel.drop();
    this.server.sync();
    return "ok";
  }
}

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// Stand-in for the App Router Link, which only loads inside Next.js.
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));
const browser = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("@/features/online/supabase/browser", () => ({ createBrowserSupabase: () => browser.client }));

import { keepAvatarUrls, OnlinePresence, SESSION_CHECK_MS, UNAVAILABLE_RETRY_MS } from "@/features/online/presence-client";
import { OnlinePresenceProvider, usePresenceActivity, usePresencePlace } from "@/features/online/components/presence-provider";
import { RoomView } from "@/features/online/components/room-view";
import { OnlinePlayers, STATUS_REFRESH_MS } from "@/features/online/components/online-players";
import type { MatchStateView, OnlinePlayerView, RoomStateView } from "@/features/online/server-api";

const player = (key: string, displayName: string, status: OnlinePlayerView["status"] = "available"): OnlinePlayerView => ({
  key,
  displayName,
  status,
  avatarUrl: null,
  avatarUrlExpiresAt: null,
});

let realtime: FakeRealtime;
let client: FakeClient;
let directory: Record<string, OnlinePlayerView>;
let api: { key: () => Response; players: ((keys: string[]) => Response) | null; match: MatchStateView | null };
let requests: string[][];

beforeEach(() => {
  vi.useFakeTimers();
  realtime = new FakeRealtime();
  client = new FakeClient(realtime);
  browser.client = client;
  directory = {
    [KEY_A]: player(KEY_A, "Ann"),
    [KEY_B]: player(KEY_B, "Bo"),
    [KEY_C]: player(KEY_C, "Cy", "in_match"),
  };
  requests = [];
  api = { key: () => Response.json({ key: KEY_A }), players: null, match: null };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/rematch")) return Response.json({ rematch: null });
      if (url.startsWith("/api/online/matches/")) return Response.json({ match: api.match });
      if (init?.method !== "POST") return api.key();
      const { keys } = JSON.parse(String(init.body)) as { keys: string[] };
      requests.push(keys);
      return api.players?.(keys) ?? Response.json({ players: keys.flatMap((key) => directory[key] ?? []) });
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function tick(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const lobby = (children: ReactNode = <OnlinePlayers />) => <OnlinePresenceProvider>{children}</OnlinePresenceProvider>;
async function openLobby() {
  const view = render(lobby());
  await tick(500);
  return view;
}
const rows = () =>
  screen.queryAllByTestId("online-player").map((row) => row.textContent!.trim());
const note = () => screen.getByTestId("online-players-note").textContent;

describe("WS-09 presence connection", () => {
  const start = async () => {
    const presence = new OnlinePresence(async () => client as never);
    presence.start();
    await tick();
    return presence;
  };

  it("joins one private channel with the opaque key and sends no name, status or identifier", async () => {
    const presence = await start();
    expect(client.opened).toHaveLength(1);
    expect(client.opened[0].topic).toBe("rps-online-players");
    expect(client.opened[0].config).toEqual({ private: true, presence: { key: KEY_A } });
    expect(client.realtime.setAuth).toHaveBeenCalled();
    expect(client.tracked).toEqual([{ activity: 0, place: "lobby" }]);
    expect(presence.getSnapshot()).toMatchObject({ status: "connected", selfKey: KEY_A, keys: [KEY_A] });
    await tick(SESSION_CHECK_MS * 5);
    expect(client.opened).toHaveLength(1);
  });

  it("lists a player once for several tabs and devices, until the last one closes", async () => {
    const presence = await start();
    const closeTab = realtime.join(KEY_B);
    const closePhone = realtime.join(KEY_B);
    expect(presence.getSnapshot().keys).toEqual([KEY_A, KEY_B]);
    closeTab();
    expect(presence.getSnapshot().keys).toEqual([KEY_A, KEY_B]);
    closePhone();
    expect(presence.getSnapshot().keys).toEqual([KEY_A]);
  });

  it("ignores presence keys that are not valid", async () => {
    const presence = await start();
    realtime.join("<script>");
    expect(presence.getSnapshot().keys).toEqual([KEY_A]);
  });

  it("keeps the players while reconnecting and announces itself again without a duplicate", async () => {
    const presence = await start();
    realtime.join(KEY_B);
    // A long outage: Realtime reports every failed attempt, and the channel is still not given up.
    for (let i = 0; i < 10; i++) client.opened[0].onState!("CHANNEL_ERROR");
    await tick(SESSION_CHECK_MS * 2);
    expect(presence.getSnapshot()).toMatchObject({ status: "reconnecting", keys: [KEY_A, KEY_B] });
    client.opened[0].onState!("SUBSCRIBED");
    expect(presence.getSnapshot()).toMatchObject({ status: "connected", keys: [KEY_A, KEY_B] });
    expect(client.tracked).toHaveLength(2);
    expect(client.opened).toHaveLength(1);
  });

  it("opens a new channel after the server closed it", async () => {
    const presence = await start();
    client.opened[0].onState!("CLOSED");
    await tick();
    expect(presence.getSnapshot().status).toBe("reconnecting");
    await tick(SESSION_CHECK_MS);
    expect(presence.getSnapshot().status).toBe("connected");
    expect(client.opened).toHaveLength(2);
    expect(client.channels).toHaveLength(1);
  });

  it("gives up for a minute when the channel keeps being refused", async () => {
    realtime.refuse = true;
    const presence = await start();
    for (let i = 0; i < 4; i++) client.opened[0].onState!("CHANNEL_ERROR");
    await tick();
    expect(presence.getSnapshot()).toMatchObject({ status: "unavailable", keys: [] });
    expect(client.channels).toHaveLength(0);
    realtime.refuse = false;
    await tick(UNAVAILABLE_RETRY_MS - SESSION_CHECK_MS);
    expect(client.opened).toHaveLength(1);
    await tick(SESSION_CHECK_MS * 2);
    expect(presence.getSnapshot().status).toBe("connected");
  });

  it("never opens the channel when the key cannot be read (e.g. the migration is not applied)", async () => {
    api.key = () => Response.json({ error: { code: "SERVER_ERROR" } }, { status: 500 });
    const presence = await start();
    expect(presence.getSnapshot().status).toBe("unavailable");
    expect(client.opened).toHaveLength(0);
  });

  it("does nothing for a guest, and leaves the channel when the session ends (also in another tab)", async () => {
    client.session = null;
    const presence = await start();
    expect(presence.getSnapshot().status).toBe("idle");
    expect(fetch).not.toHaveBeenCalled();

    client.session = { user: { id: "auth-a" } };
    await tick(SESSION_CHECK_MS);
    expect(realtime.connections).toHaveLength(1);

    client.session = null;
    await tick(SESSION_CHECK_MS);
    expect(presence.getSnapshot()).toMatchObject({ status: "idle", keys: [], selfKey: null });
    expect(realtime.connections).toHaveLength(0);
    expect(client.channels).toHaveLength(0);
  });

  it("reconnects under the new key when another player signs in", async () => {
    const presence = await start();
    api.key = () => Response.json({ key: KEY_C });
    client.session = { user: { id: "auth-c" } };
    await tick(SESSION_CHECK_MS);
    expect(presence.getSnapshot()).toMatchObject({ selfKey: KEY_C, keys: [KEY_C] });
    expect(client.channels).toHaveLength(1);
  });
});

describe("WS-09 provider in the /online layout", () => {
  it("keeps one connection while the page inside changes, and closes it on unmount", async () => {
    function Room({ activity }: { activity: string }) {
      usePresenceActivity(activity);
      return <p>room</p>;
    }
    const view = await openLobby();
    view.rerender(lobby(<Room activity="m1:in_progress" />));
    await tick();
    expect(client.opened).toHaveLength(1);
    expect(realtime.connections).toHaveLength(1);
    // Entering the match told the others to read statuses again; the message carries no status.
    const sent = client.tracked.length;
    view.rerender(lobby(<Room activity="m1:completed" />));
    await tick();
    expect(client.tracked.slice(sent)).toEqual([{ activity: expect.any(Number), place: "lobby" }]);
    view.unmount();
    await tick();
    expect(client.channels).toHaveLength(0);
    expect(realtime.connections).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("Strict Mode's extra unmount does not lead to a second channel", async () => {
    render(<StrictMode>{lobby()}</StrictMode>);
    await tick(500);
    expect(client.channels).toHaveLength(1);
    expect(realtime.connections).toHaveLength(1);
  });
});

describe("WS-09 place of a tab", () => {
  const room: RoomStateView = {
    roomId: "eeeeeeee-0000-4000-8000-000000000005",
    joinCode: "ABCD2345",
    status: "waiting",
    stateVersion: 1,
    matchFormat: "single",
    createdAt: "2026-12-15T00:00:00Z",
    updatedAt: "2026-12-15T00:00:00Z",
    closedAt: null,
    closedBySeat: null,
    viewerSeat: 1,
    members: [{ seat: 1, isViewer: true, joinedAt: "2026-12-15T00:00:00Z" }],
  };
  const playing: MatchStateView = {
    matchId: "ffffffff-0000-4000-8000-000000000006",
    sourceType: "private_room",
    roomId: room.roomId,
    status: "in_progress",
    stateVersion: 1,
    viewerSeat: 1,
    players: [
      { seat: 1, isViewer: true },
      { seat: 2, isViewer: false },
    ],
    viewerMoveSubmitted: false,
    viewerMove: null,
    opponentMoveSubmitted: false,
    moves: null,
    winnerSeat: null,
    createdAt: "2026-12-15T00:00:00Z",
    startedAt: "2026-12-15T00:00:00Z",
    completedAt: null,
  };
  const finished: MatchStateView = {
    ...playing,
    status: "completed",
    stateVersion: 3,
    viewerMoveSubmitted: true,
    viewerMove: "rock",
    opponentMoveSubmitted: true,
    moves: [
      { seat: 1, move: "rock" },
      { seat: 2, move: "paper" },
    ],
    winnerSeat: 2,
    completedAt: "2026-12-15T00:01:00Z",
  };
  const fullRoom: RoomStateView = { ...room, status: "full", stateVersion: 2 };
  const matchPage = (match = playing) => lobby(<RoomView initialRoom={fullRoom} initialMatch={match} />);
  const places = () => realtime.connections.map(({ meta }) => (meta as { place: unknown }).place);
  function Room() {
    usePresencePlace("room");
    usePresenceActivity("room:full");
    return <p>room</p>;
  }

  it("is the room while the room page is open, also after a refresh, and the Lobby again after leaving it", async () => {
    const view = render(lobby(<RoomView initialRoom={room} />)); // opened directly, as after a refresh
    await tick(500);
    expect(places()).toEqual(["room"]);
    // Nothing about the room itself is sent.
    expect(JSON.stringify(client.tracked)).not.toContain(room.roomId);
    expect(JSON.stringify(client.tracked)).not.toContain(room.joinCode);
    for (const meta of client.tracked) expect(Object.keys(meta as object).sort()).toEqual(["activity", "place"]);

    view.rerender(lobby());
    await tick(500);
    expect(places()).toEqual(["lobby"]);
    expect(rows()).toEqual(["AnnYouOnline"]);
    expect(client.opened).toHaveLength(1);
  });

  it("is the match until the server reports its end, then the room, then the Lobby", async () => {
    api.match = playing;
    const view = render(matchPage());
    await tick(5000); // the page keeps reading the unfinished match
    expect(places()).toEqual(["match"]);

    api.match = finished;
    await tick(5000);
    expect(screen.getByTestId("online-match")).toBeInTheDocument(); // same page, now with the result
    expect(places()).toEqual(["room"]);
    for (const secret of [room.roomId, room.joinCode, playing.matchId]) {
      expect(JSON.stringify(client.tracked)).not.toContain(secret);
    }
    for (const meta of client.tracked) expect(Object.keys(meta as object).sort()).toEqual(["activity", "place"]);

    view.rerender(lobby());
    await tick(500);
    expect(places()).toEqual(["lobby"]);
  });

  it("is the room when a finished match is opened, and the Lobby when leaving an unfinished one", async () => {
    api.match = finished;
    const result = render(matchPage(finished));
    await tick(500);
    expect(places()).toEqual(["room"]);
    result.unmount();
    await tick();

    api.match = playing;
    const view = render(matchPage());
    await tick(500);
    expect(places()).toEqual(["match"]);
    directory[KEY_A].status = "in_match"; // the match stays unfinished
    view.rerender(lobby());
    await tick(500);
    expect(places()).toEqual(["lobby"]);
    expect(rows()).toEqual(["AnnYouOnline"]);
  });

  it("is announced again as the match by a reconnect on a match page", async () => {
    api.match = playing;
    render(matchPage());
    await tick(500);
    act(() => client.opened[0].onState!("CHANNEL_ERROR"));
    const sent = client.tracked.length;
    act(() => client.opened[0].onState!("SUBSCRIBED"));
    expect(client.tracked.slice(sent)).toEqual([{ activity: expect.any(Number), place: "match" }]);

    // The match ended while the connection was lost.
    act(() => client.opened[0].onState!("CHANNEL_ERROR"));
    api.match = finished;
    await tick(5000);
    act(() => client.opened[0].onState!("SUBSCRIBED"));
    expect(client.tracked.at(-1)).toMatchObject({ place: "room" });
  });

  it("is reset when Next.js hides the room page instead of unmounting it", async () => {
    const page = (mode: "visible" | "hidden") => lobby(<Activity mode={mode}><Room /></Activity>);
    const view = render(page("visible"));
    await tick();
    expect(places()).toEqual(["room"]);
    view.rerender(page("hidden"));
    await tick();
    expect(places()).toEqual(["lobby"]);
    view.rerender(page("visible"));
    await tick();
    expect(places()).toEqual(["room"]);
  });

  it("sends one message for everything that changes together", async () => {
    const view = await openLobby();
    const sent = client.tracked.length;
    view.rerender(lobby(<Room />));
    await tick();
    expect(client.tracked.slice(sent)).toEqual([{ activity: 1, place: "room" }]);
  });

  it("is restored by a reconnect, with the place the tab is in by then", async () => {
    const view = render(lobby(<Room />));
    await tick();
    act(() => client.opened[0].onState!("CHANNEL_ERROR"));
    act(() => client.opened[0].onState!("SUBSCRIBED"));
    expect(client.tracked.at(-1)).toMatchObject({ place: "room" });

    act(() => client.opened[0].onState!("CHANNEL_ERROR"));
    const sent = client.tracked.length;
    view.rerender(lobby());
    await tick(500);
    expect(client.tracked).toHaveLength(sent); // offline: only remembered
    act(() => client.opened[0].onState!("SUBSCRIBED"));
    expect(client.tracked.at(-1)).toMatchObject({ place: "lobby" });

    // Closed by the server: a new channel starts with the current place too.
    view.rerender(lobby(<Room />));
    await tick();
    act(() => client.opened[0].onState!("CLOSED"));
    await tick(SESSION_CHECK_MS);
    expect(client.opened).toHaveLength(2);
    expect(places()).toEqual(["room"]);
  });

  it("is sent again when the server did not take it, a limited number of times", async () => {
    const view = render(lobby(<Room />));
    await tick();
    client.answer = "timed out";
    view.rerender(lobby());
    await tick(500);
    expect(places()).toEqual(["room"]);
    client.answer = "ok";
    await tick(SESSION_CHECK_MS);
    expect(places()).toEqual(["lobby"]);

    client.answer = "error";
    view.rerender(lobby(<Room />));
    await tick();
    const sent = client.tracked.length;
    await tick(SESSION_CHECK_MS * 10);
    expect(client.tracked).toHaveLength(sent + 3);
  });
});

describe("WS-09 Online Players section", () => {
  it.each([
    // database status, place, shown
    ["available", "lobby", "Online", "online"], // nothing going on
    ["online", "room", "In Room", "in_room"], // waiting for an opponent, full room before the start, rematch requested
    ["in_match", "match", "In Match", "in_match"], // playing, whichever of their rooms it is in
    ["in_match", "lobby", "Online", "online"], // abandoned match
    ["in_match", "room", "In Room", "in_room"], // abandoned match, now waiting in another room
    ["available", "room", "In Room", "in_room"], // completed match
    ["available", "match", "In Room", "in_room"], // forged
    ["online", "match", "In Room", "in_room"], // forged
    ["online", "lobby", "Online", "online"], // left a waiting room open
    ["in_match", undefined, "Online", "online"], // no place (an older client)
    ["in_match", "MATCH", "Online", "online"],
    ["in_match", { forged: true }, "Online", "online"],
  ] as const)("database %s + place %s is shown as %s", async (status, place, label, shown) => {
    directory[KEY_B].status = status;
    realtime.connections.push({ key: KEY_B, meta: { place, status: "in_match" }, client: null });
    await openLobby();
    expect(rows()).toContain(`Bo${label}`);
    const row = screen.getAllByTestId("online-player").find((item) => item.textContent!.includes("Bo"))!;
    expect(row.dataset.playerStatus).toBe(shown);
    expect(row.querySelector(`.online-players__status--${shown}`)).not.toBeNull();
  });

  it("combines the tabs of a player: match, then room, then Lobby, whatever the order", async () => {
    await openLobby();
    directory[KEY_B].status = "in_match";
    const open = (place: string) => {
      let close!: () => void;
      act(() => void (close = realtime.join(KEY_B, place)));
      return () => act(() => close());
    };
    open("lobby");
    const closeMatch = open("match");
    const closeRoom = open("room");
    open("lobby");
    await tick(500);
    expect(rows()).toEqual(["AnnYouOnline", "BoIn Match"]);
    closeMatch();
    expect(rows()).toEqual(["AnnYouOnline", "BoIn Room"]);
    closeRoom();
    expect(rows()).toEqual(["AnnYouOnline", "BoOnline"]);
    const closeAgain = open("match"); // Lobby + match only
    expect(rows()).toEqual(["AnnYouOnline", "BoIn Match"]);
    closeAgain();
    expect(rows()).toEqual(["AnnYouOnline", "BoOnline"]);
  });

  it("uses green, orange and red", () => {
    const css = readFileSync(resolve(process.cwd(), "src/features/online/components/online.css"), "utf8");
    expect(css).toMatch(/\.online-players__status::before \{[^}]*background: #16a34a;/);
    expect(css).toContain(".online-players__status--in_room::before { background: #f97316; }");
    expect(css).toContain(".online-players__status--in_match::before { background: #dc2626; }");
  });

  it("says so when nobody else is online", async () => {
    render(lobby());
    expect(note()).toBe("Finding online players…");
    await tick(500);
    expect(rows()).toEqual(["AnnYouOnline"]);
    expect(note()).toBe("No other players online right now.");
  });

  it("adds and removes players without a refresh; the viewer first, then by status", async () => {
    await openLobby();
    directory[KEY_B].status = "online";
    act(() => void realtime.join(KEY_C, "match"));
    let leave!: () => void;
    act(() => void (leave = realtime.join(KEY_B, "room")));
    await tick(500);
    expect(rows()).toEqual(["AnnYouOnline", "BoIn Room", "CyIn Match"]);
    expect(screen.getByTestId("online-players-count")).toHaveTextContent("3");
    expect(note()).toBe("");
    act(() => leave());
    expect(rows()).toEqual(["AnnYouOnline", "CyIn Match"]);
  });

  it("uses the server's name and match state, whatever the other client claims", async () => {
    realtime.connections.push({ key: KEY_C, meta: { place: "match", status: "available", displayName: "Fake" }, client: null });
    await openLobby();
    expect(rows()).toContain("CyIn Match");
  });

  it("reads statuses again on a presence change and on a timer", async () => {
    await openLobby();
    act(() => void realtime.join(KEY_B, "match"));
    await tick(500);
    directory[KEY_B].status = "in_match";
    act(() => realtime.sync());
    await tick(500);
    expect(rows()).toContain("BoIn Match");
    directory[KEY_B].status = "available";
    await tick(STATUS_REFRESH_MS);
    expect(rows()).toContain("BoIn Room");
  });

  it("keeps the list with a notice while reconnecting or when a read fails", async () => {
    await openLobby();
    act(() => client.opened[0].onState!("CHANNEL_ERROR"));
    expect(rows()).toHaveLength(1);
    expect(note()).toBe("Connection lost. Reconnecting…");
    act(() => client.opened[0].onState!("SUBSCRIBED"));
    api.players = () => Response.json({ error: { code: "SERVER_ERROR" } }, { status: 500 });
    await tick(500);
    expect(rows()).toHaveLength(1);
    expect(note()).toBe("Statuses may be out of date.");
  });

  it("shows only a notice when the service is unavailable", async () => {
    api.key = () => Response.json({ error: { code: "SERVER_ERROR" } }, { status: 500 });
    await openLobby();
    expect(rows()).toEqual([]);
    expect(note()).toBe("Online players are unavailable right now.");
  });

  it("switches its wide-page style off while Next.js keeps the Lobby hidden, so it never widens a room", async () => {
    const page = (mode: "visible" | "hidden") => lobby(<Activity mode={mode}><OnlinePlayers /></Activity>);
    const view = render(page("visible"));
    await tick(500);
    const style = () => screen.getByTestId("lobby-wide-page-style") as HTMLStyleElement;
    expect(style().textContent).toContain(".online-page:has(> .online-lobby-layout)");
    expect(style().media).toBe("");
    view.rerender(page("hidden"));
    await tick();
    expect(style().media).toBe("not all");
    view.rerender(page("visible"));
    await tick();
    expect(style().media).toBe("");
  });

  it("stops reading when the Lobby is closed", async () => {
    const view = await openLobby();
    view.rerender(lobby(<p>room</p>));
    const count = requests.length;
    await tick(STATUS_REFRESH_MS * 3);
    expect(requests).toHaveLength(count);
  });

  it("keeps a valid avatar URL instead of downloading the same photo again", () => {
    const at = (path: string, token: string, minutes: number) => ({
      ...player(KEY_B, "Bo"),
      avatarUrl: `https://s/${path}?token=${token}`,
      avatarUrlExpiresAt: new Date(minutes * 60_000).toISOString(),
    });
    expect(keepAvatarUrls([at("x", "1", 10)], [at("x", "2", 15)], 0)[0].avatarUrl).toContain("token=1");
    expect(keepAvatarUrls([at("x", "1", 1)], [at("x", "2", 15)], 0)[0].avatarUrl).toContain("token=2");
    expect(keepAvatarUrls([at("x", "1", 10)], [at("y", "2", 15)], 0)[0].avatarUrl).toContain("/y?");
  });
});
