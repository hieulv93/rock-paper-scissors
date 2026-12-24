import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { getAdminDashboard, getAdminLive } from "@/features/admin/admin-api";
import { classifyAdminError, parseAdminDashboard, parseAdminLive } from "@/features/admin/admin-data";
import type { ServerSupabase } from "@/features/online/supabase/server";

const rpc = vi.fn();
const supabase = { rpc } as unknown as ServerSupabase;

const dashboard = {
  range: "30d",
  timeZone: "Asia/Ho_Chi_Minh",
  unit: "day",
  from: "2026-11-24T17:00:00+00:00",
  generatedAt: "2026-12-24T08:00:00+00:00",
  users: { registeredTotal: 3, newInPeriod: 2, matchParticipantsInPeriod: 2 },
  matches: {
    total: 1, completed: 1, cancelled: 0, inProgress: 0, completionRate: 1, decided: 1, draws: 0,
    endReasons: { normal: 1, forfeit: 0, timeout: 0 },
    formats: { single: 0, best_of_3: 1, best_of_5: 0 },
    bySource: { quick_match: { total: 1, completed: 1, cancelled: 0, inProgress: 0 } },
  },
  series: [{ bucket: "2026-12-24T00:00", newUsers: 2, matchParticipants: 2, matchesCreated: 1, matchesCompleted: 1, matchesCancelled: 0 }],
};

const live = {
  generatedAt: "2026-12-24T08:00:00+00:00",
  playersInPlay: 0,
  rooms: { waiting: 0, full: 0, overdue: 0 },
  matches: { ready: 0, inProgress: 0, untimed: 0 },
  quickMatch: { searching: 0, paired: 0 },
};

beforeEach(() => {
  rpc.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("Admin API (server only, with the player's own session)", () => {
  it("calls only the two read-only aggregate functions, with the period as the only argument", async () => {
    rpc.mockResolvedValueOnce({ data: dashboard, error: null }).mockResolvedValueOnce({ data: live, error: null });
    const d = await getAdminDashboard(supabase, "30d");
    const l = await getAdminLive(supabase);
    expect(rpc.mock.calls).toEqual([["rps_admin_dashboard", { p_range: "30d" }], ["rps_admin_live", undefined]]);
    expect(d.ok && d.data.matches.bySource.private_room).toEqual({ total: 0, completed: 0, cancelled: 0, inProgress: 0 });
    expect(d.ok && d.data.users.registeredTotal).toBe(3);
    expect(l).toEqual({ ok: true, data: live });
  });

  it.each([
    [{ code: "P0001", message: "ADMIN_REQUIRED" }, "FORBIDDEN"],
    [{ code: "42501", message: "permission denied for function rps_admin_dashboard" }, "FORBIDDEN"],
    [{ code: "PGRST202", message: "Could not find the function public.rps_admin_dashboard(p_range)" }, "NOT_INSTALLED"],
    [{ code: "42501", message: "permission denied for table rps_matches" }, "SERVER_ERROR"],
    [{ code: "P0001", message: "INVALID_RANGE" }, "SERVER_ERROR"],
  ])("maps %o to %s without returning any data", async (error, code) => {
    rpc.mockResolvedValue({ data: { leaked: true }, error });
    expect(await getAdminDashboard(supabase, "7d")).toEqual({ ok: false, code });
  });

  it("logs server errors without identifiers, e-mails or tokens, and never logs refusals", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom 11111111-2222-4333-8444-555555555555 a@b.example eyJa.b.c" } });
    await getAdminLive(supabase);
    const logged = vi.mocked(console.error).mock.calls.flat().join(" ");
    expect(logged).toContain("[admin-rpc] rps_admin_live failed: sqlstate=XX000");
    expect(logged).not.toMatch(/11111111|a@b\.example|eyJa/);

    vi.mocked(console.error).mockClear();
    rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ADMIN_REQUIRED" } });
    await getAdminLive(supabase);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("an answer of the wrong shape is a server error, not numbers", async () => {
    for (const data of [null, "x", { ...dashboard, range: "7d" }, { ...dashboard, unit: "year" },
      { ...dashboard, users: { ...dashboard.users, newInPeriod: -1 } },
      { ...dashboard, matches: { ...dashboard.matches, completionRate: 1.5 } },
      { ...dashboard, series: [{ bucket: 1 }] }]) {
      rpc.mockResolvedValue({ data, error: null });
      expect(await getAdminDashboard(supabase, "30d")).toEqual({ ok: false, code: "SERVER_ERROR" });
    }
    expect(() => parseAdminLive({ ...live, playersInPlay: "5" })).toThrow();
  });

  it("parses the database answer exactly (no field invented or renamed)", () => {
    expect(parseAdminDashboard(dashboard, "30d").matches.completionRate).toBe(1);
    expect(parseAdminDashboard({ ...dashboard, matches: { ...dashboard.matches, completionRate: null } }, "30d").matches.completionRate).toBeNull();
    expect(classifyAdminError("rps_admin_live", { code: "42501", message: "permission denied for function rps_admin_live" })).toBe("FORBIDDEN");
    expect(classifyAdminError("rps_admin_live", { code: "42501", message: "permission denied for function rps_other" })).toBe("SERVER_ERROR");
  });
});
