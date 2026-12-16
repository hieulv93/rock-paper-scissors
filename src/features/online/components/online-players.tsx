"use client";

import { useEffect, useRef, useState } from "react";
import { fetchOnlinePlayers, keepAvatarUrls, lobbyStatus, type LobbyStatus } from "../presence-client";
import { PRESENCE_MAX_PLAYERS } from "../room-code";
import type { OnlinePlayerView } from "../server-api";
import { useOnlinePresence } from "./presence-provider";
import { ProfileAvatar } from "./profile-avatar";

/** Statuses are read again at least this often while the Lobby is visible, besides after every presence change. */
export const STATUS_REFRESH_MS = 15_000;
/** Several presence changes at once (a page opening, a match starting) lead to one request. */
const DEBOUNCE_MS = 300;

const STATUS_LABEL: Record<LobbyStatus, string> = {
  online: "Online",
  in_room: "In Room",
  in_match: "In Match",
};
const STATUS_ORDER: LobbyStatus[] = ["online", "in_room", "in_match"];

/**
 * WS-09 Online Players in the Lobby: who is connected and what their tabs show (Realtime Presence), with the name, avatar
 * and match state the server reads from the database (see lobbyStatus). Leaving a match, a room or Online is shown at
 * once; joining and a new match after the next read. Every failure stays inside this section, the rest of
 * the Lobby keeps working. A panel of its own next to the Lobby card: beside it on desktop, below it otherwise.
 */
export function OnlinePlayers() {
  const { status, selfKey, keys, places, revision } = useOnlinePresence();
  const [players, setPlayers] = useState<OnlinePlayerView[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [brokenAvatars, setBrokenAvatars] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef(0);

  // The viewer is always asked for, however many players are connected.
  const requested = [...keys.filter((key) => key === selfKey), ...keys.filter((key) => key !== selfKey)]
    .slice(0, PRESENCE_MAX_PLAYERS)
    .join(",");
  const connected = status === "connected";

  useEffect(() => {
    if (!connected || !requested) return;
    let cancelled = false;
    async function load() {
      const id = ++latest.current;
      const result = await fetchOnlinePlayers(requested.split(","));
      // Only the newest read counts, also when an older one answers later.
      if (cancelled || id !== latest.current) return;
      setFailed(!result.ok);
      if (result.ok) setPlayers((previous) => keepAvatarUrls(previous ?? [], result.data));
    }
    const soon = window.setTimeout(load, DEBOUNCE_MS);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, STATUS_REFRESH_MS);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(soon);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [connected, requested, revision]);

  const online = new Set(keys);
  const shown = (players ?? [])
    .filter((player) => online.has(player.key))
    .map((player) => ({ ...player, status: lobbyStatus(player.status, places.get(player.key) ?? "lobby") }))
    .sort(
      (a, b) =>
        Number(b.key === selfKey) - Number(a.key === selfKey) ||
        STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) ||
        a.displayName.localeCompare(b.displayName) ||
        a.key.localeCompare(b.key),
    );
  const more = keys.length - PRESENCE_MAX_PLAYERS;
  const unavailable = status === "unavailable" || (failed && shown.length === 0);

  let note: string | null = null;
  if (unavailable) note = "Online players are unavailable right now.";
  else if (status === "reconnecting") note = "Reconnecting…";
  else if (shown.length === 0) note = "Finding online players…";
  else if (failed) note = "Statuses may be out of date.";
  else if (keys.every((key) => key === selfKey)) note = "No other players online right now.";

  return (
    <section
      aria-labelledby="online-players-heading"
      className="online-card online-players"
      data-testid="online-players"
      data-status={status}
    >
      <LobbyWidePageStyle />
      <h2 id="online-players-heading" className="online-subheading online-lobby__heading online-players__heading">
        Online Players
        {!unavailable && shown.length > 0 ? (
          <span className="online-players__count" data-testid="online-players-count">
            {keys.length}
          </span>
        ) : null}
      </h2>
      {!unavailable && shown.length > 0 ? (
        // Focusable, so a long list can be scrolled with the keyboard.
        <ul className="online-players__list" aria-labelledby="online-players-heading" tabIndex={0}>
          {shown.map((player) => (
            <li key={player.key} className="online-players__item" data-testid="online-player" data-player-status={player.status}>
              <ProfileAvatar
                avatarUrl={player.avatarUrl && !brokenAvatars.has(player.avatarUrl) ? player.avatarUrl : null}
                size="small"
                onError={() => setBrokenAvatars((urls) => new Set(urls).add(player.avatarUrl!))}
              />
              <span className="online-players__name" title={player.displayName}>
                {player.displayName}
              </span>
              {player.key === selfKey ? <span className="online-players__you">You</span> : null}
              <span className={`online-players__status online-players__status--${player.status}`}>
                {STATUS_LABEL[player.status]}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {!unavailable && shown.length > 0 && more > 0 ? <p className="online-players__note">and {more} more</p> : null}
      <p role="status" className="online-players__note" data-testid="online-players-note">
        {note}
      </p>
    </section>
  );
}

/**
 * Desktop page width for the Lobby (at most 42.5rem) and the Online Players sidebar. The logo and "Back to Computer Mode"
 * leave out the sidebar column (19rem + 1.5rem gap, .online-lobby-layout), so they are centred on the Lobby card; the
 * "Online" label uses the upright font of the Lobby headings, about 7% larger on the same line height (see online.css).
 * See LobbyWidePageStyle.
 */
export const LOBBY_WIDE_PAGE_CSS = `@media (min-width: 1024px) {
  .online-page:has(> .online-lobby-layout) { width: min(100%, 63rem); }
  .online-page:has(> .online-lobby-layout) > :is(header, .online-footer) { padding-right: 20.5rem; }
  .online-page:has(> .online-lobby-layout) .online-heading__label {
    font-family: var(--font-barlow-condensed), "Arial Narrow", Arial, sans-serif;
    font-size: 0.64em;
    font-weight: 700;
    line-height: 0.9375;
  }
}`;

/**
 * Page-level width rule owned by the Lobby, as for Profile Settings: with Cache Components, opening a room keeps this
 * route in the DOM hidden by Activity, and the hidden Lobby would still match `:has()` and widen the room. The callback
 * ref disables the stylesheet while hidden and re-enables it when shown.
 */
function LobbyWidePageStyle() {
  return (
    <style
      data-testid="lobby-wide-page-style"
      ref={(style) => {
        if (!style) return;
        style.media = "";
        return () => {
          style.media = "not all";
        };
      }}
    >
      {LOBBY_WIDE_PAGE_CSS}
    </style>
  );
}
