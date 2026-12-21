import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { LeaderboardEntryView, LeaderboardView, ProfileView } from "@/features/online/server-api";

vi.mock("server-only", () => ({}));

const fake = vi.hoisted(() => ({
  serverConfigured: true,
  user: null as null | { id: string },
  rpsUserId: "11111111-2222-4333-8444-555555555555" as string | null,
}));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () =>
    fake.serverConfigured ? { auth: { getUser: async () => ({ data: { user: fake.user }, error: null }) } } : null,
}));

vi.mock("@/features/online/server-api", () => ({
  getCurrentRpsUserId: async () => ({ ok: true, data: fake.rpsUserId }),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import {
  fetchLeaderboard,
  leaderboardRefreshDelay,
  personalRankPlacement,
} from "@/features/online/leaderboard-client";
import { Leaderboard } from "@/features/online/components/leaderboard";
import { LeaderboardScreen } from "@/features/online/components/leaderboard-screen";
import { OnlineHome } from "@/features/online/components/online-home";

/**
 * WS-08 WP-05 Leaderboard UI against a mocked `fetch` that returns the WP-04 response shape. These tests prove the UI
 * behaviour only; ranking, qualification and Storage RLS are proven by the database and Gate B-2 runtime checks.
 */
const NOW = new Date("2026-12-15T10:00:00.000Z");
const EXPIRES = "2026-12-15T10:15:00.000Z";
const signed = (n: number) => `https://project.supabase.co/storage/v1/object/sign/rps-avatars/v1/x${n}?token=secret${n}`;

function entry(rank: number, displayName: string, over: Partial<LeaderboardEntryView> = {}): LeaderboardEntryView {
  return {
    rank,
    displayName,
    avatarUrl: null,
    avatarUrlExpiresAt: null,
    wins: 20,
    draws: 4,
    losses: 2,
    eligibleMatches: 26,
    winRate: 90.9,
    ...over,
  };
}

function board(over: Partial<LeaderboardView> = {}): LeaderboardView {
  return {
    page: 1,
    pageSize: 25,
    totalRankedPlayers: 3,
    totalPages: 1,
    entries: [
      // Server order is authoritative: a lower Win Rate above a higher one must stay where it is.
      entry(1, "Ann", { wins: 20, draws: 5, losses: 3, eligibleMatches: 28, winRate: 87, avatarUrl: signed(1), avatarUrlExpiresAt: EXPIRES }),
      entry(2, "Bo", { winRate: 90.9 }),
      entry(3, "Cy", { wins: 0, draws: 12, losses: 0, eligibleMatches: 12, winRate: null }),
    ],
    currentPlayer: { rank: null, wins: 6, draws: 1, losses: 2, eligibleMatches: 9, winRate: 75 },
    ...over,
  };
}

const profile: ProfileView = { displayName: "Me Myself", avatarUrl: null, avatarUrlExpiresAt: null, updatedAt: NOW.toISOString() };

type Route = (page: number, pageSize: number) => Response | Promise<Response>;
let leaderboardRoute: Route;
let leaderboardCalls: Array<{ page: number; pageSize: number }>;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
  const url = new URL(String(input), "http://localhost");
  if (url.pathname === "/api/online/profile") return jsonResponse({ profile });
  if (url.pathname === "/api/online/leaderboard") {
    const page = Number(url.searchParams.get("page"));
    const pageSize = Number(url.searchParams.get("pageSize"));
    leaderboardCalls.push({ page, pageSize });
    return leaderboardRoute(page, pageSize);
  }
  return jsonResponse({ error: { code: "SERVER_ERROR" } }, 500);
}) as unknown as typeof fetch;

beforeEach(() => {
  Object.assign(fake, { serverConfigured: true, user: null, rpsUserId: "11111111-2222-4333-8444-555555555555" });
  leaderboardCalls = [];
  leaderboardRoute = () => jsonResponse({ leaderboard: board() });
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

const rows = () => screen.getAllByTestId("leaderboard-row");

describe("WS-08 WP-05 leaderboard-client helpers", () => {
  it("schedules the refresh one minute before the earliest non-null avatar expiry", () => {
    const now = NOW.getTime();
    expect(leaderboardRefreshDelay([entry(1, "A"), entry(2, "B")], now)).toBeNull();
    expect(
      leaderboardRefreshDelay(
        [
          entry(1, "A", { avatarUrl: signed(1), avatarUrlExpiresAt: "2026-12-15T10:20:00.000Z" }),
          entry(2, "B", { avatarUrl: signed(2), avatarUrlExpiresAt: EXPIRES }),
          entry(3, "C"),
        ],
        now,
      ),
    ).toBe(14 * 60_000);
    expect(leaderboardRefreshDelay([entry(1, "A", { avatarUrl: signed(1), avatarUrlExpiresAt: "2026-12-15T09:00:00.000Z" })], now)).toBe(0);
  });

  it("places the personal rank relative to the page without identifying a row", () => {
    const page = [entry(26, "x"), entry(27, "y"), entry(50, "z")];
    expect(personalRankPlacement(null, page)).toBe("unranked");
    expect(personalRankPlacement(3, page)).toBe("outside");
    expect(personalRankPlacement(60, page)).toBe("outside");
    expect(personalRankPlacement(27, page)).toBe("within");
    expect(personalRankPlacement(5, [])).toBe("outside");
  });

  it("reports API and network failures as codes, never as data", async () => {
    const failing = vi.fn(async () => jsonResponse({ error: { code: "IDENTITY_NOT_MAPPED" } }, 403)) as unknown as typeof fetch;
    expect(await fetchLeaderboard(1, 25, failing)).toEqual({ ok: false, code: "IDENTITY_NOT_MAPPED" });
    const throwing = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await fetchLeaderboard(1, 25, throwing)).toEqual({ ok: false, code: "NETWORK_ERROR" });
    const garbage = vi.fn(async () => new Response("<html>", { status: 502 })) as unknown as typeof fetch;
    expect(await fetchLeaderboard(1, 25, garbage)).toEqual({ ok: false, code: "SERVER_ERROR" });
  });
});

describe("WS-08 WP-05 Leaderboard – content", () => {
  it("shows a loading state, then rank, avatar, name, W/D/L, matches and display-only Win Rate in server order", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    expect(screen.getByTestId("leaderboard-status")).toHaveTextContent("Loading RPS RANKING…");

    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(leaderboardCalls[0]).toEqual({ page: 1, pageSize: 50 });
    expect(rows().map((row) => row.querySelector(".leaderboard__rank")?.textContent)).toEqual(["#1", "#2", "#3"]);
    expect(rows().map((row) => row.querySelector(".leaderboard__name")?.textContent)).toEqual(["Ann", "Bo", "Cy"]);

    // Standings columns: Rank | Player | W | D | L | Played, with full names for screen readers. No Win Rate (PO 2026-12-21).
    const headers = screen.getAllByRole("columnheader");
    // W / D / L carry the letter and Computer Mode's result badge (CSS shows the badge on phones); both are decorative.
    expect(headers.map((h) => h.textContent)).toEqual(["Rank", "Player", "WWWins", "DDDraws", "LLLosses", "PlayedMatches played"]);
    const badges = headers.slice(2, 5).map((h) => h.querySelector(".leaderboard__col-icon"));
    expect(badges.map((b) => b?.getAttribute("data-outcome"))).toEqual(["win", "draw", "lose"]);
    badges.forEach((b, i) => {
      expect(b).toHaveAttribute("aria-hidden", "true");
      expect(b).toHaveClass("quick-play-session__badge", `quick-play-session__badge--${["win", "draw", "lose"][i]}`);
    });
    expect(headers.slice(2, 5).map((h) => h.getAttribute("title"))).toEqual(["Wins", "Draws", "Losses"]);
    expect(headers[5].querySelector(".leaderboard__col-icon")).toBeNull();
    const cells = (row: HTMLElement) => [...row.querySelectorAll("td.leaderboard__num")].map((c) => c.textContent);
    expect(cells(rows()[0])).toEqual(["20", "5", "3", "28"]);
    expect(within(rows()[0]).getByRole("rowheader")).toHaveTextContent("Ann");
    // The server's winRate is still in the response but never shown.
    expect(screen.getByRole("table")).not.toHaveTextContent(/%|Win rate|87\.0|90\.9/);
    expect(screen.getByTestId("leaderboard-status")).toHaveTextContent(
      "Page 1 of 1 · 3 ranked players · Quick Match results only",
    );
  });

  it("shows a qualified all-Draw player's statistics without a Win Rate and marks the top three", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect([...rows()[2].querySelectorAll("td.leaderboard__num")].map((c) => c.textContent)).toEqual(["0", "12", "0", "12"]);
    expect(within(rows()[2]).queryByText("—")).toBeNull();
    expect(rows()[0]).toHaveClass("leaderboard__row--rank-1");
    expect(rows()[2]).toHaveClass("leaderboard__row--rank-3");
  });

  it("shows the photo for a signed avatar and the RPS ARENA logo otherwise", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    const photo = within(rows()[0]).getByTestId("profile-avatar");
    expect(photo).toHaveAttribute("data-avatar", "photo");
    expect(photo.querySelector("img")).toHaveAttribute("src", signed(1));
    const fallback = within(rows()[1]).getByTestId("profile-avatar");
    expect(fallback).toHaveAttribute("data-avatar", "default");
    expect(fallback.querySelector("img")).toHaveAttribute("src", expect.stringContaining("avatar-mark.png"));
  });

  it("never renders internal identifiers, object names or signed URL tokens as text", async () => {
    const { container } = render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(container.textContent).not.toMatch(/token=|avatarObjectName|v1\/|rpsUserId|[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(container.innerHTML).not.toContain("avatarObjectName");
  });

  it("is titled RPS RANKING and goes straight to the standings, without an explanatory intro", async () => {
    const { container } = render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("RPS RANKING");
    expect(container.textContent).not.toMatch(/All-time Online ranking|for information only|Leaderboard/);
  });
});

describe("WS-08 WP-05 Leaderboard – standings table layout", () => {
  it("renders a table inside a focusable, horizontally scrollable region with a page-width style owned by the page", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    const region = screen.getByRole("region", { name: "Player standings" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(within(region).getByRole("table")).toBe(screen.getByTestId("leaderboard-list"));
    expect(screen.getByTestId("leaderboard-wide-page-style").textContent).toContain(".online-page:has(> .leaderboard)");
    // Display Names stay on one line (ellipsis), with the full name available as a tooltip.
    expect(within(rows()[0]).getByText("Ann")).toHaveAttribute("title", "Ann");
  });

  it("keeps the table frame scrollable and Rank/Player pinned in the stylesheet", () => {
    const css = readFileSync(join(process.cwd(), "src/features/online/components/online.css"), "utf8");
    const start = css.indexOf("/* WS-08 WP-05 Online Leaderboard");
    const block = css.slice(start, css.indexOf("/* Mobile Compact Layout", start));
    expect(block).toMatch(/\.leaderboard__table-wrap \{[^}]*overflow-x: auto;/);
    expect(block).toMatch(/\.leaderboard__table \{[^}]*min-width: 30rem;/);
    expect(block).toMatch(/\.leaderboard__rank \{[^}]*position: sticky;[^}]*left: 0;/);
    expect(block).toMatch(/\.leaderboard__player \{[^}]*position: sticky;[^}]*left: 3\.5rem;/);
    expect(block).toMatch(/\.leaderboard__name \{[^}]*white-space: nowrap;/);
    expect(block).not.toMatch(/min-height: (?:[0-3]?\d|4[0-3])px/);
  });
});

