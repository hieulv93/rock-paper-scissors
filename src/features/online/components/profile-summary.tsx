"use client";

import { useOnlinePresence } from "./presence-provider";
import { ProfileAvatar } from "./profile-avatar";
import { useSharedProfile } from "./profile-provider";

const CONNECTION = {
  idle: "Connecting…",
  connecting: "Connecting…",
  connected: "Online",
  reconnecting: "Reconnecting…",
  unavailable: "Status unavailable",
} as const;

/**
 * The signed-in player in the Online Lobby: avatar, Display Name and whether other players see them online. No email,
 * provider data or RPS User ID. The profile is shared with the other Online screens (ProfileStore), so a change made in
 * Profile Settings is here on return; it is read again when the Lobby is shown and it is no longer recent, just before the
 * signed avatar URL expires, and when the image fails to load. The signed URL lives in memory only. A failed read never
 * blocks the Lobby.
 */
export function ProfileSummary({ fetchImpl }: { fetchImpl?: typeof fetch } = {}) {
  const { profile, shownAvatarUrl, errorCode, store, reload } = useSharedProfile({ fetchImpl });
  const { status } = useOnlinePresence();
  const failed = errorCode !== null;

  return (
    <div className="profile-summary" data-testid="profile-summary" data-presence={status} aria-busy={!profile && !failed}>
      <span className="profile-summary__avatar">
        {profile ? (
          <ProfileAvatar
            avatarUrl={shownAvatarUrl}
            size="large"
            onError={() => {
              store.markBroken(shownAvatarUrl);
              reload();
            }}
          />
        ) : (
          <span className="profile-avatar profile-avatar--large profile-avatar--placeholder" aria-hidden="true" />
        )}
        <span className="profile-summary__dot" aria-hidden="true" />
      </span>
      <div className="profile-summary__text">
        <p className="profile-summary__name" data-testid="profile-summary-name">
          {profile ? (
            <span className="profile-summary__display-name">{profile.displayName}</span>
          ) : (
            <span className="profile-summary__label">
              {failed ? "Your profile could not be loaded." : "Loading profile…"}
            </span>
          )}
        </p>
        <p className="profile-summary__status" data-testid="profile-summary-status">
          {CONNECTION[status]}
        </p>
      </div>
    </div>
  );
}
