import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Activity } from "react";
import type { AvatarCanvas, AvatarEncoding, DecodedImage } from "@/features/online/avatar-client";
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

/** Fake browser canvas: every decode reports `image` (the upright size); the working copy and the upload are tagged. */
function fakeCanvas(image: Partial<DecodedImage> | Error = { width: 800, height: 600 }) {
  return {
    decode: vi.fn<AvatarCanvas["decode"]>(async () => {
      if (image instanceof Error) throw image;
      return { width: 800, height: 600, close: vi.fn(), ...image };
    }),
    resize: vi.fn<AvatarCanvas["resize"]>(async (...args: [DecodedImage, number, number, AvatarEncoding]) => {
      return new Blob([new Uint8Array(32)], { type: args[3].type });
    }),
    render: vi.fn<AvatarCanvas["render"]>(async () => new Blob([new Uint8Array(64)], { type: "image/webp" })),
    convertHeif: vi.fn<AvatarCanvas["convertHeif"]>(async () => new Blob([new Uint8Array(16)], { type: "image/jpeg" })),
  } satisfies AvatarCanvas;
}

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0));

/** Leading bytes per type: the format is detected from content, as in a real photo. */
const SIGNATURES: Record<string, number[]> = {
  "image/jpeg": [0xff, 0xd8, 0xff, 0xe1],
  "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  "image/webp": [...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")],
  // ISO-BMFF ftyp box (24 bytes): major brand heic, minor version 0, compatible brands mif1 + heic (iPhone).
  "image/heic": [0, 0, 0, 24, ...ascii("ftypheic"), 0, 0, 0, 0, ...ascii("mif1heic")],
  "image/gif": ascii("GIF89a"),
};

function photoFile(type = "image/jpeg", size = 2048, name = "me.jpg") {
  const bytes = new Uint8Array(size);
  bytes.set((SIGNATURES[type] ?? []).slice(0, size));
  return new File([bytes], name, { type });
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
/** The one SAVE ("Saving…" while it runs). */
const saveButton = () => screen.getByRole("button", { name: /^(save|saving…)$/i });
const photoButton = () => screen.getByRole("button", { name: "Change photo" });
const newPhoto = () => screen.findByRole("img", { name: "Preview of your new avatar" });
const fileInput = () => screen.getByTestId<HTMLInputElement>("avatar-file-input");

describe("WS-07A.3 Profile Settings – rendering and loading", () => {
  it("shows a loading state, then the current Display Name and the RPS ARENA logo as the default avatar", async () => {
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
    expect(avatar.querySelector("img")).toHaveAttribute("src", expect.stringContaining("avatar-mark.png"));
    expect(avatar).toHaveTextContent("");
    expect(screen.getByRole("img", { name: /default avatar/i })).toBe(avatar);
    expect(photoButton()).toContainElement(avatar);
    expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute("href", "/online");
  });

  it("shows the current photo as the button that changes it; BACK and SAVE are the only other actions", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    const avatar = screen.getByRole("img", { name: "Your current avatar" });
    expect(avatar.querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(photoButton()).toContainElement(avatar);
    expect(screen.getAllByRole("button")).toEqual([photoButton(), saveButton()]);
    expect(screen.getAllByRole("link").map((link) => link.textContent)).toEqual(["Back"]);
    expect(saveButton()).toHaveTextContent(/^Save$/);
    expect(saveButton()).toBeDisabled(); // nothing has changed
  });

  it("clicking the avatar opens the file picker", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    const open = vi.spyOn(fileInput(), "click");
    await user().click(photoButton());
    expect(open).toHaveBeenCalledOnce();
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
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(nameInput()).toHaveValue("Hiếu Lê");
    // The default avatar is the RPS ARENA logo, whatever the name.
    expect(screen.getByTestId("profile-avatar").querySelector("img")).toHaveAttribute("src", expect.stringContaining("avatar-mark.png"));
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
    expect(await screen.findByText("Profile saved.")).toBeVisible();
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

    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("Something went wrong");
    expect(nameInput()).toHaveValue("New Name");
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);

    await user().click(saveButton());
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(2);
  });

  it("prevents duplicate submissions while saving and locks the screen", async () => {
    const gate = deferred<Response>();
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => gate.promise],
    });
    fireEvent.change(nameInput(), { target: { value: "Quick Name" } });
    const form = screen.getByTestId("profile-form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
    expect(photoButton()).toBeDisabled();
    expect(nameInput()).toHaveAttribute("readonly");
    expect(screen.getByTestId("profile-settings")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("profile-notice")).toHaveTextContent("Saving your profile…");
    expect(count("POST /api/online/profile")).toBe(1);

    await act(async () => gate.resolve(ok(withPhoto(PHOTO, { displayName: "Quick Name" }))));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(1);
  });
});

