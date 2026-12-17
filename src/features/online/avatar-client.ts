import type { ProfileView } from "./server-api";

/**
 * WS-07A browser helper for avatar upload (the Profile UI itself is WS-07A.3) and the same-origin profile API client.
 *
 * Image processing happens here, in the browser, so camera photos of any size work while the upload stays far below the
 * unchanged 2 MB limit:
 *
 *   1. `loadAvatarSource` (when a file is chosen): the format is detected from the file's bytes (JPEG, PNG, WebP,
 *      HEIC/HEIF), the image is decoded with its EXIF / HEIF orientation applied (HEIC through the browser where it can,
 *      otherwise converted by `heic-to`, loaded only then), and redrawn once as an upright, downscaled working copy
 *      without any metadata. The original file is not kept.
 *   2. The crop preview shows that working copy, and the crop rectangle is computed on its dimensions.
 *   3. `prepareAvatarUpload`: the user's square crop of the working copy is drawn at 512 × 512 and encoded as WebP
 *      (JPEG where the browser cannot encode WebP), quality 0.82, reduced step by step only while the result is above
 *      the 500 KB target. Only this cropped square is ever uploaded.
 *
 * Orientation is applied exactly once: by the decoder in step 1. The working copy and the upload are canvas output,
 * which carries no EXIF, so nothing can rotate them a second time. The server still validates and re-encodes everything
 * it receives (square JPEG/PNG/WebP, 128–1024 px, ≤ 2 MiB): nothing here is trusted.
 *
 * Signed avatar URLs expire after 15 minutes: keep them in component state only and fetch the profile again when
 * `avatarRefreshDelay` says so or when the image fails to load. Never store them.
 */

/** File picker filter. The extensions also match HEIC files that a desktop OS reports without a MIME type. */
export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
/** The upload limit of the server and Storage (unchanged). Only the processed square is measured against it. */
export const AVATAR_CLIENT_MAX_BYTES = 2 * 1024 * 1024;
/** Processed uploads aim to stay below this; quality and size are reduced only while above it. */
export const AVATAR_TARGET_BYTES = 500 * 1024;
/** Largest original file the browser is asked to open (protects phones from decoding huge files). */
export const AVATAR_SOURCE_MAX_BYTES = 40 * 1024 * 1024;
export const AVATAR_CLIENT_MIN_SIDE = 128;
export const AVATAR_CLIENT_OUTPUT_SIDE = 512;
/** Working copy bounds: shorter side ≤ 1536 (3× zoom still yields a full 512 px crop), longer side ≤ 4096. */
export const AVATAR_WORKING_SHORT_SIDE = 1536;
export const AVATAR_WORKING_LONG_SIDE = 4096;
/** Adaptive encoding, in order: quality first, then smaller squares (never below the server's 128 px minimum). */
export const AVATAR_OUTPUT_QUALITIES = [0.82, 0.72, 0.62, 0.52] as const;
export const AVATAR_OUTPUT_SIDES = [512, 384, 256] as const;

export type AvatarClientErrorCode =
  | "AVATAR_UNSUPPORTED_TYPE"
  | "AVATAR_SOURCE_TOO_LARGE"
  | "AVATAR_HEIC_CONVERSION_FAILED"
  | "AVATAR_INVALID_IMAGE"
  | "AVATAR_PROCESSING_FAILED"
  | "AVATAR_TOO_LARGE";
export type PreparedAvatar = { ok: true; blob: Blob } | { ok: false; code: AvatarClientErrorCode };
/** The upright working copy used for the crop preview and the upload; `width`/`height` are its own pixel size. */
export type AvatarSource = { ok: true; blob: Blob; width: number; height: number } | { ok: false; code: AvatarClientErrorCode };

export type AvatarSourceType = "image/jpeg" | "image/png" | "image/webp" | "image/heif";
export type AvatarEncoding = { type: "image/webp" | "image/jpeg" | "image/png"; quality?: number };
export type DecodedImage = { width: number; height: number; close?: () => void };

