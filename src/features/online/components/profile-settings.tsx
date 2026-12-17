"use client";

import Link from "next/link";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  AVATAR_ACCEPT,
  avatarCropRect,
  avatarUploadFile,
  browserAvatarCanvas,
  loadAvatarSource,
  prepareAvatarUpload,
  saveDisplayName,
  uploadAvatar,
  type AvatarCanvas,
} from "../avatar-client";
import {
  DISPLAY_NAME_MAX_CODE_POINTS,
  DISPLAY_NAME_MIN_CODE_POINTS,
  countCodePoints,
  normalizeDisplayName,
  validateDisplayName,
} from "../display-name";
import { profileErrorMessage } from "./messages";
import { ProfileAvatar } from "./profile-avatar";
import { useSharedProfile } from "./profile-provider";

/** "success" is only shown once the server has saved every change. */
type Notice = { kind: "success" | "error" | "progress"; text: string } | null;
/** The chosen photo as its upright, downscaled working copy (the original file is not kept); see loadAvatarSource. */
type Selected = { source: Blob; url: string; width: number; height: number };
/**
 * WS-07A.3 Profile Settings (Online only; the server page has already checked the session and RPS identity).
 *
 * - One SAVE for everything on the screen; only what changed is sent. Both changes have their own API, so they are sent
 *   one after the other: the name is validated and the photo prepared first (a problem there stops before anything is
 *   sent), then the name, then the photo. The first failure stops the save, is reported with what was and was not
 *   saved, and keeps every unsaved edit; saving again sends only what is still unsaved.
 * - Display Name: the WS-07A.1 rules from display-name.ts (the server and the database apply them again);
 *   `POST /api/online/profile`.
 * - Avatar: click it to choose a photo → preview of the centred 1:1 square crop (no manual crop controls) → on SAVE,
 *   the WS-07A.2 helper (`prepareAvatarUpload` + `POST /api/online/profile/avatar`). Without a photo the default
 *   avatar (the RPS ARENA logo) is shown.
 * - One save at a time: SAVE is disabled while it runs, and a ref guard also drops a second submit arriving before the
 *   re-render.
 * - The profile is shared with the other Online screens (ProfileStore), in memory only. It is changed only by what the
 *   server returned, so a rejected save leaves it as it was. It is read again just before the signed avatar URL
 *   expires, when the image fails to load, and when this screen is shown and it is no longer recent.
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
  const photoHintId = `${ids}-photo-hint`;

  const { profile, shownAvatarUrl: shownUrl, errorCode, store, reload } = useSharedProfile({ fetchImpl });
  const loadError = errorCode === null ? null : profileErrorMessage(errorCode);

  // null: the saved Display Name, as read. Once typed in, the player's own text, which no later read changes.
  const [draft, setDraft] = useState<string | null>(null);
  const [nameInvalid, setNameInvalid] = useState(false);

  const [selected, setSelected] = useState<Selected | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // The save in progress, and its outcome until something is edited again.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [notice, setNotice] = useState<Notice>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Release the preview's object URL when the selection changes or the screen goes away.
  useEffect(() => {
    if (!selected) return;
    const { url } = selected;
    return () => URL.revokeObjectURL(url);
  }, [selected]);

  // When Next.js hides this preserved route, drop transient state: returning shows the saved profile, no stale
  // messages and no half-finished photo selection.
  useLayoutEffect(() => {
    return () => {
      setSelected(null);
      setNotice(null);
      setPhotoError(null);
      setNameInvalid(false);
      setDraft(null);
    };
  }, []);

  const draftValue = draft ?? profile?.displayName ?? "";
  const validation = validateDisplayName(draftValue);
  const normalized = normalizeDisplayName(draftValue);
  const length = countCodePoints(normalized ?? draftValue);
  const nameChanged = profile !== null && (validation.ok ? validation.value : draftValue) !== profile.displayName;
  const changed = nameChanged || selected !== null;

  async function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset so choosing the same file again still fires a change.
    event.target.value = "";
    if (!file) return;

    // Detect, decode upright (HEIC converted where needed) and downscale once; the preview and the upload both use
    // this working copy, so what is shown is exactly what is cropped.
    setDecoding(true);
    setPhotoError(null);
    setNotice(null);
    const source = await loadAvatarSource(file, avatarCanvas);
    setDecoding(false);
    if (!source.ok) {
      // A photo chosen before stays selected.
      setPhotoError(profileErrorMessage(source.code));
      return;
    }
    const { blob, width, height } = source;
    setSelected({ source: blob, url: URL.createObjectURL(blob), width, height });
  }

  // ---- Save ---------------------------------------------------------------------------------------------------------

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || !changed || decoding || savingRef.current) return;
    if (nameChanged && !validation.ok) {
      setNameInvalid(true);
      setNotice(null);
      nameInputRef.current?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setPhotoError(null);
    setNotice({ kind: "progress", text: "Saving your profile…" });
    setNotice(await saveChanges(nameChanged && validation.ok ? validation.value : null, selected));
    savingRef.current = false;
    setSaving(false);
  }

  /** Sends the changes (null: unchanged). Success only if all of them were saved. */
  async function saveChanges(name: string | null, photo: Selected | null): Promise<Notice> {
    // The square is always the centred 1:1 crop, exactly as previewed.
    const prepared = photo ? await prepareAvatarUpload(photo.source, avatarCanvas) : null;
    if (prepared && !prepared.ok) {
      const reason = profileErrorMessage(prepared.code);
      return { kind: "error", text: name === null ? reason : `Nothing was saved. ${reason}` };
    }

    if (name !== null) {
      const saved = store.beginSave();
      const result = await saveDisplayName(name, fetchImpl);
      if (!result.ok) {
        const invalid = result.code === "INVALID_DISPLAY_NAME";
        if (invalid) setNameInvalid(true); // explained under the field
        if (photo) return { kind: "error", text: `Nothing was saved. ${invalid ? "Change the Display Name and save again." : profileErrorMessage(result.code)}` };
        return invalid ? null : { kind: "error", text: profileErrorMessage(result.code) };
      }
      saved(result.profile);
      setDraft(null); // the saved name, as the server returned it
      setNameInvalid(false);
    }

    if (prepared) {
      // Only the processed square crop is sent, never the original photo. The server stores it and commits it to the
      // profile (rps_commit_avatar_upload) before responding, and the response is the committed profile. On failure the
      // selection is kept, so SAVE can simply be tried again; the saved avatar is not touched.
      const saved = store.beginSave();
      const result = await uploadAvatar(avatarUploadFile(prepared.blob), fetchImpl);
      if (!result.ok) {
        const reason = profileErrorMessage(result.code);
        return { kind: "error", text: name === null ? reason : `Your Display Name was saved, but your new photo was not. ${reason}` };
      }
      saved(result.profile, true);
      setSelected(null);
    }
    return { kind: "success", text: "Profile saved." };
  }

  // ---- Crop preview -------------------------------------------------------------------------------------------------

  // Always the centred 1:1 square (the same default prepareAvatarUpload uses).
  const crop = selected ? avatarCropRect(selected.width, selected.height) : null;

  // ---- Render -------------------------------------------------------------------------------------------------------

  if (!profile) {
    return (
      <section
        aria-labelledby={`${ids}-heading`}
        className="online-card online-lobby profile-settings"
        data-testid="profile-settings"
        aria-busy={loadError === null}
      >
        <ProfileWidePageStyle />
        <h2 id={`${ids}-heading`} className="online-subheading online-lobby__heading profile-settings__title">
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
              onClick={reload}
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
        <div className="profile-settings__actions">
          <BackButton />
        </div>
      </section>
    );
  }

  const showNameError = nameInvalid && draft !== null;
  const nameDescribedBy = showNameError ? `${nameHintId} ${nameErrorId}` : nameHintId;

  return (
    <section
      aria-labelledby={`${ids}-heading`}
      className="online-card online-lobby profile-settings"
      data-testid="profile-settings"
      aria-busy={saving}
    >
      <ProfileWidePageStyle />
      <h2 id={`${ids}-heading`} className="online-subheading online-lobby__heading profile-settings__title">
        Profile settings
      </h2>

      <form className="profile-settings__form" onSubmit={(event) => void save(event)} noValidate data-testid="profile-form">
        <section aria-labelledby={`${ids}-avatar-heading`} className="profile-settings__section" data-testid="profile-avatar-section">
          <h3 id={`${ids}-avatar-heading`} className="profile-settings__section-heading">
            Avatar
          </h3>
          <div className="profile-settings__photo-row">
            <button
              type="button"
              className="profile-settings__photo"
              aria-label="Change photo"
              aria-describedby={photoHintId}
              onClick={() => fileInputRef.current?.click()}
              disabled={saving || decoding}
              data-testid="avatar-choose"
            >
              {selected && crop ? (
                <span className="profile-crop__frame" role="img" aria-label="Preview of your new avatar" data-testid="avatar-crop-preview">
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
                </span>
              ) : (
                <ProfileAvatar
                  avatarUrl={shownUrl}
                  size="large"
                  label={shownUrl ? "Your current avatar" : "Your default avatar, the RPS ARENA logo"}
                  onError={() => {
                    // Most likely an expired signed URL: show the default avatar and fetch a fresh URL (once per URL).
                    store.markBroken(shownUrl);
                    reload();
                  }}
                />
              )}
              <CameraBadge />
            </button>
            <input
              ref={fileInputRef}
              id={fileInputId}
              type="file"
              accept={AVATAR_ACCEPT}
              className="profile-settings__file"
              onChange={(event) => void chooseFile(event)}
              disabled={saving || decoding}
              tabIndex={-1}
              aria-hidden="true"
              data-testid="avatar-file-input"
            />
            <div className="profile-settings__photo-text">
              <p className="profile-settings__photo-title">Change photo</p>
              {/* Announced: after choosing a photo it says that the preview is not saved yet. */}
              <p role="status" className="profile-settings__photo-guide" data-testid="avatar-notice">
                {decoding
                  ? "Opening photo…"
                  : selected
                    ? "New photo selected. It is not saved yet."
                    : "Click the avatar to choose a new photo."}
              </p>
            </div>
            <p id={photoHintId} className="profile-settings__hint profile-settings__photo-hint">
              JPEG, PNG, WebP or HEIC. Large photos are resized and cropped to a square.
            </p>
          </div>
          {photoError ? (
            <p role="alert" className="online-error" data-testid="avatar-notice-error">
              {photoError}
            </p>
          ) : null}
        </section>

        <div className="profile-settings__section">
          {/* The section heading is the field's label: one visible "Display Name", not two. */}
          <h3 className="profile-settings__section-heading">
            <label htmlFor={nameInputId}>Display Name</label>
          </h3>
          <div className="profile-settings__name">
            <input
              ref={nameInputRef}
              id={nameInputId}
              value={draftValue}
              onChange={(event) => {
                setDraft(event.target.value);
                setNameInvalid(false);
                setNotice(null);
              }}
              readOnly={saving}
              autoComplete="nickname"
              spellCheck={false}
              maxLength={80}
              aria-invalid={showNameError}
              aria-describedby={nameDescribedBy}
              className="profile-settings__input"
              data-testid="display-name-input"
            />
            <p id={nameHintId} className="profile-settings__hint profile-settings__name-hint">
              <span>
                {DISPLAY_NAME_MIN_CODE_POINTS}–{DISPLAY_NAME_MAX_CODE_POINTS} characters. Other players see this name.
              </span>{" "}
              <span className="profile-settings__count" data-testid="display-name-count">
                {length} / {DISPLAY_NAME_MAX_CODE_POINTS}
              </span>
            </p>
            {showNameError ? (
              <p id={nameErrorId} role="alert" className="profile-settings__field-error" data-testid="display-name-error">
                {profileErrorMessage("INVALID_DISPLAY_NAME")}
              </p>
            ) : null}
          </div>
        </div>

        <div className="profile-settings__footer">
          {/* Progress and success are announced politely, errors interrupt. The status region is always rendered so
              screen readers pick up changes reliably. */}
          <p role="status" className={`profile-settings__status profile-settings__status--${notice?.kind ?? "idle"}`} data-testid="profile-notice">
            {notice && notice.kind !== "error" ? notice.text : ""}
          </p>
          {notice?.kind === "error" ? (
            <p role="alert" className="online-error" data-testid="profile-notice-error">
              {notice.text}
            </p>
          ) : null}
          <div className="profile-settings__actions">
            <BackButton />
            <button
              type="submit"
              className="profile-settings__action profile-settings__action--save"
              disabled={!changed || saving || decoding}
              data-testid="profile-save"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}

