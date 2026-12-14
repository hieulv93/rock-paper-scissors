import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

vi.mock("server-only", () => ({}));

import { ONLINE_ERRORS } from "@/features/online/errors";
import { classifyRpcError, logRpcFailure, sanitizeDbMessage } from "@/features/online/rpc-error";
import { getMyProfile, replaceMyAvatar } from "@/features/online/server-api";
import type { ServerSupabase } from "@/features/online/supabase/server";

/**
 * Error classification and diagnostics for database RPC failures. Postgres 42501 (insufficient privilege) is generic:
 * only the guest case — no EXECUTE grant on the called function — is an ended session; every other privilege failure is
 * a server problem and must not be shown to the player as "session ended". Mocked RPC client only.
 */

const JWT =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwicm9sZSI6ImF1dGhlbnRpY2F0ZWQifQ.c2lnbmF0dXJlLXNpZ25hdHVyZQ";
const UUID = "3f6e2a1c-8b7d-4e5f-9a0b-1c2d3e4f5a6b";

let warn: MockInstance<typeof console.warn>;
let error: MockInstance<typeof console.error>;
const logged = () => [...warn.mock.calls, ...error.mock.calls].map((args) => args.join(" ")).join("\n");

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  error = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("classifyRpcError: 42501 is NOT_AUTHENTICATED only for the guest's missing EXECUTE grant", () => {
  it.each([
    ["permission denied for function rps_commit_avatar_upload", "rps_commit_avatar_upload"],
    ["permission denied for function public.rps_commit_avatar_upload", "rps_commit_avatar_upload"],
    ["  permission denied for function rps_get_my_profile ", "rps_get_my_profile"],
  ])("%j calling %s → NOT_AUTHENTICATED", (message, fn) => {
    expect(classifyRpcError(fn, { code: "42501", message })).toBe("NOT_AUTHENTICATED");
  });

  it.each([
    ["permission denied for table objects", "a table privilege missing inside the function"],
    ["permission denied for table rps_avatar_objects", "a deferred check running without table access"],
    ['new row violates row-level security policy for table "objects"', "a row-level security violation"],
    ["permission denied for schema storage", "a schema privilege"],
    ["permission denied for function rps_avatar_can_insert", "a different (nested) function than the one called"],
    ["permission denied for function", "no function name"],
    ["permission denied", "a bare privilege error"],
    ["", "no message"],
  ])("other 42501 %j (%s) → SERVER_ERROR", (message) => {
    expect(classifyRpcError("rps_commit_avatar_upload", { code: "42501", message })).toBe("SERVER_ERROR");
  });

  it("a missing message on 42501 is SERVER_ERROR", () => {
    expect(classifyRpcError("rps_get_my_profile", { code: "42501", message: null })).toBe("SERVER_ERROR");
  });

  it.each([
    [{ code: "P0001", message: "NOT_AUTHENTICATED" }, "NOT_AUTHENTICATED"],
    [{ code: "P0001", message: "IDENTITY_NOT_MAPPED" }, "IDENTITY_NOT_MAPPED"],
    [{ code: "P0001", message: "AVATAR_UPLOAD_SUPERSEDED" }, "AVATAR_UPLOAD_SUPERSEDED"],
    [{ code: "P0001", message: "ROOM_FULL" }, "ROOM_FULL"],
    [{ code: "P0001", message: "INVALID_DISPLAY_NAME" }, "INVALID_DISPLAY_NAME"],
    [{ code: "P0001", message: " INVALID_LEADERBOARD_PAGE " }, "INVALID_LEADERBOARD_PAGE"],
    [{ code: "PGRST202", message: "Could not find the function public.rps_x without parameters" }, "SERVER_ERROR"],
    [{ code: "PGRST303", message: "JWT expired" }, "SERVER_ERROR"],
    [{ code: "42P01", message: 'relation "x" does not exist' }, "SERVER_ERROR"],
    [{ code: undefined, message: "SERVER_ERROR" }, "SERVER_ERROR"],
  ] as const)("unrelated error %j keeps its existing mapping → %s", (err, code) => {
    expect(classifyRpcError("rps_any", err)).toBe(code);
  });
});

