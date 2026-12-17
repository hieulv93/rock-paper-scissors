"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MATCH_FORMAT_LABEL } from "../match-result";
import { MATCH_FORMATS, ROOM_CODE_LENGTH, roomCodeDigits, type MatchFormat } from "../room-code";
import type { OnlineActivityView, QuickMatchView, RoomStateView } from "../server-api";
import { LeaveRoom } from "./leave-room";
import { BackIcon, BoltIcon, FriendsArt, GearIcon, MysteryCardsArt, PeopleIcon, PlusIcon } from "./lobby-icons";
import { quickMatchErrorMessage, roomErrorMessage } from "./messages";
import { QuickMatchPanel, startSearch, type SearchEnd } from "./quick-match";

type RoomResponse = { room?: RoomStateView; error?: { code?: string } };

/** While a room or match is shown as open, it is checked again this often: it can end by itself. */
const ACTIVITY_POLL_MS = 5000;

const SEARCH_END_TEXT = {
  cancelled: "Your search was cancelled.",
  expired: "No opponent was found within 3 minutes. Press QUICK MATCH to search again, or play with a friend.",
  dropped: "The match was not started in time, so your search ended. Press QUICK MATCH to search again.",
} as const;

/**
 * Online MVP Phase 2: the room or match this player is already in (one activity at a time). Read when the Lobby opens,
 * is shown again, or the server refused a second activity; always null while the room lifecycle is off. "Back to Lobby"
 * leaves the room or match, so this finds one only after another way out (browser back, closed tab, lost connection).
 * Quick Match: also a live search, e.g. after a reload or from another tab.
 */
function useOnlineActivity() {
  const [activity, setActivity] = useState<OnlineActivityView | null>(null);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++latest.current;
    try {
      const response = await fetch("/api/online/activity", { cache: "no-store" });
      const payload = (await response.json().catch(() => ({}))) as { activity?: OnlineActivityView | null };
      // Only the newest read counts: an older answer may be from before the player left.
      if (response.ok && id === latest.current) setActivity(payload.activity ?? null);
    } catch {
      // The server still refuses a second activity; nothing else depends on this read.
    }
  }, []);

  useEffect(() => {
    const load = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => {
      document.removeEventListener("visibilitychange", load);
      // Next.js keeps the Lobby mounted while it is hidden: what it knew is old when it is shown again.
      latest.current += 1;
      setActivity(null);
    };
  }, [refresh]);
  /** What was read is over; an older answer on its way does not bring it back. */
  const forget = useCallback(() => {
    latest.current += 1;
    setActivity(null);
  }, []);

  // The search screen asks by itself.
  const active = activity !== null && activity.kind !== "search";
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void refresh(), ACTIVITY_POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, refresh]);

  return { activity, refresh, forget };
}

/**
 * Online Lobby (approved Quick Match design): the first screen after login, with two separate ways to play. QUICK MATCH
 * searches for a random opponent; while a search is live the Lobby shows QuickMatchPanel instead. PLAY WITH FRIEND
 * creates a Private Room (the creator chooses the match format) or joins one with its code, which is sent in a POST body,
 * never in a URL. All rules stay server-side. On phones PLAY WITH FRIEND is a button that opens its two actions.
 *
 * `header` is the player (ProfileSummary), `nav` the links to the other Online screens (LobbyNav).
 */
