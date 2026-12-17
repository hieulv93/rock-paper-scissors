import "server-only";

import { toOnlineErrorCode, type OnlineErrorCode } from "./errors";

/** The parts of a PostgREST / Postgres error the server reads. Details and hints are never read or logged. */
export type RpcError = { code?: string | null; message?: string | null };

const INSUFFICIENT_PRIVILEGE = "42501";

/**
 * Maps a database error from the RPC `fn` to an application error code.
 *
 * Only the specific privilege error a guest gets — no EXECUTE grant on the called function itself, reported by Postgres
 * as "permission denied for function <fn>" — means "not signed in". Every other 42501 (a permission failure inside the
 * function, a row-level security violation, a missing table privilege) is a server problem: it is reported as
 * SERVER_ERROR, never as an ended session. Raised application codes keep their existing mapping.
 */
export function classifyRpcError(fn: string, error: RpcError): OnlineErrorCode {
  if (error.code === INSUFFICIENT_PRIVILEGE) {
    const message = (error.message ?? "").trim();
    const denied = /^permission denied for function (?:public\.)?(\S+)$/.exec(message);
    return denied?.[1] === fn ? "NOT_AUTHENTICATED" : "SERVER_ERROR";
  }
  return toOnlineErrorCode(error.message);
}

const MAX_LOGGED_MESSAGE = 200;

/**
 * Removes anything credential-like or personal from a database message before it is logged: JWTs, bearer values,
 * long opaque tokens, e-mail addresses and UUIDs (internal identifiers). Control characters are flattened and the
 * result is truncated.
 */
export function sanitizeDbMessage(message: string | null | undefined): string {
  const flat = String(message ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\beyJ[\w-]*\.[\w-]*\.[\w-]*/g, "<token>")
    .replace(/\bbearer\s+\S+/gi, "Bearer <redacted>")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    // Opaque tokens mix letters and digits; long snake_case identifiers (policy and function names) are kept.
    .replace(/\b(?=[\w\-+/=]*\d)(?=[\w\-+/=]*[A-Za-z])[\w\-+/=]{32,}/g, "<token>")
    .trim();
  return flat.length > MAX_LOGGED_MESSAGE ? `${flat.slice(0, MAX_LOGGED_MESSAGE)}…` : flat;
}

/**
 * Server-side diagnostics for RPC failures that are not an expected application outcome: every privilege error (42501,
 * including the guest case), every error that maps to SERVER_ERROR, and every RATE_LIMITED, a possible sign of
 * abuse. Logs only the function name, SQLSTATE, the
 * resulting application code and the sanitized message — never arguments, request data, tokens or headers. Raised
 * application codes (ROOM_FULL, INVALID_DISPLAY_NAME, …) are expected outcomes and are not logged. Never throws.
 */
export function logRpcFailure(fn: string, error: RpcError, code: OnlineErrorCode): void {
  if (error.code !== INSUFFICIENT_PRIVILEGE && code !== "SERVER_ERROR" && code !== "RATE_LIMITED") return;
  try {
    const line =
      `[online-rpc] ${fn} failed: sqlstate=${sanitizeDbMessage(error.code) || "none"} code=${code}` +
      ` message="${sanitizeDbMessage(error.message)}"`;
    if (code === "SERVER_ERROR") console.error(line);
    else console.warn(line);
  } catch {
    // Diagnostics must never turn into a request failure.
  }
}
