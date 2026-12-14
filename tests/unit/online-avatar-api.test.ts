import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: vi.fn(async () => undefined),
}));

/**
 * In-memory model of the WS-07A.2 database + Storage rules (migration 20261215000000_ws07a2_avatar_storage.sql), so the
 * server orchestration is exercised against the same state machine: a new reservation supersedes the pending one,
 * only a live pending reservation can be stored and committed, removal supersedes pending uploads, the current avatar
 * can never be deleted, cleanup is idempotent. Failure and timing hooks simulate partial failures and races.
 */
type State = "pending" | "current" | "retired" | "deleted";
type RpcResult = { data: unknown; error: { message: string; code?: string } | null };

const fake = vi.hoisted(() => {
  const state = {
    configured: true,
    identity: "mapped" as "mapped" | "guest" | "unmapped",
    seq: 0,
    now: () => Date.now(),
    objects: new Map<string, { state: State; expiresAt: number }>(),
    stored: new Set<string>(),
    avatarPath: null as string | null,
    displayName: "Player-A1B2C3D4",
    updatedAt: "2026-12-15T00:00:00.000Z",
    failUpload: false,
    failCommit: null as string | null,
    failRemove: false,
    throwCleanup: false,
    failSign: false,
    commitGates: [] as Array<Promise<void>>,
    calls: [] as string[],
  };
  return state;
});

function record() {
  return { displayName: fake.displayName, avatarPath: fake.avatarPath, updatedAt: fake.updatedAt };
}

function err(message: string, code?: string): RpcResult {
  return { data: null, error: { message, code } };
}

function retire(names: Iterable<string>) {
  for (const name of names) {
    const object = fake.objects.get(name)!;
    object.state = "retired";
  }
}

function byState(...states: State[]) {
  return [...fake.objects].filter(([, object]) => states.includes(object.state)).map(([name]) => name);
}

async function rpc(fn: string, args?: Record<string, unknown>): Promise<RpcResult> {
  fake.calls.push(fn);
  // PostgREST's message for a missing EXECUTE grant names the called function.
  if (fake.identity === "guest") return err(`permission denied for function ${fn}`, "42501");
  if (fn === "rps_current_user_id") return { data: fake.identity === "mapped" ? "internal-rps-user-id" : null, error: null };
  if (fake.identity === "unmapped") return err("IDENTITY_NOT_MAPPED");
  const name = args?.p_object_name as string | undefined;
  switch (fn) {
    case "rps_get_my_profile":
      return { data: record(), error: null };
    case "rps_begin_avatar_upload": {
      retire(byState("pending"));
      fake.seq += 1;
      const objectName = `v1/00000000-0000-4000-8000-${String(fake.seq).padStart(12, "0")}`;
      const expiresAt = fake.now() + 10 * 60_000;
      fake.objects.set(objectName, { state: "pending", expiresAt });
      return { data: { objectName, expiresAt: new Date(expiresAt).toISOString() }, error: null };
    }
    case "rps_commit_avatar_upload": {
      const gate = fake.commitGates.shift();
      if (gate) await gate;
      if (fake.failCommit) return err(fake.failCommit);
      const object = name ? fake.objects.get(name) : undefined;
      if (!object) return err("AVATAR_UPLOAD_NOT_FOUND");
      if (object.state !== "pending") return err("AVATAR_UPLOAD_SUPERSEDED");
      if (object.expiresAt <= fake.now()) return err("AVATAR_UPLOAD_EXPIRED");
      if (!fake.stored.has(name!)) return err("AVATAR_UPLOAD_FAILED");
      retire(byState("current"));
      object.state = "current";
      fake.avatarPath = name!;
      return { data: record(), error: null };
    }
    case "rps_abandon_avatar_upload": {
      const object = name ? fake.objects.get(name) : undefined;
      if (object?.state === "pending") object.state = "retired";
      return { data: null, error: null };
    }
    case "rps_remove_my_avatar":
      fake.avatarPath = null;
      retire(byState("current", "pending"));
      return { data: record(), error: null };
    case "rps_cleanup_my_avatars": {
      if (fake.throwCleanup) throw new Error("network down");
      for (const [objectName, object] of fake.objects) {
        if (object.state === "pending" && object.expiresAt <= fake.now()) object.state = "retired";
        if (object.state === "retired" && !fake.stored.has(objectName)) object.state = "deleted";
      }
      return { data: byState("retired", "deleted").filter((n) => fake.stored.has(n)).sort(), error: null };
    }
    default:
      return err("unknown function");
  }
}

