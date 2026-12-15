import type { SupabaseClient, RealtimeChannel } from "@supabase/supabase-js";
import { isPresenceKey } from "./room-code";
import type { OnlinePlayerView } from "./server-api";

/**
 * WS-09 Online Player Presence, browser side. Supabase Realtime Presence answers only "who is connected": the private
 * channel below (joined by signed-in RPS players only, see the WS-09 migration) keyed by each player's opaque presence
 * key. Names, avatars and statuses always come from the server (`POST /api/online/presence`), never from what another
 * client sent. Nothing is written to the database, and losing the connection has no effect on rooms or matches.
 */
export const PRESENCE_TOPIC = "rps-online-players";

/** How often the browser's session is checked (a local cookie read), e.g. after signing out in another tab. */
export const SESSION_CHECK_MS = 5_000;
/** Wait before trying again when the presence service cannot be used. */
export const UNAVAILABLE_RETRY_MS = 60_000;
/** Failed first joins (Realtime retries by itself with a back-off) before the service counts as unavailable. */
const MAX_FAILURES = 5;
/** A place the server did not acknowledge is sent again at the next session checks, at most this many times. */
const MAX_PLACE_RETRIES = 3;

/**
 * What a tab shows: an unfinished match, a private room's page without one (waiting, or the result), or anything else
 * in Online. Reported by each client about itself, so it is untrusted display metadata. It never says which room or
 * match.
 */
export type PresencePlace = "lobby" | "room" | "match";

/** What the Lobby shows (PO decision 2026-12-15). */
export type LobbyStatus = "online" | "in_room" | "in_match";

/** One place for all tabs and devices of a player: a match wins over a room, a room over the Lobby or anything unknown. */
function combinedPlace(tabs: readonly { place?: unknown }[]): PresencePlace {
  if (tabs.some((tab) => tab.place === "match")) return "match";
  return tabs.some((tab) => tab.place === "room") ? "room" : "lobby";
}

/**
 * In Match needs both: a tab showing an unfinished match, and the database confirming that the player has one. The
 * database alone cannot tell an abandoned match from one being played, and a forged place alone is never In Match.
 */
export function lobbyStatus(databaseStatus: OnlinePlayerView["status"], place: PresencePlace): LobbyStatus {
  if (place === "lobby") return "online";
  return place === "match" && databaseStatus === "in_match" ? "in_match" : "in_room";
}

export type PresenceStatus =
  | "idle" // nobody is signed in on this browser
  | "connecting"
  | "connected"
  | "reconnecting" // temporarily lost; the last known players are kept
  | "unavailable";

export type PresenceSnapshot = {
  status: PresenceStatus;
  /** The viewer's own key. */
  selfKey: string | null;
  /** Connected players, each once, whatever the number of their tabs and devices. */
  keys: readonly string[];
  /** The combined place of each of `keys` (see PresencePlace: untrusted). */
  places: ReadonlyMap<string, PresencePlace>;
  /** Grows with every presence change: someone joined, left or did something that may have changed their status. */
  revision: number;
};

const NOBODY = { keys: [], places: new Map<string, PresencePlace>() };
export const IDLE_PRESENCE: PresenceSnapshot = { status: "idle", selfKey: null, ...NOBODY, revision: 0 };

type Result<T> = { ok: true; data: T } | { ok: false; code: string };

async function request<T>(field: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const response = await fetch("/api/online/presence", { cache: "no-store", ...init });
    const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (response.ok && body && field in body) return { ok: true, data: body[field] as T };
    const code = (body?.error as { code?: unknown } | undefined)?.code;
    return { ok: false, code: typeof code === "string" ? code : "SERVER_ERROR" };
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** The signed-in player's own presence key. */
export const fetchPresenceKey = () => request<string>("key");

/** Public name, signed avatar URL and authoritative status of the given connected players. */
export const fetchOnlinePlayers = (keys: readonly string[]) =>
  request<OnlinePlayerView[]>("players", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ keys }),
  });

/**
 * Every response signs the avatars again. Keeps the URL already shown while it is valid for another minute and still
 * points at the same photo, so refreshing statuses does not download every avatar again.
 */
export function keepAvatarUrls(
  previous: readonly OnlinePlayerView[],
  next: readonly OnlinePlayerView[],
  now = Date.now(),
): OnlinePlayerView[] {
  const shown = new Map(previous.map((player) => [player.key, player]));
  return next.map((player) => {
    const old = shown.get(player.key);
    if (!player.avatarUrl || !old?.avatarUrl || !old.avatarUrlExpiresAt) return player;
    const same = old.avatarUrl.split("?")[0] === player.avatarUrl.split("?")[0];
    if (!same || !(Date.parse(old.avatarUrlExpiresAt) - now > 60_000)) return player;
    return { ...player, avatarUrl: old.avatarUrl, avatarUrlExpiresAt: old.avatarUrlExpiresAt };
  });
}

/**
 * The connection of this tab: one private channel while a player is signed in, from the Online layout, so it outlives
 * navigation between the Lobby, a room and a match. Lifecycle steps run one after another, so two channels never exist
 * at once, also when React starts, stops and starts it again. Realtime itself reconnects after a network loss and
 * removes the player once their last tab or device is gone.
 */
export class OnlinePresence {
  private snapshot = IDLE_PRESENCE;
  private readonly listeners = new Set<() => void>();
  private running = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private steps: Promise<void> = Promise.resolve();
  private checking = false;
  private userId: string | null = null;
  private channel: RealtimeChannel | null = null;
  private client: SupabaseClient | null = null;
  private retryAt = 0;
  private activity = 0;
  private place: PresencePlace = "lobby";
  /** The last place the server acknowledged on this channel. */
  private sentPlace: PresencePlace | null = null;
  private placeRetries = 0;
  private announcing = false;

