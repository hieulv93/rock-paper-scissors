import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AvatarCanvas, DecodedImage } from "@/features/online/avatar-client";
import type { ProfileView } from "@/features/online/server-api";

/**
 * WS-07A.3 Profile Settings UI. Mocked API only: no Supabase database or Storage is reached by these tests.
 */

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

import { ProfileSettings } from "@/features/online/components/profile-settings";
import { ProfileScreen } from "@/features/online/components/profile-screen";
import { ProfileSummary } from "@/features/online/components/profile-summary";
import { OnlineHome } from "@/features/online/components/online-home";

const PHOTO = "https://storage.example/signed/avatar.webp?token=first";
const PHOTO_2 = "https://storage.example/signed/avatar.webp?token=second";

function profile(overrides: Partial<ProfileView> = {}): ProfileView {
  return {
    displayName: "Player-A1B2C3D4",
    avatarUrl: null,
    avatarUrlExpiresAt: null,
    updatedAt: "2026-12-14T09:00:00.000Z",
    ...overrides,
  };
}

function withPhoto(url = PHOTO, overrides: Partial<ProfileView> = {}): ProfileView {
  return profile({ avatarUrl: url, avatarUrlExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(), ...overrides });
}

const ok = (p: ProfileView) => Response.json({ profile: p });
const fail = (code: string, status: number) => Response.json({ error: { code } }, { status });

type Handler = (init?: RequestInit) => Response | Promise<Response>;

/** Fetch double routed by "METHOD path". Each route answers from its queue; the last answer repeats. */
function api(routes: Record<string, Handler[]>) {
  const calls: { key: string; init?: RequestInit }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = `${init?.method ?? "GET"} ${String(input)}`;
    calls.push({ key, init });
    const queue = routes[key];
    if (!queue || queue.length === 0) throw new Error(`unexpected request ${key}`);
    const handler = queue.length > 1 ? queue.shift()! : queue[0];
    return handler(init);
  });
  const count = (key: string) => calls.filter((call) => call.key === key).length;
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, count };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function fakeCanvas(image: Partial<DecodedImage> | Error = { width: 800, height: 600 }) {
  return {
    decode: vi.fn(async () => {
      if (image instanceof Error) throw image;
      return { width: 800, height: 600, close: vi.fn(), ...image };
    }),
    render: vi.fn(async () => new Blob([new Uint8Array(64)], { type: "image/webp" })),
  } satisfies AvatarCanvas;
}

function photoFile(type = "image/jpeg", size = 2048, name = "me.jpg") {
  return new File([new Uint8Array(size)], name, { type });
}

const user = () => userEvent.setup({ applyAccept: false });

let objectUrls = 0;

