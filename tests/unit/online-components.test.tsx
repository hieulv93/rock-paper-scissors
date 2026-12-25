import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const fake = vi.hoisted(() => ({
  configured: true,
  serverConfigured: true,
  user: null as null | { id: string },
  rpsUserId: "rps-user-1" as string | null,
  signInWithOAuth: vi.fn(),
  push: vi.fn(),
}));

vi.mock("@/features/online/supabase/browser", () => ({
  createBrowserSupabase: () => (fake.configured ? { auth: { signInWithOAuth: fake.signInWithOAuth } } : null),
}));

vi.mock("@/features/online/supabase/server", () => ({
  createServerSupabase: async () =>
    fake.serverConfigured
      ? {
          auth: { getUser: async () => ({ data: { user: fake.user }, error: null }) },
        }
      : null,
}));

// The real module is server-only; the Lobby/Home only need the read-only RPS identity lookup here.
vi.mock("@/features/online/server-api", () => ({
  getCurrentRpsUserId: async () => ({ ok: true, data: fake.rpsUserId }),
}));

vi.mock("next/font/local", () => ({ default: () => ({ variable: "font" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: fake.push }) }));

import OnlineLayout from "@/app/online/layout";
import LeaderboardPage from "@/app/online/leaderboard/page";
import OnlinePage from "@/app/online/page";
import ProfilePage from "@/app/online/profile/page";
import RoomPage from "@/app/online/room/[roomId]/page";
import { LeaderboardScreen } from "@/features/online/components/leaderboard-screen";
import { ProfileScreen } from "@/features/online/components/profile-screen";
import { RoomScreen } from "@/features/online/components/room-screen";
import { FacebookSignInButton } from "@/features/online/components/facebook-sign-in-button";
import { GoogleSignInButton } from "@/features/online/components/google-sign-in-button";
import { isFacebookLoginEnabled } from "@/features/online/facebook-login-flag";
import { LoginScreen } from "@/features/online/components/login-screen";
import { OnlineHome } from "@/features/online/components/online-home";
import { RoomLobby } from "@/features/online/components/room-lobby";