/** The browser operations used to process an avatar; injectable so the logic can be tested without a canvas. */
export type AvatarCanvas = {
  /** Decodes with EXIF / HEIF orientation applied (the returned size is the upright size). */
  decode(file: Blob): Promise<DecodedImage>;
  /** Draws the whole image at `width` × `height` and encodes it; null if the browser cannot produce that type. */
  resize(image: DecodedImage, width: number, height: number, encoding: AvatarEncoding): Promise<Blob | null>;
  /** Draws the square source region scaled to `size` × `size` and encodes it; null if the type is not produced. */
  render(
    image: DecodedImage,
    crop: { x: number; y: number; side: number },
    size: number,
    encoding: AvatarEncoding,
  ): Promise<Blob | null>;
  /** Converts HEIC/HEIF to an upright JPEG, for browsers that cannot decode HEIC themselves. */
  convertHeif(file: Blob): Promise<Blob>;
};

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function drawAndEncode(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
  encoding: AvatarEncoding,
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  if (encoding.type === "image/jpeg") {
    // JPEG has no transparency: transparent areas become white instead of black.
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  draw(context);
  const blob = await canvasToBlob(canvas, encoding.type, encoding.quality);
  // Release the pixel buffer right away (matters on phones).
  canvas.width = 0;
  canvas.height = 0;
  // A browser that cannot encode the type silently returns PNG instead: report that as "not produced".
  return blob && blob.type === encoding.type ? blob : null;
}

/** The real browser implementation (createImageBitmap + canvas; heic-to only for HEIC the browser cannot decode). */
export const browserAvatarCanvas: AvatarCanvas = {
  decode: (file) => createImageBitmap(file, { imageOrientation: "from-image" }),
  resize: (image, width, height, encoding) =>
    drawAndEncode(width, height, (context) => context.drawImage(image as ImageBitmap, 0, 0, width, height), encoding),
  render: (image, crop, size, encoding) =>
    drawAndEncode(
      size,
      size,
      (context) => context.drawImage(image as ImageBitmap, crop.x, crop.y, crop.side, crop.side, 0, 0, size, size),
      encoding,
    ),
  async convertHeif(file) {
    // Loaded on demand only (a separate chunk); the CSP-safe build runs libheif in a Web Worker.
    const { heicTo } = await import("heic-to/csp");
    return heicTo({ blob: file, type: "image/jpeg", quality: 0.92 });
  },
};

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset + length > bytes.length) return "";
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** ISO-BMFF brands of HEIC/HEIF stills and sequences (iPhone: `heic`; Android/Samsung: also `heix`, `mif1`, …). */
const HEIF_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs", "mif1", "msf1"]);

/**
 * The image format from the file's first bytes (magic numbers), independent of its name or reported MIME type, which
 * are often missing or wrong for HEIC. AVIF (also ISO-BMFF) and every other format return null.
 */
export function sniffAvatarSource(bytes: Uint8Array): AvatarSourceType | null {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  if (ascii(bytes, 4, 4) === "ftyp") {
    const size = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    const end = Math.min(bytes.length, size || bytes.length);
    const brands = [ascii(bytes, 8, 4)];
    for (let offset = 16; offset + 4 <= end; offset += 4) brands.push(ascii(bytes, offset, 4));
    if (brands.some((brand) => brand === "avif" || brand === "avis")) return null;
    if (brands.some((brand) => HEIF_BRANDS.has(brand))) return "image/heif";
  }
  return null;
}

async function readHeader(file: Blob): Promise<Uint8Array> {
  return new Uint8Array(await file.slice(0, 64).arrayBuffer());
}