beforeEach(() => {
  fake.serverConfigured = true;
  fake.user = null;
  fake.rpsUserId = "11111111-2222-4333-8444-555555555555";
  objectUrls = 0;
  URL.createObjectURL = vi.fn(() => `blob:preview-${++objectUrls}`);
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderSettings(routes: Record<string, Handler[]>, canvas = fakeCanvas()) {
  const server = api(routes);
  render(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={canvas} />);
  await screen.findByLabelText("Display Name");
  return { ...server, canvas };
}

const nameInput = () => screen.getByLabelText<HTMLInputElement>("Display Name");
const saveButton = () => screen.getByRole("button", { name: /save display name|saving/i });
const fileInput = () => screen.getByTestId<HTMLInputElement>("avatar-file-input");

describe("WS-07A.3 Profile Settings – rendering and loading", () => {
  it("shows a loading state, then the current Display Name and the default avatar initial", async () => {
    const gate = deferred<Response>();
    const server = api({ "GET /api/online/profile": [() => gate.promise] });
    render(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />);

    expect(screen.getByRole("heading", { level: 2, name: "Profile settings" })).toBeVisible();
    expect(screen.getByRole("status")).toHaveTextContent("Loading your profile…");
    expect(screen.getByTestId("profile-settings")).toHaveAttribute("aria-busy", "true");

    gate.resolve(ok(profile()));
    expect(await screen.findByLabelText("Display Name")).toHaveValue("Player-A1B2C3D4");
    const avatar = screen.getByTestId("profile-avatar");
    expect(avatar).toHaveAttribute("data-avatar", "default");
    expect(avatar).toHaveTextContent("P");
    expect(screen.getByRole("img", { name: /default avatar/i })).toBe(avatar);
    expect(screen.getByRole("button", { name: "Choose photo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to Online Lobby" })).toHaveAttribute("href", "/online");
  });

  it("shows the current photo with Replace and Remove when the profile has one", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    const avatar = screen.getByRole("img", { name: "Your current avatar" });
    expect(avatar.querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(screen.getByRole("button", { name: "Replace photo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeEnabled();
  });

  it("never renders an RPS User ID, auth ID or Storage path", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    expect(document.body).not.toHaveTextContent(fake.rpsUserId!);
    expect(document.body.innerHTML).not.toMatch(/avatars\/|rps_user|auth_user|rps-avatars/);
  });

  it("explains a failed load and retries", async () => {
    const { count } = await (async () => {
      const server = api({
        "GET /api/online/profile": [() => fail("SERVER_ERROR", 500), () => ok(profile({ displayName: "Ana Lê" }))],
      });
      render(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />);
      return server;
    })();

    expect(await screen.findByRole("alert")).toHaveTextContent("Something went wrong. Please try again.");
    expect(screen.queryByLabelText("Display Name")).toBeNull();
    await user().click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByLabelText("Display Name")).toHaveValue("Ana Lê");
    expect(count("GET /api/online/profile")).toBe(2);
  });

  it("network failure and an ended session show their own messages", async () => {
    const server = api({ "GET /api/online/profile": [() => Promise.reject(new TypeError("offline"))] });
    render(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Check your connection");
    cleanup();

    const expired = api({ "GET /api/online/profile": [() => fail("NOT_AUTHENTICATED", 401)] });
    render(<ProfileSettings fetchImpl={expired.fetchImpl} avatarCanvas={fakeCanvas()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your session has ended. Please sign in again.");
  });
});

describe("WS-07A.3 Profile Settings – Display Name", () => {
  it("saves the normalized name (whitespace collapsed, NFC) via POST /api/online/profile", async () => {
    const { calls } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile": [() => ok(profile({ displayName: "Hiếu Lê" }))],
    });

    const decomposed = "  Hiếu   Lê  ";
    fireEvent.change(nameInput(), { target: { value: decomposed } });
    expect(screen.getByTestId("display-name-count")).toHaveTextContent("7 / 20");
    await user().click(saveButton());

    const post = calls.find((call) => call.key === "POST /api/online/profile")!;
    expect(JSON.parse(String(post.init!.body))).toEqual({ displayName: "Hiếu Lê" });
    expect(await screen.findByText("Display Name saved.")).toBeVisible();
    expect(nameInput()).toHaveValue("Hiếu Lê");
    // The default avatar follows the saved name.
    expect(screen.getByTestId("profile-avatar")).toHaveTextContent("H");
    expect(saveButton()).toBeDisabled(); // nothing left to save
  });

  it.each([
    ["too short", "ab"],
    ["too long (21 code points)", "abcdefghijklmnopqrstu"],
    ["only spaces", "     "],
    ["a control character", "Bad\u0007Name"],
    ["a tab", "Tab\tName"],
    ["a zero-width space", "Zero\u200BWidth"],
    ["a bidi control", "Bidi\u202EName"],
  ])("rejects %s without calling the API", async (_label, value) => {
    const { count } = await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    fireEvent.change(nameInput(), { target: { value } });
    await user().click(saveButton());

    expect(await screen.findByTestId("display-name-error")).toHaveTextContent("Use 3–20 characters");
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
    expect(nameInput()).toHaveFocus();
    expect(count("POST /api/online/profile")).toBe(0);
  });

  it("a single-line field cannot hold a line break (the browser strips it; the server rejects it anyway)", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    fireEvent.change(nameInput(), { target: { value: "Two\nLines" } });
    expect(nameInput()).toHaveValue("TwoLines");
  });

  it("counts Unicode code points, not UTF-16 units (emoji, supplementary characters)", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile": [() => ok(profile({ displayName: "😀😀😀" }))],
    });
    fireEvent.change(nameInput(), { target: { value: "😀😀😀" } });
    expect(screen.getByTestId("display-name-count")).toHaveTextContent("3 / 20");
    await user().click(saveButton());
    expect(await screen.findByText("Display Name saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(1);

    fireEvent.change(nameInput(), { target: { value: "𠜎".repeat(20) } }); // 20 supplementary characters = 40 units
    expect(screen.getByTestId("display-name-count")).toHaveTextContent("20 / 20");
    expect(nameInput()).not.toHaveAttribute("aria-invalid", "true");
  });

  it("shows the server's INVALID_DISPLAY_NAME and keeps what was typed", async () => {
    await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => fail("INVALID_DISPLAY_NAME", 400)],
    });
    fireEvent.change(nameInput(), { target: { value: "Valid Here" } });
    await user().click(saveButton());

    expect(await screen.findByTestId("display-name-error")).toBeVisible();
    expect(nameInput()).toHaveValue("Valid Here");
    expect(nameInput()).toHaveAttribute("aria-invalid", "true");
  });

  it("a failed save keeps the typed name and the current avatar, and can be retried", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => fail("SERVER_ERROR", 500), () => ok(withPhoto(PHOTO, { displayName: "New Name" }))],
    });
    fireEvent.change(nameInput(), { target: { value: "New Name" } });
    await user().click(saveButton());

    expect(await screen.findByTestId("name-notice-error")).toHaveTextContent("Something went wrong");
    expect(nameInput()).toHaveValue("New Name");
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeEnabled();

    await user().click(saveButton());
    expect(await screen.findByText("Display Name saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(2);
  });

  it("prevents duplicate submissions while saving and locks the avatar actions", async () => {
    const gate = deferred<Response>();
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => gate.promise],
    });
    fireEvent.change(nameInput(), { target: { value: "Quick Name" } });
    const form = screen.getByTestId("profile-name-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Replace photo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeDisabled();
    expect(screen.getByTestId("name-notice")).toHaveTextContent("Saving Display Name…");
    expect(count("POST /api/online/profile")).toBe(1);

    await act(async () => gate.resolve(ok(withPhoto(PHOTO, { displayName: "Quick Name" }))));
    expect(await screen.findByText("Display Name saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(1);
  });
});

