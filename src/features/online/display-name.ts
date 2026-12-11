/**
 * WS-07A.1 Display Name rules (PO-confirmed). Pure and client-safe: used by the profile API now and by the Profile
 * Settings UI later. The database applies the SAME rules in `public.rps_normalize_display_name` /
 * `public.rps_is_valid_display_name` (migration 20261214000000_ws07a1_profile_foundation.sql); the character lists
 * below are written out explicitly — never `\s` or `\p{…}` — so both sides stay identical. Change them together.
 *
 * Sequence:
 *   1. Reject a non-string value.
 *   2. Reject malformed UTF-16 (a lone surrogate) — R1. JavaScript/API boundary check only: PostgreSQL UTF-8 text
 *      cannot hold a lone surrogate, so it is not a storable-character rule and has no SQL counterpart. Rejecting it
 *      here returns INVALID_DISPLAY_NAME instead of a database error.
 *   3–7. Reject, in the RAW input (before whitespace is collapsed, so a line break is rejected rather than turned into
 *      a space): control characters (U+0000–U+001F, U+007F–U+009F; includes tab, LF, CR, VT, FF and NEL), line and
 *      paragraph separators U+2028/U+2029, bidi controls U+202A–U+202E, bidi isolates U+2066–U+2069 and zero-width
 *      space U+200B. U+0000 is listed here only because PostgreSQL text cannot contain it at all (the SQL list starts
 *      at U+0001). Zero Width Joiner U+200D stays allowed for emoji sequences.
 *   8. Normalize to Unicode NFC.
 *   9. Collapse every run of the whitespace set below into one U+0020, then trim.
 *  10–11. Count Unicode code points (not UTF-16 code units) and accept 3–20.
 *
 * Duplicate Display Names are allowed: a Display Name is never an identifier or an authorization key.
 */

export const DISPLAY_NAME_MIN_CODE_POINTS = 3;
export const DISPLAY_NAME_MAX_CODE_POINTS = 20;

/** Steps 3–7. Every listed character is in the BMP, so a non-`u` character class is exact. */
const REJECTED_CHARACTERS = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069\u200B]/;

/** Step 9: the supported whitespace set (JavaScript `\s` without the control and line-break characters). */
const WHITESPACE_RUNS = /[\u0020\u00A0\u1680\u2000-\u200A\u202F\u205F\u3000\uFEFF]+/g;

/** Unicode code points: iterates by code point, so a surrogate pair (emoji, supplementary character) counts as 1. */
export function countCodePoints(value: string): number {
  return Array.from(value).length;
}

/**
 * Steps 2–9: the canonical form of a Display Name, or null when the input contains a lone surrogate or a rejected
 * character. Does not check the length.
 */
export function normalizeDisplayName(input: string): string | null {
  if (!input.isWellFormed()) return null;
  if (REJECTED_CHARACTERS.test(input)) return null;
  const collapsed = input.normalize("NFC").replace(WHITESPACE_RUNS, " ");
  return collapsed.replace(/^ | $/g, "");
}

export type DisplayNameValidation = { ok: true; value: string } | { ok: false };

/** The full rule (steps 1–11). On success `value` is the canonical name to store. */
export function validateDisplayName(input: unknown): DisplayNameValidation {
  if (typeof input !== "string") return { ok: false };
  const value = normalizeDisplayName(input);
  if (value === null) return { ok: false };
  const length = countCodePoints(value);
  if (length < DISPLAY_NAME_MIN_CODE_POINTS || length > DISPLAY_NAME_MAX_CODE_POINTS) return { ok: false };
  return { ok: true, value };
}
