import "server-only";

import type { Move } from "@/features/game/types/domain";
import { isPresenceKey, PRESENCE_MAX_PLAYERS, type MatchFormat, type RematchAction } from "./room-code";
import type { ServerSupabase } from "./supabase/server";
import { lookupAvatarObjectNames } from "./supabase/avatar-lookup";
import { toOnlineErrorCode, type OnlineErrorCode } from "./errors";
import { classifyRpcError, logRpcFailure } from "./rpc-error";
import {
  isAvatarObjectName,
  removeAvatarObjects,
  signAvatarUrl,
  signAvatarUrls,
  uploadAvatarObject,
} from "./avatar-storage";

export {
  isMatchFormat,
  isMatchId,
  isRematchAction,
  isRematchId,
  isRoomId,
  isRoundAttempt,
  isRoundNumber,
  isSearchId,
  normalizeJoinCode,
} from "./room-code";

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
  /** WS-06: "closed" once a player left the room (final). */
  status: "waiting" | "full" | "closed";
  stateVersion: number;
  /** WS-04: the format the room creator chose; the room's match inherits it. Absent before the WS-04 migration. */
  matchFormat?: MatchFormat;
  createdAt: string;
  updatedAt: string;
  /** WS-06: when the room was closed and the seat of the player who left (absent before the WS-06 migration). */
  closedAt?: string | null;
  closedBySeat?: 1 | 2 | null;
  /**
   * Phase 1: why the room closed; only "left" has a leaving seat. Null for rooms closed before Phase 1. Phase 2: the 3
   * minutes after the creation, or after the match, were over.
   */
  closeReason?: "left" | "match_cancelled" | "waiting_expired" | "retention_expired" | null;
  /**
   * Phase 2 room lifecycle, only while it is on and for a room created with it; otherwise the page behaves as before.
   * The page must then ask through the sync route, which shows the server that this player is connected.
   */
  syncRequired?: boolean;
  serverNow?: string;
  /** When the open room closes; null while its match is running. */
  expiresAt?: string | null;
  /** Only with an opponent and before the match. */
  opponentConnection?: "connected" | "reconnecting";
  /** When the opponent loses the seat unless the server hears from them. */
  opponentReconnectBy?: string;
  viewerSeat: 1 | 2;
  members: RoomMemberView[];
};

/** Phase 2: one answer of the room sync. `removed`: the caller was away too long and has lost the seat. */
export type RoomSyncView = { room: RoomStateView | null; match: MatchStateView | null; removed: boolean };

/**
 * Phase 2: what the caller is in now: an open room before its match, or an active match (`roomId` is null for a Quick
 * Match). Quick Match adds a live search, which has only a `requestId`.
 */
export type OnlineActivityView =
  | { kind: "room" | "match"; roomId: string | null; matchId: string | null }
  | { kind: "search"; roomId: null; matchId: null; requestId: string };

/** Quick Match: live while "searching" or "paired"; the others are final. "dropped": did not start the found match in time. */
export type QuickMatchStatus = "searching" | "paired" | "matched" | "cancelled" | "expired" | "dropped";

/** Quick Match: the caller's own search. No user IDs, and nothing about other players except the found opponent. */
export type QuickMatchView = {
  requestId: string;
  status: QuickMatchStatus;
  stateVersion: number;
  createdAt: string;
  /** When the search ends, 3 minutes after it began; a found opponent does not extend it. */
  expiresAt: string;
  serverNow: string;
  /** How often a found opponent did not start, so this player searched on. */
  failedPairs: number;
  /** Only once "matched": both players pressed START MATCH and the match exists. */
  matchId: string | null;
  /** Only while "paired". */
  pair: {
    pairId: string;
    /** Until then both must press START MATCH. */
    startBy: string;
    viewerStarted: boolean;
    opponentStarted: boolean;
    opponent: { displayName: string; avatarUrl: string | null; avatarUrlExpiresAt: string | null };
  } | null;
};

/** The database's answer (server-only): the opponent's opaque avatar key is replaced by a signed URL. */
type QuickMatchRecord = Omit<QuickMatchView, "pair"> & {
  pair:
    | (Omit<NonNullable<QuickMatchView["pair"]>, "opponent"> & { opponent: { displayName: string; avatarKey: string | null } })
    | null;
};

export type OnlineResult<T> = { ok: true; data: T } | { ok: false; code: OnlineErrorCode };

export type MatchPlayerView = {
  seat: 1 | 2;
  isViewer: boolean;
};

/** WS-04 Tie-break: the stage of a match or of a round. */
export type MatchStage = "main" | "tiebreak";

