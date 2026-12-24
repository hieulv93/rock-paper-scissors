import { expect, test } from "@playwright/test";
import { bottom, boxOf, landing, openLanding, right, scrollMetrics } from "./landing-helpers";
import { quickPlay } from "./presentation-helpers";

// WS-01/WS-02 POC and Multiplayer Entry UX — environment-independent checks. They pass whether or not `.env.local`
// provides Supabase settings; real Google login and two-account room tests are manual (owner OAuth setup + accounts).

test("Computer Mode never contacts Supabase or the Online area", async ({ page }) => {
  const supabaseRequests: string[] = [];
  const onlineRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (/supabase\.(co|in)/.test(url.hostname)) supabaseRequests.push(request.url());
    if (/^\/(online|auth|api\/online)(\/|$)/.test(url.pathname)) onlineRequests.push(url.pathname);
  });

  await openLanding(page);
  // Landing shows PLAY ONLINE but must not prefetch the Online area.
  await expect(landing.playOnline(page)).toBeVisible();
  await page.waitForTimeout(500);
  await landing.playComputer(page).click();
  await expect(quickPlay.root(page)).toBeVisible();
  // Wait out the PLAY VS COMPUTER double-tap guard (500 ms) so the move tap is not swallowed on mobile.
  await page.waitForTimeout(600);
  await quickPlay.move(page, "rock").click();
  await expect(quickPlay.result(page)).toBeVisible({ timeout: 15_000 });

  expect(supabaseRequests).toEqual([]);
  expect(onlineRequests).toEqual([]);
});

