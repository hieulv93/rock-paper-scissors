"use client";

import { useEffect, useState } from "react";
import type { RoomStateView } from "../server-api";
import { roomErrorMessage } from "./messages";

const POLL_MS = 3000;

/**
 * WS-02 room view. Shows the persisted, server-authoritative room state and re-reads it periodically, so both members
 * converge on the same stateVersion. (Realtime notification is a later work package; persisted state is the source of
 * truth either way.) Access loss (401/404) stops polling and hides the room.
 */
export function RoomView({ initialRoom }: { initialRoom: RoomStateView }) {
  const [room, setRoom] = useState(initialRoom);
  const [lost, setLost] = useState<string | null>(null);

  useEffect(() => {
    if (lost) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/online/rooms/${initialRoom.roomId}`, { cache: "no-store" });
        const payload = (await response.json().catch(() => ({}))) as {
          room?: RoomStateView;
          error?: { code?: string };
        };
        if (cancelled) return;
        if (response.ok && payload.room) {
          const next = payload.room;
          // Ignore stale or duplicate reads: only a newer authoritative version replaces the view.
          setRoom((current) => (next.stateVersion >= current.stateVersion ? next : current));
        } else if (response.status === 401 || response.status === 404) {
          setLost(roomErrorMessage(payload.error?.code));
        }
      } catch {
        // Transient network failure: keep the last persisted state and retry on the next tick.
      }
    }, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [initialRoom.roomId, lost]);

  if (lost) {
    return (
      <p role="alert" className="online-error">
        {lost}
      </p>
    );
  }

  return (
    <section aria-label="Room state" className="online-card" data-testid="room-state">
      <h2 className="online-subheading">Private room</h2>
      <dl className="online-facts">
        <dt>Room code</dt>
        <dd>
          <code data-testid="room-code">{room.joinCode}</code>
        </dd>
        <dt>Status</dt>
        <dd data-testid="room-status">{room.status === "full" ? "Ready: 2 of 2 players" : "Waiting for opponent (1 of 2)"}</dd>
        <dt>Your seat</dt>
        <dd data-testid="room-seat">Player {room.viewerSeat}</dd>
        <dt>State version</dt>
        <dd data-testid="room-version">{room.stateVersion}</dd>
      </dl>
      <ul className="flex flex-col gap-1" data-testid="room-members">
        {room.members.map((member) => (
          <li key={member.seat}>
            Player {member.seat}
            {member.isViewer ? " (you)" : " (opponent)"}
          </li>
        ))}
      </ul>
      <p className="online-note">Online gameplay is not part of this work package.</p>
    </section>
  );
}
