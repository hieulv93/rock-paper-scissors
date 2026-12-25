/**
 * Public legal / information pages (Privacy Policy, Terms of Service, Data Deletion Instructions). Single source for
 * their paths, the production origin used in canonical URLs, the support address and the deletion-request mail link.
 * Web owns this content; other clients (the Android app) open these public URLs instead of keeping a copy.
 */
export const SITE_ORIGIN = "https://rpsarenaonline.com";

export const PRIVACY_POLICY_PATH = "/privacy-policy";
export const DATA_DELETION_PATH = "/data-deletion";
export const TERMS_PATH = "/terms";

export const SUPPORT_EMAIL = "support@rpsarenaonline.com";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;

export const DELETION_EMAIL_SUBJECT = "Request to Delete My RPS ARENA Account";
export const DELETION_MAILTO = `${SUPPORT_MAILTO}?subject=${encodeURIComponent(DELETION_EMAIL_SUBJECT)}`;

/** Date shown as "Last updated" on the Privacy Policy and Data Deletion pages. Change it whenever their content changes. */
export const LEGAL_LAST_UPDATED = { iso: "2026-12-22", label: "December 22, 2026" } as const;

/** Date shown as "Last updated" on the Terms of Service. Change it whenever its content changes. */
export const TERMS_LAST_UPDATED = { iso: "2026-12-25", label: "December 25, 2026" } as const;

export function canonicalUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}
