"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { avatarRefreshDelay, fetchProfile } from "../avatar-client";
import type { ProfileView } from "../server-api";
import { ProfileAvatar } from "./profile-avatar";

/**
 * WS-07A.3 entry point in the Online Lobby: the signed-in player's avatar and Display Name with an EDIT PROFILE link to
 * Profile Settings. No email, provider data or RPS User ID. The profile is read when the Lobby is shown — on mount and
 * again whenever Next.js shows the preserved route (Effects re-run), so a change made in Profile Settings appears on
 * return — and again just before the signed avatar URL expires or when the image fails to load. The signed URL lives
 * in state only. A failed read never blocks the Lobby: the link to Profile Settings stays available.
 */
export function ProfileSummary({ fetchImpl }: { fetchImpl?: typeof fetch } = {}) {
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [failed, setFailed] = useState(false);
  // The signed URL whose image failed to load (usually expired): the default avatar is shown until a new URL arrives.
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  // Bumped to read the profile again (expired or broken avatar URL); stale responses are ignored.
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => setReloadKey((key) => key + 1), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const result = await fetchProfile(fetchImpl);
      if (cancelled) return;
      if (result.ok) {
        setProfile(result.profile);
        setFailed(false);
        const url = result.profile.avatarUrl;
        setBrokenUrl((broken) => (broken !== null && broken === url ? broken : null));
      } else {
        setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchImpl, reloadKey]);

  useEffect(() => {
    if (!profile) return;
    const delay = avatarRefreshDelay(profile);
    if (delay === null) return;
    const timer = setTimeout(reload, delay);
    return () => clearTimeout(timer);
  }, [profile, reload]);

  return (
    <div className="profile-summary" data-testid="profile-summary" aria-busy={!profile && !failed}>
      {profile ? (
        <ProfileAvatar
          displayName={profile.displayName}
          avatarUrl={profile.avatarUrl && profile.avatarUrl !== brokenUrl ? profile.avatarUrl : null}
          onError={() => {
            setBrokenUrl(profile.avatarUrl);
            reload();
          }}
        />
      ) : (
        <span className="profile-avatar profile-avatar--medium profile-avatar--placeholder" aria-hidden="true" />
      )}
      <p className="profile-summary__name" data-testid="profile-summary-name">
        {profile ? (
          <>
            <span className="profile-summary__label">Playing as</span>{" "}
            <span className="profile-summary__display-name">{profile.displayName}</span>
          </>
        ) : failed ? (
          <span className="profile-summary__label">Your profile could not be loaded.</span>
        ) : (
          <span className="profile-summary__label">Loading profile…</span>
        )}
      </p>
      <Link href="/online/profile" prefetch={false} className="profile-summary__edit" data-testid="edit-profile">
        Edit profile
      </Link>
    </div>
  );
}