/** WS-04: a resolved round. Both moves are public to both participants once the round is resolved. */
export type MatchRoundView = {
  /** One sequence per match: Main Rounds first, then Tie-break rounds (Best of 3: 1–3, then 4, 5, …). */
  round: number;
  /** Main Round or Tie-break round; absent before the Tie-break migration (then a Main Round). */
  roundType?: MatchStage;
  /** Number within its type (Tie-break round 1, 2, …); absent before the Tie-break migration. */
  typeRound?: number;
  /** Round winner seat; null for a Draw round. */
  winnerSeat: 1 | 2 | null;
  /** Both moves; only the winner's after a timeout. */
  moves: Array<{ seat: 1 | 2; move: Move }>;
  /** Phase 1: the seat that did not play in time and lost the round (only then present). */
  timedOutSeat?: 1 | 2;
};

export type MatchStateView = {
  matchId: string;
  sourceType: "private_room" | "quick_match" | "direct_challenge";
  roomId: string | null;
  /** Phase 1: "cancelled" when nobody played twice in a row; final, without a winner, and never counted. */
  status: "ready" | "in_progress" | "completed" | "cancelled";
  stateVersion: number;
  /** WS-04 multi-round fields; absent before the WS-04 migration (then a Single Round match). */
  matchFormat?: MatchFormat;
  targetWins?: number;
  maxRounds?: number;
  /** The round being played (one sequence across Main Rounds and Tie-break); the last round once completed. */
  currentRound?: number;
  /** Main Rounds or Tie-break; stays "tiebreak" once a match is decided there. Absent before the Tie-break migration. */
  phase?: MatchStage;
  /** Resolved Main Rounds. */
  mainRoundsPlayed?: number;
  /** The Tie-break round being played (the deciding one once completed); null in the Main Rounds. */
  tiebreakRound?: number | null;
  /** Tie-break Draw rounds. */
  tiebreakDraws?: number;
  /** Main Round wins and Draws; the Tie-break winner is the match winnerSeat. */
  seat1Wins?: number;
  seat2Wins?: number;
  draws?: number;
  /** Resolved rounds only, oldest first. */
  rounds?: MatchRoundView[];
  viewerSeat: 1 | 2;
  players: MatchPlayerView[];
  viewerMoveSubmitted: boolean;
  /** The viewer's OWN move for the current round (never the opponent's); absent before the WS-03C migration. */
  viewerMove?: Move | null;
  opponentMoveSubmitted: boolean;
  /** Both moves of the last round, present only once the match is completed. */
  moves: Array<{ seat: 1 | 2; move: Move }> | null;
  /** Match winner seat once completed; null while in progress and for a Single Round Match Draw. */
  winnerSeat: 1 | 2 | null;
  /**
   * WS-06: "forfeit" when a player left the room during the match (the other seat won); "normal" otherwise. Absent
   * before the WS-06 migration (then normal). Phase 1: "timeout" when a player missed two rounds in a row.
   */
  endReason?: "normal" | "forfeit" | "timeout";
  /** WS-06: the seat that left (forfeit only). */
  forfeitedSeat?: 1 | 2 | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  /**
   * Online MVP Phase 1 match clock. Absent for a match without a clock and for a database before Phase 1; the page then
   * behaves as before. `roundAttempt` and `serverNow` come with every timed match, the others only while the clock runs.
   */
  roundAttempt?: 1 | 2;
  serverNow?: string;
  /** The page must ask through the sync route, which applies overdue deadlines. */
  syncRequired?: boolean;
  /** The round accepts moves from here until before `roundDeadlineAt` (database time). */
  roundOpensAt?: string;
  roundDeadlineAt?: string;
  /** Who pressed Next Round for the round that waits to open. */
  viewerReady?: boolean;
  opponentReady?: boolean;
  cancelReason?: "mutual_timeout";
  cancelledAt?: string;
  /** false: the request came too late and was not applied; the rest is the current state. */
  accepted?: boolean;
};

/**
 * WS-05: viewer-relative rematch state of a completed match: its latest rematch request, or `status: "none"`. Contains
 * no user IDs and no moves.
 */
export type RematchStateView = {
  sourceMatchId: string;
  requestId: string | null;
  status: "none" | "pending" | "accepted" | "declined" | "cancelled";
  /** Whether the viewer made the request; null without a request. */
  requestedByViewer: boolean | null;
  /** The match created by an accepted rematch (same room, players, seats and format). */
  newMatchId: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** WS-06: the room was closed (a player left); no rematch is possible. Absent before the WS-06 migration. */
  roomClosed?: boolean;
  /** WS-06: whether the viewer is the player who left; null while the room is open. */
  closedByViewer?: boolean | null;
  /** Phase 2: the room closed because its time after the match was over. */
  roomExpired?: boolean;
  /** Phase 2, while the room lifecycle is on: the result page must send the match sync, which shows it is open. */
  syncRequired?: boolean;
  serverNow?: string;
  roomExpiresAt?: string | null;
  /** The player who asked for the rematch is disconnected; it cannot be accepted until they are back. */
  requesterAway?: boolean;
};

/** WS-06: the caller's room and its latest match (null without one) after leaving. */
export type LeaveRoomView = {
  /** Null for a Quick Match, which has no room. */
  room: RoomStateView | null;
  match: MatchStateView | null;
  /** Phase 1: false when the room has moved on to another match than the page showed; nothing was changed. */
  accepted?: boolean;
};