const storage = {
  upload: vi.fn(async (name: string, ...rest: [bytes: Uint8Array, options: Record<string, unknown>]) => {
    void rest;
    const object = fake.objects.get(name);
    if (fake.failUpload || !object || object.state !== "pending" || object.expiresAt <= fake.now()) {
      return { data: null, error: { message: "new row violates row-level security policy" } };
    }
    fake.stored.add(name);
    return { data: { path: name }, error: null };
  }),
  remove: vi.fn(async (names: string[]) => {
    if (fake.failRemove) return { data: null, error: { message: "storage unavailable" } };
    for (const name of names) {
      const object = fake.objects.get(name);
      if (object && (object.state === "retired" || object.state === "deleted") && fake.avatarPath !== name) {
        fake.stored.delete(name);
      }
    }
    return { data: [], error: null };
  }),
  createSignedUrl: vi.fn(async (name: string, ttl: number) => {
    if (fake.failSign || !fake.stored.has(name)) return { data: null, error: { message: "not found" } };
    return { data: { signedUrl: `https://project.supabase.co/storage/v1/object/sign/rps-avatars/${name}?token=t${ttl}` }, error: null };
  }),
};
const from = vi.fn(() => storage);

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () => (fake.configured ? { rpc: vi.fn(rpc), storage: { from } } : null),
}));

import { DELETE, POST } from "@/app/api/online/profile/avatar/route";
import { GET as getProfile } from "@/app/api/online/profile/route";

const ORIGIN = "http://localhost:3000";
let png: Uint8Array<ArrayBuffer>;
let jpeg: Uint8Array<ArrayBuffer>;

beforeAll(async () => {
  const base = () => sharp({ create: { width: 300, height: 300, channels: 3, background: "#3366cc" } });
  png = new Uint8Array(await base().png().toBuffer());
  jpeg = new Uint8Array(await base().jpeg().toBuffer());
});

beforeEach(() => {
  Object.assign(fake, {
    configured: true,
    identity: "mapped",
    seq: 0,
    now: () => Date.now(),
    objects: new Map(),
    stored: new Set(),
    avatarPath: null,
    failUpload: false,
    failCommit: null,
    failRemove: false,
    throwCleanup: false,
    failSign: false,
    commitGates: [],
    calls: [],
  });
  storage.upload.mockClear();
  storage.remove.mockClear();
  storage.createSignedUrl.mockClear();
  from.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

function upload(
  body: BodyInit | Uint8Array<ArrayBuffer> | null,
  { type = "image/png", origin = ORIGIN as string | null, length }: { type?: string | null; origin?: string | null; length?: number } = {},
) {
  const headers = new Headers({ host: new URL(ORIGIN).host });
  if (type) headers.set("content-type", type);
  if (origin) headers.set("origin", origin);
  if (length !== undefined) headers.set("content-length", String(length));
  return new NextRequest(`${ORIGIN}/api/online/profile/avatar`, { method: "POST", headers, body, duplex: "half" } as ConstructorParameters<typeof NextRequest>[1]);
}

function remove(origin: string | null = ORIGIN) {
  const headers = new Headers({ host: new URL(ORIGIN).host });
  if (origin) headers.set("origin", origin);
  return new NextRequest(`${ORIGIN}/api/online/profile/avatar`, { method: "DELETE", headers });
}

async function json(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  return response.json();
}

function deferred() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release };
}