describe("logRpcFailure: concise server diagnostics without sensitive data", () => {
  it("logs function, SQLSTATE, resulting code and message for a privilege failure", () => {
    logRpcFailure("rps_commit_avatar_upload", { code: "42501", message: "permission denied for table objects" }, "SERVER_ERROR");

    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toBe(
      '[online-rpc] rps_commit_avatar_upload failed: sqlstate=42501 code=SERVER_ERROR message="permission denied for table objects"',
    );
  });

  it("logs the genuine guest case as a warning (still diagnosable on the host)", () => {
    logRpcFailure(
      "rps_begin_avatar_upload",
      { code: "42501", message: "permission denied for function rps_begin_avatar_upload" },
      "NOT_AUTHENTICATED",
    );
    expect(error).not.toHaveBeenCalled();
    expect(warn.mock.calls[0][0]).toContain("rps_begin_avatar_upload failed: sqlstate=42501 code=NOT_AUTHENTICATED");
  });

  it("logs unknown errors that become SERVER_ERROR", () => {
    logRpcFailure("rps_get_my_profile", { code: "PGRST303", message: "JWT expired" }, "SERVER_ERROR");
    expect(logged()).toContain("sqlstate=PGRST303 code=SERVER_ERROR");
  });

  it("does not log expected application outcomes", () => {
    logRpcFailure("rps_join_private_room", { code: "P0001", message: "ROOM_FULL" }, "ROOM_FULL");
    logRpcFailure("rps_require_user", { code: "P0001", message: "NOT_AUTHENTICATED" }, "NOT_AUTHENTICATED");
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("never logs tokens, bearer values, e-mail addresses or internal identifiers", () => {
    const message =
      `permission denied for table objects; token ${JWT}; Authorization: Bearer sb-access-123abc; ` +
      `user player@example.com id ${UUID} refresh 9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc`;
    logRpcFailure("rps_commit_avatar_upload", { code: "42501", message }, "SERVER_ERROR");

    const line = logged();
    expect(line).toContain("permission denied for table objects");
    for (const secret of [JWT, "eyJ", "sb-access-123abc", "player@example.com", UUID, "9f8e7d6c5b4a39281706f5e4d3c2b1a0ffeeddcc"]) {
      expect(line).not.toContain(secret);
    }
    expect(line).toContain("<token>");
    expect(line).toContain("Bearer <redacted>");
    expect(line).toContain("<email>");
    expect(line).toContain("<uuid>");
  });

  it("keeps policy and function names, flattens control characters and truncates long messages", () => {
    expect(sanitizeDbMessage('new row violates row-level security policy "rps_avatars_insert_own_reservation"')).toBe(
      'new row violates row-level security policy "rps_avatars_insert_own_reservation"',
    );
    expect(sanitizeDbMessage("line one\nline two\r\n\tend")).toBe("line one line two end");
    const long = sanitizeDbMessage("x ".repeat(300));
    expect(long.length).toBeLessThanOrEqual(201);
    expect(long.endsWith("…")).toBe(true);
  });

  it("never throws, even if the console does", () => {
    error.mockImplementation(() => {
      throw new Error("console unavailable");
    });
    expect(() => logRpcFailure("rps_x", { code: "42501", message: "permission denied" }, "SERVER_ERROR")).not.toThrow();
  });
});

describe("server API: a non-guest privilege failure is no longer reported as an ended session", () => {
  type RpcResult = { data: unknown; error: { code?: string; message: string } | null };

  function client(rpc: (fn: string) => RpcResult) {
    const storage = {
      upload: vi.fn(async () => ({ data: {}, error: null })),
      remove: vi.fn(async () => ({ data: [], error: null })),
      createSignedUrl: vi.fn(async () => ({ data: null, error: { message: "not found" } })),
    };
    return {
      supabase: { rpc: vi.fn(async (fn: string) => rpc(fn)), storage: { from: () => storage } } as unknown as ServerSupabase,
      storage,
    };
  }

  it("avatar commit failing with 42501 on a table → SERVER_ERROR (HTTP 500), logged with the RPC name", async () => {
    const objectName = "v1/00000000-0000-4000-8000-000000000001";
    const { supabase, storage } = client((fn) => {
      if (fn === "rps_begin_avatar_upload") return { data: { objectName, expiresAt: "2026-12-14T10:10:00Z" }, error: null };
      if (fn === "rps_commit_avatar_upload") return { data: null, error: { code: "42501", message: "permission denied for table objects" } };
      if (fn === "rps_cleanup_my_avatars") return { data: [], error: null };
      return { data: null, error: null };
    });

    const result = await replaceMyAvatar(supabase, new Uint8Array([1, 2, 3]));

    expect(result).toEqual({ ok: false, code: "SERVER_ERROR" });
    expect(ONLINE_ERRORS.SERVER_ERROR).toBe(500);
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(logged()).toContain("[online-rpc] rps_commit_avatar_upload failed: sqlstate=42501 code=SERVER_ERROR");
    expect(logged()).not.toContain(objectName);
  });

  it("avatar reservation failing because a guest has no EXECUTE grant → NOT_AUTHENTICATED (HTTP 401)", async () => {
    const { supabase, storage } = client((fn) => ({
      data: null,
      error: { code: "42501", message: `permission denied for function ${fn}` },
    }));

    expect(await replaceMyAvatar(supabase, new Uint8Array([1]))).toEqual({ ok: false, code: "NOT_AUTHENTICATED" });
    expect(ONLINE_ERRORS.NOT_AUTHENTICATED).toBe(401);
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it("profile read failing with an RLS violation → SERVER_ERROR, not NOT_AUTHENTICATED", async () => {
    const { supabase } = client(() => ({
      data: null,
      error: { code: "42501", message: 'new row violates row-level security policy for table "rps_users"' },
    }));
    expect(await getMyProfile(supabase)).toEqual({ ok: false, code: "SERVER_ERROR" });
  });
});