async function callRpc<T>(
  supabase: ServerSupabase,
  fn: string,
  args?: Record<string, unknown>,
): Promise<OnlineResult<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    // Only a guest's missing EXECUTE grant on `fn` means "not signed in"; any other privilege error is SERVER_ERROR.
    const code = classifyRpcError(fn, error);
    logRpcFailure(fn, error, code);
    return { ok: false, code };
  }
  return { ok: true, data: data as T };
}

/**
 * Like callRpc, for functions added by a migration that may not be applied yet: a function unknown to the API layer
 * (PGRST202) is FEATURE_OFF, an expected answer, instead of a server error.
 */
async function callOptionalRpc<T>(
  supabase: ServerSupabase,
  fn: string,
  args: Record<string, unknown>,
): Promise<OnlineResult<T>> {
  const { data, error } = await supabase.rpc(fn, args);
  if (!error) return { ok: true, data: data as T };
  if (error.code === "PGRST202") return { ok: false, code: "FEATURE_OFF" };
  const code = classifyRpcError(fn, error);
  logRpcFailure(fn, error, code);
  return { ok: false, code };
}

/** Called once after OAuth code exchange: maps the provider identity to the stable RPS User ID (PD-12 checks). */
export function resolveRpsIdentity(supabase: ServerSupabase) {
  return callRpc<string>(supabase, "rps_resolve_identity");
}

/** Read-only lookup of the caller's RPS User ID; never creates or links identities. */
export function getCurrentRpsUserId(supabase: ServerSupabase) {
  return callRpc<string | null>(supabase, "rps_current_user_id");
}

/**
 * WS-04: the creator chooses the match format; the creator is derived from the session. Single Round is sent without
 * the format argument (the database default), so creating a Single Round room works before and after the WS-04
 * migration; Best of 3 / Best of 5 require it.
 */
export function createPrivateRoom(supabase: ServerSupabase, matchFormat: MatchFormat = "single") {
  return callRpc<RoomStateView>(
    supabase,
    "rps_create_private_room",
    matchFormat === "single" ? undefined : { p_match_format: matchFormat },
  );
}

/**
 * A database that limits wrong room codes has to remember them, and a raised error would undo that. It therefore answers
 * a refused code with `{ "error": code }`; without the limit the error is raised as everywhere else.
 */
export async function joinPrivateRoom(supabase: ServerSupabase, code: string): Promise<OnlineResult<RoomStateView>> {
  const result = await callRpc<RoomStateView | { error: string }>(supabase, "rps_join_private_room", { p_code: code });
  return joinedRoom(result);
}

/**
 * PR-07: back into the room in which the caller lost the seat. Room codes are reused, so the database checks that the
 * caller had a seat in exactly this room and that it is open with this code. Without that function the request fails:
 * it must never become a join by the code alone.
 */
export async function rejoinPrivateRoom(supabase: ServerSupabase, roomId: string, code: string): Promise<OnlineResult<RoomStateView>> {
  return joinedRoom(
    await callRpc<RoomStateView | { error: string }>(supabase, "rps_rejoin_private_room", { p_room_id: roomId, p_code: code }),
  );
}

function joinedRoom(result: OnlineResult<RoomStateView | { error: string }>): OnlineResult<RoomStateView> {
  if (!result.ok) return result;
  if (result.data && "error" in result.data) return { ok: false, code: toOnlineErrorCode(result.data.error) };
  return { ok: true, data: result.data };
}

export function getRoomState(supabase: ServerSupabase, roomId: string) {
  return callRpc<RoomStateView>(supabase, "rps_get_room_state", { p_room_id: roomId });
}

/** Phase 2: applies overdue deadlines of the room, records the caller's contact, starts the match when possible. */
export function syncRoom(supabase: ServerSupabase, roomId: string) {
  return callOptionalRpc<RoomSyncView>(supabase, "rps_sync_room", { p_room_id: roomId });
}

/** Phase 2: the caller's room or match for the Lobby. Read-only. */
export function getMyActivity(supabase: ServerSupabase) {
  return callOptionalRpc<{ roomLifecycle: boolean; activity: OnlineActivityView | null }>(supabase, "rps_get_my_activity", {});
}

/** Answers of rps_start_match that also undo what it had recorded or settled in a room with a lifecycle. */
const START_UNDONE = new Set<OnlineErrorCode>(["OPPONENT_AWAY", "ROOM_NOT_FULL", "ROOM_CLOSED"]);

/**
 * WS-03A: start, or idempotently retrieve, the active match of a full Private Room the caller belongs to.
 *
 * Phase 2: pages loaded before the release know only this request. When it is refused, the database also undoes the
 * caller's contact, so two such players could never both count as connected. The room sync then records the contact (and
 * applies what is overdue) for good, and starts the match if both are connected. It only reads while the switch is off.
 */