describe("WS-07A.3 Profile Settings – avatar selection and crop", () => {
  it("previews the chosen photo as the centred square crop, without manual crop controls", async () => {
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
    expect(screen.getByTestId("avatar-notice")).toHaveTextContent("New photo selected. It is not saved yet.");
    expect(photoButton()).toContainElement(preview); // click again to choose another one
    expect(saveButton()).toBeEnabled();
    expect(canvas.render).not.toHaveBeenCalled(); // nothing is prepared or sent before SAVE

    // The crop is automatic: no Adjust crop group, no sliders.
    expect(screen.queryByRole("group", { name: "Adjust crop" })).toBeNull();
    expect(screen.queryAllByRole("slider")).toHaveLength(0);
  });

  it.each([
    ["an unsupported type", photoFile("image/gif", 100, "a.gif"), "Choose a JPEG, PNG, WebP or HEIC photo."],
    ["a file over 40 MB", photoFile("image/jpeg", 40 * 1024 * 1024 + 1, "huge.jpg"), "too large to open (over 40 MB)"],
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

describe("WS-07A Profile Settings – client-side image processing", () => {
  const preview = () => screen.findByRole("img", { name: "Preview of your new avatar" });
  const posts = (calls: { key: string }[]) => calls.filter((call) => call.key === "POST /api/online/profile/avatar");

  it("opens a 5 MB, 12 MP camera photo: previews the downscaled working copy and uploads only the processed crop", async () => {
    const canvas = fakeCanvas({ width: 4032, height: 3024 });
    // The working copy decodes at its own (downscaled) size.
    canvas.decode.mockImplementation(async (blob: Blob) =>
      blob.size === 32 ? { width: 2048, height: 1536, close: vi.fn() } : { width: 4032, height: 3024, close: vi.fn() },
    );
    const { calls } = await renderSettings(
      { "GET /api/online/profile": [() => ok(profile())], "POST /api/online/profile/avatar": [() => ok(withPhoto())] },
      canvas,
    );
    const original = photoFile("image/jpeg", 5 * 1024 * 1024, "IMG_0001.JPG");
    await user().upload(fileInput(), original);

    const image = (await preview()).querySelector("img")!;
    expect(canvas.resize).toHaveBeenCalledWith(expect.anything(), 2048, 1536, { type: "image/jpeg", quality: 0.92 });
    // The preview geometry is computed on the working copy: centred 1536 square at x = 256.
    expect(image.style.width).toBe(`${(2048 / 1536) * 100}%`);
    expect(image.style.left).toBe(`${(-256 / 1536) * 100}%`);
    expect(screen.queryByTestId("avatar-notice-error")).toBeNull();

    await user().click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    // The upload is cropped from the working copy, never from the original file.
    expect(canvas.decode.mock.calls.map(([blob]) => blob)).not.toContain(undefined);
    expect(canvas.decode.mock.calls[0][0]).toBe(original);
    expect(canvas.decode.mock.calls[1][0]).not.toBe(original);
    expect(canvas.render).toHaveBeenCalledWith(expect.anything(), { x: 256, y: 0, side: 1536 }, 512, {
      type: "image/webp",
      quality: 0.82,
    });
    const [upload] = posts(calls);
    expect((upload as { init?: RequestInit }).init!.body).not.toBe(original);
    expect(((upload as { init?: RequestInit }).init!.body as Blob).size).toBe(64);
  });

  it("converts a HEIC photo the browser cannot decode, then previews and uploads it", async () => {
    const canvas = fakeCanvas({ width: 3024, height: 4032 });
    const heic = photoFile("image/heic", 3 * 1024 * 1024, "IMG_0002.HEIC");
    canvas.decode.mockImplementation(async (blob: Blob) => {
      if (blob === heic) throw new Error("HEIC not supported");
      return { width: 3024, height: 4032, close: vi.fn() };
    });
    const { calls } = await renderSettings(
      { "GET /api/online/profile": [() => ok(profile())], "POST /api/online/profile/avatar": [() => ok(withPhoto())] },
      canvas,
    );
    await user().upload(fileInput(), heic);

    await preview();
    expect(canvas.convertHeif).toHaveBeenCalledWith(heic);
    await user().click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(posts(calls)).toHaveLength(1);
  });

  it("shows a clear error when HEIC conversion fails and never uploads the original", async () => {
    const canvas = fakeCanvas();
    canvas.decode.mockRejectedValue(new Error("HEIC not supported"));
    canvas.convertHeif.mockRejectedValue(new Error("libheif failed"));
    const { calls } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] }, canvas);
    await user().upload(fileInput(), photoFile("image/heic", 4096, "IMG_0003.HEIC"));

    expect(await screen.findByTestId("avatar-notice-error")).toHaveTextContent("This HEIC photo could not be converted");
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
    expect(screen.getByRole("img", { name: "Your current avatar" })).toBeVisible();
    expect(posts(calls)).toHaveLength(0);
  });

  it("choosing another photo replaces the previous selection and releases its preview", async () => {
    const canvas = fakeCanvas();
    const { calls } = await renderSettings(
      { "GET /api/online/profile": [() => ok(profile())], "POST /api/online/profile/avatar": [() => ok(withPhoto())] },
      canvas,
    );
    await user().upload(fileInput(), photoFile());
    expect((await preview()).querySelector("img")).toHaveAttribute("src", "blob:preview-1");
    const first = await canvas.resize.mock.results[0].value;

    await user().upload(fileInput(), photoFile("image/png", 4096, "second.png"));
    await waitFor(() => expect(screen.getByRole("img", { name: "Preview of your new avatar" }).querySelector("img")).toHaveAttribute("src", "blob:preview-2"));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
    const second = await canvas.resize.mock.results[1].value;
    expect(second.type).toBe("image/png"); // PNG keeps transparency in its working copy

    await user().click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    const decoded = canvas.decode.mock.calls.map(([blob]) => blob);
    expect(decoded[decoded.length - 1]).toBe(second);
    expect(decoded).not.toContain(undefined);
    expect(decoded.filter((blob) => blob === first)).toHaveLength(0);
    expect(posts(calls)).toHaveLength(1);
  });

  it("closing the picker without a photo, or choosing one that cannot be used, keeps what is there", async () => {
    const { calls } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] });
    fireEvent.change(fileInput(), { target: { files: [] } });
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(saveButton()).toBeDisabled();

    await user().upload(fileInput(), photoFile());
    await preview();
    await user().upload(fileInput(), photoFile("image/gif", 100, "a.gif"));
    expect(await screen.findByTestId("avatar-notice-error")).toBeVisible();
    expect((await preview()).querySelector("img")).toHaveAttribute("src", "blob:preview-1");
    expect(posts(calls)).toHaveLength(0);
  });

  it("a processed output still over 2 MB is reported clearly, and nothing is uploaded", async () => {
    const canvas = fakeCanvas();
    canvas.render.mockImplementation(async () => new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: "image/webp" }));
    const { calls } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] }, canvas);
    await user().upload(fileInput(), photoFile());
    await user().click(await screen.findByRole("button", { name: "Save" }));

    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("still larger than 2 MB after resizing");
    expect(canvas.render).toHaveBeenCalledTimes(12); // every quality and size step was tried first
    // Nothing reached the server, so the saved avatar is unchanged; the selection stays for another choice.
    expect(posts(calls)).toHaveLength(0);
    expect(screen.getByRole("img", { name: "Preview of your new avatar" })).toBeVisible();
  });

  it("a crop/encoding failure is reported, keeps the selection for a retry and uploads nothing", async () => {
    const canvas = fakeCanvas();
    canvas.render.mockRejectedValueOnce(new Error("canvas lost"));
    const { calls } = await renderSettings(
      { "GET /api/online/profile": [() => ok(profile())], "POST /api/online/profile/avatar": [() => ok(withPhoto())] },
      canvas,
    );
    await user().upload(fileInput(), photoFile());
    await user().click(await screen.findByRole("button", { name: "Save" }));

    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("could not be prepared for upload");
    expect(posts(calls)).toHaveLength(0);
    expect(screen.getByRole("img", { name: "Preview of your new avatar" })).toBeVisible();

    await user().click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(posts(calls)).toHaveLength(1);
  });
});