/** Responses never carry internal identifiers or object paths (the path only appears inside the signed URL). */
function expectNoInternals(body: unknown) {
  const rest = { ...(body as { profile: Record<string, unknown> }).profile };
  delete rest.avatarUrl;
  const text = JSON.stringify(rest);
  expect(text).not.toContain("internal-rps-user-id");
  expect(text).not.toContain("v1/");
  expect(body).not.toHaveProperty("profile.avatarPath");
}

describe("WS-07A.2 POST /api/online/profile/avatar", () => {
  it.each([
    ["PNG", "image/png"],
    ["JPEG", "image/jpeg"],
  ])("stores a normalized WebP for a valid %s and returns a 15-minute signed URL", async (_label, type) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T10:00:00.000Z"));
    const response = await POST(upload(type === "image/png" ? png : jpeg, { type }));
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(Object.keys(body.profile).sort()).toEqual(["avatarUrl", "avatarUrlExpiresAt", "displayName", "updatedAt"]);
    expect(body.profile.avatarUrl).toMatch(/^https:\/\/project\.supabase\.co\/storage\/v1\/object\/sign\/rps-avatars\/v1\//);
    expect(body.profile.avatarUrlExpiresAt).toBe("2026-12-15T10:15:00.000Z");
    expect(storage.createSignedUrl).toHaveBeenCalledWith(fake.avatarPath, 900);
    expectNoInternals(body);

    const [name, bytes, options] = storage.upload.mock.calls[0];
    expect(name).toBe(fake.avatarPath);
    expect(options).toEqual({ contentType: "image/webp", upsert: false, cacheControl: "900" });
    const meta = await sharp(Buffer.from(bytes)).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 512, 512]);
    expect(from).toHaveBeenCalledWith("rps-avatars");
  });

  it("replaces the previous avatar and deletes its object", async () => {
    await POST(upload(png));
    const first = fake.avatarPath!;
    const response = await POST(upload(png));

    expect(response.status).toBe(200);
    expect(fake.avatarPath).not.toBe(first);
    expect(fake.objects.get(first)!.state).toBe("deleted");
    expect([...fake.stored]).toEqual([fake.avatarPath]);
  });

  it("rejects a cross-site request without touching the database", async () => {
    for (const origin of [null, "https://evil.example"]) {
      const response = await POST(upload(png, { origin }));
      expect(response.status).toBe(403);
      expect(await json(response)).toEqual({ error: { code: "FORBIDDEN_ORIGIN" } });
    }
    expect(fake.calls).toEqual([]);
  });

  it.each([
    ["no content type", null],
    ["SVG", "image/svg+xml"],
    ["GIF", "image/gif"],
    ["AVIF", "image/avif"],
    ["octet-stream", "application/octet-stream"],
  ])("rejects %s with 415 before any database call", async (_label, type) => {
    const response = await POST(upload(png, { type }));
    expect(response.status).toBe(415);
    expect(await json(response)).toEqual({ error: { code: "AVATAR_UNSUPPORTED_TYPE" } });
    expect(fake.calls).toEqual([]);
  });

  it("rejects a declared Content-Length over 2 MiB before reading or calling the database", async () => {
    const response = await POST(upload(png, { length: 2 * 1024 * 1024 + 1 }));
    expect(response.status).toBe(413);
    expect(fake.calls).toEqual([]);
  });

  it("rejects a streamed body over 2 MiB without reserving anything", async () => {
    const chunk = new Uint8Array(512 * 1024);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < 5; i++) controller.enqueue(chunk);
        controller.close();
      },
    });
    const response = await POST(upload(body));
    expect(response.status).toBe(413);
    expect(await json(response)).toEqual({ error: { code: "AVATAR_TOO_LARGE" } });
    expect(fake.objects.size).toBe(0);
  });

  it.each([
    ["guest", "guest", 401, "NOT_AUTHENTICATED"],
    ["unmapped identity", "unmapped", 403, "IDENTITY_NOT_MAPPED"],
  ] as const)("rejects a %s before decoding the image", async (_label, identity, status, code) => {
    fake.identity = identity;
    const response = await POST(upload(png));
    expect(response.status).toBe(status);
    expect(await json(response)).toEqual({ error: { code } });
    expect(fake.calls).toEqual(["rps_current_user_id"]);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it.each([
    ["SVG disguised as PNG", () => new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), "image/png", 415, "AVATAR_UNSUPPORTED_TYPE"],
    ["PNG declared as JPEG", () => png, "image/jpeg", 415, "AVATAR_UNSUPPORTED_TYPE"],
    ["corrupted PNG", () => png.slice(0, Math.floor(png.length / 2)), "image/png", 400, "AVATAR_INVALID_IMAGE"],
  ] as const)("rejects %s without reserving anything", async (_label, bytes, type, status, code) => {
    const response = await POST(upload(bytes(), { type }));
    expect(response.status).toBe(status);
    expect(await json(response)).toEqual({ error: { code } });
    expect(fake.objects.size).toBe(0);
  });

  it("rejects a non-square image", async () => {
    const wide = new Uint8Array(await sharp({ create: { width: 400, height: 300, channels: 3, background: "#000" } }).png().toBuffer());
    const response = await POST(upload(wide));
    expect(response.status).toBe(400);
    expect(await json(response)).toEqual({ error: { code: "AVATAR_INVALID_IMAGE" } });
  });

  it("keeps the current avatar when the upload fails, and settles the abandoned reservation", async () => {
    await POST(upload(png));
    const current = fake.avatarPath!;
    fake.failUpload = true;
    fake.calls = [];

    const response = await POST(upload(png));

    expect(response.status).toBe(502);
    expect(await json(response)).toEqual({ error: { code: "AVATAR_UPLOAD_FAILED" } });
    expect(fake.avatarPath).toBe(current);
    expect([...fake.stored]).toEqual([current]);
    expect(fake.calls).toContain("rps_abandon_avatar_upload");
    expect(fake.calls).not.toContain("rps_commit_avatar_upload");
  });

  it.each([
    ["AVATAR_UPLOAD_EXPIRED", 409],
    ["AVATAR_UPLOAD_SUPERSEDED", 409],
    ["AVATAR_UPLOAD_FAILED", 502],
  ])("keeps the current avatar and deletes the new object when the commit fails (%s)", async (code, status) => {
    await POST(upload(png));
    const current = fake.avatarPath!;
    fake.failCommit = code;

    const response = await POST(upload(png));

    expect(response.status).toBe(status);
    expect(await json(response)).toEqual({ error: { code } });
    expect(fake.avatarPath).toBe(current);
    expect([...fake.stored]).toEqual([current]);
    expect(byState("pending")).toEqual([]);
  });

  it("concurrent uploads: the newer request wins and the older one can never overwrite it", async () => {
    await POST(upload(png));
    const original = fake.avatarPath!;
    const gate = deferred();
    fake.commitGates.push(gate.promise);

    const older = POST(upload(png)); // stores its bytes, then waits inside commit
    await vi.waitFor(() => expect(storage.upload).toHaveBeenCalledTimes(2));
    const newer = await POST(upload(jpeg, { type: "image/jpeg" }));
    const winner = fake.avatarPath!;
    gate.release();
    const late = await older;

    expect(newer.status).toBe(200);
    expect(late.status).toBe(409);
    expect(await json(late)).toEqual({ error: { code: "AVATAR_UPLOAD_SUPERSEDED" } });
    expect(fake.avatarPath).toBe(winner);
    expect(winner).not.toBe(original);
    expect([...fake.stored]).toEqual([winner]); // the original and the superseded object were deleted
    expect(byState("current")).toEqual([winner]);
  });

  it("concurrent upload and removal: the removal wins; the late upload commits nothing", async () => {
    await POST(upload(png));
    const gate = deferred();
    fake.commitGates.push(gate.promise);

    const pendingUpload = POST(upload(png));
    await vi.waitFor(() => expect(storage.upload).toHaveBeenCalledTimes(2));
    const removed = await DELETE(remove());
    gate.release();
    const late = await pendingUpload;

    expect(removed.status).toBe(200);
    expect((await json(removed)).profile.avatarUrl).toBeNull();
    expect(late.status).toBe(409);
    expect(fake.avatarPath).toBeNull();
    expect([...fake.stored]).toEqual([]);
  });

  it("succeeds even when cleanup fails; the leftover object is deleted by the next operation", async () => {
    await POST(upload(png));
    const previous = fake.avatarPath!;
    fake.failRemove = true;

    const response = await POST(upload(png));
    expect(response.status).toBe(200);
    expect(fake.stored.has(previous)).toBe(true);
    expect(fake.objects.get(previous)!.state).toBe("retired");

    fake.failRemove = false;
    fake.throwCleanup = true;
    expect((await DELETE(remove())).status).toBe(200); // cleanup throwing never breaks the response
    fake.throwCleanup = false;
    expect((await DELETE(remove())).status).toBe(200);
    expect([...fake.stored]).toEqual([]);
    expect(fake.objects.get(previous)!.state).toBe("deleted");
  });

  it("returns the default avatar when signing fails instead of failing the upload", async () => {
    fake.failSign = true;
    const response = await POST(upload(png));
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body.profile.avatarUrl).toBeNull();
    expect(body.profile.avatarUrlExpiresAt).toBeNull();
  });

  it("reports NOT_CONFIGURED without Supabase settings", async () => {
    fake.configured = false;
    expect((await POST(upload(png))).status).toBe(503);
  });
});

