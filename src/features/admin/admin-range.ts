/** Admin Dashboard periods (PO 2026-12-24). Counted in Asia/Ho_Chi_Minh by the database; only these values are sent. */
export const ADMIN_RANGES = ["today", "7d", "30d", "all"] as const;

export type AdminRange = (typeof ADMIN_RANGES)[number];

export const DEFAULT_ADMIN_RANGE: AdminRange = "7d";

export const ADMIN_RANGE_LABELS: Record<AdminRange, string> = {
  today: "Hôm nay",
  "7d": "7 ngày",
  "30d": "30 ngày",
  all: "Toàn thời gian",
};

/** Unknown, repeated or missing values fall back to the default period; nothing else reaches the database. */
export function parseAdminRange(raw: unknown): AdminRange {
  return ADMIN_RANGES.find((range) => range === raw) ?? DEFAULT_ADMIN_RANGE;
}

export const ADMIN_TIME_ZONE = "Asia/Ho_Chi_Minh";
