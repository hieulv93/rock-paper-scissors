import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AdminResult } from "@/features/admin/admin-api";

const fake = vi.hoisted(() => ({
  configured: true,
  user: null as null | { id: string; email: string | null },
  dashboard: vi.fn(),
  live: vi.fn(),
  refresh: vi.fn(),
}));

// The real admin-session imports "server-only", which only Next.js resolves in a browser-environment test; its own
// behaviour (Auth check, sign-in path, e-mail normalisation, nothing else of the session) is tested in
// admin-session.test.ts. Here a stand-in with the same contract, so the page is tested against the session it gets.
vi.mock("@/features/admin/admin-session", async () => {
  const { notFound, redirect } = await import("next/navigation");
  return {
    getAdminSession: async (returnPath: string) => {
      if (!fake.configured) notFound();
      if (!fake.user) redirect(`/online?next=${encodeURIComponent(returnPath)}`);
      return { supabase: {}, email: fake.user!.email };
    },
  };
});

// The real module is server-only (tested in admin-api.test.ts); here the page is tested against its typed answers.
vi.mock("@/features/admin/admin-api", () => ({
  getAdminDashboard: (_supabase: unknown, range: string) => fake.dashboard(range),
  getAdminLive: () => fake.live(),
  getAdminUsers: () => {
    throw new Error("the dashboard must not read the user directory");
  },
}));

// notFound() and redirect() end rendering by throwing, as in Next.js; the tests read what was thrown.
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
  useRouter: () => ({ refresh: fake.refresh }),
}));

import AdminLayout, { metadata as adminMetadata } from "@/app/admin/layout";
import { AdminDashboard } from "@/features/admin/components/admin-dashboard";
import { AdminLoading } from "@/features/admin/components/admin-loading";
import { ColumnChart, niceMax } from "@/features/admin/components/column-chart";
import { parseAdminDashboard, parseAdminLive } from "@/features/admin/admin-data";
import { parseAdminPlatform } from "@/features/admin/admin-platform";
import { parseAdminRange } from "@/features/admin/admin-range";
import { bucketLabel, formatRate } from "@/features/admin/format";

const source = (total: number, completed: number, cancelled: number, inProgress: number) => ({ total, completed, cancelled, inProgress });

function dashboardAnswer(range = "7d", overrides: Record<string, unknown> = {}) {
  return {
    range,
    timeZone: "Asia/Ho_Chi_Minh",
    unit: "day",
    from: "2026-12-17T17:00:00+00:00",
    generatedAt: "2026-12-24T08:42:07+00:00",
    users: { registeredTotal: 1234, newInPeriod: 17, matchParticipantsInPeriod: 9 },
    matches: {
      total: 10,
      completed: 6,
      cancelled: 2,
      inProgress: 2,
      completionRate: 0.75,
      decided: 5,
      draws: 1,
      endReasons: { normal: 4, forfeit: 1, timeout: 1 },
      formats: { single: 3, best_of_3: 6, best_of_5: 1 },
      bySource: { quick_match: source(7, 5, 2, 0), private_room: source(3, 1, 0, 2) },
    },
    series: [
      { bucket: "2026-12-23T00:00", newUsers: 5, matchParticipants: 4, matchesCreated: 4, matchesCompleted: 3, matchesCancelled: 1 },
      { bucket: "2026-12-24T00:00", newUsers: 12, matchParticipants: 6, matchesCreated: 6, matchesCompleted: 3, matchesCancelled: 1 },
    ],
    ...overrides,
  };
}

const liveAnswer = {
  generatedAt: "2026-12-24T08:42:07+00:00",
  playersInPlay: 5,
  rooms: { waiting: 1, full: 2, overdue: 0 },
  matches: { ready: 1, inProgress: 2, untimed: 0 },
  quickMatch: { searching: 1, paired: 0 },
};

type Answer<T> = AdminResult<T>;
const ok = <T,>(data: T): Answer<T> => ({ ok: true, data });
const refusedWith = (code: "FORBIDDEN" | "NOT_INSTALLED" | "SERVER_ERROR") => ({ ok: false, code }) as const;