export async function startOnlineMatch(supabase: ServerSupabase, roomId: string): Promise<OnlineResult<MatchStateView>> {
  const started = await callRpc<MatchStateView>(supabase, "rps_start_match", { p_room_id: roomId });
  if (started.ok || !START_UNDONE.has(started.code)) return started;
  const synced = await syncRoom(supabase, roomId);
  if (!synced.ok) return started;
  if (synced.data.removed) return { ok: false, code: "ROOM_NOT_FOUND" };
  return synced.data.match ? { ok: true, data: synced.data.match } : started;
}

/** WS-03A: participant-only, viewer-specific match state; moves are returned only once the match is completed. */
export function getOnlineMatchState(supabase: ServerSupabase, matchId: string) {
  return callRpc<MatchStateView>(supabase, "rps_get_match_state", { p_match_id: matchId });
}

/**
 * WS-03B: submit the caller's one hidden move. Only the match ID and move are sent; the participant and seat are
 * derived from the session inside the database. Returns the same viewer-specific state as getOnlineMatchState.
 */
export function submitOnlineMove(
  supabase: ServerSupabase,
  matchId: string,
  move: Move,
  round?: number,
  attempt?: 1 | 2,
) {
  // WS-04: the round the move is for, so a retry can never be applied to a later round. Omitted = current round.
  const args: Record<string, unknown> = { p_match_id: matchId, p_move: move };
  if (round !== undefined) args.p_round = round;
  // Phase 1: only for a timed match, whose state contains the attempt; an older database does not know the parameter.
  if (attempt !== undefined) args.p_attempt = attempt;
  return callRpc<MatchStateView>(supabase, "rps_submit_move", args);
}

/**
 * Phase 1: applies overdue deadlines of a timed match, then returns the caller's state. Changes nothing while nothing is
 * due; safe to repeat.
 */
export function syncOnlineMatch(supabase: ServerSupabase, matchId: string) {
  return callOptionalRpc<MatchStateView>(supabase, "rps_sync_match", { p_match_id: matchId });
}

/**
 * Phase 1 Next Round: the caller is ready for exactly this round and attempt. A stale, repeated or late request changes
 * nothing and returns the current state.
 */
export function readyNextRound(supabase: ServerSupabase, matchId: string, round: number, attempt: 1 | 2) {
  return callOptionalRpc<MatchStateView>(supabase, "rps_ready_next_round", {
    p_match_id: matchId,
    p_round: round,
    p_attempt: attempt,
  });
}

/**
 * WS-03C: member-only read of the room's latest match (active or completed), or null when none exists yet. Used on
 * (re-)entry so a player recovers the existing match instead of starting a new one.
 */
export function getRoomMatch(supabase: ServerSupabase, roomId: string) {
  return callRpc<MatchStateView | null>(supabase, "rps_get_room_match", { p_room_id: roomId });
}

/** WS-05: read-only rematch state for either participant of the match; never creates a request or a match. */
export function getRematchState(supabase: ServerSupabase, matchId: string) {
  return callRpc<RematchStateView>(supabase, "rps_get_rematch_state", { p_match_id: matchId });
}

const REMATCH_RPC: Record<Exclude<RematchAction, "request">, string> = {
  accept: "rps_accept_rematch",
  decline: "rps_decline_rematch",
  cancel: "rps_cancel_rematch",
};

/**
 * WS-05 rematch transitions. The caller and their role (requester / other participant) are derived from the session
 * inside the database, which enforces every rule; request takes only the match, the others also the request ID.
 */
export function changeRematch(supabase: ServerSupabase, matchId: string, action: RematchAction, requestId?: string) {
  if (action === "request") return callRpc<RematchStateView>(supabase, "rps_request_rematch", { p_match_id: matchId });
  return callRpc<RematchStateView>(supabase, REMATCH_RPC[action], { p_match_id: matchId, p_request_id: requestId });
}

/**
 * WS-06 voluntary departure ("Leave room"): closes the room; an active match ends by forfeit (the other player wins).
 * The database derives the caller and applies it exactly once; repeated calls return the recorded state.
 *
 * Phase 1: `expectedMatchId` is the match on the player's screen (null: a room without a match), so an old screen can
 * never forfeit a newer match. Without it (a page loaded before the release), or before the migration, the previous
 * function is called; once the clock has been used, that function refuses to end an active match.
 */
export async function leaveRoom(
  supabase: ServerSupabase,
  roomId: string,
  expectedMatchId?: string | null,
): Promise<OnlineResult<LeaveRoomView>> {
  if (expectedMatchId !== undefined) {
    const checked = await callOptionalRpc<LeaveRoomView>(supabase, "rps_leave_room_checked", {
      p_room_id: roomId,
      p_expected_match_id: expectedMatchId,
    });
    if (checked.ok || checked.code !== "FEATURE_OFF") return checked;
  }
  return callRpc<LeaveRoomView>(supabase, "rps_leave_room", { p_room_id: roomId });
}

