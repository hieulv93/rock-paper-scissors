/**
 * Admin Dashboard platform perspectives (PO request 2026-12-25): Overall | Web | Android.
 *
 * No table or function records the platform a record came from: Web and the Android app sign in to the same Supabase
 * project and call the same database functions with the player's own session. So only Overall can show figures; Web and
 * Android show an honest "not available" state instead of numbers, and no record is guessed, split or excluded.
 */
export const ADMIN_PLATFORMS = ["overall", "web", "android"] as const;

export type AdminPlatform = (typeof ADMIN_PLATFORMS)[number];

export const DEFAULT_ADMIN_PLATFORM: AdminPlatform = "overall";

export const ADMIN_PLATFORM_LABELS: Record<AdminPlatform, string> = {
  overall: "Overall",
  web: "Web",
  android: "Android",
};

export const ADMIN_PLATFORM_DESCRIPTIONS: Record<AdminPlatform, string> = {
  overall: "All platforms combined",
  web: "Web only",
  android: "Android app only",
};

/** Platforms whose records can be told apart today. Only Overall: no record carries a platform. */
export function isPlatformAvailable(platform: AdminPlatform): boolean {
  return platform === "overall";
}

/** Unknown, repeated or missing values fall back to Overall. */
export function parseAdminPlatform(raw: unknown): AdminPlatform {
  return ADMIN_PLATFORMS.find((platform) => platform === raw) ?? DEFAULT_ADMIN_PLATFORM;
}