/** The two answers, parsed by the real parsers (so the fixtures must have the database's shape). */
function answer(dashboard: Answer<unknown> | { raw: unknown }, live: Answer<unknown> | { raw: unknown }) {
  fake.dashboard.mockImplementation(async (range: string) => {
    if ("raw" in dashboard) {
      try {
        return ok(parseAdminDashboard(dashboard.raw, range as never));
      } catch {
        return refusedWith("SERVER_ERROR");
      }
    }
    return dashboard;
  });
  fake.live.mockImplementation(async () => ("raw" in live ? ok(parseAdminLive(live.raw)) : live));
}

const asAdmin = (range = "7d") => answer({ raw: dashboardAnswer(range) }, { raw: liveAnswer });

async function renderAdmin(params: Record<string, string | string[]> = {}) {
  render(await AdminDashboard({ searchParams: Promise.resolve(params) }));
}

async function thrownBy(params: Record<string, string | string[]> = {}): Promise<string> {
  try {
    await AdminDashboard({ searchParams: Promise.resolve(params) });
  } catch (error) {
    return (error as Error).message;
  }
  return "rendered";
}

beforeEach(() => {
  fake.configured = true;
  fake.user = { id: "auth-user-1", email: "admin.person@example.com" };
  fake.dashboard.mockReset();
  fake.live.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Admin authorization (the database decides; the page only follows its answer)", () => {
  it("signed out: goes to the Online sign-in and returns to /admin afterwards; nothing is asked of the database", async () => {
    fake.user = null;
    expect(await thrownBy()).toBe("NEXT_REDIRECT /online?next=%2Fadmin");
    expect(await thrownBy({ range: "30d" })).toBe("NEXT_REDIRECT /online?next=%2Fadmin%3Frange%3D30d");
    expect(fake.dashboard).not.toHaveBeenCalled();
    expect(fake.live).not.toHaveBeenCalled();
  });

  it("a normal signed-in player (ADMIN_REQUIRED) gets page not found and no dashboard markup", async () => {
    answer(refusedWith("FORBIDDEN"), refusedWith("FORBIDDEN"));
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
    expect(document.body.textContent).toBe("");
  });

  it("is refused when either function refuses, even if the other one answers", async () => {
    answer({ raw: dashboardAnswer() }, refusedWith("FORBIDDEN"));
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
    answer(refusedWith("FORBIDDEN"), { raw: liveAnswer });
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
  });

  it("migration not applied (PGRST202): page not found for everybody, with a server-side warning", async () => {
    answer(refusedWith("NOT_INSTALLED"), refusedWith("NOT_INSTALLED"));
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("not installed"));
  });

  it("Online not configured: page not found", async () => {
    fake.configured = false;
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
  });

  it("an Admin: one dashboard and one live call, and only a known period reaches the database", async () => {
    asAdmin();
    await renderAdmin();
    expect(fake.dashboard).toHaveBeenCalledExactlyOnceWith("7d");
    expect(fake.live).toHaveBeenCalledOnce();

    for (const [params, sent] of [
      [{ range: "today" }, "today"],
      [{ range: "all" }, "all"],
      [{ range: "90d' or 1=1 --" }, "7d"],
      [{ range: ["30d", "all"] }, "7d"],
    ] as const) {
      cleanup();
      fake.dashboard.mockClear();
      asAdmin(sent);
      await renderAdmin(params as Record<string, string | string[]>);
      expect(fake.dashboard).toHaveBeenCalledExactlyOnceWith(sent);
    }
  });

  it("the shared layout and the loading state show nothing about the dashboard, and the area is not indexed", () => {
    render(
      <AdminLayout params={Promise.resolve({})}>
        <AdminLoading />
      </AdminLayout>,
    );
    expect(document.body.textContent).toBe("");
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
    expect(adminMetadata.robots).toEqual({ index: false, follow: false });
  });
});