describe("WS-08 WP-05 Leaderboard – horizontal scroll hint", () => {
  /** jsdom has no layout: give the table frame scroll metrics and a ResizeObserver that measures once on observe. */
  function stubFrame(metrics: { scrollWidth: number; clientWidth: number }) {
    const observers: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly callback: () => void) {
          observers.push(() => this.callback());
        }
        observe() {
          queueMicrotask(() => this.callback());
        }
        disconnect() {}
      },
    );
    const proto = HTMLElement.prototype;
    vi.spyOn(proto, "scrollWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("leaderboard__table-wrap") ? metrics.scrollWidth : 0;
    });
    vi.spyOn(proto, "clientWidth", "get").mockImplementation(function (this: HTMLElement) {
      return this.classList.contains("leaderboard__table-wrap") ? metrics.clientWidth : 0;
    });
    return observers;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the hint and fade while columns are hidden to the right, and hides them at the end of the table", async () => {
    stubFrame({ scrollWidth: 440, clientWidth: 260 });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    const hint = screen.getByTestId("leaderboard-scroll-hint");
    const frame = hint.parentElement!;
    const wrap = screen.getByTestId("leaderboard-table-wrap");
    await waitFor(() => expect(hint).toHaveAttribute("data-visible", "true"));
    expect(hint).toHaveTextContent("Swipe to view more");
    expect(hint).toHaveAttribute("aria-hidden", "true");
    expect(frame).toHaveClass("leaderboard__table-frame--more");
    // Screen readers get the description on the focusable region instead of the decorative hint.
    expect(document.getElementById(wrap.getAttribute("aria-describedby")!)).toHaveTextContent(
      "Scroll sideways to see all columns.",
    );

    wrap.scrollLeft = 180;
    fireEvent.scroll(wrap);
    expect(hint).toHaveAttribute("data-visible", "false");
    expect(frame).not.toHaveClass("leaderboard__table-frame--more");

    wrap.scrollLeft = 0;
    fireEvent.scroll(wrap);
    expect(hint).toHaveAttribute("data-visible", "true");
    expect(frame).toHaveClass("leaderboard__table-frame--more");
  });

  it("takes no space and says nothing when the whole table fits", async () => {
    stubFrame({ scrollWidth: 770, clientWidth: 770 });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    const hint = screen.getByTestId("leaderboard-scroll-hint");
    await waitFor(() => expect(hint).toHaveClass("leaderboard__scroll-hint--none"));
    expect(hint).toHaveAttribute("data-visible", "false");
    const wrap = screen.getByTestId("leaderboard-table-wrap");
    expect(document.getElementById(wrap.getAttribute("aria-describedby")!)).toBeEmptyDOMElement();
  });
});

