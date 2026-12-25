/**
 * Public legal / information pages (Privacy Policy, Terms of Service, Data Deletion Instructions). Single source for
 * their paths, the production origin used in canonical URLs, the support address and the deletion-request mail link.
 * Web owns this content; other clients (the Android app) open these public URLs instead of keeping a copy.
 */
export const SITE_ORIGIN = "https://rpsarenaonline.com";

export const PRIVACY_POLICY_PATH = "/privacy-policy";
export const DATA_DELETION_PATH = "/data-deletion";
export const TERMS_PATH = "/terms";

/** The public pages a search engine may index; the sitemap lists exactly these (Online and Admin are noindex). */
export const INDEXABLE_PATHS = ["/", PRIVACY_POLICY_PATH, TERMS_PATH, DATA_DELETION_PATH] as const;

export const SUPPORT_EMAIL = "support@rpsarenaonline.com";
export const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}`;

export const DELETION_EMAIL_SUBJECT = "Request to Delete My RPS ARENA Account";
export const DELETION_MAILTO = `${SUPPORT_MAILTO}?subject=${encodeURIComponent(DELETION_EMAIL_SUBJECT)}`;

/** Date shown as "Last updated" on the Data Deletion page. Change it whenever its content changes. */
export const LEGAL_LAST_UPDATED = { iso: "2026-12-22", label: "December 22, 2026" } as const;

/** Date shown as "Last updated" on the Privacy Policy. Change it whenever its content changes. */
export const PRIVACY_LAST_UPDATED = { iso: "2026-12-25", label: "December 25, 2026" } as const;

/**
 * Who operates RPS ARENA (PO decision 2026-12-25): an individual operator serving users worldwide, whose personal name
 * and country of residence are not published. No company, address, country or jurisdiction may be added without the PO.
 */
export const OPERATOR_STATEMENT =
  "RPS ARENA is operated by an individual operator serving users worldwide. The operator's personal name and country of residence are not publicly disclosed.";

/** Date shown as "Last updated" on the Terms of Service. Change it whenever its content changes. */
export const TERMS_LAST_UPDATED = { iso: "2026-12-25", label: "December 25, 2026" } as const;

export function canonicalUrl(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}
