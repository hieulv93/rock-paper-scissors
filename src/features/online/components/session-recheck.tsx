"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { localUserId, sessionChanged, type ScreenSession } from "../session-recheck";
import { useProfileStore } from "./profile-provider";

/** Server renders already shown in this tab (by `stamp`), with the user each was shown to. */
const shownTo = new Map<string, Promise<string | null>>();

async function loadClient() {
  const { createBrowserSupabase } = await import("../supabase/browser");
  return createBrowserSupabase();
}

/**
 * The Lobby, Profile Settings and RPS RANKING are shown again at once when the player returns to them
 * (`unstable_dynamicStaleTime` in their pages), without waiting for the server. This makes the check the server made
 * before, in the background: if the session ended or belongs to somebody else by now, the shared profile is forgotten
 * and the server renders the screen again. It authorizes nothing.
 *
 * `stamp` is new in every server render, so the render that was just checked by the server is not checked twice.
 */
export function SessionRecheck({ rendered, stamp }: { rendered: ScreenSession; stamp: string }) {
  const router = useRouter();
  const store = useProfileStore();

  useEffect(() => {
    let cancelled = false;
    const recheck = async () => {
      const client = await loadClient();
      const userId = await shownTo.get(stamp);
      if (!client || cancelled || !(await sessionChanged(client, rendered, userId ?? null)) || cancelled) return;
      store.clear();
      if (rendered === "signed-in") void store.ensure();
      router.refresh();
    };
    const run = () => void recheck().catch(() => undefined);

    if (shownTo.has(stamp)) run();
    else shownTo.set(stamp, loadClient().then((client) => (client ? localUserId(client) : null)).catch(() => null));

    // The browser restored the whole page (back button after leaving the site, or after signing out).
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) run();
    };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      cancelled = true;
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [rendered, stamp, router, store]);

  return null;
}
