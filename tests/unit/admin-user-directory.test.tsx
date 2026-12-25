import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AdminResult, AdminUserPage } from "@/features/admin/admin-api";

const fake = vi.hoisted(() => ({
  configured: true,
  user: null as null | { id: string; email: string | null },
  users: vi.fn(),
  replace: vi.fn(),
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

// The real module is server-only (tested in admin-api.test.ts); the page is tested against its typed answers.
vi.mock("@/features/admin/admin-api", () => ({
  getAdminUsers: (_supabase: unknown, args: { search: string; page: number }) => fake.users(args),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
  useRouter: () => ({ replace: fake.replace }),
}));

import AdminUsersPage from "@/app/admin/users/page";
import { normalizeUserSearch, parseUserPage, usersPath, USERS_PAGE_SIZE } from "@/features/admin/admin-users";
import { AdminLoading } from "@/features/admin/components/admin-loading";
import { AdminUserDirectory } from "@/features/admin/components/user-directory";
import { SEARCH_DELAY_MS, UserSearch } from "@/features/admin/components/user-search";

const ID1 = "11111111-2222-4333-8444-555555555555";
const ID2 = "66666666-7777-4888-9999-aaaaaaaaaaaa";

function pageOf(users: AdminUserPage["users"], { total = users.length, page = 1, search = "" } = {}): AdminResult<AdminUserPage> {
  return { ok: true, data: { search: search.toLowerCase(), limit: USERS_PAGE_SIZE, offset: (page - 1) * USERS_PAGE_SIZE, total, users } };
}

const twoUsers = [
  { rpsUserId: ID1, email: "Alice@Example.com", registeredAt: "2026-12-24T17:30:00+00:00" },
  { rpsUserId: ID2, email: null, registeredAt: "2026-12-20T02:00:00+00:00" },
];

async function renderDirectory(params: Record<string, string | string[]> = {}) {
  render(await AdminUserDirectory({ searchParams: Promise.resolve(params) }));
}

async function thrownBy(params: Record<string, string | string[]> = {}): Promise<string> {
  try {
    await AdminUserDirectory({ searchParams: Promise.resolve(params) });
  } catch (error) {
    return (error as Error).message;
  }
  return "rendered";
}

beforeEach(() => {
  fake.configured = true;
  fake.user = { id: "auth-user-1", email: "admin.person@example.com" };
  fake.users.mockReset();
  fake.replace.mockReset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("F-03 user directory: authorization (the database decides)", () => {
  it("signed out: sign-in, back to /admin/users; the search text is not carried through the sign-in", async () => {
    fake.user = null;
    expect(await thrownBy({ q: "alice@example.com" })).toBe("NEXT_REDIRECT /online?next=%2Fadmin%2Fusers");
    expect(fake.users).not.toHaveBeenCalled();
  });

  it("a non-Admin (ADMIN_REQUIRED) gets page not found: no email, no table, nothing rendered", async () => {
    fake.users.mockResolvedValue({ ok: false, code: "FORBIDDEN" });
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
    expect(document.body.textContent).toBe("");
  });

  it("migration not applied: page not found, with a server-side warning", async () => {
    fake.users.mockResolvedValue({ ok: false, code: "NOT_INSTALLED" });
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("20261229000000"));
  });

  it("Online not configured: page not found", async () => {
    fake.configured = false;
    expect(await thrownBy()).toBe("NEXT_NOT_FOUND");
  });

  it("loading state: the page suspends behind the neutral Admin loading state", () => {
    const element = AdminUsersPage({ searchParams: Promise.resolve({}), params: Promise.resolve({}) } as never);
    expect(element.props.fallback.type).toBe(AdminLoading);
  });
});

describe("F-03 user directory: list, search, empty and error states", () => {
  it("lists RPS User ID, email and registration time (Asia/Ho_Chi_Minh), newest first as answered", async () => {
    fake.users.mockResolvedValue(pageOf(twoUsers));
    await renderDirectory();
    expect(fake.users).toHaveBeenCalledExactlyOnceWith({ search: "", page: 1 });

    const table = within(screen.getByTestId("admin-users"));
    expect(table.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["RPS User ID", "Email", "Thời điểm đăng ký"]);
    const rows = table.getAllByRole("row").slice(1);
    expect(within(rows[0]).getAllByRole("cell").map((c) => c.textContent)).toEqual([ID1, "Alice@Example.com", "25/12/2026 00:30:00"]);
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual([ID2, "Không có email", "20/12/2026 09:00:00"]);
    expect(screen.getByTestId("admin-users-summary")).toHaveTextContent("1–2 trên 2 người dùng");
    expect(document.body.textContent).not.toMatch(/undefined|null/);
    // The frame: the Admin's own email, and the directory marked as the current page.
    expect(screen.getByTestId("admin-email")).toHaveTextContent("admin.person@example.com");
    expect(screen.getByRole("link", { name: "Danh bạ người dùng" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Người dùng" })).toHaveAttribute("href", "/admin#users");
  });

  it("sends the search trimmed (the database compares it case-insensitively); the box shows it", async () => {
    fake.users.mockResolvedValue(pageOf([twoUsers[0]], { search: "ALICE@example.COM" }));
    await renderDirectory({ q: "  \tALICE@example.COM \n" });
    expect(fake.users).toHaveBeenCalledExactlyOnceWith({ search: "ALICE@example.COM", page: 1 });
    expect(screen.getByRole("searchbox", { name: "Tìm theo email" })).toHaveValue("ALICE@example.COM");
    expect(screen.getByTestId("admin-users-summary")).toHaveTextContent("1–1 trên 1 người dùng phù hợp");
  });

  it("an empty or whitespace-only search is the normal list", async () => {
    fake.users.mockResolvedValue(pageOf(twoUsers));
    await renderDirectory({ q: "   " });
    expect(fake.users).toHaveBeenCalledExactlyOnceWith({ search: "", page: 1 });
    expect(screen.getByTestId("admin-users-summary")).toHaveTextContent("trên 2 người dùng");
  });

  it("no match: a clear empty state naming the search; no users at all: its own message", async () => {
    fake.users.mockResolvedValue(pageOf([], { search: "nobody" }));
    await renderDirectory({ q: "nobody" });
    expect(screen.getByTestId("admin-users-empty")).toHaveTextContent("Không có email người dùng nào chứa “nobody”.");
    expect(screen.queryByTestId("admin-users")).toBeNull();
    cleanup();
    fake.users.mockResolvedValue(pageOf([]));
    await renderDirectory();
    expect(screen.getByTestId("admin-users-empty")).toHaveTextContent("Chưa có người dùng nào đăng ký.");
  });

  it("error state: an alert instead of the table; the search box stays; no database text", async () => {
    fake.users.mockResolvedValue({ ok: false, code: "SERVER_ERROR" });
    await renderDirectory({ q: "alice" });
    expect(screen.getByRole("alert")).toHaveTextContent("Không tải được danh sách người dùng.");
    expect(screen.getByRole("searchbox", { name: "Tìm theo email" })).toHaveValue("alice");
    expect(screen.queryByTestId("admin-users")).toBeNull();
  });
});

describe("F-03 user directory: bounded pages", () => {
  const many = (n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      rpsUserId: `00000000-0000-4000-8000-${String(from + i).padStart(12, "0")}`,
      email: `user${from + i}@example.com`,
      registeredAt: "2026-12-24T00:00:00+00:00",
    }));

  it("25 per page, with Previous / Next that keep the search", async () => {
    fake.users.mockResolvedValue(pageOf(many(25, 25), { total: 60, page: 2, search: "user" }));
    await renderDirectory({ q: "user", page: "2" });
    expect(fake.users).toHaveBeenCalledExactlyOnceWith({ search: "user", page: 2 });
    expect(within(screen.getByTestId("admin-users")).getAllByRole("row")).toHaveLength(26);
    expect(screen.getByTestId("admin-users-summary")).toHaveTextContent("26–50 trên 60 người dùng phù hợp");
    const pages = within(screen.getByRole("navigation", { name: "Phân trang" }));
    expect(pages.getByRole("link", { name: "Trang trước" })).toHaveAttribute("href", "/admin/users?q=user");
    expect(pages.getByRole("link", { name: "Trang sau" })).toHaveAttribute("href", "/admin/users?q=user&page=3");
    expect(pages.getByText("Trang 2 / 3")).toBeVisible();
  });

  it("one page: no pagination; a page number that is not a whole number from 1 is page 1", async () => {
    for (const raw of ["abc", "0", "-1", "1.5", "9999999", ""]) {
      cleanup();
      fake.users.mockClear();
      fake.users.mockResolvedValue(pageOf(twoUsers));
      await renderDirectory({ page: raw });
      expect(fake.users).toHaveBeenCalledExactlyOnceWith({ search: "", page: 1 });
      expect(screen.queryByRole("navigation", { name: "Phân trang" })).toBeNull();
    }
  });

  it("a page past the end says so and links back to the first page", async () => {
    fake.users.mockResolvedValue(pageOf([], { total: 30, page: 9, search: "user" }));
    await renderDirectory({ q: "user", page: "9" });
    expect(screen.getByTestId("admin-users-past-end")).toHaveTextContent("Trang này nằm sau trang cuối (trang 2).");
    expect(screen.getByRole("link", { name: "Về trang đầu" })).toHaveAttribute("href", "/admin/users?q=user");
  });

  it("helpers: search trimmed and capped at 254, pages bounded, URLs without empty parts", () => {
    expect(normalizeUserSearch("  a@b.c \t")).toBe("a@b.c");
    expect(normalizeUserSearch(["a"])).toBe("");
    expect(normalizeUserSearch("x".repeat(300))).toHaveLength(254);
    expect(["1", "2", "100000", "100001", "01", "abc"].map(parseUserPage)).toEqual([1, 2, 100000, 1, 1, 1]);
    expect(usersPath({})).toBe("/admin/users");
    expect(usersPath({ search: "a b@c", page: 1 })).toBe("/admin/users?q=a+b%40c");
    expect(usersPath({ search: "", page: 3 })).toBe("/admin/users?page=3");
  });
});

describe("F-03 search box (no full reload per keystroke)", () => {
  function type(value: string) {
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm theo email" }), { target: { value } });
  }

  it("waits until typing pauses, then replaces the URL once with the trimmed search (page 1)", () => {
    vi.useFakeTimers();
    render(<UserSearch initial="" />);
    type("b");
    type("bo");
    type("  BOB@x ");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS - 1));
    expect(fake.replace).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(fake.replace).toHaveBeenCalledExactlyOnceWith("/admin/users?q=BOB%40x", { scroll: false });
  });

  it("Enter searches at once; the same search is not sent twice; clearing goes back to the full list", () => {
    vi.useFakeTimers();
    render(<UserSearch initial="alice" />);
    type("alice ");
    fireEvent.submit(screen.getByRole("search"));
    expect(fake.replace).not.toHaveBeenCalled(); // "alice " is the current search
    type("carol");
    fireEvent.submit(screen.getByRole("search"));
    expect(fake.replace).toHaveBeenCalledExactlyOnceWith("/admin/users?q=carol", { scroll: false });
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS * 2));
    expect(fake.replace).toHaveBeenCalledOnce(); // the pending timer was cancelled by Enter
    type("");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS));
    expect(fake.replace).toHaveBeenLastCalledWith("/admin/users", { scroll: false });
  });

  it("follows a search changed from outside (a link), but never overwrites what is being typed", () => {
    vi.useFakeTimers();
    const view = render(<UserSearch initial="" />);
    type("dave");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS));
    type("dave@ex");
    view.rerender(<UserSearch initial="dave" />); // the result of the search this box sent
    expect(screen.getByRole("searchbox")).toHaveValue("dave@ex");
    view.rerender(<UserSearch initial="" />); // e.g. the sidebar link to the full list
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("a late result of an earlier search never overwrites a newer search or what is being typed", () => {
    vi.useFakeTimers();
    const view = render(<UserSearch initial="" />);
    type("dave");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS)); // sends "dave"
    type("dave@ex");
    act(() => vi.advanceTimersByTime(SEARCH_DELAY_MS)); // sends "dave@ex" before the "dave" result is shown
    type("dave@ex.c");
    view.rerender(<UserSearch initial="dave" />); // the "dave" result, committed late
    expect(screen.getByRole("searchbox")).toHaveValue("dave@ex.c");
    view.rerender(<UserSearch initial="dave@ex" />); // the latest result
    expect(screen.getByRole("searchbox")).toHaveValue("dave@ex.c");
    view.rerender(<UserSearch initial="" />); // a link afterwards is still followed
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("works without JavaScript as a GET form to /admin/users, limited to 254 characters", () => {
    render(<UserSearch initial="" />);
    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("action", "/admin/users");
    expect(form).toHaveAttribute("method", "get");
    expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
    expect(screen.getByRole("searchbox")).toHaveAttribute("maxLength", "254");
  });
});
