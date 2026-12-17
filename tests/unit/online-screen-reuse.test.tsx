import { Activity, type ReactNode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

/** P2: returning to a preserved Online screen. Next.js hides and shows routes with React's <Activity>, as here. */
const fake = vi.hoisted(() => ({
  refresh: vi.fn(),
  cookieUser: "user-a" as string | null,
  getUser: vi.fn(),
}));
const router = vi.hoisted(() => ({ refresh: () => fake.refresh(), push: () => undefined }));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/features/online/supabase/browser", () => ({
  createBrowserSupabase: () => ({
    auth: {
      getSession: async () => ({ data: { session: fake.cookieUser ? { user: { id: fake.cookieUser } } : null } }),
      getUser: () => fake.getUser(),
    },
  }),
}));

import { Leaderboard } from "@/features/online/components/leaderboard";
import { OnlineProfileProvider } from "@/features/online/components/profile-provider";
import { ProfileSettings } from "@/features/online/components/profile-settings";
import { ProfileSummary } from "@/features/online/components/profile-summary";
import { SessionRecheck } from "@/features/online/components/session-recheck";
import { SignOutForm } from "@/features/online/components/sign-out-form";

const avatar = (token: string) => `https://storage.example/sign/rps-avatars/v1/a?token=${token}`;
let profileName: string;
let requests: string[];
let boardAnswer: () => Response;
let saveAnswer: () => Response;
let signed: number;
const later = () => new Date(Date.now() + 15 * 60_000).toISOString();
const profileBody = () => ({ displayName: profileName, avatarUrl: avatar(`p${++signed}`), avatarUrlExpiresAt: later(), updatedAt: later() });

function board(name: string) {
  const stats = { wins: 10, draws: 0, losses: 1, eligibleMatches: 11, winRate: 90.9 };
  const entries = [{ rank: 1, displayName: name, avatarUrl: avatar(`l${++signed}`), avatarUrlExpiresAt: later(), ...stats }];
  return new Response(JSON.stringify({ leaderboard: { page: 1, pageSize: 50, totalRankedPlayers: 1, totalPages: 1, entries, currentPlayer: { rank: 1, ...stats } } }));
}

