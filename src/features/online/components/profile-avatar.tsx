"use client";

import { displayNameInitial } from "../avatar-client";

/**
 * WS-07A.3 avatar: the player's photo (a short-lived signed URL) or, without one, the approved default avatar (PO
 * decision D6): a neutral circle with the first character of the Display Name. No artwork. Decorative by default: the
 * Display Name is always shown next to it. `onError` lets the owner refresh an expired URL; until a new URL arrives the
 * default avatar is shown.
 */
export function ProfileAvatar({
  displayName,
  avatarUrl,
  size = "medium",
  label,
  onError,
}: {
  displayName: string;
  avatarUrl: string | null;
  size?: "small" | "medium" | "large";
  /** Accessible name when the avatar is not decorative (e.g. "Your current avatar"). */
  label?: string;
  onError?: () => void;
}) {
  const className = `profile-avatar profile-avatar--${size}`;
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };

  if (avatarUrl) {
    return (
      <span className={className} {...a11y} data-testid="profile-avatar" data-avatar="photo">
        {/* Plain <img>: a private, short-lived signed Storage URL that must not be proxied or cached by next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={avatarUrl} alt="" className="profile-avatar__image" onError={onError} />
      </span>
    );
  }

  return (
    <span className={className} {...a11y} data-testid="profile-avatar" data-avatar="default">
      <span className="profile-avatar__initial">{displayNameInitial(displayName)}</span>
    </span>
  );
}