describe("WS-07A.2 DELETE /api/online/profile/avatar", () => {
  it("restores the default avatar and deletes the object; repeated removal is idempotent", async () => {
    await POST(upload(png));
    const first = await DELETE(remove());
    const second = await DELETE(remove());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    const body = await json(second);
    expect(body.profile).toMatchObject({ avatarUrl: null, avatarUrlExpiresAt: null });
    expectNoInternals(body);
    expect(fake.avatarPath).toBeNull();
    expect([...fake.stored]).toEqual([]);
  });

  it("rejects a cross-site removal and maps guests and unmapped identities", async () => {
    expect((await DELETE(remove(null))).status).toBe(403);
    expect((await DELETE(remove("https://evil.example"))).status).toBe(403);
    expect(fake.calls).toEqual([]);
    fake.identity = "guest";
    expect((await DELETE(remove())).status).toBe(401);
    fake.identity = "unmapped";
    expect((await DELETE(remove())).status).toBe(403);
  });
});

describe("WS-07A.2 GET /api/online/profile with an avatar", () => {
  it("returns a signed URL that expires after 15 minutes and never the object path", async () => {
    await POST(upload(png));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));

    const response = await getProfile();
    const body = await json(response);

    expect(body.profile.avatarUrl).toContain("/object/sign/rps-avatars/");
    expect(body.profile.avatarUrlExpiresAt).toBe("2026-12-15T12:15:00.000Z");
    expectNoInternals(body);
  });

  it("a fresh request issues a fresh URL with a new expiry (refresh after expiry)", async () => {
    await POST(upload(png));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-15T12:00:00.000Z"));
    const first = (await json(await getProfile())).profile.avatarUrlExpiresAt;
    vi.setSystemTime(new Date("2026-12-15T12:16:00.000Z"));
    const second = (await json(await getProfile())).profile.avatarUrlExpiresAt;

    expect(first).toBe("2026-12-15T12:15:00.000Z");
    expect(second).toBe("2026-12-15T12:31:00.000Z");
  });
});