beforeEach(() => {
  fake.refresh.mockReset();
  fake.cookieUser = "user-a";
  fake.getUser.mockReset().mockImplementation(async () => ({ data: { user: { id: fake.cookieUser } }, error: null }));
  profileName = "Ann";
  requests = [];
  signed = 0;
  boardAnswer = () => board("Top player");
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const path = String(input).split("?")[0];
    requests.push(`${init?.method ?? "GET"} ${path}`);
    if (path.endsWith("/leaderboard")) return boardAnswer();
    return init?.method === "POST" ? saveAnswer() : new Response(JSON.stringify({ profile: profileBody() }));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Screen = "lobby" | "profile" | "ranking";
/** The Online layout with its preserved routes; a route is first rendered when it is first visited. */
function app(visited: readonly Screen[], current: Screen, extra?: ReactNode) {
  const screens = { lobby: <ProfileSummary />, profile: <ProfileSettings />, ranking: <Leaderboard /> };
  return (
    <OnlineProfileProvider>
      {visited.map((name) => (
        <Activity key={name} mode={name === current ? "visible" : "hidden"}>
          <div data-testid={name}>{screens[name]}</div>
        </Activity>
      ))}
      {extra}
    </OnlineProfileProvider>
  );
}
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const count = (request: string) => requests.filter((entry) => entry === request).length;

describe("shared profile", () => {
  it("Lobby → Profile Settings → RPS RANKING → Lobby reads the profile once", async () => {
    const view = render(app(["lobby"], "lobby"));
    expect(screen.getByText("Loading profile…")).toBeInTheDocument(); // first visit: a real loading state
    await screen.findByText("Ann");
    const shown = screen.getByTestId("lobby").querySelector("img")?.getAttribute("src");

    view.rerender(app(["lobby", "profile"], "profile"));
    expect(screen.getByTestId("display-name-input")).toHaveValue("Ann"); // at once, no loading state
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", shown);

    view.rerender(app(["lobby", "profile", "ranking"], "ranking"));
    await screen.findByText("Top player");
    view.rerender(app(["lobby", "profile", "ranking"], "lobby"));
    expect(screen.getByTestId("lobby")).toHaveTextContent("Ann");
    await settle();
    expect(count("GET /api/online/profile")).toBe(1);
  });

  it("a saved name is in the Lobby at once; a rejected one is not", async () => {
    const view = render(app(["lobby", "profile"], "profile"));
    await screen.findByDisplayValue("Ann");
    const save = async (name: string) => {
      fireEvent.change(screen.getByTestId("display-name-input"), { target: { value: name } });
      fireEvent.click(screen.getByTestId("display-name-save"));
      await settle();
    };
    saveAnswer = () => new Response(JSON.stringify({ error: { code: "SERVER_ERROR" } }), { status: 500 });
    await save("Rejected");
    expect(screen.getByTestId("name-notice-error")).toBeInTheDocument();
    expect(screen.getByTestId("display-name-input")).toHaveValue("Rejected");
    view.rerender(app(["lobby", "profile"], "lobby"));
    expect(screen.getByTestId("lobby")).toHaveTextContent("Ann");
    view.rerender(app(["lobby", "profile"], "profile"));

    saveAnswer = () => new Response(JSON.stringify({ profile: { ...profileBody(), displayName: "Saved" } }));
    await save("Saved");
    view.rerender(app(["lobby", "profile"], "lobby"));
    expect(screen.getByTestId("lobby")).toHaveTextContent("Saved");
    expect(count("GET /api/online/profile")).toBe(1);
  });

  it("Sign out forgets the profile", async () => {
    render(app(["lobby"], "lobby", <SignOutForm />));
    await screen.findByText("Ann");
    const form = screen.getByTestId("sign-out").closest("form")!;
    expect(form).toHaveAttribute("action", "/auth/sign-out");
    expect(form).toHaveAttribute("method", "post");
    form.addEventListener("submit", (event) => event.preventDefault());
    fireEvent.submit(form);
    expect(screen.queryByText("Ann")).not.toBeInTheDocument();
  });
});

describe("returning to RPS RANKING", () => {
  async function leaveAndReturn() {
    const view = render(app(["lobby", "ranking"], "ranking"));
    expect(screen.getByTestId("leaderboard-status")).toHaveTextContent("Loading RPS RANKING…");
    await screen.findByText("Top player");
    const src = screen.getByTestId("leaderboard-row").querySelector("img")?.getAttribute("src");
    view.rerender(app(["lobby", "ranking"], "lobby"));
    return { src, back: () => view.rerender(app(["lobby", "ranking"], "ranking")) };
  }

  it("shows the rows at once, then the fresh ranking, without downloading an unchanged avatar again", async () => {
    const { src, back } = await leaveAndReturn();
    boardAnswer = () => board("New leader");
    back();
    expect(screen.getByTestId("leaderboard-row")).toHaveTextContent("Top player");
    expect(screen.getByTestId("leaderboard-status")).not.toHaveTextContent("Loading");
    await screen.findByText("New leader");
    expect(screen.getByTestId("leaderboard-row").querySelector("img")).toHaveAttribute("src", src);
    expect(count("GET /api/online/leaderboard")).toBe(2);
  });

  it("keeps the rows when the refresh fails, and says so until one succeeds", async () => {
    const { back } = await leaveAndReturn();
    boardAnswer = () => new Response(JSON.stringify({ error: { code: "SERVER_ERROR" } }), { status: 500 });
    back();
    await waitFor(() => expect(screen.getByTestId("leaderboard-status")).toHaveTextContent("Could not refresh"));
    expect(screen.getByTestId("leaderboard-row")).toHaveTextContent("Top player");
    expect(screen.queryByTestId("leaderboard-error")).not.toBeInTheDocument();
  });
});

describe("SessionRecheck", () => {
  let stamps = 0;
  async function returnTo(rendered: "signed-in" | "signed-out" | "unknown", meanwhile: () => void = () => undefined) {
    const stamp = `stamp-${++stamps}`;
    const at = (mode: "visible" | "hidden") => (
      <OnlineProfileProvider>
        <ProfileSummary />
        <Activity mode={mode}>
          <SessionRecheck rendered={rendered} stamp={stamp} />
        </Activity>
      </OnlineProfileProvider>
    );
    const view = render(at("visible"));
    await settle();
    expect(fake.getUser).not.toHaveBeenCalled(); // the server has just checked this render itself
    expect(fake.refresh).not.toHaveBeenCalled();
    view.rerender(at("hidden"));
    meanwhile();
    view.rerender(at("visible"));
    await settle();
  }

  it("validates the session with the Auth server on return and changes nothing while it is valid", async () => {
    await returnTo("signed-in");
    expect(fake.getUser).toHaveBeenCalledTimes(1);
    expect(fake.refresh).not.toHaveBeenCalled();
    expect(screen.getByText("Ann")).toBeInTheDocument();
  });

  it("has the server render again when the Auth server rejects the session", async () => {
    await returnTo("signed-in", () => fake.getUser.mockResolvedValue({ data: { user: null }, error: { status: 403 } }));
    expect(fake.refresh).toHaveBeenCalledTimes(1);
  });

  it("never keeps the previous account's profile when another account signed in", async () => {
    await returnTo("signed-in", () => {
      fake.cookieUser = "user-b";
      profileName = "Bo";
    });
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Ann")).not.toBeInTheDocument();
    expect(screen.getByText("Bo")).toBeInTheDocument();
  });

  it("keeps the screen when the Auth server cannot be reached", async () => {
    await returnTo("signed-in", () => fake.getUser.mockResolvedValue({ data: { user: null }, error: { status: 0 } }));
    expect(fake.refresh).not.toHaveBeenCalled();
  });

  it("renders a guest screen again only after somebody signed in, and an undecided one always", async () => {
    fake.cookieUser = null;
    await returnTo("signed-out");
    expect(fake.refresh).not.toHaveBeenCalled();
    cleanup();
    await returnTo("signed-out", () => (fake.cookieUser = "user-a"));
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    cleanup();
    fake.refresh.mockReset();
    await returnTo("unknown");
    expect(fake.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("scope", () => {
  const page = (path: string) => readFileSync(join(process.cwd(), "src/app/online", path, "page.tsx"), "utf8");
  it("only the Lobby, Profile Settings and RPS RANKING are shown again without the server; rooms and matches never", () => {
    for (const path of ["", "profile", "leaderboard"]) expect(page(path)).toContain("export const unstable_dynamicStaleTime");
    expect(page("room/[roomId]")).not.toContain("unstable_dynamicStaleTime");
  });
});
