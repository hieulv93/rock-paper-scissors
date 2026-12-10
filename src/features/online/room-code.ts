/** Shared (client + server) input validation. The database re-validates; these only reject malformed input early. */
const JOIN_CODE = /^[A-HJ-NP-Z2-9]{8}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeJoinCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const code = raw.replace(/[\s-]/g, "").toUpperCase();
  return JOIN_CODE.test(code) ? code : null;
}

export function isRoomId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}

export function isMatchId(raw: unknown): raw is string {
  return typeof raw === "string" && UUID.test(raw);
}