describe("WS-08 WP-05 Leaderboard – personal statistics", () => {
  it("shows the not-yet-ranked state below 10 matches, with name from the Profile", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    const me = await screen.findByTestId("leaderboard-me");

    await waitFor(() => expect(within(me).getByTestId("leaderboard-me-unranked")).toBeInTheDocument());
    expect(within(me).getByTestId("leaderboard-me-unranked")).toHaveTextContent(
      "Not ranked yet · 1 more completed Quick Match to rank.",
    );
    expect(within(me).queryByTestId("leaderboard-me-rank")).toBeNull();
    expect(within(me).getByText("Matches played").closest("div")).toHaveTextContent("9");
    expect(within(me).queryByText("75.0%")).toBeNull();
    await waitFor(() => expect(within(me).getByText("Me Myself")).toBeInTheDocument());
  });

  it("labels Wins / Draws / Losses with Computer Mode's result badges, announced once by their full names", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    const me = await screen.findByTestId("leaderboard-me");
    await waitFor(() => expect(within(me).getByText("Matches played")).toBeInTheDocument());

    const terms = [...me.querySelectorAll("dt")];
    const badges = terms.slice(0, 3).map((dt) => dt.querySelector(".leaderboard__stat-badge"));
    expect(badges.map((b) => b?.getAttribute("data-outcome"))).toEqual(["win", "draw", "lose"]);
    badges.forEach((b, i) => {
      // Decorative: the term's accessible text is the full name only, so nothing is announced twice.
      expect(b).toHaveAttribute("aria-hidden", "true");
      expect(b).toHaveClass("quick-play-session__badge", `quick-play-session__badge--${["win", "draw", "lose"][i]}`);
      expect(b?.textContent).toBe(["W", "D", "L"][i]);
      expect(terms[i].querySelectorAll(':scope > :not([aria-hidden="true"])')).toHaveLength(1);
    });
    expect(terms.slice(0, 3).map((dt) => dt.querySelector(".leaderboard__sr-only")?.textContent)).toEqual(["Wins", "Draws", "Losses"]);
    // Played keeps its text label; there is no Win Rate statistic.
    expect(terms).toHaveLength(4);
    expect(terms[3].querySelector(".leaderboard__stat-badge")).toBeNull();
    expect(me).not.toHaveTextContent(/Win rate|Win %|%/);
    expect(within(me).getByText("Wins").closest("div")).toHaveTextContent("6");
  });

  it("shows the personal rank when it is outside the current page", async () => {
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ currentPlayer: { rank: 40, wins: 11, draws: 0, losses: 3, eligibleMatches: 14, winRate: 78.6 } }) });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    const me = await screen.findByTestId("leaderboard-me");

    await waitFor(() => expect(within(me).getByTestId("leaderboard-me-rank")).toHaveTextContent("#40"));
    expect(within(me).getByTestId("leaderboard-me-outside")).toHaveTextContent("Your rank is not on this page.");
  });

  it("does not mark or duplicate a list row when the personal rank is within the page", async () => {
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ currentPlayer: { rank: 2, wins: 20, draws: 4, losses: 2, eligibleMatches: 26, winRate: 90.9 } }) });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    const me = screen.getByTestId("leaderboard-me");
    expect(within(me).getByTestId("leaderboard-me-rank")).toHaveTextContent("#2");
    expect(within(me).queryByTestId("leaderboard-me-outside")).toBeNull();
    expect(rows()).toHaveLength(3);
    expect(document.querySelector("[aria-current]")).toBeNull();
  });

  it("ranks a qualified all-Draw player and shows no Win Rate", async () => {
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ currentPlayer: { rank: 3, wins: 0, draws: 12, losses: 0, eligibleMatches: 12, winRate: null } }) });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    const me = await screen.findByTestId("leaderboard-me");

    await waitFor(() => expect(within(me).getByTestId("leaderboard-me-rank")).toHaveTextContent("#3"));
    expect(within(me).getByText("Draws").closest("div")).toHaveTextContent("12");
    expect(within(me).getByText("Matches played").closest("div")).toHaveTextContent("12");
    expect(within(me).queryByText("—")).toBeNull();
    expect(me).not.toHaveTextContent(/Win rate|%/);
  });
});