describe("WS-07A.3 Profile Settings – avatar selection and crop", () => {
  it("previews the chosen photo as a square crop with zoom and position controls", async () => {
    const { canvas } = await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    await user().upload(fileInput(), photoFile());

    const preview = await screen.findByRole("img", { name: "Preview of your new avatar" });
    const image = preview.querySelector("img")!;
    expect(image).toHaveAttribute("src", "blob:preview-1");
    // 800 × 600 centred: 600 px square starting at x = 100.
    expect(image.style.width).toBe(`${(800 / 600) * 100}%`);
    expect(image.style.left).toBe(`${(-100 / 600) * 100}%`);
    expect(image.style.top).toBe("0%");
    expect(canvas.decode).toHaveBeenCalledOnce();
    expect(screen.getByTestId("avatar-notice")).toHaveTextContent("Photo ready");

    const controls = screen.getByRole("group", { name: "Adjust crop" });
    expect(within(controls).getByRole("slider", { name: "Zoom" })).toHaveAttribute("aria-valuetext", "100%");
    expect(within(controls).getByRole("slider", { name: "Left – right" })).toHaveAttribute("aria-valuetext", "Centred");
    expect(within(controls).queryByRole("slider", { name: "Up – down" })).toBeNull(); // no vertical room at 1×

    fireEvent.change(within(controls).getByRole("slider", { name: "Zoom" }), { target: { value: "2" } });
    expect(within(controls).getByRole("slider", { name: "Up – down" })).toBeVisible();
    fireEvent.change(within(controls).getByRole("slider", { name: "Left – right" }), { target: { value: "-1" } });
    expect(image.style.left).toBe("0%");
    expect(image.style.width).toBe(`${(800 / 300) * 100}%`);

    await user().click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
  });

  it("moves the crop by dragging the preview", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    await user().upload(fileInput(), photoFile());
    const preview = await screen.findByRole("img", { name: "Preview of your new avatar" });
    preview.getBoundingClientRect = () => ({ width: 200, height: 200 }) as DOMRect;

    fireEvent.pointerDown(preview, { clientX: 100, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(preview, { clientX: 200, clientY: 100, pointerId: 1 }); // drag right: show more of the left
    fireEvent.pointerUp(preview, { pointerId: 1 });

    expect(screen.getByRole("slider", { name: "Left – right" })).toHaveAttribute("aria-valuetext", "Towards left");
  });

  it.each([
    ["an unsupported type", photoFile("image/gif", 100, "a.gif"), "Choose a JPEG, PNG or WebP image."],
    ["a file over 2 MB", photoFile("image/png", 2 * 1024 * 1024 + 1, "big.png"), "larger than 2 MB"],
  ])("rejects %s before opening it", async (_label, file, message) => {
    const { canvas } = await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    await user().upload(fileInput(), file);
    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent(message);
    expect(canvas.decode).not.toHaveBeenCalled();
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
  });

  it("rejects undecodable and too-small images", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(profile())] }, fakeCanvas(new Error("corrupt")));
    await user().upload(fileInput(), photoFile());
    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent("at least 128 × 128");
    cleanup();

    await renderSettings({ "GET /api/online/profile": [() => ok(profile())] }, fakeCanvas({ width: 100, height: 400 }));
    await user().upload(fileInput(), photoFile());
    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent("at least 128 × 128");
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
  });
});

