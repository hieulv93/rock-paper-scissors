-- =================================================================================================
-- RPS ARENA — ROLLBACK of 20261220000000_online_mvp_phase1_match_clock.sql. Manual; only if needed.
--
-- ONLY possible while the clock has NEVER been switched on. It checks that and stops otherwise: from the first
-- activation on there can be timed and cancelled matches, which the previous functions and constraints do not know.
-- After activation the way back is:  select public.rps_set_online_switch('match_clock', false);
--
-- The function definitions below are copied unchanged from 20261211010000_ws04_tiebreak.sql (rps_resolve_match_locked,
-- rps_submit_move) and 20261213000000_ws06_room_lifecycle.sql (all others). Rooms closed and matches played since the
-- migration are kept. The application may be the old or the new version: the new one detects the missing functions.
-- =================================================================================================

begin;

set local lock_timeout = '5s';
lock table public.rps_online_settings, public.rps_rooms, public.rps_matches in access exclusive mode;

do $$
begin
  if exists (select 1 from public.rps_online_settings where match_clock or match_clock_activated_at is not null)
     or exists (select 1 from public.rps_matches where clock_managed or status = 'cancelled' or end_reason = 'timeout') then
    raise exception 'Rollback refused: the match clock has been switched on. Switch it off instead and fix forward.';
  end if;
end;
$$;

drop function public.rps_sweep_games(integer);
drop function public.rps_online_health();
drop function public.rps_set_online_switch(text, boolean);
drop function public.rps_sync_match(uuid);
drop function public.rps_ready_next_round(uuid, bigint, smallint);
drop function public.rps_leave_room_checked(uuid, uuid);
drop function public.rps_submit_move(uuid, text, bigint, smallint);

create or replace function public.rps_matches_completed_guard()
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

