import type { RpcError } from "@/features/online/rpc-error";
import type { AdminRange } from "./admin-range";

/**
 * Admin Dashboard answer types, their strict parsers and the error mapping. Pure (no I/O); the calls are in
 * admin-api.ts (server only). A malformed answer throws, so it is shown as an error and never as numbers.
 */

export type AdminErrorCode = "FORBIDDEN" | "NOT_INSTALLED" | "SERVER_ERROR";
export type AdminResult<T> = { ok: true; data: T } | { ok: false; code: AdminErrorCode };

export type AdminSourceCounts = { total: number; completed: number; cancelled: number; inProgress: number };

export type AdminSeriesPoint = {
  /** Local (Asia/Ho_Chi_Minh) start of the bucket, `YYYY-MM-DDTHH:MM`. */
  bucket: string;
  newUsers: number;
  matchParticipants: number;
  matchesCreated: number;
  matchesCompleted: number;
  matchesCancelled: number;
};

export type AdminDashboard = {
  range: AdminRange;
  unit: "hour" | "day" | "week" | "month";
  from: string | null;
  generatedAt: string;
  users: { registeredTotal: number; newInPeriod: number; matchParticipantsInPeriod: number };
  matches: {
    total: number;
    completed: number;
    cancelled: number;
    inProgress: number;
    /** completed / (completed + cancelled), 0–1; null when no match has ended. */
    completionRate: number | null;
    decided: number;
    draws: number;
    endReasons: { normal: number; forfeit: number; timeout: number };
    formats: { single: number; best_of_3: number; best_of_5: number };
    bySource: { private_room: AdminSourceCounts; quick_match: AdminSourceCounts };
  };
  series: AdminSeriesPoint[];
};

export type AdminLive = {
  generatedAt: string;
  playersInPlay: number;
  rooms: { waiting: number; full: number; overdue: number };
  matches: { ready: number; inProgress: number; untimed: number };
  quickMatch: { searching: number; paired: number };
};

const UNITS = ["hour", "day", "week", "month"] as const;

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A count from the database: a finite, non-negative number, or the answer is treated as malformed. */
function count(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw new TypeError("count");
  return value;
}

function counts<K extends string>(value: unknown, keys: readonly K[]): Record<K, number> {
  if (!isObject(value)) throw new TypeError("object");
  return Object.fromEntries(keys.map((key) => [key, count(value[key])])) as Record<K, number>;
}

/** A source the period has no match of is absent from the database answer: it is all zeros. */
function sourceCounts(value: unknown): AdminSourceCounts {
  return value === undefined ? { total: 0, completed: 0, cancelled: 0, inProgress: 0 } : counts(value, ["total", "completed", "cancelled", "inProgress"]);
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new TypeError("text");
  return value;
}

export function parseAdminDashboard(raw: unknown, range: AdminRange): AdminDashboard {
  if (!isObject(raw) || raw.range !== range || !isObject(raw.matches) || !Array.isArray(raw.series)) throw new TypeError("shape");
  const unit = UNITS.find((u) => u === raw.unit);
  if (!unit) throw new TypeError("unit");
  const m = raw.matches;
  const rate = m.completionRate;
  if (rate !== null && (typeof rate !== "number" || rate < 0 || rate > 1)) throw new TypeError("rate");
  const bySource = isObject(m.bySource) ? m.bySource : {};
  return {
    range,
    unit,
    from: raw.from === null ? null : text(raw.from),
    generatedAt: text(raw.generatedAt),
    users: counts(raw.users, ["registeredTotal", "newInPeriod", "matchParticipantsInPeriod"]),
    matches: {
      ...counts(m, ["total", "completed", "cancelled", "inProgress", "decided", "draws"]),
      completionRate: rate,
      endReasons: counts(m.endReasons, ["normal", "forfeit", "timeout"]),
      formats: counts(m.formats, ["single", "best_of_3", "best_of_5"]),
      bySource: { private_room: sourceCounts(bySource.private_room), quick_match: sourceCounts(bySource.quick_match) },
    },
    series: raw.series.map((point) => {
      if (!isObject(point)) throw new TypeError("point");
      return {
        bucket: text(point.bucket),
        ...counts(point, ["newUsers", "matchParticipants", "matchesCreated", "matchesCompleted", "matchesCancelled"]),
      };
    }),
  };
}

export function parseAdminLive(raw: unknown): AdminLive {
  if (!isObject(raw)) throw new TypeError("shape");
  return {
    generatedAt: text(raw.generatedAt),
    playersInPlay: count(raw.playersInPlay),
    rooms: counts(raw.rooms, ["waiting", "full", "overdue"]),
    matches: counts(raw.matches, ["ready", "inProgress", "untimed"]),
    quickMatch: counts(raw.quickMatch, ["searching", "paired"]),
  };
}

/**
 * ADMIN_REQUIRED (not an Admin, including no valid RPS identity) and a missing EXECUTE grant (a guest) are FORBIDDEN;
 * a function the API layer does not know (PGRST202: the migration is not applied) is NOT_INSTALLED. Anything else is a
 * SERVER_ERROR and is logged without details, hints or identifiers.
 */
export function classifyAdminError(fn: string, error: RpcError): AdminErrorCode {
  const message = (error.message ?? "").trim();
  if (message === "ADMIN_REQUIRED") return "FORBIDDEN";
  if (error.code === "42501" && message.startsWith(`permission denied for function ${fn}`)) return "FORBIDDEN";
  if (error.code === "PGRST202") return "NOT_INSTALLED";
  return "SERVER_ERROR";
}

// ----- User directory (F-03, migration 20261229000000_admin_user_directory.sql) -----

export type AdminUserRow = {
  rpsUserId: string;
  /** The e-mail of the user's earliest linked identity that has one; null when none has an e-mail. */
  email: string | null;
  registeredAt: string;
};

export type AdminUserPage = { search: string; limit: number; offset: number; total: number; users: AdminUserRow[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page must be the one that was asked for, and every row exactly the three directory fields. */
export function parseAdminUserPage(raw: unknown, asked: { limit: number; offset: number }): AdminUserPage {
  if (!isObject(raw) || !Array.isArray(raw.users) || typeof raw.search !== "string") throw new TypeError("shape");
  if (raw.limit !== asked.limit || raw.offset !== asked.offset) throw new TypeError("page");
  const total = count(raw.total);
  if (raw.users.length > asked.limit) throw new TypeError("limit");
  return {
    search: raw.search,
    limit: asked.limit,
    offset: asked.offset,
    total,
    users: raw.users.map((row) => {
      if (!isObject(row) || typeof row.rpsUserId !== "string" || !UUID.test(row.rpsUserId)) throw new TypeError("row");
      if (row.email !== null && typeof row.email !== "string") throw new TypeError("email");
      return { rpsUserId: row.rpsUserId, email: row.email, registeredAt: text(row.registeredAt) };
    }),
  };
}