beforeEach(() => {
  fake.configured = true;
  fake.serverConfigured = true;
  fake.user = null;
  fake.rpsUserId = "rps-user-1";
  fake.signInWithOAuth.mockReset().mockResolvedValue({ data: {}, error: null });
  fake.push.mockReset();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function renderOnlineHome(params: Record<string, string> = {}) {
  render(await OnlineHome({ searchParams: Promise.resolve(params) }));
}

/** Captures document.cookie writes (the return-path cookie is scoped to /auth/callback, so it is not readable here). */
function spyOnCookieWrites() {
  return vi.spyOn(Document.prototype, "cookie", "set").mockImplementation(() => {});
}

describe("WS-01 Google sign-in button", () => {
  it("starts Google OAuth with exactly <current origin>/auth/callback (no query), returning to the Lobby by default", async () => {
    const cookieWrites = spyOnCookieWrites();
    render(<GoogleSignInButton />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(fake.signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
    });
    expect(cookieWrites).toHaveBeenCalledExactlyOnceWith(
      "rps_auth_next=%2Fonline; Path=/auth/callback; Max-Age=600; SameSite=Lax",
    );
    expect(screen.getByRole("button", { name: "Redirecting to Google…" })).toBeDisabled();
    cookieWrites.mockRestore();
  });

  it("carries a validated return path (e.g. the room being opened) in the callback cookie and drops unsafe ones", async () => {
    const cookieWrites = spyOnCookieWrites();
    const { unmount } = render(<GoogleSignInButton next="/online/room/11111111-2222-4333-8444-555555555555" />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(fake.signInWithOAuth.mock.calls[0][0].options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
    expect(cookieWrites.mock.calls[0][0]).toContain(
      "rps_auth_next=%2Fonline%2Froom%2F11111111-2222-4333-8444-555555555555;",
    );
    unmount();

    render(<GoogleSignInButton next="https://evil.example" />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(fake.signInWithOAuth.mock.calls[1][0].options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
    expect(cookieWrites.mock.calls[1][0]).toContain("rps_auth_next=%2Fonline;");
    cookieWrites.mockRestore();
  });

  it("shows a retryable error when the flow cannot start", async () => {
    fake.signInWithOAuth.mockResolvedValue({ data: {}, error: { message: "boom" } });
    render(<GoogleSignInButton />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Google sign-in could not start");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  it("a double click starts exactly one Google OAuth request", async () => {
    render(<GoogleSignInButton />);
    await userEvent.dblClick(screen.getByRole("button", { name: "Continue with Google" }));
    expect(fake.signInWithOAuth).toHaveBeenCalledTimes(1);
  });
});

describe("Facebook Login POC button", () => {
  it("starts Facebook OAuth with exactly <current origin>/auth/callback and no Google-specific parameters", async () => {
    const cookieWrites = spyOnCookieWrites();
    render(<FacebookSignInButton />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Facebook" }));

    expect(fake.signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
      provider: "facebook",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    expect(fake.signInWithOAuth.mock.calls[0][0].options).not.toHaveProperty("queryParams");
    expect(cookieWrites).toHaveBeenCalledExactlyOnceWith(
      "rps_auth_next=%2Fonline; Path=/auth/callback; Max-Age=600; SameSite=Lax",
    );
    expect(screen.getByRole("button", { name: "Redirecting to Facebook…" })).toBeDisabled();
    cookieWrites.mockRestore();
  });

  it("carries a validated return path in the callback cookie and drops unsafe ones", async () => {
    const cookieWrites = spyOnCookieWrites();
    const { unmount } = render(<FacebookSignInButton next="/online/room/11111111-2222-4333-8444-555555555555" />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Facebook" }));
    expect(cookieWrites.mock.calls[0][0]).toContain(
      "rps_auth_next=%2Fonline%2Froom%2F11111111-2222-4333-8444-555555555555;",
    );
    unmount();

    render(<FacebookSignInButton next="//evil.example" />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Facebook" }));
    expect(fake.signInWithOAuth.mock.calls[1][0].options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
    expect(cookieWrites.mock.calls[1][0]).toContain("rps_auth_next=%2Fonline;");
    cookieWrites.mockRestore();
  });

  it("a double click starts exactly one Facebook OAuth request", async () => {
    render(<FacebookSignInButton />);
    await userEvent.dblClick(screen.getByRole("button", { name: "Continue with Facebook" }));
    expect(fake.signInWithOAuth).toHaveBeenCalledTimes(1);
  });

  it("shows a retryable error when the flow cannot start", async () => {
    fake.signInWithOAuth.mockResolvedValue({ data: {}, error: { message: "boom" } });
    render(<FacebookSignInButton />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Facebook" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Facebook sign-in could not start");
    expect(screen.getByRole("button", { name: "Continue with Facebook" })).toBeEnabled();
  });

  it("shows the error without starting anything when Online is not configured in the browser", async () => {
    fake.configured = false;
    render(<FacebookSignInButton />);
    await userEvent.click(screen.getByRole("button", { name: "Continue with Facebook" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Facebook sign-in could not start");
    expect(fake.signInWithOAuth).not.toHaveBeenCalled();
  });
});

describe("Facebook Login POC switch", () => {
  it("is OFF unless RPS_FACEBOOK_LOGIN_POC is exactly \"on\"", () => {
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", undefined);
    expect(isFacebookLoginEnabled()).toBe(false);
    for (const value of ["", "true", "1", "ON", "yes", " on"]) {
      vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", value);
      expect(isFacebookLoginEnabled()).toBe(false);
    }
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", "on");
    expect(isFacebookLoginEnabled()).toBe(true);
  });

  it.each([undefined, "", "off", "true"])(
    "OFF (RPS_FACEBOOK_LOGIN_POC=%s): the Online home hides Facebook and keeps Google as the only option",
    async (value) => {
      vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", value);
      await renderOnlineHome();
      expect(screen.queryByRole("button", { name: /facebook/i })).toBeNull();
      expect(screen.queryByTestId("facebook-sign-in")).toBeNull();
      expect(screen.queryByText(/facebook/i)).toBeNull();
      expect(screen.queryByText("Coming soon")).toBeNull();
      expect(screen.getAllByRole("button", { name: /^continue with/i })).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    },
  );

  it("OFF (default): Google sign-in still starts the unchanged Google OAuth flow", async () => {
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", undefined);
    await renderOnlineHome({ next: "/online/room/11111111-2222-4333-8444-555555555555" });
    const cookieWrites = spyOnCookieWrites();
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(fake.signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/auth/callback`,
        queryParams: { prompt: "select_account" },
      },
    });
    expect(cookieWrites.mock.calls[0][0]).toContain("rps_auth_next=%2Fonline%2Froom%2F11111111-2222-4333-8444-555555555555;");
    cookieWrites.mockRestore();
  });

  it("ON: the Online home shows a working Facebook button next to an unchanged Google button", async () => {
    vi.stubEnv("RPS_FACEBOOK_LOGIN_POC", "on");
    await renderOnlineHome({ next: "/online/room/11111111-2222-4333-8444-555555555555" });
    expect(screen.queryByText("Coming soon")).toBeNull();
    const facebook = screen.getByRole("button", { name: "Continue with Facebook" });
    expect(facebook).toBeEnabled();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();

    const cookieWrites = spyOnCookieWrites();
    await userEvent.click(facebook);
    expect(fake.signInWithOAuth).toHaveBeenCalledExactlyOnceWith({
      provider: "facebook",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
    expect(cookieWrites.mock.calls[0][0]).toContain("rps_auth_next=%2Fonline%2Froom%2F11111111-2222-4333-8444-555555555555;");
    cookieWrites.mockRestore();
  });

  it("ON but Online not configured: both providers are disabled", () => {
    render(<LoginScreen configured={false} authError={null} next="/online" facebookEnabled />);
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Continue with Facebook" })).toBeDisabled();
  });
});

describe("Online Login Screen", () => {
  it("offers Google as the only option and does not show Facebook while the switch is OFF", () => {
    render(<LoginScreen configured authError={null} next="/online" />);

    expect(screen.getByRole("heading", { level: 2, name: "Sign in to RPS ARENA" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /facebook/i })).toBeNull();
    expect(screen.queryByText(/facebook|coming soon/i)).toBeNull();
    expect(fake.signInWithOAuth).not.toHaveBeenCalled();
  });

  it("is honest when Online is not configured: Google disabled with a notice", () => {
    render(<LoginScreen configured={false} authError={null} next="/online" />);
    expect(screen.getByTestId("online-not-configured")).toHaveTextContent("not available");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /facebook/i })).toBeNull();
  });

  it("shows the fixed message for a login error", () => {
    render(<LoginScreen configured authError="cancelled" next="/online" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in was cancelled");
  });

  it.each(["identity_collision", "unlinked_identity"] as const)(
    "PD-12 rejection %s shows the approved sign-in-method message",
    (authError) => {
      render(<LoginScreen configured authError={authError} next="/online" />);
      expect(screen.getByRole("alert")).toHaveTextContent(
        "This sign-in can't be used with your RPS ARENA account. Nothing was linked or merged, and you have been signed out. Sign in with the method you used before.",
      );
    },
  );

  it("a generic provider error shows the approved Option A message", () => {
    render(<LoginScreen configured authError="provider_error" next="/online" />);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Sign-in could not be completed. Please try again. If you already play RPS ARENA with another sign-in method (for example Google), use that method — accounts are never linked automatically.",
    );
  });

  it("the Online page shows the Option A message for ?auth_error=provider_error, with no provider text", async () => {
    await renderOnlineHome({ auth_error: "provider_error", error_description: "Error creating identity" });
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("accounts are never linked automatically");
    expect(document.body.textContent).not.toContain("Error creating identity");
  });

  it("keeps the cancellation and exchange failure messages unchanged", () => {
    const { unmount } = render(<LoginScreen configured authError="cancelled" next="/online" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Sign-in was cancelled. You are not signed in.");
    unmount();
    render(<LoginScreen configured authError="exchange_failed" next="/online" />);
    expect(screen.getByRole("alert")).toHaveTextContent("The sign-in could not be completed. Please try again.");
  });
});

describe("Online entry navigation", () => {
  it("signed out: shows the Login Screen, not the Lobby", async () => {
    await renderOnlineHome();
    expect(screen.getByTestId("online-login")).toBeVisible();
    expect(screen.queryByTestId("online-lobby")).toBeNull();
    // The Login screen keeps its gradient: no Computer Mode background artwork.
    expect(document.querySelector('[data-decorative="background"]')).toBeNull();
  });

  it("signed in: goes straight to the Online Lobby with QUICK MATCH, CREATE ROOM and JOIN ROOM (no dashboard step)", async () => {
    fake.user = { id: "auth-user-1" };
    await renderOnlineHome();

    expect(screen.queryByTestId("online-login")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Online Lobby" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Quick Match" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Create room" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Join room" })).toBeEnabled();
    expect(within(screen.getByTestId("online-lobby")).getByRole("button", { name: "Sign out" })).toBeVisible();
    // The Lobby / Join screens show Computer Mode's background artwork.
    expect(document.querySelector('[data-decorative="background"]')).not.toBeNull();
  });

  it("signed in: Online Players is one panel of its own, after the Lobby card and not inside it", async () => {
    fake.user = { id: "auth-user-1" };
    await renderOnlineHome();

    const lobby = screen.getByTestId("online-lobby");
    const players = screen.getByTestId("online-players"); // throws if there were two
    expect(lobby).not.toContainElement(players);
    expect(players.parentElement).toBe(lobby.parentElement);
    expect(lobby.compareDocumentPosition(players) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(lobby).getByTestId("open-leaderboard")).toBeVisible();
    expect(within(lobby).getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  it("signed in: never displays the internal RPS User ID in the Lobby", async () => {
    fake.user = { id: "auth-user-1" };
    await renderOnlineHome();

    expect(screen.getByTestId("online-lobby")).toBeVisible();
    expect(screen.queryByTestId("rps-user-id")).toBeNull();
    expect(document.body).not.toHaveTextContent("rps-user-1");
    expect(document.body).not.toHaveTextContent(/RPS User ID/i);
  });

  it("signed out with a return path: Google login returns to that room after sign-in", async () => {
    const cookieWrites = spyOnCookieWrites();
    await renderOnlineHome({ next: "/online/room/11111111-2222-4333-8444-555555555555" });
    await userEvent.click(screen.getByRole("button", { name: "Continue with Google" }));
    expect(fake.signInWithOAuth.mock.calls[0][0].options.redirectTo).toBe(`${window.location.origin}/auth/callback`);
    expect(cookieWrites.mock.calls[0][0]).toContain(
      "rps_auth_next=%2Fonline%2Froom%2F11111111-2222-4333-8444-555555555555;",
    );
    cookieWrites.mockRestore();
  });

  it("not configured: still shows the Login Screen (no credentials needed to reach it)", async () => {
    fake.serverConfigured = false;
    await renderOnlineHome();
    expect(screen.getByTestId("online-login")).toBeVisible();
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
  });

  it("signed in without a resolvable RPS identity: no Lobby, only sign out", async () => {
    fake.user = { id: "auth-user-1" };
    fake.rpsUserId = null;
    await renderOnlineHome();
    expect(screen.getByTestId("online-identity-problem")).toBeVisible();
    expect(screen.queryByTestId("online-lobby")).toBeNull();
  });
});

describe("Back to Computer Mode", () => {
  const link = () => screen.queryByRole("link", { name: "Back to Computer Mode" });
  const params = Promise.resolve({ roomId: "11111111-2222-4333-8444-555555555555" });

  it("is in the Online Lobby", async () => {
    fake.user = { id: "auth-user-1" };
    await renderOnlineHome();
    expect(screen.getByTestId("online-lobby")).toBeVisible();
    expect(link()).toHaveAttribute("href", "/");
  });

  it("is on the Login screen, the only way back for a guest", async () => {
    await renderOnlineHome();
    expect(link()).toHaveAttribute("href", "/");
  });

  it("is followed on the Login screen by the Privacy Policy and Data Deletion links", async () => {
    await renderOnlineHome();
    const legal = screen.getByRole("navigation", { name: "Legal" });
    expect(within(legal).getByRole("link", { name: "Privacy Policy" })).toHaveAttribute("href", "/privacy-policy");
    expect(within(legal).getByRole("link", { name: "Terms of Service" })).toHaveAttribute("href", "/terms");
    expect(within(legal).getByRole("link", { name: "Data Deletion" })).toHaveAttribute("href", "/data-deletion");
  });

  it("is not in the layout shared by every Online screen", () => {
    render(<OnlineLayout params={Promise.resolve({})}>{"page"}</OnlineLayout>);
    expect(screen.getByText("page")).toBeVisible();
    expect(link()).toBeNull();
  });

  it.each([
    ["Lobby", () => OnlinePage({ params: Promise.resolve({}), searchParams: Promise.resolve({}) })],
    ["Ranking", () => LeaderboardPage()],
    ["Profile", () => ProfilePage()],
    ["room", () => RoomPage({ params, searchParams: Promise.resolve({}) })],
  ])("is not in the loading state of the %s", (_name, page) => {
    render(page().props.fallback);
    expect(screen.getByText(/^Loading/)).toBeVisible();
    expect(link()).toBeNull();
  });

  it.each([
    ["Ranking", () => LeaderboardScreen()],
    ["Profile", () => ProfileScreen()],
    ["room", () => RoomScreen({ params })],
  ])("is not on the error of the %s, which leads to the Lobby", async (_name, page) => {
    fake.serverConfigured = false;
    render(await page());
    expect(screen.getByRole("alert")).toBeVisible();
    expect(screen.getByRole("link", { name: "Back to Lobby" })).toHaveAttribute("href", "/online");
    expect(link()).toBeNull();
  });
});

/** Phase 2: the Lobby also reads the player's current activity (none here); the tests look at the other requests. */
function stubLobbyFetch(fetchMock: (url: string, init?: RequestInit) => Promise<Response>) {
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) =>
    url === "/api/online/activity" ? new Response(JSON.stringify({ activity: null })) : fetchMock(url, init),
  );
}

describe("WS-02 Online Lobby", () => {
  it("CREATE ROOM creates a room and opens it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ room: { roomId: "room-1" } }), { status: 201 }),
    );
    stubLobbyFetch(fetchMock);
    render(<RoomLobby />);

    await userEvent.click(screen.getByTestId("create-room"));

    expect(fetchMock).toHaveBeenCalledWith("/api/online/rooms", expect.objectContaining({ method: "POST" }));
    expect(fake.push).toHaveBeenCalledWith("/online/room/room-1");
  });

  it.each([
    ["Single Round", "single"],
    ["Best of 3", "best_of_3"],
    ["Best of 5", "best_of_5"],
  ])("WS-04: the format is always shown, Single Round first; CREATE ROOM creates a %s room at once", async (label, value) => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ room: { roomId: "room-3" } }), { status: 201 }));
    stubLobbyFetch(fetchMock);
    render(<RoomLobby />);

    const group = screen.getByRole("group", { name: "Match format" });
    expect(within(group).getByRole("radio", { name: "Single Round" })).toBeChecked();
    expect(within(group).getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual(["single", "best_of_3", "best_of_5"]);

    await userEvent.click(within(group).getByRole("radio", { name: label }));
    await userEvent.click(screen.getByRole("button", { name: "Create room" }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/online/rooms");
    expect(JSON.parse(init.body)).toEqual({ matchFormat: value });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fake.push).toHaveBeenCalledWith("/online/room/room-3");
  });

  it("the code field is always shown; JOIN ROOM sends the code in the POST body, never the URL", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ room: { roomId: "room-2" } }), { status: 200 }),
    );
    stubLobbyFetch(fetchMock);
    render(<RoomLobby />);

    expect(screen.getByLabelText(/room code/i)).not.toHaveFocus(); // no phone keyboard on arrival

    await userEvent.type(screen.getByLabelText(/room code/i), "a01-23 456");
    await userEvent.click(screen.getByRole("button", { name: "Join room" }));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/online/rooms/join");
    expect(url).not.toContain("01234");
    expect(JSON.parse(init.body)).toEqual({ code: "01234" });
    expect(fake.push).toHaveBeenCalledWith("/online/room/room-2");
  });

  it("explains a full room and an invalid code", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: "ROOM_FULL" } }), { status: 409 }),
    );
    stubLobbyFetch(fetchMock);
    render(<RoomLobby />);
    await userEvent.click(screen.getByRole("button", { name: "Join room" })); // empty
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the 5-digit room code.");
    expect(screen.getByLabelText(/room code/i)).toHaveFocus();

    await userEvent.type(screen.getByLabelText(/room code/i), "ABC");
    await userEvent.click(screen.getByRole("button", { name: "Join room" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter the 5-digit room code.");
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.clear(screen.getByLabelText(/room code/i));
    await userEvent.type(screen.getByLabelText(/room code/i), "12345");
    await userEvent.click(screen.getByRole("button", { name: "Join room" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That room already has two players.");
    expect(fake.push).not.toHaveBeenCalled();
  });
});