describe("Admin Dashboard content", () => {
  it("shows the user, match and live KPIs from the database answer, with their definitions", async () => {
    asAdmin();
    await renderAdmin();

    expect(screen.getByRole("heading", { level: 1, name: "Dashboard overview" })).toBeVisible();
    expect(within(screen.getByTestId("kpi-registered")).getByText("1,234")).toBeVisible();
    expect(within(screen.getByTestId("kpi-new-users")).getByText("17")).toBeVisible();
    expect(within(screen.getByTestId("kpi-participants")).getByText("9")).toBeVisible();
    expect(within(screen.getByTestId("kpi-matches")).getByText("10")).toBeVisible();
    expect(within(screen.getByTestId("kpi-completed")).getByText("6")).toBeVisible();
    expect(within(screen.getByTestId("kpi-cancelled")).getByText("2")).toBeVisible();
    expect(within(screen.getByTestId("kpi-in-progress")).getByText("2")).toBeVisible();
    expect(within(screen.getByTestId("kpi-completion-rate")).getByText("75.0%")).toBeVisible();

    const byMode = within(screen.getByTestId("admin-by-mode"));
    expect(byMode.getByRole("row", { name: "Quick Match 7 5 2 0" })).toBeInTheDocument();
    expect(byMode.getByRole("row", { name: "Private Room 3 1 0 2" })).toBeInTheDocument();
    expect(screen.getByTestId("admin-results")).toHaveTextContent("5 wins · 5 losses · 2 draws");

    expect(within(screen.getByTestId("kpi-players-in-play")).getByText("5")).toBeVisible();
    expect(within(screen.getByTestId("kpi-open-rooms")).getByText("3")).toBeVisible();
    expect(within(screen.getByTestId("kpi-live-matches")).getByText("3")).toBeVisible();
    expect(within(screen.getByTestId("kpi-queue")).getByText("1")).toBeVisible();
    expect(screen.queryByTestId("admin-live-cleanup")).toBeNull();
    // Never called "online players": these are game records, not presence.
    expect(document.body.textContent).not.toMatch(/online players/i);
    expect(screen.getByTestId("admin-not-tracked")).toHaveTextContent("Website visits");
  });

  it("time filter: Today, 7 Days, 30 Days and All Time, the current one marked", async () => {
    asAdmin("30d");
    await renderAdmin({ range: "30d" });
    const filter = within(screen.getByRole("navigation", { name: "Period" }));
    expect(filter.getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Today", "/admin?range=today"],
      ["7 Days", "/admin"],
      ["30 Days", "/admin?range=30d"],
      ["All Time", "/admin?range=all"],
    ]);
    expect(filter.getByRole("link", { name: "30 Days" })).toHaveAttribute("aria-current", "page");
  });

  it("refresh reads the page again from the server", async () => {
    asAdmin();
    await renderAdmin();
    fireEvent.click(screen.getByTestId("admin-refresh"));
    expect(fake.refresh).toHaveBeenCalledOnce();
  });

  it("rooms and matches waiting for clean-up are reported apart, never as live", async () => {
    answer(
      { raw: dashboardAnswer() },
      { raw: { ...liveAnswer, rooms: { waiting: 0, full: 0, overdue: 2 }, matches: { ready: 0, inProgress: 0, untimed: 1 } } },
    );
    await renderAdmin();
    expect(within(screen.getByTestId("kpi-open-rooms")).getByText("0")).toBeVisible();
    expect(screen.getByTestId("admin-live-cleanup")).toHaveTextContent("2 room(s) past their expiry");
  });

  it("error state: one failing section shows an error, the others still show", async () => {
    answer({ raw: dashboardAnswer() }, refusedWith("SERVER_ERROR"));
    await renderAdmin();
    expect(screen.getAllByTestId("admin-section-error")).toHaveLength(1);
    expect(within(screen.getByTestId("kpi-registered")).getByText("1,234")).toBeVisible();
    expect(screen.queryByTestId("kpi-players-in-play")).toBeNull();
  });

  it("an answer of the wrong shape is an error, never shown as numbers", async () => {
    answer({ raw: { ...dashboardAnswer(), users: { registeredTotal: "1234", newInPeriod: 1, matchParticipantsInPeriod: 1 } } }, { raw: liveAnswer });
    await renderAdmin();
    expect(screen.getAllByTestId("admin-section-error")).toHaveLength(2); // Users and Online matches share the answer
    expect(screen.queryByTestId("kpi-registered")).toBeNull();
    expect(() => parseAdminDashboard(dashboardAnswer("7d"), "today")).toThrow(); // an answer for another period
  });

  it("empty state: a period without activity says so instead of drawing empty charts", async () => {
    const zero = { newUsers: 0, matchParticipants: 0, matchesCreated: 0, matchesCompleted: 0, matchesCancelled: 0 };
    answer(
      {
        raw: dashboardAnswer("today", {
          unit: "hour",
          users: { registeredTotal: 40, newInPeriod: 0, matchParticipantsInPeriod: 0 },
          matches: {
            ...dashboardAnswer().matches,
            total: 0, completed: 0, cancelled: 0, inProgress: 0, completionRate: null, decided: 0, draws: 0,
            bySource: {},
          },
          series: [{ bucket: "2026-12-24T00:00", ...zero }, { bucket: "2026-12-24T01:00", ...zero }],
        }),
      },
      { raw: liveAnswer },
    );
    await renderAdmin({ range: "today" });
    expect(screen.getAllByTestId("admin-chart-empty").map((e) => e.textContent)).toEqual([
      "No new registrations in this period.",
      "Nobody played an Online match in this period.",
      "No Online match was created in this period.",
    ]);
    expect(within(screen.getByTestId("kpi-completion-rate")).getByText("–")).toBeVisible();
    expect(within(screen.getByTestId("admin-by-mode")).getByRole("row", { name: "Quick Match 0 0 0 0" })).toBeInTheDocument();
  });
});

