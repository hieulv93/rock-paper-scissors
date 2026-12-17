import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROFILE_FRESH_MS, ProfileStore } from "@/features/online/profile-store";
import type { ProfileView } from "@/features/online/server-api";

/** P2-02: the profile shared by the Lobby, Profile Settings and RPS RANKING. */
const NOW = new Date("2026-12-17T10:00:00.000Z");
const MINUTE = 60_000;
const url = (photo: string, token: string) => `https://storage.example/sign/rps-avatars/v1/${photo}?token=${token}`;
const inMinutes = (n: number) => new Date(Date.now() + n * MINUTE).toISOString();

function view(over: Partial<ProfileView> = {}): ProfileView {
  return { displayName: "Ann", avatarUrl: url("a", "t1"), avatarUrlExpiresAt: inMinutes(15), updatedAt: NOW.toISOString(), ...over };
}
const answer = (profile: ProfileView) => new Response(JSON.stringify({ profile }));
const failure = (code: string, status: number) => new Response(JSON.stringify({ error: { code } }), { status });

let answers: Array<() => Response | Promise<Response>>;
const fetchImpl = vi.fn(async () => answers.shift()!()) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
let store: ProfileStore;
const shown = () => store.getSnapshot();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  fetchImpl.mockClear();
  answers = [];
  store = new ProfileStore();
});
afterEach(() => vi.useRealTimers());

describe("reading", () => {
  it("reads once for screens opened one after another, and at the same time", async () => {
    answers = [() => answer(view())];
    await Promise.all([store.ensure(fetchImpl), store.ensure(fetchImpl)]);
    await store.ensure(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(shown()).toMatchObject({ profile: { displayName: "Ann" }, loading: false, errorCode: null });
  });

  it("reads again when the profile is no longer recent, showing the known one meanwhile", async () => {
    answers = [() => answer(view()), () => answer(view({ displayName: "Anna" }))];
    await store.ensure(fetchImpl);
    vi.setSystemTime(Date.now() + PROFILE_FRESH_MS);
    const reading = store.ensure(fetchImpl);
    expect(shown().profile?.displayName).toBe("Ann");
    await reading;
    expect(shown().profile?.displayName).toBe("Anna");
  });

  it("keeps the profile when a later read fails, and reports the failure", async () => {
    answers = [() => answer(view()), () => failure("SERVER_ERROR", 500)];
    await store.load(fetchImpl);
    await store.load(fetchImpl);
    expect(shown()).toMatchObject({ profile: { displayName: "Ann" }, errorCode: "SERVER_ERROR", loading: false });
  });

  it("forgets the profile when the server says the session has ended", async () => {
    answers = [() => answer(view()), () => failure("NOT_AUTHENTICATED", 401)];
    await store.load(fetchImpl);
    await store.load(fetchImpl);
    expect(shown()).toMatchObject({ profile: null, errorCode: "NOT_AUTHENTICATED" });
  });
});

describe("signed avatar URLs", () => {
  async function afterSecondRead(second: () => ProfileView, minutes: number) {
    answers = [() => answer(view()), () => answer(second())];
    await store.load(fetchImpl);
    vi.setSystemTime(Date.now() + minutes * MINUTE);
    await store.load(fetchImpl);
    return shown().profile;
  }

  it("keeps the URL, with its own expiry, while it is valid for the same photo", async () => {
    const first = inMinutes(15);
    expect(await afterSecondRead(() => view({ avatarUrl: url("a", "t2") }), 5)).toMatchObject({ avatarUrl: url("a", "t1"), avatarUrlExpiresAt: first });
  });

  it("takes the new URL when the old one is about to expire", async () => {
    expect((await afterSecondRead(() => view({ avatarUrl: url("a", "t2") }), 14))?.avatarUrl).toBe(url("a", "t2"));
  });

  it("takes another photo at once, and none when the photo was removed", async () => {
    expect((await afterSecondRead(() => view({ avatarUrl: url("b", "t2") }), 0))?.avatarUrl).toBe(url("b", "t2"));
    store = new ProfileStore();
    expect((await afterSecondRead(() => view({ avatarUrl: null, avatarUrlExpiresAt: null }), 0))?.avatarUrl).toBeNull();
  });

  it("reads again for a URL that does not load, and does not use it again", async () => {
    answers = [() => answer(view()), () => answer(view({ avatarUrl: url("a", "t2") }))];
    await store.ensure(fetchImpl);
    store.markBroken(url("a", "t1"));
    expect(shown().brokenUrl).toBe(url("a", "t1"));
    await store.ensure(fetchImpl);
    expect(shown()).toMatchObject({ profile: { avatarUrl: url("a", "t2") }, brokenUrl: null });
  });
});

describe("saving", () => {
  it("shows a saved profile at once; an older read cannot undo it", async () => {
    let late!: (response: Response) => void;
    answers = [() => answer(view()), () => new Promise<Response>((resolve) => (late = resolve))];
    await store.load(fetchImpl);
    const reading = store.load(fetchImpl);
    store.beginSave()(view({ displayName: "Saved" }));
    late(answer(view({ displayName: "Ann" })));
    await reading;
    expect(shown()).toMatchObject({ profile: { displayName: "Saved" }, loading: false });
    await store.ensure(fetchImpl);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("uses the server's URL after the photo was changed", async () => {
    answers = [() => answer(view())];
    await store.load(fetchImpl);
    store.beginSave()(view({ avatarUrl: url("a", "t2") }), true);
    expect(shown().profile?.avatarUrl).toBe(url("a", "t2"));
  });
});

describe("account changes", () => {
  it("clear() forgets the profile and ignores answers for the previous account", async () => {
    let late!: (response: Response) => void;
    answers = [() => answer(view()), () => new Promise<Response>((resolve) => (late = resolve)), () => answer(view({ displayName: "Bo", avatarUrl: null }))];
    await store.load(fetchImpl);
    const saved = store.beginSave();
    const reading = store.load(fetchImpl);
    store.clear();
    expect(shown().profile).toBeNull();
    late(answer(view()));
    await reading;
    saved(view({ displayName: "Ann saved" }));
    expect(shown().profile).toBeNull();
    await store.ensure(fetchImpl);
    expect(shown().profile).toMatchObject({ displayName: "Bo", avatarUrl: null });
  });
});
