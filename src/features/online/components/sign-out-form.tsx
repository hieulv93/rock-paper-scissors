"use client";

import { useProfileStore } from "./profile-provider";

/** POST /auth/sign-out, a full page load. The shared profile is forgotten at once, before the server answers. */
export function SignOutForm({ className }: { className?: string }) {
  const store = useProfileStore();
  return (
    <form method="post" action="/auth/sign-out" className={className} onSubmit={() => store.clear()}>
      <button type="submit" className="online-button online-button--utility online-button--small" data-testid="sign-out">
        Sign out
      </button>
    </form>
  );
}