describe("Platform perspectives: Overall | Web | Android", () => {
  it("the selector is the first choice, Overall by default, and every link keeps the period", async () => {
    asAdmin("30d");
    await renderAdmin({ range: "30d" });
    const platform = within(screen.getByRole("navigation", { name: "Platform" }));
    expect(platform.getAllByRole("link").map((l) => [l.querySelector(".admin-platform__label")?.textContent, l.getAttribute("href")])).toEqual([
      ["Overall", "/admin?range=30d"],
      ["Web", "/admin?range=30d&platform=web"],
      ["Android", "/admin?range=30d&platform=android"],
    ]);
    expect(platform.getByRole("link", { name: /Overall/ })).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("admin-perspective")).toHaveTextContent("Overall: All platforms combined.");
  });

  it("Overall: four key figures from the same answers, and every existing section", async () => {
    asAdmin();
    await renderAdmin();
    expect(within(screen.getByTestId("summary-registered")).getByText("1,234")).toBeVisible();
    expect(within(screen.getByTestId("summary-new-users")).getByText("17")).toBeVisible();
    expect(within(screen.getByTestId("summary-completed")).getByText("6")).toBeVisible();
    expect(within(screen.getByTestId("summary-live-matches")).getByText("3")).toBeVisible();
    expect(screen.getByTestId("admin-overall-note")).toHaveTextContent("Web and Android cannot be shown apart yet");
    for (const id of ["kpi-registered", "kpi-matches", "kpi-players-in-play", "admin-not-tracked"]) {
      expect(screen.getByTestId(id)).toBeInTheDocument();
    }
    expect(screen.queryByTestId("admin-platform-unavailable")).toBeNull();
  });

  it("a key figure whose answer failed says it is not available, never 0", async () => {
    answer({ raw: dashboardAnswer() }, refusedWith("SERVER_ERROR"));
    await renderAdmin();
    const live = screen.getByTestId("summary-live-matches");
    expect(live).toHaveTextContent("—");
    expect(live).toHaveTextContent("Not available: could not be loaded.");
    expect(live).not.toHaveTextContent(/\b0\b/);
    expect(within(screen.getByTestId("summary-registered")).getByText("1,234")).toBeVisible();
  });

  it.each([
    ["web", "Web"],
    ["android", "Android"],
  ])("%s: no figure at all, an explanation of what is missing, and a way back to Overall", async (value, name) => {
    asAdmin();
    await renderAdmin({ platform: value });
    const unavailable = screen.getByTestId("admin-platform-unavailable");
    expect(unavailable).toHaveTextContent(`${name} figures are not available yet.`);
    expect(unavailable).toHaveTextContent("no record stores which platform it came from");
    expect(screen.getByTestId("admin-show-overall")).toHaveAttribute("href", "/admin");
    expect(screen.getByRole("navigation", { name: "Platform" }).querySelector('[aria-current="page"]')).toHaveTextContent(name);
    // Not one number from the database answers is shown for a single platform.
    for (const id of ["summary-registered", "kpi-registered", "kpi-matches", "kpi-players-in-play", "admin-by-mode"]) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(document.querySelector(".admin-main")?.textContent).not.toMatch(/1,234|\b17\b/);
    // The period filter keeps the platform.
    const filter = within(screen.getByRole("navigation", { name: "Period" }));
    expect(filter.getByRole("link", { name: "30 Days" })).toHaveAttribute("href", `/admin?range=30d&platform=${value}`);
  });

  it("Web and Android are still Admin only: the database decides before anything renders", async () => {
    answer(refusedWith("FORBIDDEN"), refusedWith("FORBIDDEN"));
    expect(await thrownBy({ platform: "android" })).toBe("NEXT_NOT_FOUND");
    expect(document.body.textContent).toBe("");
    fake.user = null;
    expect(await thrownBy({ platform: "web", range: "all" })).toBe("NEXT_REDIRECT /online?next=%2Fadmin%3Frange%3Dall%26platform%3Dweb");
  });

  it("sidebar: Overall lists every section; Web and Android keep only Overview and the user directory", async () => {
    const links = () =>
      within(screen.getByRole("navigation", { name: "Admin" }))
        .getAllByRole("link")
        .map((l) => [l.textContent, l.getAttribute("href")]);
    asAdmin("30d");
    await renderAdmin({ range: "30d" });
    expect(links()).toEqual([
      ["Overview", "#overview"],
      ["Users", "#users"],
      ["User directory", "/admin/users"],
      ["Online matches", "#games"],
      ["Live activity", "#live"],
      ["Not tracked yet", "#not-tracked"],
    ]);
    for (const value of ["web", "android"]) {
      cleanup();
      asAdmin("30d");
      await renderAdmin({ range: "30d", platform: value });
      expect(links()).toEqual([
        ["Overview", "#overview"],
        ["User directory", "/admin/users"],
      ]);
      // Every in-page link of the page points at an element that is really there.
      for (const a of document.querySelectorAll('a[href^="#"]')) {
        expect(document.getElementById(a.getAttribute("href")!.slice(1))).not.toBeNull();
      }
      const platform = within(screen.getByRole("navigation", { name: "Platform" }));
      expect(platform.getByRole("link", { name: /Overall/ })).toHaveAttribute("href", "/admin?range=30d");
    }
  });

  it("only the three perspectives are accepted; anything else is Overall", () => {
    expect(["overall", "web", "android", "ios", "", undefined, ["web"], "WEB"].map(parseAdminPlatform)).toEqual([
      "overall", "web", "android", "overall", "overall", "overall", "overall", "overall",
    ]);
  });
});

