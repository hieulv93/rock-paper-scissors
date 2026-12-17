"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { elapsedTime, timeLeft } from "../match-clock";
import type { QuickMatchView } from "../server-api";
import { BackIcon, InfoIcon, RaysIcon, VsIcon } from "./lobby-icons";
import { quickMatchErrorMessage } from "./messages";
import { ProfileAvatar } from "./profile-avatar";
import { useSharedProfile } from "./profile-provider";
import { useServerTime } from "./use-server-time";

/** Also the proof of being connected: the server pairs only players it heard from within 5 seconds. */
const SEARCH_POLL_MS = 2000;
const FOUND_POLL_MS = 1000;

type SearchResponse = { search?: QuickMatchView; error?: { code?: string } };

/** Why the search is over without a match. "gone": the server does not know it (any more), or the session ended. */
export type SearchEnd = { reason: "cancelled" | "expired" | "dropped" } | { reason: "gone"; message: string };

async function requestSearch(url: string, method: "POST" | "DELETE", body?: unknown) {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const payload = (await response.json().catch(() => ({}))) as SearchResponse;
  return { status: response.status, search: response.ok ? payload.search : undefined, code: payload.error?.code };
}

/** QUICK MATCH pressed: the new search, or the error code. Never throws. */
export async function startSearch(): Promise<{ search: QuickMatchView } | { code: string | undefined }> {
  try {
    const { search, code } = await requestSearch("/api/online/matchmaking", "POST");
    return search ? { search } : { code };
  } catch {
    return { code: "NETWORK_ERROR" };
  }
}

const HANDS = ["rock", "paper", "scissors"] as const;

/** Blue against red, changing between Rock, Paper and Scissors (online.css); decorative. */
function SearchingHands() {
  return (
    <div className="quick-match__ring" aria-hidden="true">
      {(["player", "computer"] as const).map((side) => (
        <span key={side} className={`quick-match__hand quick-match__hand--${side}`}>
          {HANDS.map((hand) => (
            // Plain <img>, as in the match: static SVG artwork served as-is.
            // eslint-disable-next-line @next/next/no-img-element
            <img key={hand} src={`/images/quick-play/hands/${side}-${hand}.svg`} alt="" width={512} height={512} draggable={false} />
          ))}
        </span>
      ))}
    </div>
  );
}

/**
 * Quick Match while a search is live: Searching, then Match Found with START MATCH, then the match page. It only shows
 * what the server says: the time runs from the server's start of the search, the opponent appears when the server has
 * paired the two, and the match page opens when the server has created the match, which needs START MATCH from both.
 *
 * `initialSearch` is null when the search was found again (page reloaded, other tab, QUICK MATCH refused as a duplicate);
 * the first answer then fills the screen. If the opponent does not start, the server puts this player back in the queue
 * at the same place, and the screen says so.
 */
