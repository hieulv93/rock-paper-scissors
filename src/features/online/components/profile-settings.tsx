"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type PointerEvent,
} from "react";
import {
  AVATAR_ACCEPT,
  AVATAR_CROP_CENTRED,
  avatarCropRect,
  avatarMaxZoom,
  avatarRefreshDelay,
  avatarUploadFile,
  browserAvatarCanvas,
  fetchProfile,
  loadAvatarSource,
  prepareAvatarUpload,
  removeAvatar,
  saveDisplayName,
  uploadAvatar,
  type AvatarCanvas,
  type AvatarCropAdjust,
  type ProfileResponse,
} from "../avatar-client";
import {
  DISPLAY_NAME_MAX_CODE_POINTS,
  DISPLAY_NAME_MIN_CODE_POINTS,
  countCodePoints,
  normalizeDisplayName,
  validateDisplayName,
} from "../display-name";
import type { ProfileView } from "../server-api";
import { profileErrorMessage } from "./messages";
import { ProfileAvatar } from "./profile-avatar";

/** "pending" = a change on screen that is not saved yet; "success" is only shown once the server has saved it. */
type Notice = { kind: "success" | "error" | "progress" | "pending"; text: string } | null;
/** The chosen photo as its upright, downscaled working copy (the original file is not kept); see loadAvatarSource. */
type Selected = { source: Blob; url: string; width: number; height: number };
/** The one server request in flight. Only one runs at a time, so a late response can never overwrite a newer one. */
type Busy = "name" | "upload" | "remove" | null;

/**
 * WS-07A.3 Profile Settings (Online only; the server page has already checked the session and RPS identity).
 *
 * - Display Name: the WS-07A.1 rules from display-name.ts are applied before sending (the server and the database
 *   apply them again); `POST /api/online/profile`.
 * - Avatar: choose → square crop preview (zoom / move, by slider, keyboard or drag) → upload via the WS-07A.2 helper
 *   (`prepareAvatarUpload` + `POST /api/online/profile/avatar`); remove via `DELETE`. Without a photo the default
 *   avatar (the Display Name initial) is shown.
 * - Name and avatar state are separate: a failed avatar operation never touches the unsaved name, and a failed name
 *   save never touches the avatar or the selected photo. One request at a time; every button is disabled while it
 *   runs, and a ref guard also drops a second click arriving before the re-render.
 * - The signed avatar URL lives in state only: the profile is read again just before it expires, when the image fails
 *   to load, and whenever Next.js shows this preserved route again.
 */