describe("WS-08 WP-05 Leaderboard – pagination and states", () => {
  const paged: Route = (page, pageSize) =>
    jsonResponse({
      leaderboard: board({
        page,
        pageSize,
        totalRankedPlayers: 120,
        totalPages: Math.ceil(120 / pageSize),
        entries: page <= Math.ceil(120 / pageSize) ? [entry((page - 1) * pageSize + 1, `P${page}`)] : [],
      }),
    });

  it("moves between pages with Previous/Next and shows the current page", async () => {
    leaderboardRoute = paged;
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(screen.getByTestId("leaderboard-page-info")).toHaveTextContent("Page 1 of 3"));

    expect(screen.getByRole("button", { name: "Previous page" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(screen.getByTestId("leaderboard-page-info")).toHaveTextContent("Page 2 of 3"));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    await waitFor(() => expect(screen.getByTestId("leaderboard-page-info")).toHaveTextContent("Page 2 of 3"));

    expect(leaderboardCalls).toEqual([
      { page: 1, pageSize: 50 },
      { page: 2, pageSize: 50 },
      { page: 3, pageSize: 50 },
      { page: 2, pageSize: 50 },
    ]);
  });

  it("has no page-size choice and hides the pager when there is only one page", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(leaderboardCalls).toEqual([{ page: 1, pageSize: 50 }]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "RPS RANKING pages" })).toBeNull();
  });

  it("marks the list busy and disables navigation while the next page loads", async () => {
    leaderboardRoute = paged;
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(1));

    let release!: () => void;
    leaderboardRoute = (page, pageSize) => new Promise((resolve) => (release = () => resolve(paged(page, pageSize) as Response)));
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    await waitFor(() => expect(screen.getByTestId("leaderboard-status")).toHaveTextContent("Loading page 2…"));
    expect(screen.getByTestId("leaderboard-list")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Next page" })).toBeDisabled();
    await act(async () => release());
    await waitFor(() => expect(screen.getByTestId("leaderboard-list")).toHaveAttribute("aria-busy", "false"));
  });

  it("shows the empty Leaderboard state when nobody is ranked", async () => {
    leaderboardRoute = () => jsonResponse({ leaderboard: board({ totalRankedPlayers: 0, totalPages: 0, entries: [] }) });
    render(<Leaderboard fetchImpl={fetchImpl} />);

    const empty = await screen.findByTestId("leaderboard-empty");
    expect([...empty.querySelectorAll("p")].map((p) => p.textContent)).toEqual([
      "No one is ranked yet. Players appear here after 10 completed Ranked Quick Matches.",
      "Private Room games are casual and do not count toward the ranking.",
    ]);
    // A clear final state: no loading text, no error, no table and no pager.
    expect(screen.getByTestId("leaderboard-status")).toBeEmptyDOMElement();
    expect(screen.queryByTestId("leaderboard-error")).toBeNull();
    expect(screen.queryByTestId("leaderboard-list")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "RPS RANKING pages" })).toBeNull();
  });

  it("handles a page past the last page and offers the last page", async () => {
    leaderboardRoute = paged;
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(1));
    leaderboardRoute = (page, pageSize) =>
      page === 2 ? jsonResponse({ leaderboard: board({ page, pageSize, totalRankedPlayers: 30, totalPages: 1, entries: [] }) }) : paged(page, pageSize);
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));

    const pastEnd = await screen.findByTestId("leaderboard-past-end");
    fireEvent.click(within(pastEnd).getByRole("button", { name: "Go to the last page" }));
    await waitFor(() => expect(leaderboardCalls.at(-1)).toEqual({ page: 1, pageSize: 50 }));
  });

  it("shows an error without stale ranking, and Try again requests the page again", async () => {
    leaderboardRoute = () => jsonResponse({ error: { code: "SERVER_ERROR" } }, 500);
    render(<Leaderboard fetchImpl={fetchImpl} />);

    const alert = await screen.findByTestId("leaderboard-error");
    expect(alert).toHaveTextContent("RPS RANKING could not be loaded. Please try again.");
    expect(screen.queryByTestId("leaderboard-list")).toBeNull();

    leaderboardRoute = () => jsonResponse({ leaderboard: board() });
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(leaderboardCalls).toHaveLength(2);
  });

  it("sends a signed-out player (expired session) to sign in and back", async () => {
    leaderboardRoute = () => jsonResponse({ error: { code: "NOT_AUTHENTICATED" } }, 401);
    render(<Leaderboard fetchImpl={fetchImpl} />);

    const alert = await screen.findByTestId("leaderboard-error");
    expect(within(alert).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/online?next=%2Fonline%2Fleaderboard");
  });
});

