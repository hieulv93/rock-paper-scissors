-- =================================================================================================
-- RPS ARENA — WS-06 Room Lifecycle and Player Departure
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02, WS-03A/B/C, 20261211000000_ws04_best_of_matches.sql,
-- 20261211010000_ws04_tiebreak.sql and 20261212000000_ws05_rematch.sql. Forward-only; no earlier migration is edited.
-- Do NOT apply without explicit approval. Take a database backup first. Rollback notes are at the end of this file.
--
-- Rules (PO-approved WS-06 assignment):
--   * Voluntary departure ("Leave room", an explicit request) closes the room at once, for Host and Guest alike.
--   * If the room has an active match, it ends at once by forfeit: one Win for the remaining player (winner_seat), one
--     Loss for the player who left. The score played so far is kept; the forfeit is recorded as end_reason 'forfeit'
--     with the leaving seat, so the result is an ordinary completed match with a winner for statistics and ranking
--     (Win Rate = Wins / (Wins + Losses); a Draw has no winner and stays excluded).
--   * A departure is processed once: the room row lock serializes it with every other room operation; a closed room
--     is final (a later or concurrent leave, from either player, returns the recorded state). A completed match is
--     never overwritten (no forfeit after a normal result, no normal result after a forfeit).
--   * Unexpected disconnection (closing the browser, network loss, refresh, navigation) is NOT a departure: nothing
--     here runs on a timer or on missing polls, and matches stay recoverable (WS-03: no timeout, no automatic forfeit).
--     Room idle expiry (PD-03) and disconnect outcomes (PD-04) remain open decisions and are not implemented.
--
-- Changes:
--   * rps_rooms: status 'closed', closed_at, closed_by_seat; a closed room never changes again (trigger).
--   * rps_matches: end_reason ('normal' | 'forfeit'), forfeited_seat; a completed match never changes again (trigger).
--   * rps_leave_room(room) RPC (authenticated only).
--   * Updated: rps_room_state (closure fields), rps_match_state (forfeit fields; the unresolved round's moves stay
--     hidden after a forfeit), rps_join_private_room (ROOM_CLOSED), rps_start_match (ROOM_CLOSED for a closed room
--     without a match), rps_rematch_state (roomClosed / closedByViewer), rps_request_rematch and rps_accept_rematch
--     (ROOM_CLOSED). Pending rematch requests of a room are cancelled when it closes. Signatures and grants unchanged.
-- =================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_rooms drop constraint rps_rooms_status_check;
alter table public.rps_rooms
  add constraint rps_rooms_status_check check (status in ('waiting', 'full', 'closed')),
  add column closed_at timestamptz,
  add column closed_by_seat smallint check (closed_by_seat is null or closed_by_seat in (1, 2)),
  add constraint rps_rooms_closed_check check ((status = 'closed') = (closed_at is not null and closed_by_seat is not null));

alter table public.rps_matches
  add column end_reason text not null default 'normal' check (end_reason in ('normal', 'forfeit')),
  add column forfeited_seat smallint check (forfeited_seat is null or forfeited_seat in (1, 2)),
  -- A forfeit is a completed match won by the other seat; a normal match records no leaving seat.
  add constraint rps_matches_forfeit_check check (
    (end_reason = 'normal' and forfeited_seat is null)
    or (end_reason = 'forfeit' and forfeited_seat is not null and status = 'completed' and winner_seat = 3 - forfeited_seat)
  );

-- Final states are final: a closed room and a completed match never change again (backstop for every code path).
-- Triggers fire in name order; these names sort after the WS-04 *_match_format_immutable triggers, so a format change
-- still reports MATCH_FORMAT_IMMUTABLE first.
create function public.rps_rooms_closed_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'closed' and row(new.*) is distinct from row(old.*) then
    raise exception 'ROOM_CLOSED';
  end if;
  return new;
end;
$$;

create trigger rps_rooms_status_final_guard
  before update on public.rps_rooms
  for each row execute function public.rps_rooms_closed_guard();