  /** The Supabase client is loaded on demand; null when Online is not configured. */
  constructor(private readonly loadClient: () => Promise<SupabaseClient | null>) {}

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  start() {
    if (this.running) return;
    this.running = true;
    this.check();
    this.timer = setInterval(() => this.check(), SESSION_CHECK_MS);
  }

  stop() {
    this.running = false;
    clearInterval(this.timer);
    this.step(async () => {
      if (!this.running) await this.disconnect("idle");
    });
  }

  /**
   * The viewer did something that may have changed their status (entered a room, a match started or ended). Others are
   * only told to ask the server again: the number carries no status.
   */
  touch = () => {
    this.activity += 1;
    this.announce();
  };

  /** Where this tab is now. While disconnected it is only remembered, and sent with the next join. */
  setPlace = (place: PresencePlace) => {
    if (place === this.place) return;
    this.place = place;
    this.placeRetries = MAX_PLACE_RETRIES;
    this.announce();
  };

  /** One message for everything that changed in the same step (Realtime limits presence messages per client). */
  private announce() {
    if (this.announcing) return;
    this.announcing = true;
    queueMicrotask(() => {
      this.announcing = false;
      if (this.snapshot.status === "connected") this.track();
    });
  }

  private track() {
    const { channel, place } = this;
    // A lost activity is harmless (the Lobby also refreshes statuses on a timer); a lost place is sent again by check().
    channel?.track({ activity: this.activity, place }).then(
      (answer) => {
        if (answer === "ok" && this.channel === channel) this.sentPlace = place;
      },
      () => undefined,
    );
  }

  private update(change: Partial<PresenceSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  private step(run: () => Promise<void>) {
    this.steps = this.steps.then(run).catch(() => undefined);
  }

  private check() {
    if (this.checking) return;
    this.checking = true;
    this.step(async () => {
      try {
        await this.reconcile();
      } finally {
        this.checking = false;
      }
    });
  }

  /** Makes the connection match the session of this browser: none, connected, or connected as somebody else. */
  private async reconcile() {
    if (!this.running) return;
    this.client ??= await this.loadClient();
    if (!this.client) return;
    const { data } = await this.client.auth.getSession();
    const userId = data.session?.user.id ?? null;
    if (userId !== this.userId) {
      await this.disconnect("idle");
      this.userId = userId;
      this.retryAt = 0;
    }
    if (userId && !this.channel && this.running && Date.now() >= this.retryAt) await this.connect(this.client);
    else if (this.snapshot.status === "connected" && this.sentPlace !== this.place && this.placeRetries > 0) {
      this.placeRetries -= 1;
      this.track();
    }
  }

  private async connect(client: SupabaseClient) {
    if (this.snapshot.status === "idle") this.update({ status: "connecting" });
    const key = await fetchPresenceKey();
    if (!this.running) return;
    if (!key.ok) {
      // Offline: try again at the next check. Anything else (e.g. migration not applied) will not recover in seconds.
      if (key.code === "NETWORK_ERROR") this.update({ status: "reconnecting" });
      else this.giveUp();
      return;
    }
    await client.realtime.setAuth(); // the player's access token, kept fresh by the client, for the private channel
    if (!this.running) return;

    const channel = client.channel(PRESENCE_TOPIC, { config: { private: true, presence: { key: key.data } } });
    this.channel = channel;
    this.sentPlace = null;
    this.placeRetries = MAX_PLACE_RETRIES;
    let failures = 0;
    let joined = false;
    this.update({ selfKey: key.data });
    channel.on("presence", { event: "sync" }, () => {
      if (this.channel !== channel) return;
      const state = channel.presenceState<{ place?: unknown }>();
      const keys = Object.keys(state).filter(isPresenceKey).sort();
      // state[key] has one entry per tab or device.
      const places = new Map(keys.map((key) => [key, combinedPlace(state[key])]));
      this.update({ keys, places, revision: this.snapshot.revision + 1 });
    });
    channel.subscribe((state) => {
      if (this.channel !== channel) return;
      if (state === "SUBSCRIBED") {
        // Also after every automatic rejoin: the presence has to be announced again.
        joined = true;
        this.update({ status: "connected" });
        this.track();
        return;
      }
      failures += 1;
      // Once joined, a failure is a lost connection, however long it lasts: Realtime keeps trying to rejoin.
      if (state === "CLOSED" || (!joined && failures >= MAX_FAILURES)) {
        this.step(async () => {
          if (this.channel !== channel) return;
          if (state === "CLOSED") await this.disconnect("reconnecting");
          else {
            await this.disconnect("unavailable");
            this.giveUp();
          }
        });
      } else {
        this.update({ status: "reconnecting" });
      }
    });
  }

  private giveUp() {
    this.retryAt = Date.now() + UNAVAILABLE_RETRY_MS;
    this.update({ status: "unavailable", ...NOBODY });
  }

  /** Leaves the channel (this tab's presence ends) and removes its listeners. */
  private async disconnect(status: PresenceStatus) {
    const { channel, client } = this;
    this.channel = null;
    if (status === "reconnecting") this.update({ status });
    else this.update({ status, ...NOBODY, selfKey: status === "idle" ? null : this.snapshot.selfKey });
    if (status === "idle") this.userId = null;
    if (channel && client) await client.removeChannel(channel);
  }
}