/** Quick Match: only the whitelisted fields leave the server; a failed avatar becomes null, never an error. */
async function toQuickMatchView(
  supabase: ServerSupabase,
  result: OnlineResult<QuickMatchRecord>,
): Promise<OnlineResult<QuickMatchView>> {
  if (!result.ok) return result;
  const { requestId, status, stateVersion, createdAt, expiresAt, serverNow, failedPairs, matchId, pair } = result.data;
  const search = { requestId, status, stateVersion, createdAt, expiresAt, serverNow, failedPairs, matchId };
  if (!pair) return { ok: true, data: { ...search, pair: null } };

  const { pairId, startBy, viewerStarted, opponentStarted, opponent } = pair;
  const names = await lookupAvatarObjectNames([opponent.avatarKey]);
  const signed = await signAvatarUrls(supabase, [...names.values()]);
  const avatar = opponent.avatarKey ? signed.get(names.get(opponent.avatarKey) ?? "") : undefined;
  return {
    ok: true,
    data: {
      ...search,
      pair: {
        pairId,
        startBy,
        viewerStarted,
        opponentStarted,
        opponent: {
          displayName: opponent.displayName,
          avatarUrl: avatar?.url ?? null,
          avatarUrlExpiresAt: avatar?.expiresAt ?? null,
        },
      },
    },
  };
}

/**
 * Quick Match: start searching. Nothing is sent: the player comes from the session, the opponent is chosen by the
 * database. ALREADY_ACTIVE while the player searches (also in another tab), is in a room or in a match.
 */
export async function startQuickMatchSearch(supabase: ServerSupabase) {
  return toQuickMatchView(supabase, await callOptionalRpc<QuickMatchRecord>(supabase, "rps_search_start", {}));
}

/** Quick Match: the caller's search now. Also the proof that the player is connected; only connected players are paired. */
export async function syncQuickMatchSearch(supabase: ServerSupabase, requestId: string) {
  return toQuickMatchView(
    supabase,
    await callOptionalRpc<QuickMatchRecord>(supabase, "rps_search_sync", { p_request_id: requestId }),
  );
}

/** Quick Match START MATCH for exactly this pair; the match exists once both players pressed. Safe to repeat. */
export async function confirmQuickMatch(supabase: ServerSupabase, requestId: string, pairId: string) {
  return toQuickMatchView(
    supabase,
    await callOptionalRpc<QuickMatchRecord>(supabase, "rps_search_confirm", { p_request_id: requestId, p_pair_id: pairId }),
  );
}

/** Quick Match: cancel the search, also after an opponent was found. If the match already exists, the answer names it. */
export async function cancelQuickMatchSearch(supabase: ServerSupabase, requestId: string) {
  return toQuickMatchView(
    supabase,
    await callOptionalRpc<QuickMatchRecord>(supabase, "rps_search_cancel", { p_request_id: requestId }),
  );
}

/** Quick Match: leave the running match; the opponent wins by forfeit. A Private Room match is left through its room. */
export function leaveQuickMatch(supabase: ServerSupabase, matchId: string) {
  return callOptionalRpc<MatchStateView>(supabase, "rps_leave_match", { p_match_id: matchId });
}

/**
 * The caller's own profile as returned to clients (WS-07A.1, avatar fields from WS-07A.2 / PO decision D2). Contains no
 * RPS User ID (H1) and no Storage object path: `avatarUrl` is a signed URL valid until `avatarUrlExpiresAt` (15 minutes),
 * or null for the default avatar (the RPS ARENA logo). Fetch the profile again to get a fresh URL.
 */
export type ProfileView = {
  displayName: string;
  avatarUrl: string | null;
  avatarUrlExpiresAt: string | null;
  updatedAt: string;
};

/** The database's profile record (server-only): avatarPath is the internal object name and never leaves the server. */
type ProfileRecord = {
  displayName: string;
  avatarPath: string | null;
  updatedAt: string;
};

/** Only the whitelisted fields leave the server; the object path is replaced by a signed URL. */
async function toProfileView(
  supabase: ServerSupabase,
  result: OnlineResult<ProfileRecord>,
): Promise<OnlineResult<ProfileView>> {
  if (!result.ok) return result;
  const { displayName, avatarPath, updatedAt } = result.data;
  const signed = avatarPath ? await signAvatarUrl(supabase, avatarPath) : null;
  return {
    ok: true,
    data: { displayName, avatarUrl: signed?.url ?? null, avatarUrlExpiresAt: signed?.expiresAt ?? null, updatedAt },
  };
}

/** WS-07A.1: read the caller's own profile; the caller is derived from the session inside the database. */
export async function getMyProfile(supabase: ServerSupabase) {
  return toProfileView(supabase, await callRpc<ProfileRecord>(supabase, "rps_get_my_profile"));
}

/**
 * WS-07A.1: change the caller's own Display Name. Pass the canonical value from validateDisplayName; the database
 * applies the same rules again and only ever updates the caller's row (no user identifier is sent).
 */
