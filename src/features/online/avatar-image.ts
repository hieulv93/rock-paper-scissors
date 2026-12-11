import "server-only";

import sharp, { type Metadata, type SharpOptions } from "sharp";

/**
 * WS-07A.2 server-side avatar processing (PO decisions D3–D5). The upload is never trusted: the declared type, the file
 * signature and sharp's own format detection must agree; animated and unsupported formats are rejected; the image is
 * fully decoded (corrupt data fails) and re-encoded as a 512 × 512 WebP without any metadata (EXIF, GPS, ICC, XMP).
 *
 * Resource limits, in the order they apply:
 *   1. the request body is read with a hard byte cap (readLimitedBody) — never more than 2 MiB is buffered;
 *   2. cheap signature and animation checks on the raw bytes;
 *   3. sharp reads only the header with `limitInputPixels` = 1024 × 1024, so a decompression bomb is refused before any
 *      pixel is decoded; width/height must be square and 128–1024;
 *   4. only then the full decode + resize + WebP encode. sharp's cache is disabled (serverless: no memory kept between
 *      requests) and it works on one image at a time.
 *
 * sharp runs in the Node.js runtime only (the default for Route Handlers; never import this from Edge or client code).
 */

export const AVATAR_MAX_INPUT_BYTES = 2 * 1024 * 1024;
export const AVATAR_MIN_SIDE = 128;
export const AVATAR_MAX_SIDE = 1024;
export const AVATAR_OUTPUT_SIDE = 512;
export const AVATAR_OUTPUT_TYPE = "image/webp";

export const AVATAR_INPUT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type AvatarInputType = (typeof AVATAR_INPUT_TYPES)[number];

const SHARP_FORMAT: Record<AvatarInputType, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export type AvatarImageError = "AVATAR_UNSUPPORTED_TYPE" | "AVATAR_INVALID_IMAGE" | "AVATAR_TOO_LARGE";
export type AvatarImageResult = { ok: true; data: Buffer } | { ok: false; code: AvatarImageError };

sharp.cache(false);
sharp.concurrency(1);

const SHARP_INPUT: SharpOptions = {
  limitInputPixels: AVATAR_MAX_SIDE * AVATAR_MAX_SIDE,
  // Strictest level: truncated or otherwise damaged image data is rejected instead of partially decoded.
  failOn: "warning",
  sequentialRead: true,
};

/** The media type of a Content-Type header if it is a supported avatar input type (parameters ignored). */
export function parseAvatarContentType(header: string | null): AvatarInputType | null {
  const type = header?.split(";")[0]?.trim().toLowerCase();
  return (AVATAR_INPUT_TYPES as readonly string[]).includes(type ?? "") ? (type as AvatarInputType) : null;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
  if (offset + length > bytes.length) return "";
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function uint32be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>> 0;
}

function uint32le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The image type from the file signature (magic bytes), independent of any name or declared type. */
export function sniffImageType(bytes: Uint8Array): AvatarInputType | null {
  if (bytes.length >= 8 && PNG_SIGNATURE.every((value, index) => bytes[index] === value)) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  return null;
}

/** APNG: an `acTL` chunk before the first `IDAT`. libvips would silently decode only the first frame. */
export function isAnimatedPng(bytes: Uint8Array): boolean {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = uint32be(bytes, offset);
    const type = ascii(bytes, offset + 4, 4);
    if (type === "acTL") return true;
    if (type === "IDAT" || type === "IEND") return false;
    offset += 12 + length;
  }
  return false;
}

/** Animated WebP: the VP8X animation flag, or an ANIM / ANMF chunk anywhere in the RIFF container. */
export function isAnimatedWebp(bytes: Uint8Array): boolean {
  if (ascii(bytes, 12, 4) === "VP8X" && bytes.length > 20 && (bytes[20] & 0x02) !== 0) return true;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = ascii(bytes, offset, 4);
    if (type === "ANIM" || type === "ANMF") return true;
    const length = uint32le(bytes, offset + 4);
    offset += 8 + length + (length % 2);
  }
  return false;
}

/**
 * Reads a request body with a hard cap: stops (and cancels the stream) as soon as more than `maxBytes` arrive, so an
 * oversized or chunked upload is never fully buffered.
 */
export async function readLimitedBody(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array | "too_large"> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return "too_large";
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

/** Validates and normalizes one avatar upload. `declared` is the request's (already supported) Content-Type. */
export async function normalizeAvatarImage(input: Uint8Array, declared: AvatarInputType): Promise<AvatarImageResult> {
  if (input.byteLength === 0) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  if (input.byteLength > AVATAR_MAX_INPUT_BYTES) return { ok: false, code: "AVATAR_TOO_LARGE" };

  // Content, not the declared type or a file name, decides the format; both must agree (SVG, GIF, AVIF, HEIC, … fail).
  const detected = sniffImageType(input);
  if (detected === null || detected !== declared) return { ok: false, code: "AVATAR_UNSUPPORTED_TYPE" };
  if (detected === "image/png" && isAnimatedPng(input)) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  if (detected === "image/webp" && isAnimatedWebp(input)) return { ok: false, code: "AVATAR_INVALID_IMAGE" };

  let metadata: Metadata;
  try {
    // Header only; throws for malformed headers and for more than 1024 × 1024 pixels.
    metadata = await sharp(input, SHARP_INPUT).metadata();
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
  if (metadata.format !== SHARP_FORMAT[detected]) return { ok: false, code: "AVATAR_UNSUPPORTED_TYPE" };
  if ((metadata.pages ?? 1) > 1) return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  const { width, height } = metadata;
  if (!width || !height || width !== height || width < AVATAR_MIN_SIDE || width > AVATAR_MAX_SIDE) {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }

  try {
    const data = await sharp(input, SHARP_INPUT)
      .rotate() // apply EXIF orientation before the metadata is dropped
      .resize(AVATAR_OUTPUT_SIDE, AVATAR_OUTPUT_SIDE, { fit: "cover" })
      .webp({ quality: 85 })
      .toBuffer(); // no keepMetadata/withMetadata: EXIF, GPS, ICC and XMP are not written
    if (data.byteLength === 0 || data.byteLength > AVATAR_MAX_INPUT_BYTES) {
      return { ok: false, code: "AVATAR_INVALID_IMAGE" };
    }
    return { ok: true, data };
  } catch {
    return { ok: false, code: "AVATAR_INVALID_IMAGE" };
  }
}
