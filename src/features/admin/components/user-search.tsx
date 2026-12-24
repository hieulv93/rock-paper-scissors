"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { ADMIN_USERS_PATH, MAX_USER_SEARCH, normalizeUserSearch, usersPath } from "../admin-users";

export const SEARCH_DELAY_MS = 300;

/**
 * Search by e-mail. Typing waits a moment, then replaces the URL (`?q=`), which renders only this page again on the
 * server: no full reload, no extra history entry, and the results come from the same Admin-checked database function.
 * Enter searches at once. Without JavaScript the form still works as an ordinary GET request.
 */
export function UserSearch({ initial }: { initial: string }) {
  const router = useRouter();
  const id = useId();
  const [value, setValue] = useState(initial);
  // The search last sent from here, and the URL's search at the last render. When the URL's search changes to something
  // this box did not send (a link, e.g. the sidebar), the box follows it; its own results never overwrite typing.
  const [sent, setSent] = useState(initial);
  const [seenInitial, setSeenInitial] = useState(initial);
  // Earlier searches from this box that a newer one replaced before its result arrived. The router drops a replaced
  // navigation that is still pending, but one already settled can still be committing; its late result is ignored.
  const [superseded, setSuperseded] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  if (initial !== seenInitial) {
    setSeenInitial(initial);
    if (initial === sent) {
      if (superseded.length > 0) setSuperseded([]); // the latest result: nothing earlier can arrive any more
    } else if (!superseded.includes(initial)) {
      setSent(initial);
      setValue(initial);
      setSuperseded([]);
    }
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  function search(raw: string) {
    clearTimeout(timer.current);
    const q = normalizeUserSearch(raw);
    if (q === sent) return;
    if (sent !== seenInitial) setSuperseded((earlier) => [...earlier, sent]); // its result has not arrived yet
    setSent(q);
    startTransition(() => router.replace(usersPath({ search: q }), { scroll: false }));
  }

  return (
    <form
      role="search"
      action={ADMIN_USERS_PATH}
      method="get"
      className="admin-search"
      onSubmit={(event) => {
        event.preventDefault();
        search(value);
      }}
    >
      <label htmlFor={id} className="admin-search__label">
        Search by email
      </label>
      <div className="admin-search__row">
        <input
          id={id}
          type="search"
          name="q"
          value={value}
          maxLength={MAX_USER_SEARCH}
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. name@example.com"
          className="admin-search__input"
          onChange={(event) => {
            const next = event.target.value;
            setValue(next);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => search(next), SEARCH_DELAY_MS);
          }}
        />
        <span className="admin-search__status" aria-live="polite" data-testid="admin-search-status">
          {pending ? "Searching…" : ""}
        </span>
      </div>
    </form>
  );
}