describe("WS-08 WP-05 Leaderboard – signed avatar URL lifecycle", () => {
  it("an image error shows the default avatar at once and makes at most one retry per entry per cycle", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    // The retry returns a new URL for the same entry; that one fails too.
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ entries: [entry(1, "Ann", { avatarUrl: signed(11), avatarUrlExpiresAt: EXPIRES }), ...board().entries.slice(1)] }) });
    fireEvent.error(rows()[0].querySelector("img")!);
    expect(within(rows()[0]).getByTestId("profile-avatar")).toHaveAttribute("data-avatar", "default");

    await waitFor(() => expect(leaderboardCalls).toHaveLength(2));
    await waitFor(() => expect(rows()[0].querySelector("img")).toHaveAttribute("src", signed(11)));
    fireEvent.error(rows()[0].querySelector("img")!);
    await act(async () => vi.advanceTimersByTime(1_000));

    expect(within(rows()[0]).getByTestId("profile-avatar")).toHaveAttribute("data-avatar", "default");
    expect(leaderboardCalls).toHaveLength(2); // A new URL does not reset the limit: no loop.
  });

  it("refreshes about one minute before the earliest expiry and restores the retry for the new cycle", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));
    fireEvent.error(rows()[0].querySelector("img")!);
    await waitFor(() => expect(leaderboardCalls).toHaveLength(2));

    const refreshed = new Date(new Date(EXPIRES).getTime() + 15 * 60_000).toISOString();
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ entries: [entry(1, "Ann", { avatarUrl: signed(21), avatarUrlExpiresAt: refreshed }), ...board().entries.slice(1)] }) });
    await act(async () => vi.advanceTimersByTime(14 * 60_000));
    await waitFor(() => expect(leaderboardCalls).toHaveLength(3));
    await waitFor(() => expect(rows()[0].querySelector("img")).toHaveAttribute("src", signed(21)));

    // New cycle: the entry may retry once again.
    fireEvent.error(rows()[0].querySelector("img")!);
    await waitFor(() => expect(leaderboardCalls).toHaveLength(4));
  });

  it("a failed scheduled refresh shows an error instead of stale ranking and is not retried automatically", async () => {
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(3));

    leaderboardRoute = () => jsonResponse({ error: { code: "SERVER_ERROR" } }, 500);
    await act(async () => vi.advanceTimersByTime(14 * 60_000));
    await screen.findByTestId("leaderboard-error");
    expect(screen.queryByTestId("leaderboard-list")).toBeNull();

    await act(async () => vi.advanceTimersByTime(30 * 60_000));
    expect(leaderboardCalls).toHaveLength(2);
  });
});

