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
  await landing.playNow(page).click();
  await expect(quickPlay.root(page)).toBeVisible();
  // Wait out the PLAY NOW double-tap guard (500 ms) so the move tap is not swallowed on mobile.
  await page.waitForTimeout(600);
  await quickPlay.move(page, "rock").click();
  await expect(quickPlay.result(page)).toBeVisible({ timeout: 15_000 });

  expect(supabaseRequests).toEqual([]);
  expect(onlineRequests).toEqual([]);
});

test.describe("Multiplayer Entry", () => {
  test("PLAY ONLINE sits directly below PLAY NOW as a secondary action; PLAY NOW keeps its prominence", async ({ page }) => {
    await openLanding(page);
    const viewport = page.viewportSize()!;
    const play = await boxOf(landing.playNow(page));
    const online = await boxOf(landing.playOnline(page));
    const options = await boxOf(landing.gameOptions(page));
    const strip = await boxOf(landing.strip(page));

    expect(bottom(play)).toBeLessThanOrEqual(online.y);
    expect(bottom(online)).toBeLessThanOrEqual(strip.y);
    expect(bottom(options)).toBeLessThanOrEqual(strip.y);
    // Secondary actions are smaller than PLAY NOW and share one treatment.
    expect(online.height).toBeLessThan(play.height);
    expect(online.width).toBeLessThan(play.width);
    expect(Math.abs(online.width - options.width)).toBeLessThanOrEqual(1);

    if (viewport.width >= 768 && viewport.width > viewport.height) {
      // Desktop: one row, PLAY ONLINE left of GAME OPTIONS, same top.
      expect(right(online)).toBeLessThanOrEqual(options.x);
      expect(Math.abs(online.y - options.y)).toBeLessThanOrEqual(2);
    } else {
      // Mobile 390 × 844: stacked, PLAY ONLINE above GAME OPTIONS, equal painted gaps.
      expect(bottom(online)).toBeLessThanOrEqual(options.y);
      const gaps = [online.y - bottom(play), options.y - bottom(online), strip.y - bottom(options)];
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(2);
    }

    const metrics = await scrollMetrics(page);
    expect(metrics.scrollHeight).toBeLessThanOrEqual(metrics.innerHeight);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test("PLAY ONLINE opens the Login Screen; Google is the active option, Facebook is Coming soon", async ({ page }) => {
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

    const facebook = page.getByRole("button", { name: /continue with facebook/i });
    await expect(facebook).toBeDisabled();
    await expect(facebook).toHaveAccessibleDescription("Coming soon");
    await expect(page.getByTestId("online-lobby")).toHaveCount(0);

    for (const control of [google, facebook]) {
      const box = await boxOf(control);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const metrics = await scrollMetrics(page);
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
  });

  test("Back to Computer Mode returns to Landing and PLAY NOW still works without an account", async ({ page }) => {
    await page.goto("/online");
    await page.getByRole("link", { name: "Back to Computer Mode" }).click();
    await expect(landing.playNow(page)).toBeVisible();
    await page.waitForTimeout(600);
    await landing.playNow(page).click();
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
