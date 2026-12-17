import { describe, expect, it, vi } from "vitest";
import { crc32 } from "node:zlib";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

import {
  AVATAR_MAX_INPUT_BYTES,
  isAnimatedPng,
  isAnimatedWebp,
  normalizeAvatarImage,
  parseAvatarContentType,
  sniffImageType,
} from "@/features/online/avatar-image";
import { readLimitedBody } from "@/features/online/request-body";

type Format = "jpeg" | "png" | "webp";

/** A solid-colour test image in the given format (real encoder output, so sharp decodes it fully). */
async function image(format: Format, width = 256, height = width, options: { alpha?: boolean; exif?: boolean } = {}) {
  const base = sharp({
    create: {
      width,
      height,
      channels: options.alpha ? 4 : 3,
      background: options.alpha ? { r: 10, g: 120, b: 200, alpha: 0.5 } : { r: 200, g: 40, b: 60 },
    },
  });
  const encoded = format === "jpeg" ? base.jpeg() : format === "png" ? base.png() : base.webp();
  if (options.exif) {
    encoded.withExif({
      IFD0: { Artist: "Synthetic Tester", Copyright: "fixture" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "10/1 30/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "106/1 40/1 0/1" },
    });
  }
  return new Uint8Array(await encoded.toBuffer());
}

function chunk(type: string, data: Uint8Array): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(data)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A valid PNG turned into an APNG header: an acTL chunk inserted right after IHDR (8-byte signature + 25-byte IHDR). */
async function apng(): Promise<Uint8Array> {
  const png = Buffer.from(await image("png"));
  const acTL = chunk("acTL", new Uint8Array([0, 0, 0, 2, 0, 0, 0, 0]));
  return new Uint8Array(Buffer.concat([png.subarray(0, 33), acTL, png.subarray(33)]));
}

/** An animated WebP container: VP8X with the animation flag, then an ANIM chunk. */
function animatedWebp(): Uint8Array {
  const vp8x = Buffer.alloc(18);
  vp8x.write("VP8X", 0, "ascii");
  vp8x.writeUInt32LE(10, 4);
  vp8x[8] = 0x02; // animation flag
  vp8x.writeUIntLE(255, 12, 3); // canvas width - 1
  vp8x.writeUIntLE(255, 15, 3); // canvas height - 1
  const anim = Buffer.alloc(14);
  anim.write("ANIM", 0, "ascii");
  anim.writeUInt32LE(6, 4);
  const payload = Buffer.concat([Buffer.from("WEBP", "ascii"), vp8x, anim]);
  const header = Buffer.alloc(8);
  header.write("RIFF", 0, "ascii");
  header.writeUInt32LE(payload.length, 4);
  return new Uint8Array(Buffer.concat([header, payload]));
}

async function expectNormalized(result: Awaited<ReturnType<typeof normalizeAvatarImage>>) {
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  const meta = await sharp(result.data).metadata();
  expect(meta.format).toBe("webp");
  expect(meta.width).toBe(512);
  expect(meta.height).toBe(512);
  expect(meta.exif).toBeUndefined();
  expect(meta.icc).toBeUndefined();
  expect(meta.xmp).toBeUndefined();
  expect(result.data.byteLength).toBeLessThanOrEqual(AVATAR_MAX_INPUT_BYTES);
}

describe("WS-07A.2 avatar image normalization (sharp)", () => {
  it.each([
    ["JPEG", "jpeg", "image/jpeg"],
    ["PNG", "png", "image/png"],
    ["WebP", "webp", "image/webp"],
  ] as const)("accepts a static %s and re-encodes it as a 512 x 512 WebP", async (_label, format, type) => {
    await expectNormalized(await normalizeAvatarImage(await image(format), type));
  });

  it("accepts the 128 px and 1024 px boundaries", async () => {
    await expectNormalized(await normalizeAvatarImage(await image("png", 128), "image/png"));
    await expectNormalized(await normalizeAvatarImage(await image("jpeg", 1024), "image/jpeg"));
  });

  it("accepts an extended (VP8X, alpha) WebP that is not animated", async () => {
    const input = await image("webp", 256, 256, { alpha: true });
    expect(isAnimatedWebp(input)).toBe(false);
    await expectNormalized(await normalizeAvatarImage(input, "image/webp"));
  });

  it("strips EXIF and GPS metadata", async () => {
    const input = await image("jpeg", 256, 256, { exif: true });
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const result = await normalizeAvatarImage(input, "image/jpeg");
    await expectNormalized(result);
    if (result.ok) expect(Buffer.from(result.data).includes(Buffer.from("Synthetic Tester"))).toBe(false);
  });

  it("rejects a declared type that does not match the content", async () => {
    expect(await normalizeAvatarImage(await image("png"), "image/jpeg")).toEqual({ ok: false, code: "AVATAR_UNSUPPORTED_TYPE" });
    expect(await normalizeAvatarImage(await image("jpeg"), "image/webp")).toEqual({ ok: false, code: "AVATAR_UNSUPPORTED_TYPE" });
  });

  it.each([
    ["SVG", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><script>alert(1)</script></svg>')],
    ["GIF", Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x3b])],
    ["AVIF", Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from("ftypavif", "ascii"), Buffer.alloc(20)])],
    ["HEIC", Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic", "ascii"), Buffer.alloc(16)])],
    ["random bytes", Buffer.from("not an image at all, just text")],
  ])("rejects %s content declared as PNG", async (_label, bytes) => {
    expect(await normalizeAvatarImage(new Uint8Array(bytes), "image/png")).toEqual({
      ok: false,
      code: "AVATAR_UNSUPPORTED_TYPE",
    });
  });

  it("rejects a real GIF produced by an encoder", async () => {
    const gif = new Uint8Array(await sharp({ create: { width: 256, height: 256, channels: 3, background: "#123456" } }).gif().toBuffer());
    expect(sniffImageType(gif)).toBeNull();
    expect((await normalizeAvatarImage(gif, "image/png")).ok).toBe(false);
  });

  it("rejects an animated PNG (APNG)", async () => {
    const input = await apng();
    expect(isAnimatedPng(input)).toBe(true);
    expect(isAnimatedPng(await image("png"))).toBe(false);
    expect(await normalizeAvatarImage(input, "image/png")).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
  });

  it("rejects an animated WebP", async () => {
    const input = animatedWebp();
    expect(sniffImageType(input)).toBe("image/webp");
    expect(isAnimatedWebp(input)).toBe(true);
    expect(await normalizeAvatarImage(input, "image/webp")).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
  });

  it.each([
    ["truncated JPEG", "jpeg", "image/jpeg"],
    ["truncated PNG", "png", "image/png"],
    ["truncated WebP", "webp", "image/webp"],
  ] as const)("rejects corrupted image data: %s", async (_label, format, type) => {
    const full = await image(format, 512);
    const truncated = full.subarray(0, Math.floor(full.length * 0.6));
    expect(await normalizeAvatarImage(truncated, type)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
  });

  it("rejects a valid signature followed by garbage", async () => {
    const garbage = new Uint8Array(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7)]));
    expect(await normalizeAvatarImage(garbage, "image/jpeg")).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
  });

  it("rejects empty and oversized input before any decoding", async () => {
    expect(await normalizeAvatarImage(new Uint8Array(0), "image/png")).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(await normalizeAvatarImage(new Uint8Array(AVATAR_MAX_INPUT_BYTES + 1), "image/png")).toEqual({
      ok: false,
      code: "AVATAR_TOO_LARGE",
    });
  });

  it.each([
    ["127 x 127 (too small)", 127, 127],
    ["1025 x 1025 (too large)", 1025, 1025],
    ["2048 x 2048 (pixel limit)", 2048, 2048],
    ["256 x 200 (not square)", 256, 200],
  ])("rejects dimensions %s", async (_label, width, height) => {
    expect(await normalizeAvatarImage(await image("png", width, height), "image/png")).toEqual({
      ok: false,
      code: "AVATAR_INVALID_IMAGE",
    });
  });
});

