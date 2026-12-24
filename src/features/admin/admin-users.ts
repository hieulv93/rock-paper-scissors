/** Admin user directory (F-03): page size, search normalisation and URLs. Pure; shared by the server and the browser. */

export const ADMIN_USERS_PATH = "/admin/users";

/** Rows per page. The database refuses more than 50. */
export const USERS_PAGE_SIZE = 25;

/** The longest search the database accepts (the longest possible e-mail address). */
export const MAX_USER_SEARCH = 254;

const MAX_PAGE = 100_000;

/** Trimmed (any surrounding whitespace) and at most 254 characters; anything that is not text is an empty search. */
export function normalizeUserSearch(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.trim().slice(0, MAX_USER_SEARCH).trim();
}

/** A page number from the URL: a whole number from 1; anything else is page 1. */
export function parseUserPage(raw: unknown): number {
  if (typeof raw !== "string" || !/^\d{1,6}$/.test(raw)) return 1;
  const page = Number(raw);
  return page >= 1 && page <= MAX_PAGE ? page : 1;
}

export function usersPath({ search = "", page = 1 }: { search?: string; page?: number }): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `${ADMIN_USERS_PATH}?${query}` : ADMIN_USERS_PATH;
}
