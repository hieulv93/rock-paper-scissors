import type { ProfileView } from "./server-api";

/**
 * WS-07A.2 browser helper for avatar upload (the Profile UI itself is WS-07A.3). It prepares the image locally — square
 * centre crop, 512 × 512, WebP (JPEG where the browser cannot encode WebP), which also drops EXIF/GPS metadata — and
 * talks to the same-origin profile API. The server still decodes and re-encodes everything: nothing here is trusted.
 *
 * Signed avatar URLs expire after 15 minutes: keep them in component state only and fetch the profile again when
 * `avatarRefreshDelay` says so or when the image fails to load. Never store them.
 */

export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp";
export const AVATAR_CLIENT_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_CLIENT_MIN_SIDE = 128;
export const AVATAR_CLIENT_OUTPUT_SIDE = 512;
const ACCEPTED_TYPES = AVATAR_ACCEPT.split(",");

export type AvatarClientErrorCode = "AVATAR_UNSUPPORTED_TYPE" | "AVATAR_TOO_LARGE" | "AVATAR_INVALID_IMAGE";
export type PreparedAvatar = { ok: true; blob: Blob } | { ok: false; code: AvatarClientErrorCode };

export type DecodedImage = { width: number; height: number; close?: () => void };

/** The browser operations used to prepare an avatar; injectable so the logic can be tested without a canvas. */
export type AvatarCanvas = {
  decode(file: Blob): Promise<DecodedImage>;
  /** Draws the square source region scaled to `size` × `size` and encodes it (type `image/webp` or `image/jpeg`). */
  render(image: DecodedImage, crop: { x: number; y: number; side: number }, size: number): Promise<Blob | null>;
};

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/** The real browser implementation (createImageBitmap + canvas). */
export const browserAvatarCanvas: AvatarCanvas = {
  decode: (file) => createImageBitmap(file, { imageOrientation: "from-image" }),
  async render(image, crop, size) {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(image as ImageBitmap, crop.x, crop.y, crop.side, crop.side, 0, 0, size, size);
    const webp = await canvasToBlob(canvas, "image/webp", 0.9);
    // Browsers that cannot encode WebP silently return PNG: use JPEG instead (smaller, accepted by the server).
    if (webp && webp.type === "image/webp") return webp;
    return canvasToBlob(canvas, "image/jpeg", 0.9);
  },
};

/** Validates the selected file and produces the 512 × 512 upload. Rejections mirror the server's error codes. */
export async function prepareAvatarUpload(file: Blob, canvas: AvatarCanvas = browserAvatarCanvas): Promise<PreparedAvatar> {
  if (!ACCEPTED_TYPES.includes(file.type)) return { ok: false, code: "AVATAR_UNSUPPORTED_TYPE" };
  if (file.size === 0) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  if (file.size > AVATAR_CLIENT_MAX_BYTES) return { ok: false, code: "AVATAR_TOO_LARGE" };

  let image: DecodedImage;
  try {
    image = await canvas.decode(file);
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
  try {
    const side = Math.min(image.width, image.height);
    if (!Number.isFinite(side) || side < AVATAR_CLIENT_MIN_SIDE) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
    const crop = { x: Math.floor((image.width - side) / 2), y: Math.floor((image.height - side) / 2), side };
    const blob = await canvas.render(image, crop, AVATAR_CLIENT_OUTPUT_SIDE);
    if (!blob || blob.size === 0) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
    if (blob.size > AVATAR_CLIENT_MAX_BYTES) return { ok: false, code: "AVATAR_TOO_LARGE" };
    return { ok: true, blob };
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  } finally {
    image.close?.();
  }
}

export type ProfileResponse = { ok: true; profile: ProfileView } | { ok: false; code: string };

async function readProfileResponse(response: Response): Promise<ProfileResponse> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // fall through to the generic error
  }
  const profile = (body as { profile?: ProfileView } | null)?.profile;
  if (response.ok && profile) return { ok: true, profile };
  const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
  return { ok: false, code: typeof code === "string" ? code : "SERVER_ERROR" };
}

async function request(fetchImpl: typeof fetch, init?: RequestInit): Promise<ProfileResponse> {
  try {
    return await readProfileResponse(await fetchImpl("/api/online/profile/avatar", { cache: "no-store", ...init }));
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** Uploads a prepared avatar. Safe to retry: every attempt is a new reservation on the server. */
export function uploadAvatar(blob: Blob, fetchImpl: typeof fetch = fetch): Promise<ProfileResponse> {
  return request(fetchImpl, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
}

/** Restores the default avatar. Idempotent. */
export function removeAvatar(fetchImpl: typeof fetch = fetch): Promise<ProfileResponse> {
  return request(fetchImpl, { method: "DELETE" });
}

/** Reads the caller's profile, including a fresh signed avatar URL. */
export async function fetchProfile(fetchImpl: typeof fetch = fetch): Promise<ProfileResponse> {
  try {
    return await readProfileResponse(await fetchImpl("/api/online/profile", { cache: "no-store" }));
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** Milliseconds until the profile should be fetched again for a fresh avatar URL (one minute early); null if none. */
export function avatarRefreshDelay(
  profile: Pick<ProfileView, "avatarUrl" | "avatarUrlExpiresAt">,
  now: number = Date.now(),
  marginMs = 60_000,
): number | null {
  if (!profile.avatarUrl || !profile.avatarUrlExpiresAt) return null;
  const expiresAt = Date.parse(profile.avatarUrlExpiresAt);
  if (Number.isNaN(expiresAt)) return 0;
  return Math.max(0, expiresAt - marginMs - now);
}

/** The default avatar (PO decision D6): the first user-perceived character of the Display Name, upper-cased. */
export function displayNameInitial(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return "?";
  const first =
    typeof Intl !== "undefined" && "Segmenter" in Intl
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(trimmed)[Symbol.iterator]().next().value
          ?.segment
      : Array.from(trimmed)[0];
  return (first ?? "?").toLocaleUpperCase();
}
