"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { MATCH_FORMAT_LABEL } from "../match-result";
import { MATCH_FORMATS, normalizeJoinCode, type MatchFormat } from "../room-code";
import type { RoomStateView } from "../server-api";
import { roomErrorMessage } from "./messages";

type RoomResponse = { room?: RoomStateView; error?: { code?: string } };

/**
 * Online Lobby (approved Multiplayer Entry UX): the first screen after login, with two actions — CREATE PRIVATE ROOM and
 * JOIN PRIVATE ROOM. WS-04: the creator chooses the match format (Single Round, Best of 3, Best of 5) before creating. Joining reveals the code field; the code is sent in a POST body, never in a URL. All room rules
 * stay server-side (WS-02). `footer` holds RPS RANKING and the account action (SIGN OUT), at the bottom of the same card;
 * `header` (WS-07A.3) holds the player's profile summary with EDIT PROFILE, under the heading.
 * Visual style: the shared Online navy card with gold border; gold primary, navy secondary and utility actions.
 */
export function RoomLobby({ header, footer }: { header?: ReactNode; footer?: ReactNode } = {}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"create" | "join" | null>(null);
  // WS-04: the format of the room's match, chosen by the creator (Single Round keeps the previous behaviour).
  const [format, setFormat] = useState<MatchFormat>("single");
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  // Set when this Lobby has opened a room. With Cache Components, Next.js keeps the /online route mounted but hidden
  // (React <Activity>) while the room is open, and shows it again with its state when the player comes back ("Back to
  // Online Lobby"). Without a reset the Lobby would reappear stuck on "Creating…"/"Joining…" with the previous room
  // code filled in.
  const resetOnHide = useRef(false);

  useEffect(() => {
    if (joining) codeRef.current?.focus();
  }, [joining]);

  // Clear the transient Lobby state when Activity hides this route after a room was opened, so returning shows a
  // fresh Lobby. Only this client-side UI state is reset: no room is left, rejoined, created or changed.
  useLayoutEffect(() => {
    return () => {
      if (!resetOnHide.current) return;
      resetOnHide.current = false;
      setPending(null);
      setJoining(false);
      setCode("");
      setError(null);
    };
  }, []);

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
    const normalized = normalizeJoinCode(code);
    if (!normalized) {
      setError(roomErrorMessage("INVALID_CODE"));
      return;
    }
    void submit("join", "/api/online/rooms/join", { code: normalized });
  }

  return (
    <section aria-labelledby="lobby-heading" className="online-card online-lobby" data-testid="online-lobby">
      <h2 id="lobby-heading" className="online-subheading online-lobby__heading">
        Online Lobby
      </h2>
      {header}
      <fieldset className="online-format" disabled={pending !== null} data-testid="match-format">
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
      <div className="online-actions">
        <button
          type="button"
          className="online-button"
          disabled={pending !== null}
          onClick={() => void submit("create", "/api/online/rooms", { matchFormat: format })}
          data-testid="create-room"
        >
          {pending === "create" ? "Creating…" : "Create private room"}
        </button>
        <button
          type="button"
          className="online-button online-button--secondary"
          aria-expanded={joining}
          aria-controls="join-room-form"
          disabled={pending !== null}
          onClick={() => {
            setJoining((open) => !open);
            setError(null);
          }}
          data-testid="join-private-room"
        >
          Join private room
        </button>
      </div>
      {joining ? (
        <form id="join-room-form" onSubmit={join} className="online-join">
          <label className="online-lobby__field">
            <span>Room code from your friend</span>
            <input
              ref={codeRef}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={12}
              className="online-input"
              data-testid="join-code"
            />
          </label>
          <button type="submit" className="online-button" disabled={pending !== null} data-testid="join-room">
            {pending === "join" ? "Joining…" : "Join room"}
          </button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="online-error">
          {error}
        </p>
      ) : null}
      {footer}
    </section>
  );
}
