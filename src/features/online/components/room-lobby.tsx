"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { normalizeJoinCode } from "../room-code";
import type { RoomStateView } from "../server-api";
import { roomErrorMessage } from "./messages";

type RoomResponse = { room?: RoomStateView; error?: { code?: string } };

/**
 * Online Lobby (approved Multiplayer Entry UX): the first screen after login, with two actions — CREATE PRIVATE ROOM and
 * JOIN PRIVATE ROOM. Joining reveals the code field; the code is sent in a POST body, never in a URL. All room rules
 * stay server-side (WS-02). `footer` holds the account action (SIGN OUT), rendered at the bottom of the same card.
 * Visual style follows the approved Login Screen: light card, yellow border, plain sans-serif type.
 */
export function RoomLobby({ footer }: { footer?: ReactNode } = {}) {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<"create" | "join" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (joining) codeRef.current?.focus();
  }, [joining]);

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
    <section aria-labelledby="lobby-heading" className="online-card online-card--light online-lobby" data-testid="online-lobby">
      <h2 id="lobby-heading" className="online-subheading online-lobby__heading">
        Online Lobby
      </h2>
      <div className="online-actions">
        <button
          type="button"
          className="online-button"
          disabled={pending !== null}
          onClick={() => void submit("create", "/api/online/rooms")}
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
