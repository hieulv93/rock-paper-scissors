import { ADMIN_TIME_ZONE, type AdminRange } from "./admin-range";

const numberFormat = new Intl.NumberFormat("en-US");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatCount(value: number): string {
  return numberFormat.format(value);
}

/** completed / (completed + cancelled); a dash when no match has ended in the period. */
export function formatRate(rate: number | null): string {
  return rate === null ? "–" : `${(rate * 100).toFixed(1)}%`;
}

export type BucketUnit = "hour" | "day" | "week" | "month";

/**
 * Label of a series bucket. The database already sends the LOCAL (Asia/Ho_Chi_Minh) start as `YYYY-MM-DDTHH:MM`,
 * so it is read as text and never converted again by the browser or server time zone.
 */
export function bucketLabel(bucket: string, unit: BucketUnit): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(bucket);
  if (!match) return bucket;
  const [, year, month, day, hour] = match;
  const monthName = MONTHS[Number(month) - 1] ?? month;
  switch (unit) {
    case "hour":
      return `${hour}:00`;
    case "day":
      return `${Number(day)} ${monthName}`;
    case "week":
      return `Week of ${Number(day)} ${monthName}`;
    case "month":
      return `${monthName} ${year}`;
  }
}

const asOfFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: ADMIN_TIME_ZONE,
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/** A database timestamp shown in the dashboard's time zone, e.g. "24 Dec 2026, 15:42:07". */
export function formatAsOf(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "–" : asOfFormat.format(date);
}

export const PERIOD_DESCRIPTIONS: Record<AdminRange, string> = {
  today: "since 00:00 today",
  "7d": "the last 7 days, today included",
  "30d": "the last 30 days, today included",
  all: "since the first record",
};

const UNIT_LABELS: Record<BucketUnit, string> = { hour: "per hour", day: "per day", week: "per week", month: "per month" };

export function unitLabel(unit: BucketUnit): string {
  return UNIT_LABELS[unit];
}