export function RoomLobby({ header, nav }: { header?: ReactNode; nav?: ReactNode } = {}) {
  const router = useRouter();
  const [friendOpen, setFriendOpen] = useState(false);
  const [step, setStep] = useState<"menu" | "create" | "join">("menu");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"create" | "join" | "search" | null>(null);
  // WS-04: the format of the room's match, chosen by the creator (Single Round keeps the previous behaviour).
  const [format, setFormat] = useState<MatchFormat>("single");
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<{ requestId: string; initial: QuickMatchView | null } | null>(null);
  const [quickNotice, setQuickNotice] = useState<{ text: string; error: boolean } | null>(null);
  const { activity, refresh: refreshActivity, forget: forgetActivity } = useOnlineActivity();
  // A search found on the server is shown until it has ended, like one started here.
  if (activity?.kind === "search" && search?.requestId !== activity.requestId) {
    setSearch({ requestId: activity.requestId, initial: null });
    setQuickNotice(null);
  }
  const current = activity && activity.kind !== "search" ? activity : null;
  const blocked = pending !== null || current !== null;
  const codeRef = useRef<HTMLInputElement>(null);
  // Set when this Lobby has opened a room or match. With Cache Components, Next.js keeps the /online route mounted but
  // hidden (React <Activity>) while the room is open, and shows it again with its state when the player comes back ("Back
  // to Online Lobby"). Without a reset the Lobby would reappear stuck on "Creating…"/"Joining…" with the previous room
  // code filled in, or on the search that led to the match.
  const resetOnHide = useRef(false);

  useEffect(() => {
    if (step === "join") codeRef.current?.focus();
  }, [step]);

  // Clear the transient Lobby state when Activity hides this route after a room was opened, so returning shows a
  // fresh Lobby. Only this client-side UI state is reset: no room is left, rejoined, created or changed.
  useLayoutEffect(() => {
    return () => {
      if (!resetOnHide.current) return;
      resetOnHide.current = false;
      setPending(null);
      setFriendOpen(false);
      setStep("menu");
      setCode("");
      setError(null);
      setSearch(null);
      setQuickNotice(null);
    };
  }, []);

  const onMatched = useCallback(() => {
    resetOnHide.current = true;
  }, []);
  const onSearchEnded = useCallback(
    (end: SearchEnd) => {
      forgetActivity();
      setSearch(null);
      setQuickNotice(end.reason === "gone" ? { text: end.message, error: true } : { text: SEARCH_END_TEXT[end.reason], error: false });
      void refreshActivity();
    },
    [forgetActivity, refreshActivity],
  );

  async function quickMatch() {
    if (blocked) return;
    setPending("search");
    setQuickNotice(null);
    setError(null);
    const result = await startSearch();
    if ("search" in result) setSearch({ requestId: result.search.requestId, initial: result.search });
    else {
      // Already searching in another tab: the activity opens that search. Otherwise it shows the room or match.
      if (result.code === "ALREADY_ACTIVE") await refreshActivity();
      setQuickNotice({ text: quickMatchErrorMessage(result.code), error: true });
    }
    setPending(null);
  }

  async function submit(kind: "create" | "join", url: string, body?: unknown) {
    setPending(kind);
    setError(null);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body ?? {}),
      });
      const payload = (await response.json().catch(() => ({}))) as RoomResponse;
      if (!response.ok || !payload.room) {
        setError(roomErrorMessage(payload.error?.code));
        setPending(null);
        if (payload.error?.code === "ALREADY_ACTIVE") void refreshActivity();
        return;
      }
      resetOnHide.current = true;
      router.push(`/online/room/${payload.room.roomId}`);
    } catch {
      setError(roomErrorMessage(undefined));
      setPending(null);
    }
  }

  function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (code.length !== ROOM_CODE_LENGTH) {
      setError(roomErrorMessage("INVALID_CODE"));
      return;
    }
    void submit("join", "/api/online/rooms/join", { code });
  }

  function open(next: "menu" | "create" | "join") {
    setStep(next);
    setError(null);
  }

  if (search) {
    return (
      <QuickMatchPanel
        key={search.requestId}
        requestId={search.requestId}
        initialSearch={search.initial}
        onMatched={onMatched}
        onEnded={onSearchEnded}
      />
    );
  }

  return (
    <>
      <Link href="/" prefetch={false} className="online-corner online-corner--back" aria-label="Back to Computer Mode">
        <BackIcon />
      </Link>
      <Link href="/online/profile" className="online-corner online-corner--settings" aria-label="Settings">
        <GearIcon />
      </Link>
      <section aria-labelledby="lobby-heading" className="online-card online-lobby play-lobby" data-testid="online-lobby">
        <div className="play-lobby__player">{header}</div>
        <div className="play-lobby__nav">{nav}</div>
        <div className="play-lobby__main">
          <h2 id="lobby-heading" className="play-lobby__title">
            Online Lobby
          </h2>
          {current ? (
            <div className="online-activity" role="status" data-testid="online-activity" data-kind={current.kind}>
              <span className="online-state-badge online-state-badge--live">{current.kind === "match" ? "In match" : "In room"}</span>
              <div className="online-activity__actions">
                <LeaveRoom
                  key={current.matchId ?? current.roomId}
                  roomId={current.roomId}
                  forfeit={current.kind === "match"}
                  expectedMatchId={current.matchId}
                  label={current.kind === "match" ? "Leave match" : "Leave room"}
                  otherAction={
                    <Link
                      href={current.roomId ? `/online/room/${current.roomId}` : `/online/match/${current.matchId}`}
                      prefetch={false}
                      className="online-button"
                      data-testid="activity-return"
                    >
                      {current.kind === "match" ? "Return to match" : "Return to room"}
                    </Link>
                  }
                  onLeft={() => {
                    setError(null);
                    setQuickNotice(null);
                    void refreshActivity();
                  }}
                />
              </div>
            </div>
          ) : null}
          <div className="play-lobby__modes">
            <section aria-labelledby="quick-match-mode" className="play-mode play-mode--quick">
              <div className="play-mode__art">
                <MysteryCardsArt />
              </div>
              <h3 id="quick-match-mode" className="play-mode__title">
                Quick Match
              </h3>
              <p className="play-mode__text">Find a random opponent and play now!</p>
              {quickNotice ? (
                <p
                  role={quickNotice.error ? "alert" : "status"}
                  className={quickNotice.error ? "online-error" : "play-mode__notice"}
                  data-testid="quick-match-notice"
                >
                  {quickNotice.text}
                </p>
              ) : null}
              <div className="play-mode__actions">
                <button
                  type="button"
                  className="online-button play-mode__primary"
                  disabled={blocked}
                  onClick={() => void quickMatch()}
                  data-testid="quick-match-search"
                >
                  <BoltIcon /> {pending === "search" ? "Searching…" : "Quick Match"}
                </button>
              </div>
            </section>
            <section
              aria-labelledby="friend-mode"
              className="play-mode play-mode--friend"
              data-open={friendOpen || step !== "menu" ? "true" : undefined}
            >
              {/* Phones only (online.css): the two actions open below this button. */}
              <button
                type="button"
                className="online-button online-button--utility play-mode__toggle"
                aria-expanded={friendOpen || step !== "menu"}
                aria-controls="friend-actions"
                onClick={() => {
                  setFriendOpen(!(friendOpen || step !== "menu"));
                  open("menu");
                }}
                data-testid="friend-toggle"
              >
                <PeopleIcon /> Play with Friend
              </button>
              <div className="play-mode__art">
                <FriendsArt />
              </div>
              <h3 id="friend-mode" className="play-mode__title">
                Play with Friend
              </h3>
              <div id="friend-actions" className="play-mode__body">
                {step === "menu" ? (
                  <>
                    <p className="play-mode__text">Create a room and invite a friend with a Room Code.</p>
                    <div className="play-mode__actions">
                      <button
                        type="button"
                        className="online-button online-button--utility"
                        disabled={blocked}
                        onClick={() => open("create")}
                        data-testid="open-create-room"
                      >
                        <PlusIcon /> Create room
                      </button>
                      <button
                        type="button"
                        className="online-button online-button--utility"
                        disabled={blocked}
                        onClick={() => open("join")}
                        data-testid="join-private-room"
                      >
                        <PeopleIcon /> Join room
                      </button>
                    </div>
                  </>
                ) : step === "create" ? (
                  <>
                    <fieldset className="online-format" disabled={blocked} data-testid="match-format">
                      <legend className="online-format__legend">Match format</legend>
                      <div className="online-format__options">
                        {MATCH_FORMATS.map((option) => (
                          <label key={option} className="online-format__option">
                            <input
                              type="radio"
                              name="match-format"
                              value={option}
                              checked={format === option}
                              onChange={() => setFormat(option)}
                              data-testid={`match-format-${option}`}
                            />
                            <span>{MATCH_FORMAT_LABEL[option]}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div className="play-mode__actions">
                      <button
                        type="button"
                        className="online-button"
                        disabled={blocked}
                        onClick={() => void submit("create", "/api/online/rooms", { matchFormat: format })}
                        data-testid="create-room"
                      >
                        {pending === "create" ? "Creating…" : "Create room"}
                      </button>
                      <FriendBack disabled={pending !== null} onClick={() => open("menu")} />
                    </div>
                  </>
                ) : (
                  <form onSubmit={join} className="play-mode__join">
                    <label className="online-lobby__field">
                      <span>Room code from your friend</span>
                      <input
                        ref={codeRef}
                        value={code}
                        onChange={(event) => setCode(roomCodeDigits(event.target.value))}
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        spellCheck={false}
                        className="online-input"
                        data-testid="join-code"
                      />
                    </label>
                    <div className="play-mode__actions">
                      <button type="submit" className="online-button" disabled={blocked} data-testid="join-room">
                        {pending === "join" ? "Joining…" : "Join room"}
                      </button>
                      <FriendBack disabled={pending !== null} onClick={() => open("menu")} />
                    </div>
                  </form>
                )}
                {error ? (
                  <p role="alert" className="online-error">
                    {error}
                  </p>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      </section>
    </>
  );
}

function FriendBack({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className="online-button online-button--utility" disabled={disabled} onClick={onClick} data-testid="friend-back">
      Back
    </button>
  );
}
