"use client";

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { IDLE_PRESENCE, OnlinePresence } from "../presence-client";

const PresenceContext = createContext<OnlinePresence | null>(null);

/** Loaded only in the browser, after hydration; the static Online shell does not depend on Supabase. */
async function loadClient() {
  const { createBrowserSupabase } = await import("../supabase/browser");
  return createBrowserSupabase();
}

/**
 * WS-09: keeps the signed-in player's presence for as long as any Online page is open. Rendered by the /online layout,
 * the only one shared by the Lobby, a room and a match: layouts stay mounted during navigation, so players in a match
 * remain in the list and moving between pages never opens a second channel. It does nothing while signed out.
 */
export function OnlinePresenceProvider({ children }: { children: ReactNode }) {
  const [presence] = useState(() => new OnlinePresence(loadClient));
  useEffect(() => {
    presence.start();
    return () => presence.stop();
  }, [presence]);
  return <PresenceContext value={presence}>{children}</PresenceContext>;
}

const noSubscription = () => () => {};
const idle = () => IDLE_PRESENCE;

export function useOnlinePresence() {
  const presence = useContext(PresenceContext);
  return useSyncExternalStore(presence?.subscribe ?? noSubscription, presence?.getSnapshot ?? idle, idle);
}

/**
 * Tells the other players' Lobbies to read statuses again whenever `activity` changes (room status, match and its
 * status). The value itself is never sent.
 */
export function usePresenceActivity(activity: string) {
  const touch = useContext(PresenceContext)?.touch;
  useEffect(() => {
    touch?.();
  }, [activity, touch]);
}