test.describe("Multiplayer Entry", () => {
  test("PLAY ONLINE is the main action; PLAY VS COMPUTER, RPS RANKING and GAME OPTIONS are the secondary actions below it", async ({ page }) => {
    await openLanding(page);
    const online = await boxOf(landing.playOnline(page));
    const computer = await boxOf(landing.playComputer(page));
    const ranking = await boxOf(landing.leaderboard(page));
    const options = await boxOf(landing.gameOptions(page));
    const strip = await boxOf(landing.strip(page));

    for (const secondary of [computer, ranking, options]) {
      expect(bottom(online)).toBeLessThanOrEqual(secondary.y);
      expect(bottom(secondary)).toBeLessThanOrEqual(strip.y);
      expect(secondary.height).toBeLessThan(online.height);
    }

    // RPS RANKING left of GAME OPTIONS in one row; PLAY VS COMPUTER before them, on desktop in the same row.
    expect(right(ranking)).toBeLessThanOrEqual(options.x);
    expect(Math.abs(ranking.y - options.y)).toBeLessThanOrEqual(2);
    if (page.viewportSize()!.width >= 768) {
      expect(right(computer)).toBeLessThanOrEqual(ranking.x);
      expect(Math.abs(computer.y - ranking.y)).toBeLessThanOrEqual(2);
    } else expect(bottom(computer)).toBeLessThanOrEqual(ranking.y);

    const metrics = await scrollMetrics(page);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test("PLAY ONLINE opens the Login Screen; Google is the only option, Facebook is hidden", async ({ page }) => {
    await openLanding(page);
    await landing.playOnline(page).click();

    await expect(page).toHaveURL(/\/online$/);
    await expect(page.getByRole("heading", { level: 1, name: "RPS ARENA Online" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Sign in to RPS ARENA" })).toBeVisible();
    const google = page.getByRole("button", { name: "Continue with Google" });
    await expect(google).toBeVisible();
    // Without Supabase settings the Google option is disabled with an explicit notice; with them it is enabled.
    if (await page.getByTestId("online-not-configured").isVisible()) await expect(google).toBeDisabled();
    else await expect(google).toBeEnabled();

    // Facebook Login is temporarily hidden while RPS_FACEBOOK_LOGIN_POC is not "on" (it is not set for e2e runs).
    await expect(page.getByRole("button", { name: /facebook/i })).toHaveCount(0);
    await expect(page.getByTestId("facebook-sign-in")).toHaveCount(0);
    await expect(page.getByText("Coming soon")).toHaveCount(0);
    await expect(page.getByTestId("online-lobby")).toHaveCount(0);

    const box = await boxOf(google);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const metrics = await scrollMetrics(page);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test("Back to Computer Mode returns to Landing and PLAY VS COMPUTER still works without an account", async ({ page }) => {
    await page.goto("/online");
    await page.getByRole("link", { name: "Back to Computer Mode" }).click();
    await expect(landing.playComputer(page)).toBeVisible();
    await page.waitForTimeout(600);
    await landing.playComputer(page).click();
    await expect(quickPlay.root(page)).toBeVisible();
  });
});

test("a cancelled login shows a fixed message and leaves the visitor signed out", async ({ page }) => {
  await page.goto("/auth/callback?error=access_denied&error_description=%3Cb%3Einjected%3C%2Fb%3E");
  await expect(page).toHaveURL(/\/online\?auth_error=cancelled$/);
  await expect(page.getByTestId("auth-error")).toContainText("Sign-in was cancelled");
  await expect(page.getByText("injected")).toHaveCount(0);
});

test("guests cannot create, join or read rooms", async ({ request, baseURL }) => {
  const origin = { origin: new URL(baseURL!).origin };
  const create = await request.post("/api/online/rooms", { headers: origin });
  const join = await request.post("/api/online/rooms/join", { headers: origin, data: { code: "ABCD2345" } });
  const read = await request.get("/api/online/rooms/11111111-2222-4333-8444-555555555555");

  for (const response of [create, join, read]) {
    // 401 NOT_AUTHENTICATED with Supabase configured; 503 NOT_CONFIGURED without it. Never 2xx.
    expect([401, 503]).toContain(response.status());
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
});

test("cross-site room mutations are rejected", async ({ request }) => {
  const response = await request.post("/api/online/rooms", { headers: { origin: "https://evil.example" } });
  expect(response.status()).toBe(403);
});

test("WS-05: guests cannot read or change a rematch; cross-site rematch actions are rejected", async ({ request, baseURL }) => {
  const path = "/api/online/matches/66666666-7777-4888-9999-aaaaaaaaaaaa/rematch";
  const origin = { origin: new URL(baseURL!).origin };
  const read = await request.get(path);
  const change = await request.post(path, { headers: origin, data: { action: "request" } });
  for (const response of [read, change]) {
    // 401 NOT_AUTHENTICATED with Supabase configured; 503 NOT_CONFIGURED without it. Never 2xx.
    expect([401, 503]).toContain(response.status());
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  const crossSite = await request.post(path, { headers: { origin: "https://evil.example" }, data: { action: "request" } });
  expect(crossSite.status()).toBe(403);
});

test("WS-06: guests cannot leave (close) a room; cross-site leave requests are rejected", async ({ request, baseURL }) => {
  const path = "/api/online/rooms/11111111-2222-4333-8444-555555555555/leave";
  const response = await request.post(path, { headers: { origin: new URL(baseURL!).origin }, data: {} });
  // 401 NOT_AUTHENTICATED with Supabase configured; 503 NOT_CONFIGURED without it. Never 2xx.
  expect([401, 503]).toContain(response.status());
  expect(response.headers()["cache-control"]).toContain("no-store");
  const crossSite = await request.post(path, { headers: { origin: "https://evil.example" }, data: {} });
  expect(crossSite.status()).toBe(403);
});

test("WS-07A.3: guests get no Profile Settings and cannot read the profile; cross-site profile writes are rejected", async ({ page, request }) => {
  await page.goto("/online/profile");
  // Sign-in prompt (returning here afterwards) with Supabase configured; the not-configured notice without it.
  const signIn = page.getByTestId("profile-sign-in-required");
  const notConfigured = page.getByText("Online sign-in is not available in this environment.");
  await expect(signIn.or(notConfigured)).toBeVisible();
  if (await signIn.isVisible()) {
    await expect(signIn.getByRole("link", { name: "sign in" })).toHaveAttribute("href", "/online?next=%2Fonline%2Fprofile");
  }
  await expect(page.getByTestId("profile-settings")).toHaveCount(0);

  const read = await request.get("/api/online/profile");
  // 401 NOT_AUTHENTICATED with Supabase configured; 503 NOT_CONFIGURED without it. Never 2xx.
  expect([401, 503]).toContain(read.status());
  expect(read.headers()["cache-control"]).toContain("no-store");

  const evil = { origin: "https://evil.example" };
  const rename = await request.post("/api/online/profile", { headers: evil, data: { displayName: "Hacker" } });
  const upload = await request.post("/api/online/profile/avatar", { headers: { ...evil, "content-type": "image/png" }, data: Buffer.alloc(8) });
  const remove = await request.delete("/api/online/profile/avatar", { headers: evil });
  for (const response of [rename, upload, remove]) expect(response.status()).toBe(403);
});