create function public.rps_matches_completed_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The result of a completed match: outcome, score, rounds played, end reason and times. (Format and stage keep their
  -- WS-04 protections: the format trigger and the Tie-break stage constraints.)
  if old.status = 'completed' and (
       new.status, new.winner_seat, new.end_reason, new.forfeited_seat, new.seat1_wins, new.seat2_wins, new.draws,
       new.tiebreak_draws, new.current_round, new.state_version, new.started_at, new.completed_at
     ) is distinct from (
       old.status, old.winner_seat, old.end_reason, old.forfeited_seat, old.seat1_wins, old.seat2_wins, old.draws,
       old.tiebreak_draws, old.current_round, old.state_version, old.started_at, old.completed_at
     ) then
    raise exception 'MATCH_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger rps_matches_result_final_guard
  before update on public.rps_matches
  for each row execute function public.rps_matches_completed_guard();

-- ---------------------------------------------------------------------------------------------------------------------
-- Room state: adds closedAt and closedBySeat (seat only; no user IDs).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_room_state(p_room_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'roomId', r.id,
    'joinCode', r.join_code,
    'status', r.status,
    'stateVersion', r.state_version,
    'matchFormat', r.match_format,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'closedAt', r.closed_at,
    'closedBySeat', r.closed_by_seat,
    'viewerSeat', (select rm.seat from public.rps_room_members rm where rm.room_id = r.id and rm.rps_user_id = p_viewer),
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object('seat', rm.seat, 'isViewer', rm.rps_user_id = p_viewer, 'joinedAt', rm.joined_at)
        order by rm.seat
      )
      from public.rps_room_members rm
      where rm.room_id = r.id
    ), '[]'::jsonb)
  )
  from public.rps_rooms r
  where r.id = p_room_id
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Match state (WS-04 Tie-break version): adds endReason and forfeitedSeat. After a forfeit the round being played was
-- never resolved, so its moves stay hidden (moves = null); the viewer still sees only their own move.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_match_state(p_match_id uuid, p_viewer uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_viewer_seat smallint;
  v_opponent_seat smallint;
  v_viewer_move text;
  v_opponent_submitted boolean;
  v_players jsonb;
  v_rounds jsonb;
  v_moves jsonb;
  v_max smallint;
  v_main_played integer;
begin
  select * into v_match
  from public.rps_matches
  where id = p_match_id;

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  select mp.seat into v_viewer_seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id and mp.rps_user_id = p_viewer;

  if v_viewer_seat is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  v_opponent_seat := case when v_viewer_seat = 1 then 2 else 1 end;
  v_max := public.rps_format_max_rounds(v_match.match_format);

  -- The viewer's OWN move for the current round only (never the opponent's).
  select mm.move into v_viewer_move
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.round_number = v_match.current_round and mm.rps_user_id = p_viewer;

  select exists (
    select 1 from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.round_number = v_match.current_round and mm.seat = v_opponent_seat
  ) into v_opponent_submitted;

  select coalesce(jsonb_agg(
    jsonb_build_object('seat', mp.seat, 'isViewer', mp.rps_user_id = p_viewer)
    order by mp.seat
  ), '[]'::jsonb)
  into v_players
  from public.rps_match_players mp
  where mp.match_id = p_match_id;

  -- Resolved rounds only: a round row exists only after both moves were persisted and resolved.
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'round', r.round_number,
      'roundType', r.round_type,
      'typeRound', case when r.round_type = 'tiebreak' then r.round_number - v_max else r.round_number end,
      'winnerSeat', r.winner_seat,
      'moves', (
        select coalesce(jsonb_agg(jsonb_build_object('seat', mm.seat, 'move', mm.move) order by mm.seat), '[]'::jsonb)
        from public.rps_match_moves mm
        where mm.match_id = r.match_id and mm.round_number = r.round_number
      )
    )
    order by r.round_number
  ), '[]'::jsonb),
  count(*) filter (where r.round_type = 'main')
  into v_rounds, v_main_played
  from public.rps_match_rounds r
  where r.match_id = p_match_id;

  -- The last round's moves, once the match is completed normally (that round is resolved). Never after a forfeit.
  v_moves := null;
  if v_match.status = 'completed' and v_match.end_reason = 'normal' then
    select coalesce(jsonb_agg(jsonb_build_object('seat', mm.seat, 'move', mm.move) order by mm.seat), '[]'::jsonb)
    into v_moves
    from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.round_number = v_match.current_round;
  end if;

  return jsonb_build_object(
    'matchId', v_match.id,
    'sourceType', v_match.source_type,
    'roomId', v_match.source_room_id,
    'status', v_match.status,
    'stateVersion', v_match.state_version,
    'matchFormat', v_match.match_format,
    'targetWins', public.rps_format_target_wins(v_match.match_format),
    'maxRounds', v_max,
    'currentRound', v_match.current_round,
    'phase', v_match.phase,
    'mainRoundsPlayed', v_main_played,
    'tiebreakRound', case when v_match.phase = 'tiebreak' then v_match.current_round - v_max else null end,
    'tiebreakDraws', v_match.tiebreak_draws,
    'seat1Wins', v_match.seat1_wins,
    'seat2Wins', v_match.seat2_wins,
    'draws', v_match.draws,
    'rounds', v_rounds,
    'viewerSeat', v_viewer_seat,
    'players', v_players,
    'viewerMoveSubmitted', v_viewer_move is not null,
    'viewerMove', v_viewer_move,
    'opponentMoveSubmitted', v_opponent_submitted,
    'moves', v_moves,
    'winnerSeat', v_match.winner_seat,
    'endReason', v_match.end_reason,
    'forfeitedSeat', v_match.forfeited_seat,
    'createdAt', v_match.created_at,
    'startedAt', v_match.started_at,
    'completedAt', v_match.completed_at
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Leave room (voluntary departure). Host and Guest alike. Idempotent: a closed room returns the recorded state.
-- Returns { room, match } for the caller (match: the room's latest match, or null).
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_leave_room(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_seat smallint;
  v_active uuid;
  v_match_seat smallint;
  v_latest uuid;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select rm.seat into v_seat
  from public.rps_room_members rm
  where rm.room_id = p_room_id and rm.rps_user_id = v_me;
  if v_seat is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Lock the room first (same order as rps_start_match and the rematch functions): every departure, start, join and
  -- rematch of this room runs one after another, so a departure is processed exactly once.
  select * into v_room from public.rps_rooms where id = p_room_id for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if v_room.status <> 'closed' then
    -- The active match, if any, ends by forfeit. Locking its row waits for a move being resolved: a match completed
    -- normally in the meantime is no longer active and keeps its result.
    select m.id into v_active
    from public.rps_matches m
    where m.source_room_id = p_room_id and m.status in ('ready', 'in_progress')
    for update;

    if v_active is not null then
      select mp.seat into v_match_seat
      from public.rps_match_players mp
      where mp.match_id = v_active and mp.rps_user_id = v_me;

      if v_match_seat is not null then
        update public.rps_matches
        set status = 'completed',
            winner_seat = 3 - v_match_seat,
            end_reason = 'forfeit',
            forfeited_seat = v_match_seat,
            started_at = coalesce(started_at, now()),
            completed_at = now(),
            state_version = state_version + 1
        where id = v_active;
      end if;
    end if;

    -- No rematch can follow in a closed room.
    update public.rps_match_rematches rr
    set status = 'cancelled', updated_at = clock_timestamp()
    from public.rps_matches m
    where rr.source_match_id = m.id and m.source_room_id = p_room_id and rr.status = 'pending';

    update public.rps_rooms
    set status = 'closed', closed_at = now(), closed_by_seat = v_seat,
        state_version = state_version + 1, updated_at = now()
    where id = p_room_id;
  end if;

  select m.id into v_latest
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  return jsonb_build_object(
    'room', public.rps_room_state(p_room_id, v_me),
    'match', case when v_latest is null then null else public.rps_match_state(v_latest, v_me) end
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Join (WS-01/WS-02 version): a closed room cannot be joined. Members still get its state.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_join_private_room(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_room public.rps_rooms%rowtype;
  v_members integer;
begin
  if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'INVALID_CODE';
  end if;

  -- Row lock serializes concurrent joins of the same room; unique (room_id, seat) is the backstop.
  select * into v_room from public.rps_rooms where join_code = v_code for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Idempotent: a member re-joining gets the current state; nothing changes.
  if exists (select 1 from public.rps_room_members where room_id = v_room.id and rps_user_id = v_me) then
    return public.rps_room_state(v_room.id, v_me);
  end if;

  if v_room.status = 'closed' then
    raise exception 'ROOM_CLOSED';
  end if;

  select count(*) into v_members from public.rps_room_members where room_id = v_room.id;
  if v_members >= 2 then
    raise exception 'ROOM_FULL';
  end if;

  insert into public.rps_room_members (room_id, rps_user_id, seat) values (v_room.id, v_me, 2);

  update public.rps_rooms
  set status = 'full', state_version = state_version + 1, updated_at = now()
  where id = v_room.id;

  return public.rps_room_state(v_room.id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Start (WS-05 version): a closed room returns its latest match, and never creates one (ROOM_CLOSED without a match).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_start_match(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_match_id uuid;
  v_member_count integer;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Lock the room to serialize simultaneous start requests (and rematch acceptance and departure).
  select * into v_room
  from public.rps_rooms
  where id = p_room_id
  for update;

  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- The room's latest match, whatever its status (never a second match without an accepted rematch).
  select m.id into v_match_id
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_match_id is null then
    if v_room.status = 'closed' then
      raise exception 'ROOM_CLOSED';
    end if;

    select count(*) into v_member_count
    from public.rps_room_members rm
    where rm.room_id = p_room_id;

    if v_room.status <> 'full' or v_member_count <> 2 then
      raise exception 'ROOM_NOT_FULL';
    end if;

    -- The match inherits the room's format, chosen by the creator; it never changes afterwards.
    insert into public.rps_matches (
      source_type, source_room_id, status, state_version, started_at, match_format
    )
    values ('private_room', p_room_id, 'in_progress', 1, now(), v_room.match_format)
    returning id into v_match_id;

    insert into public.rps_match_players (match_id, rps_user_id, seat)
    select v_match_id, rm.rps_user_id, rm.seat
    from public.rps_room_members rm
    where rm.room_id = p_room_id
    order by rm.seat;

    if (select count(*) from public.rps_match_players mp where mp.match_id = v_match_id) <> 2 then
      raise exception 'ROOM_NOT_FULL';
    end if;
  end if;

  return public.rps_match_state(v_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Rematch (WS-05 versions): adds roomClosed / closedByViewer to the state; a closed room allows no rematch.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_rematch_state(p_match_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'sourceMatchId', p_match_id,
    'requestId', r.id,
    'status', coalesce(r.status, 'none'),
    'requestedByViewer', case when r.id is null then null else r.requested_by = p_viewer end,
    'newMatchId', r.new_match_id,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'roomClosed', coalesce(room.status = 'closed', false),
    'closedByViewer', case
      when room.status = 'closed' then room.closed_by_seat = (
        select mp.seat from public.rps_match_players mp where mp.match_id = p_match_id and mp.rps_user_id = p_viewer
      )
      else null
    end
  )
  from (select 1) as one
  left join lateral (
    select rr.*
    from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id
    order by rr.created_at desc, rr.id desc
    limit 1
  ) r on true
  left join lateral (
    select ro.status, ro.closed_by_seat
    from public.rps_matches m
    join public.rps_rooms ro on ro.id = m.source_room_id
    where m.id = p_match_id
  ) room on true
$$;

create or replace function public.rps_request_rematch(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  v_match := public.rps_lock_rematch_source(p_match_id);

  if v_match.status <> 'completed' then
    raise exception 'MATCH_NOT_COMPLETED';
  end if;

  -- Already decided or already asked: converge on the existing request.
  if exists (
    select 1 from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id and rr.status in ('pending', 'accepted')
  ) then
    return public.rps_rematch_state(p_match_id, v_me);
  end if;

  -- WS-06: a player left; the room is closed.
  if exists (select 1 from public.rps_rooms ro where ro.id = v_match.source_room_id and ro.status = 'closed') then
    raise exception 'ROOM_CLOSED';
  end if;

  -- Only the room's latest match can be rematched: no other match of the room may be active or newer.
  if v_match.source_room_id is null or exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.id <> v_match.id
      and (m.status in ('ready', 'in_progress') or m.created_at > v_match.created_at)
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  insert into public.rps_match_rematches (source_match_id, requested_by) values (p_match_id, v_me);

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

create or replace function public.rps_accept_rematch(p_match_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
  v_request public.rps_match_rematches;
  v_new uuid;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  v_match := public.rps_lock_rematch_source(p_match_id);

  select * into v_request from public.rps_match_rematches rr
  where rr.id = p_request_id and rr.source_match_id = p_match_id
  for update;
  if not found then
    raise exception 'REMATCH_NOT_FOUND';
  end if;
  if v_request.requested_by = v_me then
    raise exception 'REMATCH_NOT_ALLOWED';
  end if;

  case v_request.status
    when 'accepted' then
      return public.rps_rematch_state(p_match_id, v_me);
    when 'cancelled' then
      raise exception 'REMATCH_CANCELLED';
    when 'declined' then
      raise exception 'REMATCH_DECLINED';
    else
      null;
  end case;

  if v_match.status <> 'completed' then
    raise exception 'MATCH_NOT_COMPLETED';
  end if;
  -- WS-06: a player left; the room is closed (its pending requests were cancelled on closing; this is the backstop).
  if exists (select 1 from public.rps_rooms ro where ro.id = v_match.source_room_id and ro.status = 'closed') then
    raise exception 'ROOM_CLOSED';
  end if;
  if exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.status in ('ready', 'in_progress')
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  -- New match: same room, participants, seats and format; clean state from the column defaults.
  insert into public.rps_matches (
    source_type, source_room_id, status, state_version, created_at, started_at, match_format
  )
  values (
    v_match.source_type, v_match.source_room_id, 'in_progress', 1, clock_timestamp(), clock_timestamp(), v_match.match_format
  )
  returning id into v_new;

  insert into public.rps_match_players (match_id, rps_user_id, seat)
  select v_new, mp.rps_user_id, mp.seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id
  order by mp.seat;

  if (select count(*) from public.rps_match_players mp where mp.match_id = v_new) <> 2 then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  update public.rps_match_rematches
  set status = 'accepted', new_match_id = v_new, updated_at = clock_timestamp()
  where id = v_request.id;

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges: triggers callable by no client role; rps_leave_room by authenticated only. CREATE OR REPLACE keeps the
-- existing grants of the replaced functions (restated for the internal helpers).
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_rooms_closed_guard(),
  public.rps_matches_completed_guard(),
  public.rps_leave_room(uuid),
  public.rps_room_state(uuid, uuid),
  public.rps_match_state(uuid, uuid),
  public.rps_rematch_state(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.rps_leave_room(uuid) to authenticated;

commit;

-- =================================================================================================
-- ROLLBACK (manual, only if needed; review first). Forfeit results are ordinary completed matches and are kept.
--   1. Re-run the previous definitions: rps_room_state (20261211000000_ws04_best_of_matches.sql), rps_match_state
--      (20261211010000_ws04_tiebreak.sql), rps_join_private_room (20261210000000_ws01_ws02_identity_private_room.sql),
--      rps_start_match, rps_rematch_state, rps_request_rematch, rps_accept_rematch (20261212000000_ws05_rematch.sql).
--   2. begin;
--      drop function public.rps_leave_room(uuid);
--      drop trigger rps_rooms_status_final_guard on public.rps_rooms;     drop function public.rps_rooms_closed_guard();
--      drop trigger rps_matches_result_final_guard on public.rps_matches; drop function public.rps_matches_completed_guard();
--      -- Closed rooms and forfeit columns hold history: keep the columns unless the data is deliberately discarded.
--      commit;
-- =================================================================================================