describe("WS-07A.3 Profile Settings – avatar upload, replace and remove", () => {
  it("uploads the cropped photo via the WS-07A.2 helper and shows it, keeping an unsaved Display Name", async () => {
    const { calls, canvas } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile/avatar": [() => ok(withPhoto())],
    });
    fireEvent.change(nameInput(), { target: { value: "Unsaved Name" } });
    await user().upload(fileInput(), photoFile());
    await screen.findByRole("img", { name: "Preview of your new avatar" });
    fireEvent.change(screen.getByRole("slider", { name: "Zoom" }), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("slider", { name: "Left – right" }), { target: { value: "1" } });
    await user().click(screen.getByRole("button", { name: "Upload photo" }));

    expect(await screen.findByText("Avatar uploaded.")).toBeVisible();
    expect(canvas.render).toHaveBeenCalledWith(expect.anything(), { x: 500, y: 150, side: 300 }, 512);
    const upload = calls.find((call) => call.key === "POST /api/online/profile/avatar")!;
    expect(upload.init!.headers).toEqual({ "Content-Type": "image/webp" });
    expect(upload.init!.body).toBeInstanceOf(Blob);
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
    // The avatar response never overwrites the Display Name being edited.
    expect(nameInput()).toHaveValue("Unsaved Name");
    expect(saveButton()).toBeEnabled();
  });

  it("replaces an existing photo", async () => {
    await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile/avatar": [() => ok(withPhoto(PHOTO_2))],
    });
    await user().click(screen.getByRole("button", { name: "Replace photo" })); // opens the file picker (input click)
    await user().upload(fileInput(), photoFile("image/png", 4096, "new.png"));
    await user().click(await screen.findByRole("button", { name: "Upload photo" }));

    expect(await screen.findByText("Avatar replaced.")).toBeVisible();
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO_2);
  });

  it("a failed upload keeps the current avatar, the selected photo and the Display Name edit; retry works", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile/avatar": [() => fail("AVATAR_UPLOAD_FAILED", 502), () => ok(withPhoto(PHOTO_2))],
    });
    fireEvent.change(nameInput(), { target: { value: "Keep Me" } });
    await user().upload(fileInput(), photoFile());
    await user().click(await screen.findByRole("button", { name: "Upload photo" }));

    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent("Your current avatar is unchanged");
    expect(nameInput()).toHaveValue("Keep Me");
    expect(screen.getByRole("img", { name: "Preview of your new avatar" })).toBeVisible();

    await user().click(screen.getByRole("button", { name: "Upload photo" }));
    expect(await screen.findByText("Avatar replaced.")).toBeVisible();
    expect(count("POST /api/online/profile/avatar")).toBe(2);
    expect(nameInput()).toHaveValue("Keep Me");
  });

  it("shows an indeterminate progress bar and accepts one upload click at a time", async () => {
    const gate = deferred<Response>();
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile/avatar": [() => gate.promise],
    });
    await user().upload(fileInput(), photoFile());
    const button = await screen.findByRole("button", { name: "Upload photo" });
    fireEvent.click(button);
    fireEvent.click(button);

    const progress = await screen.findByRole("progressbar", { name: "Uploading photo" });
    expect(progress).not.toHaveAttribute("value");
    expect(screen.getByRole("button", { name: "Uploading…" })).toBeDisabled();
    expect(saveButton()).toBeDisabled();
    expect(screen.getByTestId("avatar-notice")).toHaveTextContent("Uploading photo…");

    await act(async () => gate.resolve(ok(withPhoto())));
    expect(await screen.findByText("Avatar uploaded.")).toBeVisible();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(count("POST /api/online/profile/avatar")).toBe(1);
  });

  it("removes the photo and restores the default initial avatar", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "zoe" }))],
      "DELETE /api/online/profile/avatar": [() => ok(profile({ displayName: "zoe" }))],
    });
    const button = screen.getByRole("button", { name: "Remove photo" });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByText("Photo removed. Your default avatar is shown.")).toBeVisible();
    const avatar = screen.getByTestId("profile-avatar");
    expect(avatar).toHaveAttribute("data-avatar", "default");
    expect(avatar).toHaveTextContent("Z");
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
    expect(screen.getByRole("button", { name: "Choose photo" })).toBeEnabled();
    expect(count("DELETE /api/online/profile/avatar")).toBe(1);
  });

  it("a failed removal keeps the photo and a Display Name edit", async () => {
    await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "DELETE /api/online/profile/avatar": [() => Promise.reject(new TypeError("offline"))],
    });
    fireEvent.change(nameInput(), { target: { value: "Draft Name" } });
    await user().click(screen.getByRole("button", { name: "Remove photo" }));

    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent("Check your connection");
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(nameInput()).toHaveValue("Draft Name");
  });
});