export function QuickMatchPanel({
  requestId,
  initialSearch,
  onMatched,
  onEnded,
}: {
  requestId: string;
  initialSearch: QuickMatchView | null;
  /** The match page is opening. */
  onMatched: () => void;
  onEnded: (end: SearchEnd) => void;
}) {
  const router = useRouter();
  const [search, setSearch] = useState(initialSearch);
  const latest = useRef(initialSearch);
  const finished = useRef(false);
  const [busy, setBusy] = useState<"cancel" | "start" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const { now, observe } = useServerTime(initialSearch?.serverNow, true);
  const { profile, shownAvatarUrl } = useSharedProfile();
  const url = `/api/online/matchmaking/${requestId}`;

  const receive = useCallback(
    (next: QuickMatchView, sentAt: number) => {
      const current = latest.current;
      // An answer from before the state on the screen, or after the end, changes nothing.
      if (finished.current || (current && next.stateVersion < current.stateVersion)) return;
      observe(next.serverNow, sentAt);
      // Every answer has a newly signed URL of the same photo; the first one is kept, so it is not downloaded again.
      if (next.pair && current?.pair?.pairId === next.pair.pairId && current.pair.opponent.avatarUrl)
        next = { ...next, pair: { ...next.pair, opponent: current.pair.opponent } };
      if (next.pair?.pairId !== current?.pair?.pairId) {
        setAvatarBroken(false);
        setError(null);
      }
      latest.current = next;
      setSearch(next);
      if (next.status === "matched" && next.matchId) {
        finished.current = true;
        onMatched();
        router.push(`/online/match/${next.matchId}`);
      } else if (next.status === "cancelled" || next.status === "expired" || next.status === "dropped") {
        finished.current = true;
        onEnded({ reason: next.status });
      }
    },
    [observe, onEnded, onMatched, router],
  );

  /** One request; returns the error code when the server refused it, after ending a search that does not exist. */
  const send = useCallback(
    async (path: string, method: "POST" | "DELETE", body?: unknown) => {
      const sentAt = Date.now();
      const { status, search: next, code } = await requestSearch(path, method, body);
      if (next) {
        receive(next, sentAt);
        return null;
      }
      if ((status === 401 || status === 404) && !finished.current) {
        finished.current = true;
        onEnded({ reason: "gone", message: quickMatchErrorMessage(code) });
      }
      return code ?? "SERVER_ERROR";
    },
    [onEnded, receive],
  );

  // At once when the screen opens, becomes visible or is online again, then at short intervals.
  const paired = search?.status === "paired";
  const starting = search?.status === "matched";
  useEffect(() => {
    if (starting) return;
    let stopped = false;
    const ask = () => {
      if (finished.current) return;
      send(`${url}/sync`, "POST").then(
        (failed) => stopped || setOffline(failed !== null),
        () => stopped || setOffline(true),
      );
    };
    const askIfVisible = () => {
      if (document.visibilityState === "visible") ask();
    };
    ask();
    const timer = window.setInterval(ask, paired ? FOUND_POLL_MS : SEARCH_POLL_MS);
    document.addEventListener("visibilitychange", askIfVisible);
    window.addEventListener("online", ask);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", askIfVisible);
      window.removeEventListener("online", ask);
    };
  }, [paired, send, starting, url]);

  async function act(kind: "cancel" | "start") {
    if (busy || finished.current) return;
    setBusy(kind);
    setError(null);
    try {
      const failed =
        kind === "cancel" ? await send(url, "DELETE") : await send(`${url}/start`, "POST", { pairId: search?.pair?.pairId });
      if (failed) setError(quickMatchErrorMessage(failed));
    } catch {
      // The request may or may not have arrived; both actions are safe to repeat.
      setError(quickMatchErrorMessage("NETWORK_ERROR"));
    } finally {
      setBusy(null);
    }
  }

  const pair = search?.pair ?? null;
  const found = pair !== null || starting;
  const startIn = pair ? timeLeft(pair.startBy, now) : null;

  return (
    <>
      <button
        type="button"
        className="online-corner online-corner--back"
        aria-label="Cancel and go back to the Lobby"
        disabled={busy === "cancel" || starting}
        onClick={() => void act("cancel")}
        data-testid="quick-match-back"
      >
        <BackIcon />
      </button>
      <section
        aria-labelledby="quick-match-heading"
        className="online-card online-lobby quick-match"
        data-testid="quick-match"
        data-state={search?.status ?? "restoring"}
      >
        <div role="status">
          <h2 id="quick-match-heading" className="quick-match__title">
            {found ? "Match found!" : "Searching for opponent"}
          </h2>
        </div>

        {found ? (
          <>
            {pair ? (
              <div className="quick-match__versus">
                <RaysIcon className="quick-match__rays" />
                <p className="quick-match__player" data-testid="quick-match-you">
                  <ProfileAvatar avatarUrl={shownAvatarUrl} size="large" />
                  <span>{profile?.displayName ?? "You"}</span>
                </p>
                <VsIcon className="quick-match__vs" />
                <p className="quick-match__player" data-testid="quick-match-opponent">
                  <ProfileAvatar
                    avatarUrl={avatarBroken ? null : pair.opponent.avatarUrl}
                    size="large"
                    onError={() => setAvatarBroken(true)}
                  />
                  <span>{pair.opponent.displayName}</span>
                </p>
                <RaysIcon className="quick-match__rays quick-match__rays--right" />
              </div>
            ) : null}
            {starting ? (
              <p role="status" className="quick-match__hint" data-testid="quick-match-starting">
                Starting match…
              </p>
            ) : (
              <>
                <button
                  type="button"
                  className="online-button quick-match__start"
                  disabled={busy !== null || pair?.viewerStarted}
                  onClick={() => void act("start")}
                  data-testid="quick-match-start"
                >
                  {pair?.viewerStarted ? "Waiting for opponent…" : busy === "start" ? "Starting…" : "Start match"}
                </button>
                <p className="quick-match__hint" data-testid="quick-match-start-by">
                  {pair?.viewerStarted
                    ? `${pair.opponent.displayName} has to press START MATCH too.`
                    : pair?.opponentStarted
                      ? `${pair.opponent.displayName} is ready.`
                      : "The match starts when both players are ready."}{" "}
                  {startIn ? <span className="quick-match__seconds">{startIn}</span> : null}
                </p>
              </>
            )}
          </>
        ) : (
          <>
            <div className="quick-match__searching">
              <RaysIcon className="quick-match__rays" />
              <SearchingHands />
              <RaysIcon className="quick-match__rays quick-match__rays--right" />
            </div>
            <p className="quick-match__time" role="timer" aria-live="off" data-testid="quick-match-time">
              {search ? (elapsedTime(search.createdAt, search.expiresAt, now) ?? "00:00") : "--:--"}
            </p>
            <p className="quick-match__finding">Finding a player for you...</p>
            {search && search.failedPairs > 0 ? (
              <p role="status" className="quick-match__note" data-testid="quick-match-requeued">
                Your opponent did not start the match. Still searching…
              </p>
            ) : (
              <p className="quick-match__note">
                <InfoIcon /> You can cancel and try again anytime.
              </p>
            )}
            <button
              type="button"
              className="online-button online-button--utility quick-match__cancel"
              disabled={busy === "cancel"}
              onClick={() => void act("cancel")}
              data-testid="quick-match-cancel"
            >
              {busy === "cancel" ? "Cancelling…" : "Cancel"}
            </button>
          </>
        )}

        {error ? (
          <p role="alert" className="online-error" data-testid="quick-match-error">
            {error}
          </p>
        ) : offline ? (
          <p role="status" className="quick-match__hint" data-testid="quick-match-offline">
            Connection problem. Trying again…
          </p>
        ) : null}
      </section>
    </>
  );
}

/** After a Quick Match: a new search with a new opponent, shown by the Lobby. There is no rematch without a room. */
export function FindNewMatch() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    if (pending) return;
    setPending(true);
    setError(null);
    const result = await startSearch();
    setPending(false);
    // Already searching, or in another activity: the Lobby shows which.
    if ("search" in result || result.code === "ALREADY_ACTIVE") router.push("/online");
    else setError(quickMatchErrorMessage(result.code));
  }

  return (
    <>
      <button
        type="button"
        className="online-button online-match__next"
        disabled={pending}
        onClick={() => void search()}
        data-testid="match-find-new"
      >
        {pending ? "Searching…" : "Find new match"}
      </button>
      {error ? (
        <p role="alert" className="online-error" data-testid="match-find-new-error">
          {error}
        </p>
      ) : null}
    </>
  );
}