describe("WS-07A.3 Profile Settings – one SAVE", () => {
  const sent = (calls: { key: string }[]) => calls.map((call) => call.key).filter((key) => key.startsWith("POST"));
  async function edit(name: string | null, photo = true) {
    if (name !== null) fireEvent.change(nameInput(), { target: { value: name } });
    if (!photo) return;
    await user().upload(fileInput(), photoFile());
    await newPhoto();
  }

  it("photo only: uploads the cropped photo via the WS-07A.2 helper and shows it, without saving the name", async () => {
    const { calls, canvas } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile/avatar": [() => ok(withPhoto())],
    });
    await edit(null);
    await user().click(saveButton());

    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(sent(calls)).toEqual(["POST /api/online/profile/avatar"]);
    // Exactly the previewed centred square (800 × 600 → 600 px square at x = 100).
    expect(canvas.render).toHaveBeenCalledWith(expect.anything(), { x: 100, y: 0, side: 600 }, 512, {
      type: "image/webp",
      quality: 0.82,
    });
    const upload = calls.find((call) => call.key === "POST /api/online/profile/avatar")!;
    expect(upload.init!.headers).toEqual({ "Content-Type": "image/webp" });
    // Exactly the processed crop is sent (named after its type), never the chosen original or the working copy.
    const rendered = await canvas.render.mock.results[0].value;
    const body = upload.init!.body as File;
    expect(body).toBeInstanceOf(File);
    expect(body.name).toBe("avatar.webp");
    expect(body.size).toBe(rendered.size);
    expect(await body.arrayBuffer()).toEqual(await rendered.arrayBuffer());
    expect(body.size).not.toBe(2048);
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO);
    expect(screen.queryByRole("img", { name: "Preview of your new avatar" })).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
    expect(saveButton()).toBeDisabled();
  });

  it("both: saves the name and the photo with one click, and reports success only after both", async () => {
    const gate = deferred<Response>();
    const { calls } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "New Name" }))],
      "POST /api/online/profile/avatar": [() => gate.promise],
    });
    await edit("New Name");
    await user().click(saveButton());
    await waitFor(() => expect(sent(calls)).toEqual(["POST /api/online/profile", "POST /api/online/profile/avatar"]));
    expect(screen.queryByText("Profile saved.")).toBeNull();
    expect(saveButton()).toBeDisabled();

    await act(async () => gate.resolve(ok(withPhoto(PHOTO_2, { displayName: "New Name" }))));
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(nameInput()).toHaveValue("New Name");
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO_2);
    expect(saveButton()).toBeDisabled();
  });

  it("the photo fails after the name was saved: says so, keeps the photo, and saves only the photo next time", async () => {
    const { calls } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "New Name" }))],
      "POST /api/online/profile/avatar": [() => fail("AVATAR_UPLOAD_FAILED", 502), () => ok(withPhoto(PHOTO_2, { displayName: "New Name" }))],
    });
    await edit("New Name");
    await user().click(saveButton());
    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("Your Display Name was saved, but your new photo was not.");
    expect(screen.queryByText("Profile saved.")).toBeNull();
    expect(nameInput()).toHaveValue("New Name");
    expect(await newPhoto()).toBeVisible();

    await user().click(saveButton());
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(sent(calls)).toEqual(["POST /api/online/profile", "POST /api/online/profile/avatar", "POST /api/online/profile/avatar"]);
  });

  it.each([
    ["a server error", () => fail("SERVER_ERROR", 500)],
    ["a rejected name", () => fail("INVALID_DISPLAY_NAME", 400)],
    ["no connection", () => Promise.reject(new TypeError("offline"))],
  ])("the name fails (%s): the photo is not sent and both edits stay", async (_label, answer) => {
    const { calls } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())], "POST /api/online/profile": [answer] });
    await edit("New Name");
    await user().click(saveButton());
    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("Nothing was saved.");
    expect(sent(calls)).toEqual(["POST /api/online/profile"]);
    expect(nameInput()).toHaveValue("New Name");
    expect(await newPhoto()).toBeVisible();
    expect(saveButton()).toBeEnabled();
  });

  it("an invalid name or an unusable photo stops the save before anything is sent", async () => {
    const canvas = fakeCanvas();
    const { calls } = await renderSettings({ "GET /api/online/profile": [() => ok(withPhoto())] }, canvas);
    await edit("ab");
    await user().click(saveButton());
    expect(await screen.findByTestId("display-name-error")).toBeVisible();

    canvas.render.mockRejectedValue(new Error("canvas lost"));
    await edit("Valid Name", false);
    await user().click(saveButton());
    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("Nothing was saved. The photo could not be prepared");
    expect(sent(calls)).toEqual([]);
    expect(nameInput()).toHaveValue("Valid Name");
    expect(await newPhoto()).toBeVisible();
  });

  it("typing the saved name again leaves nothing to save", async () => {
    await renderSettings({ "GET /api/online/profile": [() => ok(profile())] });
    await edit("Other", false);
    expect(saveButton()).toBeEnabled();
    await edit("Player-A1B2C3D4", false);
    expect(saveButton()).toBeDisabled();
  });

  it("replaces an existing photo", async () => {
    await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile/avatar": [() => ok(withPhoto(PHOTO_2))],
    });
    await user().upload(fileInput(), photoFile("image/png", 4096, "new.png"));
    await user().click(await screen.findByRole("button", { name: "Save" }));

    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")).toHaveAttribute("src", PHOTO_2);
  });

  it("a failed upload keeps the current avatar and the selected photo; one request at a time; retry works", async () => {
    const gate = deferred<Response>();
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto())],
      "POST /api/online/profile/avatar": [() => gate.promise, () => ok(withPhoto(PHOTO_2))],
    });
    await edit(null);
    const button = saveButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();

    await act(async () => gate.resolve(fail("AVATAR_UPLOAD_FAILED", 502)));
    expect(await screen.findByTestId("profile-notice-error")).toHaveTextContent("Your current avatar is unchanged");
    expect(await newPhoto()).toBeVisible();
    expect(count("POST /api/online/profile/avatar")).toBe(1);

    await user().click(saveButton());
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(count("POST /api/online/profile/avatar")).toBe(2);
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

  it("an image that fails to load (expired URL) falls back to the RPS ARENA logo and is refreshed once", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(withPhoto()), () => ok(withPhoto(PHOTO_2))],
    });
    fireEvent.error(screen.getByRole("img", { name: "Your current avatar" }).querySelector("img")!);
    expect(screen.getByRole("img", { name: /default avatar/i }).querySelector("img")).toHaveAttribute("src", expect.stringContaining("avatar-mark.png"));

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
    expect(photoButton()).toHaveAccessibleDescription(/JPEG, PNG, WebP or HEIC. Large photos are resized and cropped to a square/);
    // The native file input is not a separate tab stop; the labelled button opens it.
    expect(fileInput()).toHaveAttribute("tabindex", "-1");
    expect(fileInput()).toHaveAttribute("accept", "image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif");
    // Polite live regions are present before anything is announced.
    expect(screen.getByTestId("profile-notice")).toHaveAttribute("role", "status");
    expect(screen.getByTestId("avatar-notice")).toHaveAttribute("role", "status");
  });

  it("is fully operable from the keyboard", async () => {
    const { count } = await renderSettings({
      "GET /api/online/profile": [() => ok(profile())],
      "POST /api/online/profile": [() => ok(profile({ displayName: "Keyboard" }))],
    });
    const keyboard = user();
    await keyboard.tab();
    expect(photoButton()).toHaveFocus();
    await keyboard.tab();
    expect(nameInput()).toHaveFocus();
    await keyboard.clear(nameInput());
    await keyboard.type(nameInput(), "Keyboard{Enter}");
    expect(await screen.findByText("Profile saved.")).toBeVisible();
    expect(count("POST /api/online/profile")).toBe(1);
  });

  it("keeps touch targets at 44px+ and lays out mobile-first (stylesheet contract)", () => {
    const css = readFileSync(join(process.cwd(), "src/features/online/components/online.css"), "utf8");
    const block = css.slice(css.indexOf("/* WS-07A.3 Player Profile"));
    expect(block).toMatch(/\.profile-settings__form \{[^}]*grid-template-columns: minmax\(0, 1fr\);/); // one column; two on desktop
    expect(block).toMatch(/\.online-page \.profile-settings__action \{[^}]*min-height: 50px;/); // BACK and SAVE
    expect(block).toMatch(/\.profile-settings__photo \{[^}]*--photo-size: 7rem;/);
    expect(block).toMatch(/\.profile-summary \{[^}]*flex-wrap: nowrap;/);
    expect(block).toMatch(/\.online-page \.profile-summary__edit \{[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.online-page \.online-action \{[^}]*min-height: 44px;/);
    expect(block).toMatch(/\.profile-settings__input \{[^}]*min-height: 48px;/);
    expect(block).toMatch(/:focus-visible/);
  });

  it("compacts Profile Settings on phones only, with real dimensions (mobile compact stylesheet contract)", () => {
    const css = readFileSync(join(process.cwd(), "src/features/online/components/online.css"), "utf8").replace(/\r\n/g, "\n");
    // Found by its heading: the Lobby has its own block with the same media query earlier in the file.
    const section = css.indexOf("/* Mobile Compact Layout");
    expect(section).toBeGreaterThan(-1);
    const start = css.indexOf("@media (max-width: 559.98px)", section);
    expect(start).toBeGreaterThan(-1);
    const end = css.indexOf("\n}\n", start);
    expect(end).toBeGreaterThan(start);
    const mobile = css.slice(start, end);
    // Avatar (96px) beside its instructions; the new-photo preview fills the same button.
    expect(mobile).toMatch(/\.profile-settings__photo \{[^}]*--photo-size: 6rem;/);
    // Safe-area aware shell; no scaling, fixed viewport heights or fixed positioning that could clip or hide controls.
    expect(mobile).toMatch(/env\(safe-area-inset-bottom\)/);
    expect(mobile).not.toMatch(/transform|zoom|position: fixed|(?<!min-)height: \d+(dvh|vh)/);
    // Touch targets are not reduced on phones.
    expect(mobile).not.toMatch(/min-height: (?:[0-3]?\d|4[0-3])px/);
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

  it("disables its wide-page style while hidden, so a preserved Profile route never widens the Lobby", async () => {
    const server = api({ "GET /api/online/profile": [() => ok(profile()), () => ok(profile())] });
    const view = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <ProfileSettings fetchImpl={server.fetchImpl} avatarCanvas={fakeCanvas()} />
      </Activity>
    );
    const { rerender } = render(view("visible"));
    await screen.findByLabelText("Display Name");
    const style = () => screen.getByTestId("profile-wide-page-style") as HTMLStyleElement;
    expect(style().textContent).toContain(".online-page:has(> .profile-settings)");
    expect(style().media).toBe("");

    // Hidden by Activity: the card stays in the DOM (it still matches the :has() selector), so the rule must be off.
    rerender(view("hidden"));
    await waitFor(() => expect(style().media).toBe("not all"));
    expect(screen.getByTestId("profile-settings")).toBeInTheDocument();

    rerender(view("visible"));
    await waitFor(() => expect(style().media).toBe(""));
  });

  it("keeps the wide-page rule out of the shared Online stylesheet", () => {
    const css = readFileSync(join(process.cwd(), "src/features/online/components/online.css"), "utf8");
    expect(css).not.toMatch(/\.online-page:has\(/);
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

  it("refreshes a broken avatar URL with the RPS ARENA logo in between", async () => {
    const server = api({
      "GET /api/online/profile": [() => ok(withPhoto(PHOTO, { displayName: "Ana" })), () => ok(withPhoto(PHOTO_2, { displayName: "Ana" }))],
    });
    render(<ProfileSummary fetchImpl={server.fetchImpl} />);
    await screen.findByText("Ana");
    fireEvent.error(screen.getByTestId("profile-avatar").querySelector("img")!);
    expect(screen.getByTestId("profile-avatar").querySelector("img")).toHaveAttribute("src", expect.stringContaining("avatar-mark.png"));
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
