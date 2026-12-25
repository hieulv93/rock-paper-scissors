"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

/** Reads the dashboard again from the database (the page is rendered per request; nothing is cached). */
export function RefreshButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      className="admin-button"
      onClick={() => startTransition(() => router.refresh())}
      disabled={pending}
      data-testid="admin-refresh"
    >
      {pending ? "Đang làm mới…" : "Làm mới"}
    </button>
  );
}