export async function updateMyProfile(supabase: ServerSupabase, displayName: string) {
  return toProfileView(
    supabase,
    await callRpc<ProfileRecord>(supabase, "rps_update_my_profile", { p_display_name: displayName }),
  );
}

/**
 * Best-effort RPC for cleanup paths: never throws, so a failed cleanup can never turn a completed operation into an
 * error. Anything left behind stays tracked in the database and is retried by the next upload or removal.
 */
async function tryRpc<T>(supabase: ServerSupabase, fn: string, args?: Record<string, unknown>) {
  try {
    return await callRpc<T>(supabase, fn, args);
  } catch {
    return { ok: false, code: "SERVER_ERROR" } as const;
  }
}

/**
 * WS-07A.2 cleanup (idempotent): the database returns the caller's retired objects that still exist in Storage, they
 * are deleted through the Storage API (policies only allow retired objects nobody references), and a second call
 * records them as deleted. Objects that could not be deleted are returned again next time.
 */
async function cleanupMyAvatarObjects(supabase: ServerSupabase) {
  const pending = await tryRpc<string[]>(supabase, "rps_cleanup_my_avatars");
  if (!pending.ok || !Array.isArray(pending.data) || pending.data.length === 0) return;
  if (await removeAvatarObjects(supabase, pending.data)) await tryRpc(supabase, "rps_cleanup_my_avatars");
}

/**
 * WS-07A.2: replace the caller's avatar with an already normalized WebP (see avatar-image.ts).
 *
 *   1. reserve a fresh object name (database; supersedes any earlier pending upload of this player);
 *   2. store the bytes under that name with the caller's session (Storage INSERT policy: own pending reservation only);
 *   3. commit (database, under the player's row lock): the new object becomes current, the previous one retired;
 *   4. delete retired objects best effort.
 *
 * The current avatar changes only in step 3, so any failure before it leaves the existing avatar untouched. If the
 * upload or the commit fails, the reservation is abandoned and its object (if stored) deleted. A concurrent newer
 * upload or a removal supersedes this one: the commit then fails with AVATAR_UPLOAD_SUPERSEDED instead of overwriting.
 */
export async function replaceMyAvatar(supabase: ServerSupabase, webp: Uint8Array): Promise<OnlineResult<ProfileView>> {
  const reservation = await callRpc<{ objectName: string; expiresAt: string }>(supabase, "rps_begin_avatar_upload");
  if (!reservation.ok) return reservation;
  const objectName = reservation.data?.objectName;
  if (!isAvatarObjectName(objectName)) return { ok: false, code: "SERVER_ERROR" };

  if (!(await uploadAvatarObject(supabase, objectName, webp))) {
    await tryRpc(supabase, "rps_abandon_avatar_upload", { p_object_name: objectName });
    await cleanupMyAvatarObjects(supabase);
    return { ok: false, code: "AVATAR_UPLOAD_FAILED" };
  }

  const committed = await tryRpc<ProfileRecord>(supabase, "rps_commit_avatar_upload", { p_object_name: objectName });
  if (!committed.ok) {
    await tryRpc(supabase, "rps_abandon_avatar_upload", { p_object_name: objectName });
    await cleanupMyAvatarObjects(supabase);
    return committed;
  }

  await cleanupMyAvatarObjects(supabase);
  return toProfileView(supabase, committed);
}

/**
 * WS-07A.2: restore the default avatar. The database reference is cleared first (and any pending upload superseded),
 * then the old object is deleted best effort, so the profile never points at a missing object. Idempotent.
 */
export async function removeMyAvatar(supabase: ServerSupabase): Promise<OnlineResult<ProfileView>> {
  const removed = await callRpc<ProfileRecord>(supabase, "rps_remove_my_avatar");
  if (!removed.ok) return removed;
  await cleanupMyAvatarObjects(supabase);
  return toProfileView(supabase, removed);
}

/** WS-08 page-size bounds, mirrored by rps_get_online_leaderboard (which rejects anything else itself). */
export const LEADERBOARD_DEFAULT_PAGE_SIZE = 25;
export const LEADERBOARD_MAX_PAGE_SIZE = 50;

/**
 * One ranked player as returned by rps_get_online_leaderboard (server-only shape). `avatarKey` is the opaque key of a
 * player with a custom avatar, resolved to the Storage object name on the server only: never return either to clients.
 * Before the WS-09 migration the function returns `avatarObjectName` (the name itself) instead.
 * `winRate` is display-only (one decimal place), null when wins + losses = 0.
 */
export type LeaderboardEntryRecord = {
  rank: number;
  displayName: string;
  avatarKey?: string | null;
  avatarObjectName?: string | null;
  wins: number;
  draws: number;
  losses: number;
  eligibleMatches: number;
  winRate: number | null;
};

/** The caller's own statistics, independent of the requested page; rank is null below 10 eligible matches. */
export type LeaderboardPlayerRecord = {
  rank: number | null;
  wins: number;
  draws: number;
  losses: number;
  eligibleMatches: number;
  winRate: number | null;
};