create or replace function public.rps_resolve_match_locked(p_match_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_count integer;
  v_seat1 text;
  v_seat2 text;
  v_winner smallint;
  v_s1 smallint;
  v_s2 smallint;
  v_draws smallint;
  v_target smallint;
begin
  select * into v_match
  from public.rps_matches m
  where m.id = p_match_id
  for update;

  if not found or v_match.status <> 'in_progress' then
    return false;
  end if;

  select count(*),
         max(mm.move) filter (where mm.seat = 1),
         max(mm.move) filter (where mm.seat = 2)
  into v_count, v_seat1, v_seat2
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.round_number = v_match.current_round;

  if v_count <> 2 or v_seat1 is null or v_seat2 is null then
    return false;
  end if;

  v_winner := public.rps_round_winner_seat(v_seat1, v_seat2);

  if v_match.phase = 'tiebreak' then
    insert into public.rps_match_rounds (match_id, round_number, round_type, winner_seat)
    values (p_match_id, v_match.current_round, 'tiebreak', v_winner);

    if v_winner is null then
      -- Tie-break Draw: consumed, no win; another Tie-break round follows (no limit).
      update public.rps_matches
      set tiebreak_draws = tiebreak_draws + 1,
          current_round = current_round + 1
      where id = p_match_id and status = 'in_progress';
    else
      -- The first Tie-break round win decides the match.
      update public.rps_matches
      set status = 'completed',
          winner_seat = v_winner,
          completed_at = now()
      where id = p_match_id and status = 'in_progress';
    end if;
    return true;
  end if;

  insert into public.rps_match_rounds (match_id, round_number, round_type, winner_seat)
  values (p_match_id, v_match.current_round, 'main', v_winner);

  v_s1 := v_match.seat1_wins + case when v_winner = 1 then 1 else 0 end;
  v_s2 := v_match.seat2_wins + case when v_winner = 2 then 1 else 0 end;
  v_draws := v_match.draws + case when v_winner is null then 1 else 0 end;
  v_target := public.rps_format_target_wins(v_match.match_format);

  if v_s1 >= v_target or v_s2 >= v_target then
    -- Target reached during the Main Rounds: the match ends immediately, without Tie-break.
    update public.rps_matches
    set status = 'completed',
        seat1_wins = v_s1,
        seat2_wins = v_s2,
        draws = v_draws,
        winner_seat = case when v_s1 >= v_target then 1 else 2 end,
        completed_at = now()
    where id = p_match_id and status = 'in_progress';
  elsif v_match.current_round >= public.rps_format_max_rounds(v_match.match_format) then
    if v_match.match_format = 'single' then
      -- Single Round, unchanged: a Draw round is a Match Draw.
      update public.rps_matches
      set status = 'completed',
          seat1_wins = v_s1,
          seat2_wins = v_s2,
          draws = v_draws,
          winner_seat = null,
          completed_at = now()
      where id = p_match_id and status = 'in_progress';
    else
      -- All Main Rounds consumed without the target: Tie-break.
      update public.rps_matches
      set seat1_wins = v_s1,
          seat2_wins = v_s2,
          draws = v_draws,
          phase = 'tiebreak',
          current_round = current_round + 1
      where id = p_match_id and status = 'in_progress';
    end if;
  else
    update public.rps_matches
    set seat1_wins = v_s1,
        seat2_wins = v_s2,
        draws = v_draws,
        current_round = current_round + 1
    where id = p_match_id and status = 'in_progress';
  end if;

  return true;
end;
$$;

create function public.rps_submit_move(p_match_id uuid, p_move text, p_round bigint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_status text;
  v_current bigint;
  v_round bigint;
  v_seat smallint;
  v_existing text;
begin
  if p_match_id is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  -- Participant check first: a non-participant gets the same answer as a missing match and never takes the lock.
  select mp.seat into v_seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id and mp.rps_user_id = v_me;

  if v_seat is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  -- Serialize every submission and resolution for this match.
  select m.status, m.current_round into v_status, v_current
  from public.rps_matches m
  where m.id = p_match_id
  for update;

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  if p_move is null or p_move not in ('rock', 'paper', 'scissors') then
    raise exception 'INVALID_MOVE';
  end if;

  v_round := coalesce(p_round, v_current);
  if v_round < 1 then
    raise exception 'ROUND_NOT_ACTIVE';
  end if;
  if v_round > v_current then
    -- A round that has not started (or, once completed, a round that will never exist).
    if v_status <> 'in_progress' then
      raise exception 'MATCH_NOT_ACTIVE';
    end if;
    raise exception 'ROUND_NOT_ACTIVE';
  end if;

  select mm.move into v_existing
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.round_number = v_round and mm.rps_user_id = v_me;

  if v_existing is not null then
    if v_existing <> p_move then
      raise exception 'MOVE_ALREADY_SUBMITTED';
    end if;
    -- Same-move retry (current or earlier round, also after completion): no new row, no version change. Completes a
    -- current round that still has both moves unresolved.
    if v_round = v_current and public.rps_resolve_match_locked(p_match_id) then
      update public.rps_matches set state_version = state_version + 1 where id = p_match_id;
    end if;
    return public.rps_match_state(p_match_id, v_me);
  end if;

  if v_status <> 'in_progress' then
    raise exception 'MATCH_NOT_ACTIVE';
  end if;

  if v_round < v_current then
    -- An earlier round is already resolved; it can no longer take a move.
    raise exception 'ROUND_NOT_ACTIVE';
  end if;

  insert into public.rps_match_moves (match_id, rps_user_id, seat, move, round_number)
  values (p_match_id, v_me, v_seat, p_move, v_round);

  update public.rps_matches
  set state_version = state_version + 1
  where id = p_match_id;

  -- Second move of the round: resolve in this same transaction (no-op after the first move).
  perform public.rps_resolve_match_locked(p_match_id);

  return public.rps_match_state(p_match_id, v_me);
end;
$$;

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

create or replace function public.rps_leave_room(p_room_id uuid)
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

drop function public.rps_depart_room_locked(uuid, uuid, smallint, uuid);
drop function public.rps_settle_match_locked(uuid, timestamptz, boolean);
drop function public.rps_match_is_due(public.rps_matches, timestamptz, boolean);
drop function public.rps_record_round_locked(uuid, smallint, smallint, timestamptz, boolean);
drop function public.rps_create_match(text, uuid, text, uuid, uuid);
drop function public.rps_close_room_locked(uuid, text, smallint);
drop function public.rps_log_event(text, uuid, text, boolean, interval);
drop function public.rps_match_clock_on();
drop function public.rps_lock_online_settings();
drop function public.rps_clock_interval(text);

drop index public.rps_matches_open_deadline_idx;
alter table public.rps_matches
  drop constraint rps_matches_clock_check,
  drop constraint rps_matches_cancelled_check,
  drop constraint rps_matches_status_check,
  drop constraint rps_matches_end_reason_check,
  drop constraint rps_matches_forfeit_check,
  drop column clock_managed, drop column round_attempt, drop column round_opens_at, drop column round_deadline_at,
  drop column round_result_sent_at, drop column seat1_ready, drop column seat2_ready, drop column seat1_timeouts,
  drop column seat2_timeouts, drop column cancelled_at, drop column cancel_reason,
  add constraint rps_matches_status_check check (status in ('ready', 'in_progress', 'completed')),
  add constraint rps_matches_end_reason_check check (end_reason in ('normal', 'forfeit')),
  add constraint rps_matches_forfeit_check check (
    (end_reason = 'normal' and forfeited_seat is null)
    or (end_reason = 'forfeit' and forfeited_seat is not null and status = 'completed' and winner_seat = 3 - forfeited_seat)
  );
alter table public.rps_match_rounds drop constraint rps_match_rounds_timed_out_check, drop column timed_out_seat;
alter table public.rps_rooms
  drop constraint rps_rooms_closed_check,
  drop column close_reason,
  add constraint rps_rooms_closed_check check ((status = 'closed') = (closed_at is not null and closed_by_seat is not null));
drop table public.rps_lifecycle_events;
drop table public.rps_online_settings;

revoke all on function public.rps_submit_move(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.rps_submit_move(uuid, text, bigint) to authenticated;

notify pgrst, 'reload schema';

commit;
