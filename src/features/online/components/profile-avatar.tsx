"use client";

import Image from "next/image";
import { brandAssets } from "@/features/brand/brand-assets";

/** Rendered width of each size (online.css), so the browser downloads only the resolution it needs. */
const DEFAULT_AVATAR_SIZES = { small: "40px", medium: "56px", large: "128px" } as const;

/**
 * WS-07A.3 avatar: the player's photo (a short-lived signed URL) or, without one, the default avatar: the
 * text-free RPS ARENA Brand Avatar Mark (replaces the circular logo, whose lettering is unreadable at 24 – 32px). This
 * is the only place the default avatar is defined. Decorative by default: the Display Name is always shown next to it.
 * `onError` lets the owner refresh an expired URL; until a new URL arrives the default avatar is shown.
 */
export function ProfileAvatar({
  avatarUrl,
  size = "medium",
  label,
  onError,
}: {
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
      <Image {...brandAssets.avatarMark} alt="" sizes={DEFAULT_AVATAR_SIZES[size]} loading="eager" className="profile-avatar__image" />
    </span>
  );
}