export type LeaderboardRecord = {
  page: number;
  pageSize: number;
  totalRankedPlayers: number;
  totalPages: number;
  entries: LeaderboardEntryRecord[];
  currentPlayer: LeaderboardPlayerRecord;
};

/**
 * One ranked player as returned to clients (WS-08 WP-03). The opaque object name is replaced by a signed URL valid
 * until `avatarUrlExpiresAt` (15 minutes), or null for the default avatar (no custom avatar, or signing denied/failed).
 */
export type LeaderboardEntryView = Omit<LeaderboardEntryRecord, "avatarKey" | "avatarObjectName"> & {
  avatarUrl: string | null;
  avatarUrlExpiresAt: string | null;
};

export type LeaderboardView = Omit<LeaderboardRecord, "entries"> & { entries: LeaderboardEntryView[] };

/** The guest page as returned by rps_get_public_leaderboard: public ranking data only, no caller and no avatar names. */
export type PublicLeaderboardRecord = Omit<LeaderboardRecord, "entries" | "currentPlayer"> & {
  entries: Omit<LeaderboardEntryRecord, "avatarKey" | "avatarObjectName">[];
};

/** The guest response: the signed-in shape without `currentPlayer`; avatar fields are always null (default avatar). */
export type PublicLeaderboardView = Omit<LeaderboardView, "currentPlayer">;

/**
 * WS-08 WP-03: whitelists the leaderboard fields that leave the server and batch-signs the page's avatars in one
 * Storage request. Avatar signing never fails the leaderboard: a denied or failed avatar becomes null fields.
 */
export async function toLeaderboardView(
  supabase: ServerSupabase,
  result: OnlineResult<LeaderboardRecord>,
): Promise<OnlineResult<LeaderboardView>> {
  if (!result.ok) return result;
  const { page, pageSize, totalRankedPlayers, totalPages, entries, currentPlayer } = result.data;
  const names = await lookupAvatarObjectNames(entries.map((entry) => entry.avatarKey));
  const objectNameOf = (entry: LeaderboardEntryRecord) =>
    entry.avatarObjectName ?? (entry.avatarKey ? (names.get(entry.avatarKey) ?? null) : null);
  const signed = await signAvatarUrls(supabase, entries.map(objectNameOf));
  return {
    ok: true,
    data: {
      page,
      pageSize,
      totalRankedPlayers,
      totalPages,
      entries: entries.map((entry) => {
        const { rank, displayName, wins, draws, losses, eligibleMatches, winRate } = entry;
        const avatar = signed.get(objectNameOf(entry) ?? "");
        return {
          rank,
          displayName,
          avatarUrl: avatar?.url ?? null,
          avatarUrlExpiresAt: avatar?.expiresAt ?? null,
          wins,
          draws,
          losses,
          eligibleMatches,
          winRate,
        };
      }),
      currentPlayer: {
        rank: currentPlayer.rank,
        wins: currentPlayer.wins,
        draws: currentPlayer.draws,
        losses: currentPlayer.losses,
        eligibleMatches: currentPlayer.eligibleMatches,
        winRate: currentPlayer.winRate,
      },
    },
  };
}

/** WS-08: the largest page number the RPC accepts (its p_page parameter is a PostgreSQL integer). */
export const LEADERBOARD_MAX_PAGE = 2_147_483_647;

/** A positive decimal integer without sign, spaces or leading zeros; at most 10 digits (checked against bounds after). */
const POSITIVE_INTEGER = /^[1-9][0-9]{0,9}$/;

export type LeaderboardQuery =
  | { ok: true; page: number; pageSize: number }
  | { ok: false; code: "INVALID_LEADERBOARD_PAGE" | "INVALID_LEADERBOARD_PAGE_SIZE" };

/** One optional query parameter: absent → the default; present more than once, malformed or out of range → null. */
function boundedParam(params: URLSearchParams, name: string, fallback: number, max: number): number | null {
  const values = params.getAll(name);
  if (values.length === 0) return fallback;
  if (values.length > 1 || !POSITIVE_INTEGER.test(values[0])) return null;
  const value = Number(values[0]);
  return value <= max ? value : null;
}

/**
 * WS-08 WP-04 request validation (Technical Design V1.1 §10.1): `page` defaults to 1 and must be an integer from 1 to
 * 2147483647; `pageSize` defaults to 25 and must be an integer from 1 to 50. Anything else is rejected before the RPC
 * is called (HTTP 400); the RPC validates the same bounds again for direct calls. A valid page past the last page is
 * not an error: the RPC returns an empty list.
 */
