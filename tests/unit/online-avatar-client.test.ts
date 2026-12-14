import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type AvatarCanvas,
  type AvatarEncoding,
  type DecodedImage,
  AVATAR_ACCEPT,
  AVATAR_TARGET_BYTES,
  avatarCropRect,
  avatarMaxZoom,
  avatarRefreshDelay,
  avatarUploadFile,
  avatarWorkingSize,
  browserAvatarCanvas,
  displayNameInitial,
  fetchProfile,
  loadAvatarSource,
  prepareAvatarUpload,
  removeAvatar,
  saveDisplayName,
  sniffAvatarSource,
  uploadAvatar,
} from "@/features/online/avatar-client";

/**
 * WS-07A client-side avatar processing. The browser primitives (decode, draw + encode, HEIC conversion) are faked so
 * the processing logic itself is tested: format detection from bytes, HEIC fallback, orientation-aware sizing of the
 * working copy, crop geometry, the adaptive compression ladder and the 2 MB limit on the processed output only. The
 * real canvas/createImageBitmap/heic-to path is exercised in a real browser separately.
 */

const MiB = 1024 * 1024;
const KiB = 1024;

function file(type: string, size = 1000) {
  return new Blob([new Uint8Array(size)], { type });
}

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
const JPEG = [0xff, 0xd8, 0xff, 0xe1];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP = [...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8 ")];
/** An ISO-BMFF `ftyp` box: size, "ftyp", major brand, minor version, compatible brands. */
function ftyp(major: string, compatible: string[] = []) {
  const size = 16 + 4 * compatible.length;
  return [0, 0, 0, size, ...ascii("ftyp"), ...ascii(major), 0, 0, 0, 0, ...compatible.flatMap(ascii)];
}
const IPHONE_HEIC = ftyp("heic", ["mif1", "heic"]);

/** A file with the given leading bytes, padded to `size` (the content after the header does not matter to the fakes). */
function photo(header: number[], size = 4096, type = "") {
  const bytes = new Uint8Array(Math.max(size, header.length));
  bytes.set(header);
  return new File([bytes], "photo", { type });
}

/**
 * Fake browser canvas. `decode` returns the upright size per blob (a decoder applies EXIF/HEIF orientation); `render`
 * produces a blob whose size is given by `sizeOf(size, quality, type)`, so the compression ladder can be driven.
 */
function fakeCanvas({
  sizes = new Map<Blob, { width: number; height: number }>(),
  fallback = { width: 800, height: 600 },
  decodeError = () => false,
  webp = true,
  sizeOf = () => 40 * KiB,
  convert = async () => new Blob([new Uint8Array(500)], { type: "image/jpeg" }),
}: {
  sizes?: Map<Blob, { width: number; height: number }>;
  fallback?: { width: number; height: number };
  decodeError?: (blob: Blob) => boolean;
  webp?: boolean;
  sizeOf?: (size: number, quality: number | undefined, type: string) => number;
  convert?: (blob: Blob) => Promise<Blob>;
} = {}) {
  const closes: Array<ReturnType<typeof vi.fn>> = [];
  const canvas = {
    decode: vi.fn(async (blob: Blob): Promise<DecodedImage> => {
      if (decodeError(blob)) throw new Error("cannot decode");
      const close = vi.fn();
      closes.push(close);
      return { ...(sizes.get(blob) ?? fallback), close };
    }),
    resize: vi.fn(async (_image: DecodedImage, width: number, height: number, encoding: AvatarEncoding) => {
      const blob = new Blob([new Uint8Array(1000)], { type: encoding.type });
      sizes.set(blob, { width, height });
      return blob;
    }),
    render: vi.fn(async (_image: DecodedImage, _crop: unknown, size: number, encoding: AvatarEncoding) => {
      if (encoding.type === "image/webp" && !webp) return null;
      return new Blob([new Uint8Array(sizeOf(size, encoding.quality, encoding.type))], { type: encoding.type });
    }),
    convertHeif: vi.fn(convert),
  } satisfies AvatarCanvas;
  return { canvas, sizes, closes };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("WS-07A sniffAvatarSource: the format comes from the file's bytes", () => {
  it.each([
    ["JPEG", JPEG, "image/jpeg"],
    ["PNG", PNG, "image/png"],
    ["WebP", WEBP, "image/webp"],
    ["iPhone HEIC", IPHONE_HEIC, "image/heif"],
    ["HEIF (mif1 + heic)", ftyp("mif1", ["heic"]), "image/heif"],
    ["Samsung HEIF (heix)", ftyp("heix", ["mif1"]), "image/heif"],
    ["HEIF sequence (msf1)", ftyp("msf1", ["hevc"]), "image/heif"],
  ] as const)("%s → %s", (_label, header, type) => {
    expect(sniffAvatarSource(Uint8Array.from(header))).toBe(type);
  });

  it.each([
    ["AVIF", ftyp("avif", ["mif1", "miaf"])],
    ["AVIF with a mif1 major brand", ftyp("mif1", ["avif"])],
    ["MP4 video", ftyp("isom", ["mp41"])],
    ["GIF", ascii("GIF89a")],
    ["SVG", ascii("<svg xmlns=")],
    ["empty", []],
  ])("%s → unsupported", (_label, header) => {
    expect(sniffAvatarSource(Uint8Array.from(header))).toBeNull();
  });

  it("the file picker also offers HEIC/HEIF, including by extension (desktop files often have no MIME type)", () => {
    expect(AVATAR_ACCEPT.split(",")).toEqual([
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/heic",
      "image/heif",
      ".heic",
      ".heif",
    ]);
  });
});

describe("WS-07A avatarWorkingSize: upright working copy, downscaled only", () => {
  it.each([
    [4032, 3024, 2048, 1536], // iPhone landscape (12 MP)
    [3024, 4032, 1536, 2048], // iPhone portrait
    [8000, 6000, 2048, 1536], // 48 MP
    [4000, 2250, 2731, 1536], // 16:9
    [12000, 2000, 4096, 683], // panorama: long side bounded too
    [800, 600, 800, 600], // small images are never upscaled
    [1536, 1536, 1536, 1536],
  ])("%i × %i → %i × %i", (width, height, w, h) => {
    expect(avatarWorkingSize(width, height)).toEqual({ width: w, height: h });
  });
});

describe("WS-07A loadAvatarSource: opening the chosen photo", () => {
  it("accepts a JPEG over 2 MB: only the processed output is limited, not the original", async () => {
    const original = photo(JPEG, 5 * MiB, "image/jpeg");
    const { canvas, sizes, closes } = fakeCanvas({ fallback: { width: 4032, height: 3024 } });

    const source = await loadAvatarSource(original, canvas);

    expect(source).toMatchObject({ ok: true, width: 2048, height: 1536 });
    if (!source.ok) return;
    expect(canvas.decode).toHaveBeenCalledWith(original);
    expect(canvas.resize).toHaveBeenCalledWith(expect.anything(), 2048, 1536, { type: "image/jpeg", quality: 0.92 });
    expect(source.blob).not.toBe(original);
    expect(sizes.get(source.blob)).toEqual({ width: 2048, height: 1536 });
    expect(closes[0]).toHaveBeenCalledOnce(); // the decoded original is released
    expect(canvas.convertHeif).not.toHaveBeenCalled();
  });

  it("portrait photo: the working copy uses the decoder's upright size (orientation applied once, by decode)", async () => {
    // Stored 4032 × 3024 with EXIF orientation 6: the decoder reports the upright 3024 × 4032.
    const { canvas } = fakeCanvas({ fallback: { width: 3024, height: 4032 } });
    expect(await loadAvatarSource(photo(JPEG, 3 * MiB), canvas)).toMatchObject({ ok: true, width: 1536, height: 2048 });
  });

  it.each([
    ["PNG", PNG],
    ["WebP", WEBP],
  ])("%s keeps transparency in a lossless working copy", async (_label, header) => {
    const { canvas } = fakeCanvas({ fallback: { width: 900, height: 700 } });
    expect(await loadAvatarSource(photo(header), canvas)).toMatchObject({ ok: true, width: 900, height: 700 });
    expect(canvas.resize).toHaveBeenCalledWith(expect.anything(), 900, 700, { type: "image/png" });
  });

  it("detects the format from the bytes, not the reported type", async () => {
    const { canvas } = fakeCanvas();
    expect(await loadAvatarSource(photo(ascii("GIF89a"), 4096, "image/jpeg"), canvas)).toEqual({
      ok: false,
      code: "AVATAR_UNSUPPORTED_TYPE",
    });
    expect(await loadAvatarSource(photo(ftyp("avif", ["mif1"]), 4096, "image/heif"), canvas)).toEqual({
      ok: false,
      code: "AVATAR_UNSUPPORTED_TYPE",
    });
    expect(canvas.decode).not.toHaveBeenCalled();
    // A HEIC file a desktop reports without any MIME type is still recognised.
    expect(await loadAvatarSource(photo(IPHONE_HEIC, 4096, ""), canvas)).toMatchObject({ ok: true });
  });

  it("HEIC the browser decodes itself (Safari) is used directly, without conversion", async () => {
    const heic = photo(IPHONE_HEIC, 3 * MiB, "image/heic");
    const { canvas } = fakeCanvas({ fallback: { width: 3024, height: 4032 } });
    expect(await loadAvatarSource(heic, canvas)).toMatchObject({ ok: true, width: 1536, height: 2048 });
    expect(canvas.decode).toHaveBeenCalledWith(heic);
    expect(canvas.convertHeif).not.toHaveBeenCalled();
  });

  it("HEIC the browser cannot decode (Chrome) is converted first, then the converted JPEG is decoded", async () => {
    const heic = photo(IPHONE_HEIC, 3 * MiB, "image/heic");
    const jpeg = new Blob([new Uint8Array(800)], { type: "image/jpeg" });
    const sizes = new Map([[jpeg, { width: 3024, height: 4032 }]]);
    const { canvas } = fakeCanvas({ sizes, decodeError: (blob) => blob === heic, convert: async () => jpeg });

    const source = await loadAvatarSource(heic, canvas);

    expect(source).toMatchObject({ ok: true, width: 1536, height: 2048 });
    expect(canvas.convertHeif).toHaveBeenCalledWith(heic);
    expect(canvas.decode.mock.calls.map(([blob]) => blob)).toEqual([heic, jpeg]);
    expect(canvas.resize).toHaveBeenCalledWith(expect.anything(), 1536, 2048, { type: "image/jpeg", quality: 0.92 });
  });

  it.each([
    ["the conversion throws", async () => Promise.reject(new Error("libheif"))],
    ["the conversion returns nothing", async () => new Blob([])],
  ])("HEIC conversion failure: %s → AVATAR_HEIC_CONVERSION_FAILED, nothing processed", async (_label, convert) => {
    const heic = photo(IPHONE_HEIC);
    const { canvas } = fakeCanvas({ decodeError: () => true, convert });
    expect(await loadAvatarSource(heic, canvas)).toEqual({ ok: false, code: "AVATAR_HEIC_CONVERSION_FAILED" });
    expect(canvas.resize).not.toHaveBeenCalled();
  });

  it("HEIC converted but still undecodable → AVATAR_HEIC_CONVERSION_FAILED", async () => {
    const { canvas } = fakeCanvas({ decodeError: () => true });
    expect(await loadAvatarSource(photo(IPHONE_HEIC), canvas)).toEqual({ ok: false, code: "AVATAR_HEIC_CONVERSION_FAILED" });
    expect(canvas.convertHeif).toHaveBeenCalledOnce();
  });

  it("an undecodable JPEG/PNG/WebP is AVATAR_INVALID_IMAGE and is never sent to the HEIC converter", async () => {
    const { canvas } = fakeCanvas({ decodeError: () => true });
    expect(await loadAvatarSource(photo(JPEG), canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(canvas.convertHeif).not.toHaveBeenCalled();
  });

  it("rejects empty files, files over 40 MB (before reading them) and images under 128 px", async () => {
    const { canvas, closes } = fakeCanvas({ fallback: { width: 400, height: 127 } });
    expect(await loadAvatarSource(file("image/jpeg", 0), canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(await loadAvatarSource(file("image/jpeg", 40 * MiB + 1), canvas)).toEqual({
      ok: false,
      code: "AVATAR_SOURCE_TOO_LARGE",
    });
    expect(canvas.decode).not.toHaveBeenCalled();
    expect(await loadAvatarSource(photo(JPEG), canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(closes[0]).toHaveBeenCalledOnce();
  });

  it("a failed working copy is AVATAR_PROCESSING_FAILED and still releases the decoded image", async () => {
    const { canvas, closes } = fakeCanvas();
    canvas.resize.mockResolvedValueOnce(null as unknown as Blob);
    expect(await loadAvatarSource(photo(JPEG), canvas)).toEqual({ ok: false, code: "AVATAR_PROCESSING_FAILED" });
    canvas.resize.mockRejectedValueOnce(new Error("out of memory"));
    expect(await loadAvatarSource(photo(JPEG), canvas)).toEqual({ ok: false, code: "AVATAR_PROCESSING_FAILED" });
    expect(closes.map((close) => close.mock.calls.length)).toEqual([1, 1]);
  });

  it("the real browser decoder applies EXIF orientation (imageOrientation: from-image)", async () => {
    const createImageBitmap = vi.fn(async () => ({ width: 3024, height: 4032, close: vi.fn() }));
    vi.stubGlobal("createImageBitmap", createImageBitmap);
    const blob = photo(JPEG);
    await browserAvatarCanvas.decode(blob);
    expect(createImageBitmap).toHaveBeenCalledWith(blob, { imageOrientation: "from-image" });
  });
});

describe("WS-07A prepareAvatarUpload: crop, normalize and compress the working copy", () => {
  async function workingCopy(width: number, height: number, options: Parameters<typeof fakeCanvas>[0] = {}) {
    const fake = fakeCanvas({ ...options, fallback: { width, height } });
    const source = await loadAvatarSource(photo(JPEG, 3 * MiB), fake.canvas);
    if (!source.ok) throw new Error(source.code);
    fake.canvas.render.mockClear();
    fake.canvas.decode.mockClear();
    return { ...fake, source };
  }

  it("crops the centred square of the working copy to 512 × 512 WebP at quality 0.82, once, when it is small", async () => {
    const { canvas, source } = await workingCopy(4032, 3024);

    const result = await prepareAvatarUpload(source.blob, canvas);

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) return;
    expect(canvas.decode).toHaveBeenCalledWith(source.blob); // the working copy, never the original
    // 2048 × 1536 working copy: the centred 1536 square starts at x = 256.
    expect(canvas.render).toHaveBeenCalledOnce();
    expect(canvas.render).toHaveBeenCalledWith(expect.anything(), { x: 256, y: 0, side: 1536 }, 512, {
      type: "image/webp",
      quality: 0.82,
    });
    expect(result.blob.type).toBe("image/webp");
    expect(result.blob.size).toBeLessThanOrEqual(AVATAR_TARGET_BYTES);
  });

  it("the upload reflects the user's zoom and position on the same pixels the preview shows", async () => {
    const { canvas, source } = await workingCopy(3024, 4032); // portrait → 1536 × 2048 working copy
    await prepareAvatarUpload(source.blob, canvas, { zoom: 2, x: 1, y: -1 });
    // zoom 2: 768 square; x = 1 → right edge (1536 - 768); y = -1 → top edge.
    expect(canvas.render).toHaveBeenCalledWith(expect.anything(), { x: 768, y: 0, side: 768 }, 512, expect.anything());
    expect(avatarCropRect(1536, 2048, { zoom: 2, x: 1, y: -1 })).toEqual({ x: 768, y: 0, side: 768 });
  });

  it("uses JPEG (quality 0.82) where the browser cannot encode WebP (Safari)", async () => {
    const { canvas, source } = await workingCopy(800, 600, { webp: false });
    const result = await prepareAvatarUpload(source.blob, canvas);
    expect(result.ok && result.blob.type).toBe("image/jpeg");
    expect(canvas.render.mock.calls.map(([, , size, encoding]) => [size, encoding])).toEqual([
      [512, { type: "image/webp", quality: 0.82 }],
      [512, { type: "image/jpeg", quality: 0.82 }],
    ]);
  });

  it("reduces quality step by step only while above the 500 KB target", async () => {
    const big = (size: number, quality = 1) => (size === 512 && quality > 0.65 ? 700 * KiB : 300 * KiB);
    const { canvas, source } = await workingCopy(800, 600, { sizeOf: big });
    const result = await prepareAvatarUpload(source.blob, canvas);
    expect(result.ok && result.blob.size).toBe(300 * KiB);
    expect(canvas.render.mock.calls.map(([, , size, encoding]) => [size, encoding.quality])).toEqual([
      [512, 0.82],
      [512, 0.72],
      [512, 0.62],
    ]);
  });

  it("then tries smaller squares (never below 256 px, the server accepts 128–1024)", async () => {
    const sizeOf = (size: number) => (size === 256 ? 450 * KiB : 900 * KiB);
    const { canvas, source } = await workingCopy(800, 600, { sizeOf });
    const result = await prepareAvatarUpload(source.blob, canvas);
    expect(result.ok && result.blob.size).toBe(450 * KiB);
    const sizes = canvas.render.mock.calls.map(([, , size]) => size);
    expect(sizes).toEqual([512, 512, 512, 512, 384, 384, 384, 384, 256]);
  });

  it("if nothing reaches the target, uploads the smallest result within the 2 MB limit", async () => {
    const sizeOf = (size: number, quality = 1) => Math.round((size / 512) * quality * 1.9 * MiB);
    const { canvas, source } = await workingCopy(800, 600, { sizeOf });
    const result = await prepareAvatarUpload(source.blob, canvas);
    expect(result.ok && result.blob.size).toBe(Math.round((256 / 512) * 0.52 * 1.9 * MiB));
    expect(canvas.render).toHaveBeenCalledTimes(12);
  });

  it("reports AVATAR_TOO_LARGE only when every processed output is over 2 MB", async () => {
    const { canvas, source } = await workingCopy(800, 600, { sizeOf: () => 2 * MiB + 1 });
    expect(await prepareAvatarUpload(source.blob, canvas)).toEqual({ ok: false, code: "AVATAR_TOO_LARGE" });
  });

  it("decode, render and empty-output failures map to distinct errors and always release the image", async () => {
    const { canvas, source, closes } = await workingCopy(800, 600);
    const before = closes.length;
    canvas.render.mockRejectedValueOnce(new Error("canvas lost"));
    expect(await prepareAvatarUpload(source.blob, canvas)).toEqual({ ok: false, code: "AVATAR_PROCESSING_FAILED" });
    canvas.render.mockResolvedValueOnce(new Blob([], { type: "image/webp" }));
    expect(await prepareAvatarUpload(source.blob, canvas)).toEqual({ ok: false, code: "AVATAR_PROCESSING_FAILED" });
    canvas.decode.mockRejectedValueOnce(new Error("gone"));
    expect(await prepareAvatarUpload(source.blob, canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(await prepareAvatarUpload(new Blob([]), canvas)).toEqual({ ok: false, code: "AVATAR_INVALID_IMAGE" });
    expect(closes.slice(before).every((close) => close.mock.calls.length === 1)).toBe(true);
    expect(closes.length - before).toBe(2);
  });

  it("avatarUploadFile names the processed blob after its actual type and keeps its bytes", async () => {
    const webp = new Blob([new Uint8Array(10)], { type: "image/webp" });
    const jpeg = new Blob([new Uint8Array(12)], { type: "image/jpeg" });
    expect(avatarUploadFile(webp)).toMatchObject({ name: "avatar.webp", type: "image/webp", size: 10 });
    expect(avatarUploadFile(jpeg)).toMatchObject({ name: "avatar.jpg", type: "image/jpeg", size: 12 });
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

describe("WS-07A.3 crop adjustment (Profile Settings preview and upload share one rule)", () => {
  it("defaults to the WS-07A.2 centred largest square", () => {
    expect(avatarCropRect(800, 600)).toEqual({ x: 100, y: 0, side: 600 });
    expect(avatarCropRect(600, 800, { zoom: 1, x: 0, y: 0 })).toEqual({ x: 0, y: 100, side: 600 });
  });

  it("moves the square to either edge and zooms in", () => {
    expect(avatarCropRect(800, 600, { zoom: 1, x: -1, y: 0 })).toEqual({ x: 0, y: 0, side: 600 });
    expect(avatarCropRect(800, 600, { zoom: 1, x: 1, y: 0 })).toEqual({ x: 200, y: 0, side: 600 });
    expect(avatarCropRect(800, 600, { zoom: 2, x: 0, y: 1 })).toEqual({ x: 250, y: 300, side: 300 });
  });

  it("never zooms past 3x or below the 128 px minimum, and clamps bad input", () => {
    expect(avatarMaxZoom(800, 600)).toBe(3);
    expect(avatarMaxZoom(256, 300)).toBe(2);
    expect(avatarMaxZoom(128, 128)).toBe(1);
    expect(avatarCropRect(256, 256, { zoom: 10, x: 0, y: 0 }).side).toBe(128);
    expect(avatarCropRect(800, 600, { zoom: Number.NaN, x: 5, y: -5 })).toEqual({ x: 200, y: 0, side: 600 });
  });

});

describe("WS-07A.3 saveDisplayName", () => {
  const profile = { displayName: "Hiếu", avatarUrl: null, avatarUrlExpiresAt: null, updatedAt: "t" };

  it("POSTs only { displayName } as JSON to the profile endpoint", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ profile }));
    expect(await saveDisplayName("Hiếu", fetchImpl)).toEqual({ ok: true, profile });
    expect(fetchImpl).toHaveBeenCalledWith("/api/online/profile", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName: "Hiếu" }),
    });
  });

  it("maps INVALID_DISPLAY_NAME and network failures", async () => {
    const invalid = vi.fn(async () => Response.json({ error: { code: "INVALID_DISPLAY_NAME" } }, { status: 400 }));
    expect(await saveDisplayName("ab", invalid)).toEqual({ ok: false, code: "INVALID_DISPLAY_NAME" });
    const offline = vi.fn(async () => Promise.reject(new TypeError("offline")));
    expect(await saveDisplayName("Ana B", offline)).toEqual({ ok: false, code: "NETWORK_ERROR" });
  });
});