describe("F-02: the signed-in Admin's email in the sidebar", () => {
  it("shows the email of the Auth session above Sign out", async () => {
    asAdmin();
    await renderAdmin();
    const account = screen.getByTestId("admin-account");
    expect(account).toHaveTextContent("Signed in as");
    expect(screen.getByTestId("admin-email")).toHaveTextContent("admin.person@example.com");
    expect(screen.getByTestId("admin-email")).toHaveAttribute("title", "admin.person@example.com");
    // Order in the sidebar footer: Back to Online, the account, then Sign out.
    const signOut = screen.getByRole("button", { name: "Sign out" });
    expect(account.compareDocumentPosition(signOut) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // Which raw values count as missing (undefined, blank, not text) is decided by displayEmail: admin-session.test.ts.
  it("a missing email shows a neutral fallback, never undefined/null", async () => {
    fake.user = { id: "auth-user-1", email: null };
    asAdmin();
    await renderAdmin();
    expect(screen.getByTestId("admin-email-missing")).toHaveTextContent("Email not available");
    expect(screen.queryByTestId("admin-email")).toBeNull();
    expect(screen.getByTestId("admin-account").textContent).not.toMatch(/undefined|null/);
  });

  it("a long email is shown whole, in the wrapping style (the sidebar does not widen)", async () => {
    const long = `${"a-very-long-local-part.".repeat(6)}admin@an-equally-long-subdomain.example.com`;
    fake.user = { id: "auth-user-1", email: long };
    asAdmin();
    await renderAdmin();
    const shown = screen.getByTestId("admin-email");
    expect(shown.textContent).toBe(long);
    expect(shown).toHaveClass("admin-sidebar__email");
  });

  it("the sidebar leads to the user directory; the Users section links to it too", async () => {
    asAdmin();
    await renderAdmin();
    const nav = within(screen.getByRole("navigation", { name: "Admin" }));
    expect(nav.getByRole("link", { name: "User directory" })).toHaveAttribute("href", "/admin/users");
    expect(nav.getByRole("link", { name: "Users" })).toHaveAttribute("href", "#users");
    expect(screen.getByTestId("admin-open-directory")).toHaveAttribute("href", "/admin/users");
    // The existing Users KPIs stay.
    expect(screen.getByTestId("kpi-registered")).toBeVisible();
  });
});

describe("Admin column chart", () => {
  const points = [
    { label: "23 Dec", values: [3, 1, 0] },
    { label: "24 Dec", values: [5, 0, 2] },
  ];
  const series = [
    { name: "Completed", tone: 1 as const },
    { name: "Cancelled", tone: 2 as const },
    { name: "In progress", tone: 3 as const },
  ];

  it("hover or focus shows every series of that column; the table view has every value", () => {
    render(<ColumnChart title="Matches" series={series} points={points} emptyText="none" />);
    const column = screen.getByRole("button", { name: "24 Dec: 5 Completed, 0 Cancelled, 2 In progress" });
    fireEvent.focus(column);
    const readout = screen.getByTestId("admin-chart-readout");
    expect(readout).toHaveTextContent("24 Dec");
    expect(readout).toHaveTextContent("5 Completed");
    expect(readout).toHaveTextContent("2 In progress");
    fireEvent.blur(column);
    expect(screen.getByText("Hover or focus a column to see its values.")).toBeVisible();

    const table = within(screen.getByRole("table"));
    expect(table.getByRole("row", { name: "23 Dec 3 1 0" })).toBeInTheDocument();
    expect(table.getByRole("row", { name: "24 Dec 5 0 2" })).toBeInTheDocument();
  });

  it("a legend for several series, none for one", () => {
    const { container, unmount } = render(<ColumnChart title="Matches" series={series} points={points} emptyText="none" />);
    expect(container.querySelectorAll(".admin-legend__item")).toHaveLength(3);
    unmount();
    const single = render(<ColumnChart title="New users" series={[series[0]]} points={points} emptyText="none" />);
    expect(single.container.querySelector(".admin-legend")).toBeNull();
  });

  it("scales to a readable top whose half is a whole count", () => {
    expect([0, 1, 2, 3, 5, 9, 10, 11, 37, 120].map(niceMax)).toEqual([2, 2, 2, 4, 10, 10, 10, 20, 40, 200]);
  });
});

describe("Admin helpers", () => {
  it("parses only the four periods", () => {
    expect(["today", "7d", "30d", "all", "90d", "", undefined, ["7d"]].map(parseAdminRange)).toEqual([
      "today", "7d", "30d", "all", "7d", "7d", "7d", "7d",
    ]);
  });

  it("labels local buckets without converting their time zone again", () => {
    expect(bucketLabel("2026-12-24T07:00", "hour")).toBe("07:00");
    expect(bucketLabel("2026-12-24T00:00", "day")).toBe("24 Dec");
    expect(bucketLabel("2026-12-21T00:00", "week")).toBe("Week of 21 Dec");
    expect(bucketLabel("2026-12-01T00:00", "month")).toBe("Dec 2026");
    expect(formatRate(null)).toBe("–");
    expect(formatRate(2 / 3)).toBe("66.7%");
  });
});