describe("WS-07A.2 avatar request helpers", () => {
  it("parses only the supported avatar content types", () => {
    expect(parseAvatarContentType("image/png")).toBe("image/png");
    expect(parseAvatarContentType("IMAGE/JPEG; charset=binary")).toBe("image/jpeg");
    expect(parseAvatarContentType("image/webp")).toBe("image/webp");
    for (const type of ["image/svg+xml", "image/gif", "image/avif", "image/heic", "application/octet-stream", "", null]) {
      expect(parseAvatarContentType(type)).toBeNull();
    }
  });

  function stream(chunks: number[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
      start(controller) {
        for (const size of chunks) controller.enqueue(new Uint8Array(size).fill(1));
        controller.close();
      },
    });
  }

  it("reads a body within the limit", async () => {
    const body = await readLimitedBody(stream([10, 20, 30]), 60);
    expect(body).toBeInstanceOf(Uint8Array);
    expect((body as Uint8Array).byteLength).toBe(60);
    expect(await readLimitedBody(null, 10)).toEqual(new Uint8Array(0));
  });

  it("stops and cancels as soon as the limit is exceeded", async () => {
    const cancel = vi.fn();
    let pulls = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        controller.enqueue(new Uint8Array(1024));
      },
      cancel,
    });
    expect(await readLimitedBody(endless, 4096)).toBe("too_large");
    expect(cancel).toHaveBeenCalled();
    expect(pulls).toBeLessThan(10);
  });
});