export function ProfileSettings({
  fetchImpl,
  avatarCanvas = browserAvatarCanvas,
}: {
  fetchImpl?: typeof fetch;
  avatarCanvas?: AvatarCanvas;
} = {}) {
  const ids = useId();
  const nameInputId = `${ids}-name`;
  const nameHintId = `${ids}-name-hint`;
  const nameErrorId = `${ids}-name-error`;
  const fileInputId = `${ids}-file`;

  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);

  // null until the profile is first read; then the player's (possibly unsaved) Display Name.
  const [draft, setDraft] = useState<string | null>(null);
  const [nameInvalid, setNameInvalid] = useState(false);
  const [nameNotice, setNameNotice] = useState<Notice>(null);

  const [selected, setSelected] = useState<Selected | null>(null);
  const [adjust, setAdjust] = useState<AvatarCropAdjust>(AVATAR_CROP_CENTRED);
  const [decoding, setDecoding] = useState(false);
  const [avatarNotice, setAvatarNotice] = useState<Notice>(null);

  const [busy, setBusy] = useState<Busy>(null);
  const busyRef = useRef<Busy>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ pointerX: number; pointerY: number; start: AvatarCropAdjust; frame: number } | null>(null);

  const applyProfile = useCallback((next: ProfileView) => {
    setProfile(next);
    // Keep the "failed to load" mark if the same URL comes back, so a broken image cannot cause a refresh loop.
    setBrokenUrl((broken) => (broken !== null && broken === next.avatarUrl ? broken : null));
    // The first read fills the field; later reads (URL refresh, avatar changes) never overwrite what is typed.
    setDraft((current) => current ?? next.displayName);
  }, []);

  // Bumped to read the profile again (retry, expired or broken avatar URL). The read runs in the Effect below, which
  // ignores a response that arrives after a newer read started or after the screen was hidden.
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await fetchProfile(fetchImpl);
      if (cancelled) return;
      setLoading(false);
      if (result.ok) {
        applyProfile(result.profile);
        setLoadError(null);
      } else {
        // A failed refresh keeps the profile already shown (an expired photo falls back to the default avatar).
        setLoadError(profileErrorMessage(result.code));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchImpl, applyProfile, reloadKey]);

  // Fetch a fresh signed URL one minute before the current one expires.
  useEffect(() => {
    if (!profile) return;
    const delay = avatarRefreshDelay(profile);
    if (delay === null) return;
    const timer = setTimeout(reload, delay);
    return () => clearTimeout(timer);
  }, [profile, reload]);

  // Release the preview's object URL when the selection changes or the screen goes away.
  useEffect(() => {
    if (!selected) return;
    const { url } = selected;
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  // When Next.js hides this preserved route, drop transient state: returning shows the saved profile (re-read by the
  // Effect above), no stale messages and no half-finished photo selection.
  useLayoutEffect(() => {
    return () => {
      setSelected(null);
      setAdjust(AVATAR_CROP_CENTRED);
      setNameNotice(null);
      setAvatarNotice(null);
      setNameInvalid(false);
      setDraft(null);
    };
  }, []);

  function begin(kind: Exclude<Busy, null>): boolean {
    if (busyRef.current) return false;
    busyRef.current = kind;
    setBusy(kind);
    return true;
  }

  function end() {
    busyRef.current = null;
    setBusy(null);
  }

  /** Handles a profile response for an avatar operation. Only the avatar side of the screen is affected. */
  function finishAvatar(result: ProfileResponse, success: string): boolean {
    if (result.ok) {
      applyProfile(result.profile);
      setAvatarNotice({ kind: "success", text: success });
      return true;
    }
    setAvatarNotice({ kind: "error", text: profileErrorMessage(result.code) });
    return false;
  }

  // ---- Display Name -------------------------------------------------------------------------------------------------

  const draftValue = draft ?? "";
  const validation = validateDisplayName(draftValue);
  const normalized = normalizeDisplayName(draftValue);
  const length = countCodePoints(normalized ?? draftValue);
  const nameChanged = profile !== null && (validation.ok ? validation.value : draftValue) !== profile.displayName;
  // A valid, edited name that has not been saved yet is marked as such until Save Display Name succeeds.
  const shownNameNotice: Notice =
    nameNotice ??
    (nameChanged && validation.ok
      ? { kind: "pending", text: "Not saved yet. Choose Save Display Name to keep this name." }
      : null);

  async function submitName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || busyRef.current) return;
    if (!validation.ok) {
      setNameInvalid(true);
      setNameNotice({ kind: "error", text: profileErrorMessage("INVALID_DISPLAY_NAME") });
      nameInputRef.current?.focus();
      return;
    }
    if (!nameChanged) {
      setNameNotice({ kind: "success", text: "Your Display Name is already saved." });
      return;
    }
    if (!begin("name")) return;
    setNameNotice({ kind: "progress", text: "Saving Display Name…" });
    const result = await saveDisplayName(validation.value, fetchImpl);
    if (result.ok) {
      applyProfile(result.profile);
      setDraft(result.profile.displayName);
      setNameInvalid(false);
      setNameNotice({ kind: "success", text: "Display Name saved." });
    } else {
      // The typed name stays in the field so it can be corrected or simply saved again.
      if (result.code === "INVALID_DISPLAY_NAME") setNameInvalid(true);
      setNameNotice({ kind: "error", text: profileErrorMessage(result.code) });
    }
    end();
  }

  // ---- Avatar -------------------------------------------------------------------------------------------------------

  function clearSelection() {
    setSelected(null);
    setAdjust(AVATAR_CROP_CENTRED);
  }

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so choosing the same file again still fires a change.
    event.target.value = "";
    if (!file) return;

    // Detect, decode upright (HEIC converted where needed) and downscale once; the preview and the upload both use
    // this working copy, so what is shown is exactly what is cropped.
    setDecoding(true);
    setAvatarNotice({ kind: "progress", text: "Opening photo…" });
    const source = await loadAvatarSource(file, avatarCanvas);
    setDecoding(false);
    if (!source.ok) {
      setAvatarNotice({ kind: "error", text: profileErrorMessage(source.code) });
      return;
    }

    const { blob, width, height } = source;
    setSelected({ source: blob, url: URL.createObjectURL(blob), width, height });
    setAdjust(AVATAR_CROP_CENTRED);
    // Not saved yet: the current avatar stays until Upload photo succeeds.
    setAvatarNotice({
      kind: "pending",
      text: "Photo ready. Adjust the square crop if you like, then choose Upload photo.",
    });
  }

  async function upload() {
    if (!selected || !begin("upload")) return;
    setAvatarNotice({ kind: "progress", text: "Uploading photo… Your current avatar stays until it is saved." });
    const prepared = await prepareAvatarUpload(selected.source, avatarCanvas, adjust);
    if (!prepared.ok) {
      setAvatarNotice({ kind: "error", text: profileErrorMessage(prepared.code) });
      end();
      return;
    }
    // Only the processed square crop is sent, never the original photo. The server stores it and commits it to the
    // profile (rps_commit_avatar_upload) before responding, and the response is the committed profile: success is
    // reported only then, and the avatar shown is the saved one from that profile.
    const result = await uploadAvatar(avatarUploadFile(prepared.blob), fetchImpl);
    // On failure the selection is kept, so Upload photo can simply be tried again; the saved avatar is not touched.
    if (finishAvatar(result, "Profile photo updated successfully!")) clearSelection();
    end();
  }

  async function remove() {
    if (!begin("remove")) return;
    setAvatarNotice({ kind: "progress", text: "Removing photo…" });
    const result = await removeAvatar(fetchImpl);
    finishAvatar(result, "Photo removed. Your default avatar is shown.");
    end();
  }

  // ---- Crop preview -------------------------------------------------------------------------------------------------

  const crop = selected ? avatarCropRect(selected.width, selected.height, adjust) : null;
  const maxZoom = selected ? avatarMaxZoom(selected.width, selected.height) : 1;
  const canMoveX = selected && crop ? selected.width - crop.side > 0 : false;
  const canMoveY = selected && crop ? selected.height - crop.side > 0 : false;

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!selected || busy) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      start: adjust,
      frame: event.currentTarget.getBoundingClientRect().width || 1,
    };
  }

  function drag(event: PointerEvent<HTMLDivElement>) {
    const state = dragRef.current;
    if (!state || !selected) return;
    const rect = avatarCropRect(selected.width, selected.height, state.start);
    const scale = rect.side / state.frame; // source pixels per screen pixel
    const slackX = selected.width - rect.side;
    const slackY = selected.height - rect.side;
    // Dragging the photo right shows more of its left side: the crop moves the opposite way.
    const x = slackX > 0 ? state.start.x - (2 * (event.clientX - state.pointerX) * scale) / slackX : state.start.x;
    const y = slackY > 0 ? state.start.y - (2 * (event.clientY - state.pointerY) * scale) / slackY : state.start.y;
    setAdjust({ zoom: state.start.zoom, x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) });
  }

  function endDrag() {
    dragRef.current = null;
  }

  // ---- Render -------------------------------------------------------------------------------------------------------

  if (!profile) {
    return (
      <section
        aria-labelledby={`${ids}-heading`}
        className="online-card online-lobby profile-settings"
        data-testid="profile-settings"
        aria-busy={loading}
      >
        <h2 id={`${ids}-heading`} className="online-subheading online-lobby__heading">
          Profile settings
        </h2>
        {loadError ? (
          <>
            <p role="alert" className="online-error" data-testid="profile-load-error">
              {loadError}
            </p>
            <button
              type="button"
              className="online-button"
              onClick={() => {
                setLoading(true);
                setLoadError(null);
                reload();
              }}
              data-testid="profile-retry"
            >
              Try again
            </button>
          </>
        ) : (
          <p role="status" className="profile-settings__loading" data-testid="profile-loading">
            Loading your profile…
          </p>
        )}
        <BackToLobby />
      </section>
    );
  }

  const shownUrl = profile.avatarUrl && profile.avatarUrl !== brokenUrl ? profile.avatarUrl : null;
  const nameDescribedBy = nameInvalid ? `${nameHintId} ${nameErrorId}` : nameHintId;
  const working = busy !== null;

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      className="online-card online-lobby profile-settings"
      data-testid="profile-settings"
      aria-busy={working}
    >
      <h2 id={`${ids}-heading`} className="online-subheading online-lobby__heading">
        Profile settings
      </h2>

      <section aria-labelledby={`${ids}-avatar-heading`} className="profile-settings__section" data-testid="profile-avatar-section">
        <h3 id={`${ids}-avatar-heading`} className="profile-settings__section-heading">
          Avatar
        </h3>
        <div className="profile-settings__avatar-row">
          {selected && crop ? (
            // The caption marks the preview as unsaved, so after a failed upload it is never mistaken for the saved
            // avatar (which is unchanged until Upload photo succeeds).
            <figure className="profile-crop">
              <div
                className="profile-crop__frame"
                role="img"
                aria-label="Preview of your new avatar"
                data-testid="avatar-crop-preview"
                onPointerDown={startDrag}
                onPointerMove={drag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={selected.url}
                  alt=""
                  draggable={false}
                  className="profile-crop__image"
                  style={{
                    width: `${(selected.width / crop.side) * 100}%`,
                    height: `${(selected.height / crop.side) * 100}%`,
                    left: `${(-crop.x / crop.side) * 100}%`,
                    top: `${(-crop.y / crop.side) * 100}%`,
                  }}
                />
              </div>
              <figcaption className="profile-crop__caption" data-testid="avatar-unsaved-label">
                New photo · not saved yet
              </figcaption>
            </figure>
          ) : (
            <ProfileAvatar
              displayName={profile.displayName}
              avatarUrl={shownUrl}
              size="large"
              label={shownUrl ? "Your current avatar" : `Your default avatar, the letter of your Display Name`}
              onError={() => {
                // Most likely an expired signed URL: show the default avatar and fetch a fresh URL (once per URL).
                setBrokenUrl(profile.avatarUrl);
                reload();
              }}
            />
          )}

          <div className="profile-settings__avatar-actions">
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept={AVATAR_ACCEPT}
              className="profile-settings__file"
              onChange={(event) => void chooseFile(event)}
              disabled={working || decoding}
              tabIndex={-1}
              aria-hidden="true"
              data-testid="avatar-file-input"
            />
            {selected ? (
              <>
                <button
                  type="button"
                  className="online-button"
                  onClick={() => void upload()}
                  disabled={working}
                  data-testid="avatar-upload"
                >
                  {busy === "upload" ? "Uploading…" : "Upload photo"}
                </button>
                <button
                  type="button"
                  className="online-button online-button--secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={working || decoding}
                  data-testid="avatar-choose"
                >
                  Choose another
                </button>
                <button
                  type="button"
                  className="online-button online-button--utility online-button--small"
                  onClick={() => {
                    clearSelection();
                    setAvatarNotice(null);
                  }}
                  disabled={working}
                  data-testid="avatar-cancel"
                >
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="online-button online-button--secondary"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={working || decoding}
                  aria-describedby={`${ids}-avatar-hint`}
                  data-testid="avatar-choose"
                >
                  {decoding ? "Opening…" : profile.avatarUrl ? "Replace photo" : "Choose photo"}
                </button>
                {profile.avatarUrl ? (
                  <button
                    type="button"
                    className="online-button online-button--utility online-button--small"
                    onClick={() => void remove()}
                    disabled={working}
                    data-testid="avatar-remove"
                  >
                    {busy === "remove" ? "Removing…" : "Remove photo"}
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>

        <p id={`${ids}-avatar-hint`} className="profile-settings__hint">
          JPEG, PNG, WebP or HEIC. Large photos are resized automatically and cropped to a square.
        </p>

        {selected && crop ? (
          <fieldset className="profile-crop__controls" disabled={working} data-testid="avatar-crop-controls">
            <legend className="profile-settings__label">Adjust crop</legend>
            {maxZoom > 1 ? (
              <label className="profile-crop__control">
                <span>Zoom</span>
                <input
                  type="range"
                  min={1}
                  max={maxZoom}
                  step={0.01}
                  value={adjust.zoom}
                  aria-valuetext={`${Math.round(adjust.zoom * 100)}%`}
                  onChange={(event) => setAdjust((current) => ({ ...current, zoom: Number(event.target.value) }))}
                  data-testid="avatar-zoom"
                />
              </label>
            ) : null}
            {canMoveX ? (
              <label className="profile-crop__control">
                <span>Left – right</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.01}
                  value={adjust.x}
                  aria-valuetext={positionText(adjust.x, "left", "right")}
                  onChange={(event) => setAdjust((current) => ({ ...current, x: Number(event.target.value) }))}
                  data-testid="avatar-move-x"
                />
              </label>
            ) : null}
            {canMoveY ? (
              <label className="profile-crop__control">
                <span>Up – down</span>
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.01}
                  value={adjust.y}
                  aria-valuetext={positionText(adjust.y, "top", "bottom")}
                  onChange={(event) => setAdjust((current) => ({ ...current, y: Number(event.target.value) }))}
                  data-testid="avatar-move-y"
                />
              </label>
            ) : null}
            {maxZoom <= 1 && !canMoveX && !canMoveY ? (
              <p className="profile-settings__hint">This photo is already square.</p>
            ) : null}
          </fieldset>
        ) : null}

        {busy === "upload" ? (
          <progress className="profile-settings__progress" aria-label="Uploading photo" data-testid="avatar-progress" />
        ) : null}
        <NoticeLine notice={avatarNotice} testId="avatar-notice" />
      </section>

      <form
        onSubmit={(event) => void submitName(event)}
        className="profile-settings__section"
        noValidate
        data-testid="profile-name-form"
      >
        {/* The section heading is the field's label: one visible "Display Name", not two. */}
        <h3 className="profile-settings__section-heading">
          <label htmlFor={nameInputId}>Display Name</label>
        </h3>
        <input
          ref={nameInputRef}
          id={nameInputId}
          value={draftValue}
          onChange={(event) => {
            setDraft(event.target.value);
            setNameInvalid(false);
            if (nameNotice?.kind !== "progress") setNameNotice(null);
          }}
          autoComplete="nickname"
          spellCheck={false}
          maxLength={80}
          aria-invalid={nameInvalid}
          aria-describedby={nameDescribedBy}
          className="profile-settings__input"
          data-testid="display-name-input"
        />
        <p id={nameHintId} className="profile-settings__hint">
          {DISPLAY_NAME_MIN_CODE_POINTS}–{DISPLAY_NAME_MAX_CODE_POINTS} characters. Other players see this name.{" "}
          <span data-testid="display-name-count">
            {length} / {DISPLAY_NAME_MAX_CODE_POINTS}
          </span>
        </p>
        {nameInvalid ? (
          <p id={nameErrorId} role="alert" className="profile-settings__field-error" data-testid="display-name-error">
            {profileErrorMessage("INVALID_DISPLAY_NAME")}
          </p>
        ) : null}
        <button type="submit" className="online-button" disabled={working || !nameChanged} data-testid="display-name-save">
          {busy === "name" ? "Saving…" : "Save Display Name"}
        </button>
        <NoticeLine notice={shownNameNotice} testId="name-notice" hideErrorWhen={nameInvalid} />
      </form>

      <BackToLobby />
    </section>
  );
}

function positionText(value: number, start: string, end: string): string {
  if (Math.abs(value) < 0.05) return "Centred";
  return value < 0 ? `Towards ${start}` : `Towards ${end}`;
}

/**
 * Feedback line. Progress and success are announced politely (role="status"); errors interrupt (role="alert"). The
 * status region is always rendered so screen readers pick up changes reliably.
 */
function NoticeLine({ notice, testId, hideErrorWhen = false }: { notice: Notice; testId: string; hideErrorWhen?: boolean }) {
  // An invalid Display Name already shows its message under the field; do not repeat it.
  const error = notice?.kind === "error" && !hideErrorWhen ? notice.text : null;
  const status = notice && notice.kind !== "error" ? notice.text : "";
  return (
    <>
      <p role="status" className={`profile-settings__status profile-settings__status--${notice?.kind ?? "idle"}`} data-testid={testId}>
        {status}
      </p>
      {error ? (
        <p role="alert" className="online-error" data-testid={`${testId}-error`}>
          {error}
        </p>
      ) : null}
    </>
  );
}

function BackToLobby() {
  return (
    <div className="online-lobby__account">
      <Link href="/online" prefetch={false} className="profile-settings__back" data-testid="profile-back-to-lobby">
        Back to Online Lobby
      </Link>
    </div>
  );
}