describe("WS-07A.3 Profile Settings – signed avatar URL expiry", () => {
  it("fetches the profile again one minute before the signed URL expires", async () => {
    const soon = new Date(Date.now() + 60_000 + 30).toISOString();
    const { count } = await renderSettings({
      "GET /api/online/profile": [
        () => ok(withPhoto(PHOTO, { avatarUrlExpiresAt: soon })),
        () => ok(withPhoto(PHOTO_2)),
      ],
    });
    fireEvent.change(nameInput(), { target: { value: "Typing Now" } });

    await waitFor(() => expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO_2));
    expect(count("GET /api/online/profile")).toBe(2);
    expect(nameInput()).toHaveValue("Typing Now"); // a refresh never overwrites the field
  });

  it("an image that fails to load (expired URL) falls back to the initial and is refreshed once", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto()), () => ok(withPhoto(PHOTO_2))],
    });
    fireEvent.error(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")!);

    await waitFor(() => expect(count("GET /api/online/profile")).toBe(2));
    await waitFor(() => expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO_2));
  });

  it("does not loop when the refreshed URL is still broken", async () => {
    const { count } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    fireEvent.error(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")!);
    await waitFor(() => expect(count("GET /api/online/profile")).toBe(2));
    // Same URL came back: the default avatar stays and no further reads are made.
    expect(screen.getByTestId("profile-avatar")).toHaveAttribute("data-avatar", "default");
    await new Promise((r) => setTimeout(r, 30));
    expect(count("GET /api/online/profile")).toBe(2);
  });
});

