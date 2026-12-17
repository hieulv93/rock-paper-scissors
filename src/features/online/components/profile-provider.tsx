"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useReducer,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { avatarRefreshDelay } from "../avatar-client";
import { EMPTY_PROFILE, ProfileStore } from "../profile-store";

const ProfileContext = createContext<ProfileStore | null>(null);

/** One ProfileStore for every Online screen: the /online layout stays mounted while the player moves between them. */
export function OnlineProfileProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new ProfileStore());
  return <ProfileContext value={store}>{children}</ProfileContext>;
}

/** The layout's store; a component rendered without the layout gets its own. */
export function useProfileStore(): ProfileStore {
  const shared = useContext(ProfileContext);
  const [own] = useState(() => shared ?? new ProfileStore());
  return shared ?? own;
}

const empty = () => EMPTY_PROFILE;

/**
 * The player's own profile. Read when the calling screen is shown (also again: Next.js re-runs Effects for a preserved
 * route) unless a recent one is shared, and just before its signed avatar URL expires. `enabled: false` reads nothing.
 */
export function useSharedProfile({ fetchImpl, enabled = true }: { fetchImpl?: typeof fetch; enabled?: boolean } = {}) {
  const store = useProfileStore();
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, empty);

  // A hidden route does not follow the store. When it is shown again, catch up before the browser paints, so a name or
  // photo changed meanwhile is never shown as it was.
  const [, rerender] = useReducer((count: number) => count + 1, 0);
  useLayoutEffect(() => {
    if (store.getSnapshot() !== snapshot) rerender();
  }, [store, snapshot]);

  const reload = useCallback(() => void store.load(fetchImpl), [store, fetchImpl]);

  useEffect(() => {
    if (enabled) void store.ensure(fetchImpl);
  }, [enabled, store, fetchImpl]);

  const { profile, brokenUrl } = snapshot;
  useEffect(() => {
    if (!enabled || !profile) return;
    const delay = avatarRefreshDelay(profile);
    if (delay === null) return;
    const timer = setTimeout(reload, delay);
    return () => clearTimeout(timer);
  }, [enabled, profile, reload]);

  return {
    ...snapshot,
    store,
    reload,
    /** The avatar to show: null (the default avatar) while the known URL does not load. */
    shownAvatarUrl: profile?.avatarUrl && profile.avatarUrl !== brokenUrl ? profile.avatarUrl : null,
  };
}
