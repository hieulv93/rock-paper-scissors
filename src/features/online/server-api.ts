import "server-only";

import type { Move } from "@/features/game/types/domain";
import type { ServerSupabase } from "./supabase/server";
import { toOnlineErrorCode, type OnlineErrorCode } from "./errors";

export { isMatchId, isRoomId, normalizeJoinCode } from "./room-code";

/**
 * Thin, server-only wrappers around the WS-01/WS-02 database functions. All identity, membership and room rules are
 * enforced inside those SECURITY DEFINER functions using the caller's validated session (auth.uid()); nothing here
 * accepts a client-supplied user, player or seat identifier.
 */

export type RoomMemberView = {
  seat: 1 | 2;
  isViewer: boolean;
  joinedAt: string;
};

export type RoomStateView = {
  roomId: string;
  joinCode: string;
  status: "waiting" | "full";
  stateVersion: number;
  createdAt: string;
  updatedAt: string;
  viewerSeat: 1 | 2;
  members: RoomMemberView[];
};

export type OnlineResult<T> = { ok: true; data: T } | { ok: false; code: OnlineErrorCode };

export type MatchPlayerView = {
  seat: 1 | 2;
  isViewer: boolean;
};

export type MatchStateView = {
  matchId: string;
  sourceType: "private_room" | "quick_match" | "direct_challenge";
  roomId: string | null;
  status: "ready" | "in_progress" | "completed";
  stateVersion: number;
  viewerSeat: 1 | 2;
  players: MatchPlayerView[];
  viewerMoveSubmitted: boolean;
  /** WS-03C: the viewer's OWN move (never the opponent's); absent before the WS-03C migration. */
  viewerMove?: Move | null;
  opponentMoveSubmitted: boolean;
  /** Both moves, present only once the match is completed. */
  moves: Array<{ seat: 1 | 2; move: Move }> | null;
  winnerSeat: 1 | 2 | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

async function callRpc<T>(
  supabase: ServerSupabase,
  fn: string,
  args?: Record<string, unknown>,
): Promise<OnlineResult<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    // Guests hold no EXECUTE grant on these functions: Postgres "insufficient privilege" means not signed in.
    if (error.code === "42501") return { ok: false, code: "NOT_AUTHENTICATED" };
    return { ok: false, code: toOnlineErrorCode(error.message) };
  }
  return { ok: true, data: data as T };
}

/** Called once after OAuth code exchange: maps the provider identity to the stable RPS User ID (PD-12 checks). */
export function resolveRpsIdentity(supabase: ServerSupabase) {
  return callRpc<string>(supabase, "rps_resolve_identity");
}

/** Read-only lookup of the caller's RPS User ID; never creates or links identities. */
export function getCurrentRpsUserId(supabase: ServerSupabase) {
  return callRpc<string | null>(supabase, "rps_current_user_id");
}

export function createPrivateRoom(supabase: ServerSupabase) {
  return callRpc<RoomStateView>(supabase, "rps_create_private_room");
}

export function joinPrivateRoom(supabase: ServerSupabase, code: string) {
  return callRpc<RoomStateView>(supabase, "rps_join_private_room", { p_code: code });
}

export function getRoomState(supabase: ServerSupabase, roomId: string) {
  return callRpc<RoomStateView>(supabase, "rps_get_room_state", { p_room_id: roomId });
}

/** WS-03A: start, or idempotently retrieve, the active match of a full Private Room the caller belongs to. */
export function startOnlineMatch(supabase: ServerSupabase, roomId: string) {
  return callRpc<MatchStateView>(supabase, "rps_start_match", { p_room_id: roomId });
}

/** WS-03A: participant-only, viewer-specific match state; moves are returned only once the match is completed. */
export function getOnlineMatchState(supabase: ServerSupabase, matchId: string) {
  return callRpc<MatchStateView>(supabase, "rps_get_match_state", { p_match_id: matchId });
}

/**
 * WS-03B: submit the caller's one hidden move. Only the match ID and move are sent; the participant and seat are
 * derived from the session inside the database. Returns the same viewer-specific state as getOnlineMatchState.
 */
export function submitOnlineMove(supabase: ServerSupabase, matchId: string, move: Move) {
  return callRpc<MatchStateView>(supabase, "rps_submit_move", { p_match_id: matchId, p_move: move });
}

/**
 * WS-03C: member-only read of the room's latest match (active or completed), or null when none exists yet. Used on
 * (re-)entry so a player recovers the existing match instead of starting a new one.
 */
export function getRoomMatch(supabase: ServerSupabase, roomId: string) {
  return callRpc<MatchStateView | null>(supabase, "rps_get_room_match", { p_room_id: roomId });
}