/** Shows that the avatar can be changed. Decorative: the button around it carries the name. */
function CameraBadge() {
  return (
    <span className="profile-settings__camera" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d="M4 7.5h3.2L9 5h6l1.8 2.5H20A1.5 1.5 0 0 1 21.5 9v9a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 18V9A1.5 1.5 0 0 1 4 7.5Z" />
        <circle cx="12" cy="13" r="3.5" />
      </svg>
    </span>
  );
}

/** Back to the Lobby, as plain navigation (see BackToLobby); unsaved edits are dropped. */
function BackButton() {
  return (
    <Link href="/online" className="profile-settings__action profile-settings__action--back" data-testid="profile-back-to-lobby">
      Back
    </Link>
  );
}

/**
 * Desktop Profile Settings page width (34rem → up to 74rem). See ProfileWidePageStyle.
 */
export const PROFILE_WIDE_PAGE_CSS =
  "@media (min-width: 1024px) { .online-page:has(> .profile-settings) { width: min(100%, 83vw, 74rem); } }";

/**
 * Page-level width rule for Profile Settings, owned by this component. With Cache Components, BACK TO LOBBY keeps this
 * route in the DOM hidden by Activity (display: none), and the hidden card would still match the `:has()` selector and
 * widen the Lobby. The callback ref disables the stylesheet while hidden and re-enables it when shown (Next.js
 * "Preserving UI state" guide, Global styles). Rendered on the server too, so the first paint is already wide.
 */
function ProfileWidePageStyle() {
  return (
    <style
      data-testid="profile-wide-page-style"
      ref={(style) => {
        if (!style) return;
        style.media = "";
        return () => {
          style.media = "not all";
        };
      }}
    >
      {PROFILE_WIDE_PAGE_CSS}
    </style>
  );
}
