"use client";

import Link from "next/link";
import { ProfileAvatar } from "./profile-avatar";
import { useSharedProfile } from "./profile-provider";

/**
 * WS-07A.3 entry point in the Online Lobby: the signed-in player's avatar and Display Name with an EDIT PROFILE link to
 * Profile Settings. No email, provider data or RPS User ID. The profile is shared with the other Online screens
 * (ProfileStore), so a change made in Profile Settings is here on return; it is read again when the Lobby is shown and
 * it is no longer recent, just before the signed avatar URL expires, and when the image fails to load. The signed URL
 * lives in memory only. A failed read never blocks the Lobby: the link to Profile Settings stays available.
 */
export function ProfileSummary({ fetchImpl }: { fetchImpl?: typeof fetch } = {}) {
  const { profile, shownAvatarUrl, errorCode, store, reload } = useSharedProfile({ fetchImpl });
  const failed = errorCode !== null;

  return (
    <div className="profile-summary" data-testid="profile-summary" aria-busy={!profile && !failed}>
      {profile ? (
        <ProfileAvatar
          avatarUrl={shownAvatarUrl}
          onError={() => {
            store.markBroken(shownAvatarUrl);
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
      <Link href="/online/profile" className="profile-summary__edit" data-testid="edit-profile">
        Edit profile
      </Link>
    </div>
  );
}
