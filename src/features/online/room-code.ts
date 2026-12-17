/** Shared (client + server) input validation. The database re-validates; these only reject malformed input early. */
/** 5 digits; 8 characters for rooms created before the numeric codes. */
const JOIN_CODE = /^(?:[0-9]{5}|[A-HJ-NP-Z2-9]{8})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeJoinCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  return JOIN_CODE.test(code) ? code : null;
}

export const ROOM_CODE_LENGTH = 5;

/** What the Join input keeps of typed or pasted text: digits only (a string, so leading zeroes stay), at most 5. */
export function roomCodeDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, ROOM_CODE_LENGTH);
}

export function isRoomId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}

export function isMatchId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}

/** WS-05: a rematch request ID (UUID). */
export function isRematchId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}

/** Quick Match: a search request ID or a pair ID (UUID). */
export function isSearchId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}

/** WS-09: a player's opaque presence key (UUID, lower case). */
export function isPresenceKey(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw) && raw === raw.toLowerCase();
}

/** WS-09: the most connected players one request may ask for (rps_get_online_players enforces the same limit). */
export const PRESENCE_MAX_PLAYERS = 200;

/** WS-05 rematch actions on a completed match. */
export const REMATCH_ACTIONS = ["request", "accept", "decline", "cancel"] as const;
export type RematchAction = (typeof REMATCH_ACTIONS)[number];

export function isRematchAction(raw: unknown): raw is RematchAction {
  return typeof raw === "string" && (REMATCH_ACTIONS as readonly string[]).includes(raw);
}

/** Online MVP Phase 1: the attempt of a timed round; 2 is the replay after nobody played. */
export function isRoundAttempt(raw: unknown): raw is 1 | 2 {
  return raw === 1 || raw === 2;
}

/**
 * Online MVP Phase 1: sent by pages that understand the match clock. A timed match is refused to a page without it, so
 * a tab opened before the release stops instead of showing wrong controls. Compatibility only, not a security check.
 */
export const CLIENT_VERSION_HEADER = "x-rps-client";
export const CLIENT_VERSION = "2";

/** WS-04 Online match formats, chosen by the room creator (PD-01: Online Best of 3; Single Round and Best of 5). */
export const MATCH_FORMATS = ["single", "best_of_3", "best_of_5"] as const;
export type MatchFormat = (typeof MATCH_FORMATS)[number];

export function isMatchFormat(raw: unknown): raw is MatchFormat {
  return typeof raw === "string" && (MATCH_FORMATS as readonly string[]).includes(raw);
}

/**
 * A round number of an Online match: one sequence per match covering Main Rounds (1 – 5) and the Tie-break rounds
 * that follow them (Best of 3: 4, 5, …; Best of 5: 6, 7, …). Tie-break has no round limit, so any positive integer
 * that JSON / JavaScript represents exactly (≤ Number.MAX_SAFE_INTEGER) is accepted; the database stores it as bigint
 * and rejects any round that is not current.
 */
export function isRoundNumber(raw: unknown): raw is number {
  return typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 1;
}