/** The working-copy size: the upright size scaled down (never up) to the working bounds. */
export function avatarWorkingSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(
    1,
    AVATAR_WORKING_SHORT_SIDE / Math.min(width, height),
    AVATAR_WORKING_LONG_SIDE / Math.max(width, height),
  );
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function decodeSource(
  file: Blob,
  type: AvatarSourceType,
  canvas: AvatarCanvas,
): Promise<{ ok: true; image: DecodedImage } | { ok: false; code: AvatarClientErrorCode }> {
  try {
    return { ok: true, image: await canvas.decode(file) };
  } catch {
    if (type !== "image/heif") return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
  // HEIC this browser cannot decode (e.g. Chrome): convert it to an upright JPEG first. Never upload the original.
  let converted: Blob;
  try {
    converted = await canvas.convertHeif(file);
    if (!converted || converted.size === 0) return { ok: false, code: "AVATAR_HEIC_CONVERSION_FAILED" };
  } catch {
    return { ok: false, code: "AVATAR_HEIC_CONVERSION_FAILED" };
  }
  try {
    return { ok: true, image: await canvas.decode(converted) };
  } catch {
    return { ok: false, code: "AVATAR_HEIC_CONVERSION_FAILED" };
  }
}

/**
 * Opens a chosen file: detects its format, decodes it upright and returns the downscaled working copy used for the crop
 * preview and the upload. The original's size is no longer limited to 2 MB (only the processed upload is).
 */
export async function loadAvatarSource(file: Blob, canvas: AvatarCanvas = browserAvatarCanvas): Promise<AvatarSource> {
  if (file.size === 0) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  if (file.size > AVATAR_SOURCE_MAX_BYTES) return { ok: false, code: "AVATAR_SOURCE_TOO_LARGE" };

  let type: AvatarSourceType | null;
  try {
    type = sniffAvatarSource(await readHeader(file));
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
  if (!type) return { ok: false, code: "AVATAR_UNSUPPORTED_TYPE" };

  const decoded = await decodeSource(file, type, canvas);
  if (!decoded.ok) return decoded;
  const { image } = decoded;
  try {
    const side = Math.min(image.width, image.height);
    if (!Number.isFinite(side) || side < AVATAR_CLIENT_MIN_SIDE) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
    const size = avatarWorkingSize(image.width, image.height);
    // Lossless where the source may be transparent, high-quality JPEG for photos (smaller in memory).
    const encoding: AvatarEncoding =
      type === "image/png" || type === "image/webp" ? { type: "image/png" } : { type: "image/jpeg", quality: 0.92 };
    const blob = await canvas.resize(image, size.width, size.height, encoding);
    if (!blob || blob.size === 0) return { ok: false, code: "AVATAR_PROCESSING_FAILED" };
    return { ok: true, blob, ...size };
  } catch {
    return { ok: false, code: "AVATAR_PROCESSING_FAILED" };
  } finally {
    image.close?.();
  }
}

/**
 * WS-07A.3 crop adjustment chosen in the Profile Settings preview. `zoom` ≥ 1 shrinks the square (1 = the largest
 * square that fits); `x` and `y` move it inside the image from -1 (left/top edge) through 0 (centre) to 1 (right/bottom
 * edge). Omitted, the crop is the centred largest square (the WS-07A.2 behaviour).
 */
export type AvatarCropAdjust = { zoom: number; x: number; y: number };
export const AVATAR_CROP_CENTRED: AvatarCropAdjust = { zoom: 1, x: 0, y: 0 };
const AVATAR_CROP_ZOOM_LIMIT = 3;

/** The largest zoom for an image: at most 3×, and never so far that the square drops below the 128 px minimum. */
export function avatarMaxZoom(width: number, height: number): number {
  const side = Math.min(width, height);
  if (!Number.isFinite(side) || side <= AVATAR_CLIENT_MIN_SIDE) return 1;
  return Math.min(AVATAR_CROP_ZOOM_LIMIT, side / AVATAR_CLIENT_MIN_SIDE);
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0;
}

/** The square source region for an image and crop adjustment. Used both for the upload and for the on-screen preview. */
export function avatarCropRect(
  width: number,
  height: number,
  adjust: AvatarCropAdjust = AVATAR_CROP_CENTRED,
): { x: number; y: number; side: number } {
  const zoom = Math.max(1, clamp(adjust.zoom, 1, avatarMaxZoom(width, height)));
  const side = Math.floor(Math.min(width, height) / zoom);
  const x = Math.floor(((width - side) * (1 + clamp(adjust.x, -1, 1))) / 2);
  const y = Math.floor(((height - side) * (1 + clamp(adjust.y, -1, 1))) / 2);
  return { x, y, side };
}

/**
 * Encodes the crop adaptively: WebP (JPEG where WebP cannot be encoded) at 512 px and quality 0.82 first; only while
 * the result is above the 500 KB target are lower qualities, then smaller squares tried. The first result within the
 * target wins; otherwise the smallest result within the 2 MB limit; otherwise AVATAR_TOO_LARGE.
 */
async function encodeAvatar(
  canvas: AvatarCanvas,
  image: DecodedImage,
  crop: { x: number; y: number; side: number },
): Promise<PreparedAvatar> {
  let type: "image/webp" | "image/jpeg" = "image/webp";
  let smallest: Blob | null = null;
  for (const size of AVATAR_OUTPUT_SIDES) {
    for (const quality of AVATAR_OUTPUT_QUALITIES) {
      let blob = await canvas.render(image, crop, size, { type, quality });
      if (!blob && type === "image/webp") {
        type = "image/jpeg";
        blob = await canvas.render(image, crop, size, { type, quality });
      }
      if (!blob || blob.size === 0) return { ok: false, code: "AVATAR_PROCESSING_FAILED" };
      if (blob.size <= AVATAR_TARGET_BYTES) return { ok: true, blob };
      if (blob.size <= AVATAR_CLIENT_MAX_BYTES && (!smallest || blob.size < smallest.size)) smallest = blob;
    }
  }
  return smallest ? { ok: true, blob: smallest } : { ok: false, code: "AVATAR_TOO_LARGE" };
}

/** Produces the upload from the working copy (see `loadAvatarSource`) and the chosen crop. Only this blob is sent. */
export async function prepareAvatarUpload(
  source: Blob,
  canvas: AvatarCanvas = browserAvatarCanvas,
  adjust?: AvatarCropAdjust,
): Promise<PreparedAvatar> {
  if (source.size === 0) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  let image: DecodedImage;
  try {
    image = await canvas.decode(source);
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
  try {
    const side = Math.min(image.width, image.height);
    if (!Number.isFinite(side) || side < AVATAR_CLIENT_MIN_SIDE) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
    return await encodeAvatar(canvas, image, avatarCropRect(image.width, image.height, adjust));
  } catch {
    return { ok: false, code: "AVATAR_PROCESSING_FAILED" };
  } finally {
    image.close?.();
  }
}

/** The file sent to the server: the processed blob, named after its actual type. */
export function avatarUploadFile(blob: Blob): File {
  const extension = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/png" ? "png" : "webp";
  return new File([blob], `avatar.${extension}`, { type: blob.type });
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

/**
 * WS-07A.3: saves the Display Name through `POST /api/online/profile` (`{ displayName }` only). The server and the
 * database validate it again; the response is the caller's whole profile.
 */
export async function saveDisplayName(displayName: string, fetchImpl: typeof fetch = fetch): Promise<ProfileResponse> {
  try {
    return await readProfileResponse(
      await fetchImpl("/api/online/profile", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName }),
      }),
    );
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/** Reads the caller's profile, including a fresh signed avatar URL. */
export async function fetchProfile(fetchImpl: typeof fetch = fetch): Promise<ProfileResponse> {
  try {
    return await readProfileResponse(await fetchImpl("/api/online/profile", { cache: "no-store" }));
  } catch {
    return { ok: false, code: "NETWORK_ERROR" };
  }
}

/**
 * Every response signs an avatar again. The earlier URL and its expiry if it shows the same photo and is valid for more
 * than another minute, so the browser does not download the photo again; otherwise null. A new photo has a new path.
 */
export function reusableAvatarUrl(
  previous: Pick<ProfileView, "avatarUrl" | "avatarUrlExpiresAt">,
  next: Pick<ProfileView, "avatarUrl">,
  now: number = Date.now(),
): { avatarUrl: string; avatarUrlExpiresAt: string } | null {
  const { avatarUrl, avatarUrlExpiresAt } = previous;
  if (!avatarUrl || !avatarUrlExpiresAt || !next.avatarUrl) return null;
  if (avatarUrl.split("?")[0] !== next.avatarUrl.split("?")[0]) return null;
  return Date.parse(avatarUrlExpiresAt) - now > 60_000 ? { avatarUrl, avatarUrlExpiresAt } : null;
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
