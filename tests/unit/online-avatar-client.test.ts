import { describe, expect, it, vi } from "vitest";
import {
  type AvatarCanvas,
  type DecodedImage,
  avatarRefreshDelay,
  displayNameInitial,
  fetchProfile,
  prepareAvatarUpload,
  removeAvatar,
  uploadAvatar,
} from "@/features/online/avatar-client";

const MiB = 1024 * 1024;

function file(type: string, size = 1000) {
  return new Blob([new Uint8Array(size)], { type });
}

function fakeCanvas(image: DecodedImage | Error, output: Blob | null = new Blob([new Uint8Array(10)], { type: "image/webp" })) {
  const canvas = {
    decode: vi.fn(async () => {
      if (image instanceof Error) throw image;
      return image;
    }),
    render: vi.fn(async () => output),
  } satisfies AvatarCanvas;
  return canvas;
}

describe("WS-07A.2 prepareAvatarUpload", () => {
  it("centre-crops to a square and renders 512 x 512", async () => {
    const close = vi.fn();
    const image = { width: 800, height: 600, close };
    const canvas = fakeCanvas(image);

    const result = await prepareAvatarUpload(file("image/jpeg"), canvas);

    expect(result.ok).toBe(true);
    expect(canvas.render).toHaveBeenCalledWith(image, { x: 100, y: 0, side: 600 }, 512);
    expect(close).toHaveBeenCalledOnce();
  });

  it.each(["image/svg+xml", "image/gif", "image/avif", "image/heic", ""])("rejects type %j before decoding", async (type) => {
    const canvas = fakeCanvas({ width: 512, height: 512 });
    expect(await prepareAvatarUpload(file(type), canvas)).toEqual({ ok: false, code: "AVATAR_UNSUPPORTED_TYPE" });
    expect(canvas.decode).not.toHaveBeenCalled();
  });

  it("rejects empty and oversized files before decoding", async () => {
    const canvas = fakeCanvas({ width: 512, height: 512 });
    expect(await prepareAvatarUpload(file("image/png", 0), canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(await prepareAvatarUpload(file("image/png", 2 * MiB + 1), canvas)).toEqual({ ok: false, code: "AVATAR_TOO_LARGE" });
    expect(canvas.decode).not.toHaveBeenCalled();
  });

  it("rejects undecodable images and images smaller than 128 px", async () => {
    expect(await prepareAvatarUpload(file("image/png"), fakeCanvas(new Error("bad")))).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    const close = vi.fn();
    expect(await prepareAvatarUpload(file("image/png"), fakeCanvas({ width: 400, height: 127, close }))).toEqual({
      ok: false,
      code: "AVATAR_INVALID_IMAGE",
    });
    expect(close).toHaveBeenCalledOnce();
  });

  it("rejects a failed or oversized render and still releases the image", async () => {
    const close = vi.fn();
    const image = { width: 512, height: 512, close };
    expect(await prepareAvatarUpload(file("image/webp"), fakeCanvas(image, null))).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    const huge = new Blob([new Uint8Array(2 * MiB + 1)], { type: "image/webp" });
    expect(await prepareAvatarUpload(file("image/webp"), fakeCanvas(image, huge))).toEqual({ ok: false, code: "AVATAR_TOO_LARGE" });
    const throwing = { decode: async () => image, render: async () => Promise.reject(new Error("x")) };
    expect(await prepareAvatarUpload(file("image/webp"), throwing)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(close).toHaveBeenCalledTimes(3);
  });
});

describe("WS-07A.2 avatar API client", () => {
  const profile = { displayName: "Ana", avatarUrl: "https://x/y", avatarUrlExpiresAt: "2026-12-15T10:15:00.000Z", updatedAt: "t" };

  it("uploads with the blob's content type to the same-origin endpoint", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ profile }));
    const blob = new Blob([new Uint8Array(4)], { type: "image/webp" });

    expect(await uploadAvatar(blob, fetchImpl)).toEqual({ ok: true, profile });
    expect(fetchImpl).toHaveBeenCalledWith("/api/online/profile/avatar", {
      cache: "no-store",
      method: "POST",
      headers: { "Content-Type": "image/webp" },
      body: blob,
    });
  });

  it("removes and fetches the profile", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ profile }));
    expect(await removeAvatar(fetchImpl)).toEqual({ ok: true, profile });
    expect(fetchImpl).toHaveBeenLastCalledWith("/api/online/profile/avatar", { cache: "no-store", method: "DELETE" });
    expect(await fetchProfile(fetchImpl)).toEqual({ ok: true, profile });
    expect(fetchImpl).toHaveBeenLastCalledWith("/api/online/profile", { cache: "no-store" });
  });

  it("maps error bodies, malformed bodies and network failures", async () => {
    const blob = new Blob([new Uint8Array(4)], { type: "image/webp" });
    const conflict = vi.fn(async () => Response.json({ error: { code: "AVATAR_UPLOAD_SUPERSEDED" } }, { status: 409 }));
    expect(await uploadAvatar(blob, conflict)).toEqual({ ok: false, code: "AVATAR_UPLOAD_SUPERSEDED" });
    const html = vi.fn(async () => new Response("<html>", { status: 500 }));
    expect(await removeAvatar(html)).toEqual({ ok: false, code: "SERVER_ERROR" });
    const offline = vi.fn(async () => Promise.reject(new TypeError("offline")));
    expect(await fetchProfile(offline)).toEqual({ ok: false, code: "NETWORK_ERROR" });
  });
});

describe("WS-07A.2 avatarRefreshDelay", () => {
  const now = Date.parse("2026-12-15T10:00:00.000Z");

  it("refreshes one minute before the signed URL expires", () => {
    expect(avatarRefreshDelay({ avatarUrl: "u", avatarUrlExpiresAt: "2026-12-15T10:15:00.000Z" }, now)).toBe(14 * 60_000);
  });

  it("refreshes immediately when expired or unparsable, and never without an avatar", () => {
    expect(avatarRefreshDelay({ avatarUrl: "u", avatarUrlExpiresAt: "2026-12-15T09:00:00.000Z" }, now)).toBe(0);
    expect(avatarRefreshDelay({ avatarUrl: "u", avatarUrlExpiresAt: "nope" }, now)).toBe(0);
    expect(avatarRefreshDelay({ avatarUrl: null, avatarUrlExpiresAt: null }, now)).toBeNull();
  });
});

describe("WS-07A.2 displayNameInitial (default avatar, D6)", () => {
  it("uses the first grapheme, upper-cased", () => {
    expect(displayNameInitial("ana")).toBe("A");
    expect(displayNameInitial("  player-1")).toBe("P");
    expect(displayNameInitial(String.fromCodePoint(0x1b0, 0x1edb, 0x63))).toBe(String.fromCodePoint(0x1af)); // Vietnamese
    const family = String.fromCodePoint(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
    expect(displayNameInitial(family + "x")).toBe(family); // ZWJ emoji sequence stays whole
    expect(displayNameInitial("   ")).toBe("?");
  });
});