describe("WS-07A.3 Profile Settings – accessibility", () => {
  it("labels every control, describes the name rules and announces feedback", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });

    expect(screen.getByRole("heading", { level: 3, name: "Avatar" })).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: "Display Name" })).toBeVisible();
    expect(nameInput()).toHaveAccessibleDescription(/3–20 characters/);
    expect(nameInput()).toHaveAttribute("autocomplete", "nickname");
    expect(screen.getByRole("button", { name: "Replace photo" })).toHaveAccessibleDescription(/JPEG, PNG or WebP, up to 2 MB/);
    // The native file input is not a separate tab stop; the labelled button opens it.
    expect(fileInput()).toHaveAttribute("tabindex", "-1");
    expect(fileInput()).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    // Polite live regions are present before anything is announced.
    expect(screen.getByTestId("name-notice")).toHaveAttribute("role", "status");
    expect(screen.getByTestId("avatar-notice")).toHaveAttribute("role", "status");
  });

  it("is fully operable from the keyboard", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile": [() => ok(profile({ displayName: "Keyboard" }))],
    });
    const keyboard = user();
    await keyboard.tab();
    expect(screen.getByRole("button", { name: "Choose photo" })).toHaveFocus();
    await keyboard.tab();
    expect(nameInput()).toHaveFocus();
    await keyboard.clear(nameInput());
    await keyboard.type(nameInput(), "Keyboard{Enter}");
    expect(await screen.findByText("Display Name saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(1);
  });

  it("keeps touch targets at 44px+ and lays out mobile-first (stylesheet contract)", () => {
    const css = readFileSync(join(process.cwd(), "src/features/online/components/online.css"), "utf8");
    const block = css.slice(css.indexOf("/* WS-07A.3 Player Profile"));
    expect(block).toMatch(/\.profile-settings__avatar-row \{[^}]*flex-direction: column;/);
    expect(block).toMatch(/@media \(min-width: 560px\) \{\s*\.profile-settings__avatar-row \{[^}]*flex-direction: row;/);
    expect(block).toMatch(/\.profile-summary \{[^}]*flex-wrap: wrap;/);
    expect(block).toMatch(/\.profile-summary__edit,\s*\.online-page \.profile-settings__back \{[^}]*min-height: 44px;/);
    expect(block).toMatch(/\.profile-crop__control \{[^}]*min-height: 44px;/);
    expect(block).toMatch(/\.profile-settings__input \{[^}]*min-height: 48px;/);
    expect(block).toMatch(/:focus-visible/);
  });
});

describe("WS-07A.3 Profile Settings – Activity (preserved route)", () => {
  it("re-reads the profile and drops transient state when shown again", async () => {
    const server = api({
      "GET /api/online/profile": [() => ok(profile()), () => ok(profile({ displayName: "Changed Elsewhere" }))],
    });
    const { rerender } = render(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />);
    await screen.findByLabelText("Display Name");
    fireEvent.change(nameInput(), { target: { value: "Abandoned" } });

    // React's <Activity> hides and shows a route by cleaning up and re-running Effects; a remount models the same.
    rerender(<></>);
    rerender(<ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />);
    expect(await screen.findByDisplayValue("Changed Elsewhere")).toBeVisible();
    expect(server.count("GET /api/online/profile")).toBe(2);
  });
});