export function parseLeaderboardQuery(params: URLSearchParams): LeaderboardQuery {
  const page = boundedParam(params, "page", 1, LEADERBOARD_MAX_PAGE);
  if (page === null) return { ok: false, code: "INVALID_LEADERBOARD_PAGE" };
  const pageSize = boundedParam(params, "pageSize", LEADERBOARD_DEFAULT_PAGE_SIZE, LEADERBOARD_MAX_PAGE_SIZE);
  if (pageSize === null) return { ok: false, code: "INVALID_LEADERBOARD_PAGE_SIZE" };
  return { ok: true, page, pageSize };
}

/**
 * WS-08 WP-04: one page of the all-time Online Leaderboard plus the caller's own statistics. The caller is derived from
 * the session inside rps_get_online_leaderboard (no user identifier is sent); the page's avatars are batch-signed and
 * only the whitelisted fields are returned (WP-03). Guests get NOT_AUTHENTICATED, unmapped identities
 * IDENTITY_NOT_MAPPED, out-of-range values INVALID_LEADERBOARD_PAGE / INVALID_LEADERBOARD_PAGE_SIZE.
 */
export async function getOnlineLeaderboard(
  supabase: ServerSupabase,
  page: number,
  pageSize: number,
): Promise<OnlineResult<LeaderboardView>> {
  return toLeaderboardView(
    supabase,
    await callRpc<LeaderboardRecord>(supabase, "rps_get_online_leaderboard", { p_page: page, p_page_size: pageSize }),
  );
}

/**
 * One page of the same ranking for guests (PO decision 2026-12-15), from the separate anon-only RPC. Only the whitelisted
 * public fields are returned. Guests see the default avatar: signing a photo would need anonymous Storage access or a
 * service-role key, and the approved design (WS-08 §9.5) allows neither.
 */
export async function getPublicLeaderboard(
  supabase: ServerSupabase,
  page: number,
  pageSize: number,
): Promise<OnlineResult<PublicLeaderboardView>> {
  const result = await callRpc<PublicLeaderboardRecord>(supabase, "rps_get_public_leaderboard", {
    p_page: page,
    p_page_size: pageSize,
  });
  if (!result.ok) return result;
  const { data } = result;
  return {
    ok: true,
    data: {
      page: data.page,
      pageSize: data.pageSize,
      totalRankedPlayers: data.totalRankedPlayers,
      totalPages: data.totalPages,
      entries: data.entries.map(({ rank, displayName, wins, draws, losses, eligibleMatches, winRate }) => ({
        rank,
        displayName,
        avatarUrl: null,
        avatarUrlExpiresAt: null,
        wins,
        draws,
        losses,
        eligibleMatches,
        winRate,
      })),
    },
  };
}

/**
 * WS-09 match state of a player, derived by the database from rooms, matches and rematch requests only: an unfinished
 * match in any room, also an abandoned one (`in_match`), waiting for one (`online`) or neither (`available`). It does not
 * know what the player is looking at, so the Lobby shows it through lobbyStatus (presence-client.ts), never as it is.
 */
export type OnlinePlayerStatus = "available" | "online" | "in_match";

/** One connected player as returned by rps_get_online_players; `avatarKey` is null without a custom avatar. */
type OnlinePlayerRecord = {
  key: string;
  displayName: string;
  avatarKey: string | null;
  status: OnlinePlayerStatus;
};

/** One connected player as returned to clients. `key` is the opaque presence key, not the RPS User ID. */
export type OnlinePlayerView = Omit<OnlinePlayerRecord, "avatarKey"> & {
  avatarUrl: string | null;
  avatarUrlExpiresAt: string | null;
};

/** WS-09: at most 200 presence keys (UUIDs) per request, duplicates removed; null when the input is anything else. */
export function parsePresenceKeys(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > PRESENCE_MAX_PLAYERS || !raw.every(isPresenceKey)) return null;
  return [...new Set(raw)];
}

/** WS-09: the caller's own presence key; the caller is derived from the session inside the database. */
export function getMyPresenceKey(supabase: ServerSupabase) {
  return callRpc<string>(supabase, "rps_get_my_presence_key");
}

/**
 * WS-09: whitelisted public fields of the given players, with batch-signed avatars (a failed one becomes null). The
 * caller's session is validated by rps_get_online_players first; only then are the returned avatar keys resolved to
 * Storage object names with server-only access.
 */
export async function getOnlinePlayers(
  supabase: ServerSupabase,
  keys: string[],
): Promise<OnlineResult<OnlinePlayerView[]>> {
  const result = await callRpc<OnlinePlayerRecord[]>(supabase, "rps_get_online_players", { p_keys: keys });
  if (!result.ok) return result;
  const names = await lookupAvatarObjectNames(result.data.map((player) => player.avatarKey));
  const signed = await signAvatarUrls(supabase, [...names.values()]);
  return {
    ok: true,
    data: result.data.map(({ key, displayName, avatarKey, status }) => {
      const avatar = avatarKey ? signed.get(names.get(avatarKey) ?? "") : undefined;
      return { key, displayName, status, avatarUrl: avatar?.url ?? null, avatarUrlExpiresAt: avatar?.expiresAt ?? null };
    }),
  };
}
