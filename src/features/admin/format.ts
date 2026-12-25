import { ADMIN_TIME_ZONE, type AdminRange } from "./admin-range";

/** Vietnamese number style: "1.234", "87,5%". The Admin area is in Vietnamese (PO 2026-12-25). */
const numberFormat = new Intl.NumberFormat("vi-VN");
const oneDecimal = new Intl.NumberFormat("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export function formatCount(value: number): string {
  return numberFormat.format(value);
}

/** A share in percent with one decimal, e.g. "68,2%". */
export function formatPercent(fraction: number): string {
  return `${oneDecimal.format(fraction * 100)}%`;
}

/** completed / (completed + cancelled); a dash when no match has ended in the period. */
export function formatRate(rate: number | null): string {
  return rate === null ? "–" : formatPercent(rate);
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
  switch (unit) {
    case "hour":
      return `${hour}:00`;
    case "day":
      return `${day}/${month}`;
    case "week":
      return `Tuần từ ${day}/${month}`;
    case "month":
      return `Tháng ${Number(month)}/${year}`;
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

/** A database timestamp shown in the dashboard's time zone, in Vietnamese order, e.g. "24/12/2026 15:42:07". */
export function formatAsOf(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "–";
  const part = Object.fromEntries(asOfFormat.formatToParts(date).map((p) => [p.type, p.value]));
  const month = String(MONTHS_EN.indexOf(part.month) + 1).padStart(2, "0");
  return `${part.day.padStart(2, "0")}/${month}/${part.year} ${part.hour}:${part.minute}:${part.second}`;
}

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** How a period reads inside a sentence ("Đăng ký trong 7 ngày gần nhất, tính cả hôm nay."). */
export const PERIOD_DESCRIPTIONS: Record<AdminRange, string> = {
  today: "từ 00:00 hôm nay",
  "7d": "trong 7 ngày gần nhất, tính cả hôm nay",
  "30d": "trong 30 ngày gần nhất, tính cả hôm nay",
  all: "từ bản ghi đầu tiên",
};

const UNIT_LABELS: Record<BucketUnit, string> = { hour: "theo giờ", day: "theo ngày", week: "theo tuần", month: "theo tháng" };

export function unitLabel(unit: BucketUnit): string {
  return UNIT_LABELS[unit];
}