describe("WS-08 WP-05 Leaderboard page and Lobby entry", () => {
  it("shows a guest the ranking without personal statistics, a sign-in prompt or a Profile request", async () => {
    const { currentPlayer: _caller, ...publicBoard } = board();
    void _caller;
    leaderboardRoute = () => jsonResponse({ leaderboard: publicBoard });
    vi.stubGlobal("fetch", fetchImpl);
    render(await LeaderboardScreen());
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.queryByTestId("leaderboard-me")).toBeNull();
    expect(screen.queryByTestId("leaderboard-error")).toBeNull();
    expect(screen.queryByRole("link", { name: /sign in/i })).toBeNull();
    expect(vi.mocked(fetchImpl).mock.calls.map(([input]) => String(input))).not.toContain("/api/online/profile");
    vi.unstubAllGlobals();
  });

  it("gives the Top 3 icon by the server's rank, never by position", async () => {
    leaderboardRoute = () =>
      jsonResponse({ leaderboard: board({ entries: [entry(1, "A"), entry(1, "B"), entry(3, "C"), entry(4, "D")] }) });
    render(<Leaderboard fetchImpl={fetchImpl} />);
    await waitFor(() => expect(rows()).toHaveLength(4));
    expect(rows().map((row) => within(row).queryByTestId("rank-badge")?.getAttribute("data-rank") ?? null)).toEqual(["1", "1", "3", null]);
  });

  it("shows the identity message without a valid RPS identity", async () => {
    fake.user = { id: "auth-user" };
    fake.rpsUserId = null;
    render(await LeaderboardScreen());
    expect(screen.getByTestId("online-identity-problem")).toBeInTheDocument();
    expect(screen.queryByTestId("leaderboard")).toBeNull();
  });

  it("renders the Leaderboard for a signed-in player with an RPS identity", async () => {
    fake.user = { id: "auth-user" };
    vi.stubGlobal("fetch", fetchImpl);
    render(await LeaderboardScreen());
    expect(screen.getByTestId("leaderboard")).toBeInTheDocument();
    await waitFor(() => expect(rows()).toHaveLength(3));
    vi.unstubAllGlobals();
  });

  it("adds a Leaderboard link to the Online Lobby", async () => {
    fake.user = { id: "auth-user" };
    vi.stubGlobal("fetch", fetchImpl);
    render(await OnlineHome({ searchParams: Promise.resolve({}) }));
    const lobby = screen.getByTestId("online-lobby");
    expect(within(lobby).getByTestId("profile-summary")).toBeInTheDocument();
    expect(within(lobby).getByTestId("open-leaderboard")).toHaveAttribute("href", "/online/leaderboard");
    expect(within(lobby).getByRole("link", { name: "Ranking" })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