describe("WS-07A.3 Lobby entry point", () => {
  it("shows the player's avatar and Display Name with EDIT PROFILE", async () => {
    const server = api({ "GET /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "Ana" }))] });
    render(<ProfileSummary fetchImpl={server.fetchImpl} />);

    expect(screen.getByTestId("profile-summary-name")).toHaveTextContent("Loading profile…");
    expect(await screen.findByText("Ana")).toBeVisible();
    expect(screen.getByTestId("profile-avatar").querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(screen.getByRole("link", { name: "Edit profile" })).toHaveAttribute("href", "/online/profile");
  });

  it("a failed read never blocks the Lobby: Edit profile stays available", async () => {
    const server = api({ "GET /api/online/profile": [() => fail("SERVER_ERROR", 500)] });
    render(<ProfileSummary fetchImpl={server.fetchImpl} />);
    expect(await screen.findByText("Your profile could not be loaded.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Edit profile" })).toBeVisible();
  });

  it("refreshes a broken avatar URL with the default initial in between", async () => {
    const server = api({
      "GET /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "Ana" })), () => ok(withPhoto(PHOTO_2, { displayName: "Ana" }))],
    });
    render(<ProfileSummary fetchImpl={server.fetchImpl} />);
    await screen.findByText("Ana");
    fireEvent.error(screen.getByTestId("profile-avatar").querySelector("img")!);
    await waitFor(() => expect(screen.getByTestId("profile-avatar").querySelector("img")).toHaveAttribute("src", PHOTO_2));
  });

  it("the signed-in Online Lobby contains the profile summary above the room actions", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(profile({ displayName: "Lobby Name" }))));
    fake.user = { id: "auth-user-1" };
    render(await OnlineHome({ searchParams: Promise.resolve({}) }));

    const lobby = screen.getByTestId("online-lobby");
    const summary = within(lobby).getByTestId("profile-summary");
    expect(await within(summary).findByText("Lobby Name")).toBeVisible();
    expect(within(lobby).getByRole("link", { name: "Edit profile" })).toHaveAttribute("href", "/online/profile");
    expect(within(lobby).getByRole("button", { name: "Create private room" })).toBeEnabled();
    expect(document.body).not.toHaveTextContent(fake.rpsUserId!);
  });

  it("the Login screen (signed out) has no profile summary and reads no profile", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(await OnlineHome({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("online-login")).toBeVisible();
    expect(screen.queryByTestId("profile-summary")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("WS-07A.3 Profile page access (authenticated Online context only)", () => {
  it("signed out: asks to sign in and returns to Profile Settings afterwards; no profile request", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(await ProfileScreen());

    expect(screen.getByTestId("profile-sign-in-required")).toBeVisible();
    expect(screen.getByRole("link", { name: "sign in" })).toHaveAttribute("href", "/online?next=%2Fonline%2Fprofile");
    expect(screen.queryByTestId("profile-settings")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("not configured: explains it without rendering the settings", async () => {
    fake.serverConfigured = false;
    render(await ProfileScreen());
    expect(screen.getByText("Online sign-in is not available in this environment.")).toBeVisible();
    expect(screen.queryByTestId("profile-settings")).toBeNull();
  });

  it("signed in without an RPS identity: no settings", async () => {
    fake.user = { id: "auth-user-1" };
    fake.rpsUserId = null;
    render(await ProfileScreen());
    expect(screen.getByRole("alert")).toHaveTextContent("Your RPS identity could not be resolved");
    expect(screen.queryByTestId("profile-settings")).toBeNull();
  });

  it("signed in with an RPS identity: renders Profile Settings", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok(profile())));
    fake.user = { id: "auth-user-1" };
    render(await ProfileScreen());
    expect(await screen.findByLabelText("Display Name")).toHaveValue("Player-A1B2C3D4");
    expect(document.body).not.toHaveTextContent(fake.rpsUserId!);
  });
});

describe("WS-07A.3 Computer Mode isolation", () => {
  function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? sourceFiles(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
    });
  }

  it("no Computer Mode module imports profile code or calls the profile API", () => {
    const root = process.cwd();
    const files = [...sourceFiles(join(root, "src/features/game")), join(root, "src/app/page.tsx")];
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toMatch(/profile-(settings|summary|avatar|screen)|avatar-client|display-name|\/api\/online\/profile/);
    }
  });
});
