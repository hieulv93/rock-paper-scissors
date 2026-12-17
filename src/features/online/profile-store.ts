import { fetchProfile, reusableAvatarUrl } from "./avatar-client";
import type { ProfileView } from "./server-api";

/** A profile read less than this long ago is shown without asking the server again. */
export const PROFILE_FRESH_MS = 60_000;

export type ProfileSnapshot = {
  profile: ProfileView | null;
  /** The signed URL whose image failed to load: the default avatar is shown until another URL arrives. */
  brokenUrl: string | null;
  loading: boolean;
  /** Why the latest read failed. The profile already shown is kept. */
  errorCode: string | null;
};

export const EMPTY_PROFILE: ProfileSnapshot = { profile: null, brokenUrl: null, loading: false, errorCode: null };

/**
 * The signed-in player's own profile, shared by the Lobby, Profile Settings and RPS RANKING so that moving between them
 * does not read it, or download the avatar, again. Held in memory by the Online layout (never in browser storage) and
 * emptied on sign-out and when the account changes. Display data only: it is never evidence of a session, and the
 * server checks every request as before.
 */
export class ProfileStore {
  private snapshot = EMPTY_PROFILE;
  private readonly listeners = new Set<() => void>();
  private readAt = 0;
  private reading: Promise<void> | null = null;
  /** Grows with every read, save and reset: the answer to an older request is ignored. */
  private version = 0;
  /** Grows when the account is forgotten: a save started for that account is ignored afterwards. */
  private account = 0;

  getSnapshot = () => this.snapshot;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private update(change: Partial<ProfileSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change };
    for (const listener of this.listeners) listener();
  }

  /** A screen that shows the profile opened: reads it unless a recent one with a working avatar URL is here. */
  ensure(fetchImpl?: typeof fetch): Promise<void> {
    const { profile, brokenUrl } = this.snapshot;
    const age = Date.now() - this.readAt;
    const usable = profile && (!profile.avatarUrl || profile.avatarUrl !== brokenUrl);
    if (usable && age >= 0 && age < PROFILE_FRESH_MS) return Promise.resolve();
    return this.reading ?? this.load(fetchImpl);
  }

  /** Reads the profile now. What is shown stays until the answer arrives, and also if the read fails. */
  load(fetchImpl?: typeof fetch): Promise<void> {
    const version = ++this.version;
    this.update({ loading: true, errorCode: null });
    const reading = fetchProfile(fetchImpl).then((result) => {
      if (version !== this.version) return;
      if (result.ok) {
        this.apply(result.profile);
        return;
      }
      this.reading = null;
      // The session has ended: nothing of the account stays here.
      if (result.code === "NOT_AUTHENTICATED") this.snapshot = EMPTY_PROFILE;
      this.update({ loading: false, errorCode: result.code });
    });
    this.reading = reading;
    return reading;
  }

  /**
   * Called when a save starts; the returned function takes the profile from the server's successful answer (never called
   * for a rejected save). `newPhoto`: the avatar itself was changed, so its earlier URL is not used again.
   */
  beginSave() {
    const { account } = this;
    return (saved: ProfileView, newPhoto = false) => {
      if (account === this.account) this.apply(saved, newPhoto);
    };
  }

  private apply(next: ProfileView, newPhoto = false) {
    this.version += 1;
    this.reading = null;
    this.readAt = Date.now();
    const { profile: shown, brokenUrl } = this.snapshot;
    const kept = !newPhoto && shown && shown.avatarUrl !== brokenUrl ? reusableAvatarUrl(shown, next) : null;
    this.update({
      profile: kept ? { ...next, ...kept } : next,
      brokenUrl: brokenUrl !== null && brokenUrl === next.avatarUrl ? brokenUrl : null,
      loading: false,
      errorCode: null,
    });
  }

  markBroken(url: string | null) {
    if (url && url === this.snapshot.profile?.avatarUrl) this.update({ brokenUrl: url });
  }

  /** Signing out, or another account signed in: forgets everything, including answers still on their way. */
  clear() {
    this.account += 1;
    this.version += 1;
    this.reading = null;
    this.readAt = 0;
    this.update(EMPTY_PROFILE);
  }
}
