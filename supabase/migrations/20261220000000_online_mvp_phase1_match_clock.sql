-- =================================================================================================
-- RPS ARENA — Online MVP Phase 1: Shared Match Clock (EXPAND step: everything is added with the clock switched OFF)
-- Design: docs/implementation/active/ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md (PO-ON-14), decisions PO-ON-03, 04, 15, 16, 17.
-- Requires every earlier migration up to 20261219000000_ws09_online_presence.sql. Forward-only.
-- Run manually by the PO, after a backup: see docs/implementation/active/PHASE-1-MATCH-CLOCK-RUNBOOK.md.
--
-- Nothing changes for players until the clock is switched on:
--   select public.rps_set_online_switch('match_clock', true);   -- a separate, later step; NOT part of this migration
-- Until then new matches are created without a clock, and every replaced function gives the same results as before.
-- This migration creates no scheduled job and enables no extension (PO-Q12b is open).
--
-- Rules, for matches created while the clock is on (clock_managed):
--   Get Ready     round 1 opens 3 seconds after the match is created, also for a rematch.
--   Next Round    a round opens at most 8 seconds after the previous result is displayed, or 2 seconds after both
--                 players pressed Next Round, whichever comes first.
--   Move Timeout  10 seconds from the opening. One missing move loses the round; two timeouts in a row (in resolved
--                 rounds) by one player lose the match. No moves at all: the round is replayed once, then the match is
--                 cancelled, its room closes and nothing counts as a win, draw or loss.
--
-- "8 seconds from the result display": a result settled by a player's request is in the response to that request, so it
-- is displayed at the settlement time. A result settled by the background sweep is displayed to nobody yet: the first
-- request by a player before the opening then restarts the 8 seconds ONCE (round_result_sent_at). Only the database
-- clock is used; without such a request the stored opening stays, so an abandoned match still ends.
--
-- Lock order: 0 settings (shared advisory lock), 2 room, 4 match, 5 rematch request, 7 child rows. rps_submit_move now
-- locks the room before the match, because a timeout can close the room. The sweep uses SKIP LOCKED.
--
-- Function compatibility: one signature per name, no overloads. rps_submit_move gets a new optional parameter (dropped
-- and recreated in this transaction); changed contracts get new names (rps_leave_room_checked).
-- =================================================================================================

begin;

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------------------------------------------------
-- Preconditions: stop before changing anything when the database is not in the expected state.
-- ---------------------------------------------------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.rps_online_settings') is not null then
    raise exception 'Phase 1 precondition failed: this migration is already applied';
  end if;
  if to_regprocedure('public.rps_get_online_players(uuid[])') is null then
    raise exception 'Phase 1 precondition failed: 20261219000000_ws09_online_presence.sql is not applied';
  end if;
  if to_regprocedure('public.rps_submit_move(uuid,text,bigint)') is null
     or (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'rps_submit_move') <> 1 then
    raise exception 'Phase 1 precondition failed: expected exactly one rps_submit_move(uuid, text, bigint)';
  end if;
  if to_regprocedure('public.rps_leave_room(uuid)') is null
     or to_regprocedure('public.rps_lock_rematch_source(uuid)') is null
     or to_regprocedure('public.rps_accept_rematch(uuid,uuid)') is null then
    raise exception 'Phase 1 precondition failed: WS-05 / WS-06 are not applied';
  end if;
  if (select count(*) from pg_constraint c
      where (c.conrelid = 'public.rps_matches'::regclass
             and c.conname in ('rps_matches_status_check', 'rps_matches_end_reason_check', 'rps_matches_forfeit_check'))
         or (c.conrelid = 'public.rps_rooms'::regclass and c.conname = 'rps_rooms_closed_check')) <> 4 then
    raise exception 'Phase 1 precondition failed: an expected check constraint is missing or renamed';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------------------------------------------------

-- One row. Later phases add their own switches. match_clock_activated_at is never cleared: from the first activation
-- on, a legacy Leave request may not end an active match (see rps_leave_room).
create table public.rps_online_settings (
  id smallint primary key default 1 check (id = 1),
  match_clock boolean not null default false,
  match_clock_resumed_at timestamptz,
  match_clock_activated_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  constraint rps_online_settings_match_clock_check
    check (not match_clock or (match_clock_resumed_at is not null and match_clock_activated_at is not null))
);
insert into public.rps_online_settings default values;

-- What the clock did, without names, moves or codes. Deleted after 30 days by the sweep.
create table public.rps_lifecycle_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default clock_timestamp(),
  object_type text not null check (object_type in ('match', 'room')),
  object_id uuid not null,
  event text not null,
  source text not null check (source in ('request', 'sweep')),
  delay_ms bigint
);
create index rps_lifecycle_events_created_idx on public.rps_lifecycle_events (created_at);

alter table public.rps_online_settings enable row level security;
alter table public.rps_lifecycle_events enable row level security;
revoke all on public.rps_online_settings, public.rps_lifecycle_events from public, anon, authenticated;

-- Existing matches: clock_managed = false, so they are never timed.
alter table public.rps_matches
  add column clock_managed boolean not null default false,
  add column round_attempt smallint not null default 1 check (round_attempt in (1, 2)),
  add column round_opens_at timestamptz,
  add column round_deadline_at timestamptz,
  add column round_result_sent_at timestamptz,
  add column seat1_ready boolean not null default false,
  add column seat2_ready boolean not null default false,
  add column seat1_timeouts smallint not null default 0 check (seat1_timeouts between 0 and 2),
  add column seat2_timeouts smallint not null default 0 check (seat2_timeouts between 0 and 2),
  add column cancelled_at timestamptz,
  add column cancel_reason text check (cancel_reason is null or cancel_reason in ('mutual_timeout')),
  drop constraint rps_matches_status_check,
  add constraint rps_matches_status_check check (status in ('ready', 'in_progress', 'completed', 'cancelled')),
  add constraint rps_matches_cancelled_check check (
    (status = 'cancelled' and cancelled_at is not null and cancel_reason is not null)
    or (status <> 'cancelled' and cancelled_at is null and cancel_reason is null)
  ),
  drop constraint rps_matches_end_reason_check,
  add constraint rps_matches_end_reason_check check (end_reason in ('normal', 'forfeit', 'timeout')),
  drop constraint rps_matches_forfeit_check,
  -- A forfeit is won by the other seat. A match lost by two timeouts in a row has a winner and no leaving seat.
  add constraint rps_matches_forfeit_check check (
    (end_reason = 'normal' and forfeited_seat is null)
    or (end_reason = 'forfeit' and forfeited_seat is not null and status = 'completed'
        and winner_seat is not null and winner_seat = 3 - forfeited_seat)
    or (end_reason = 'timeout' and forfeited_seat is null and status = 'completed' and winner_seat is not null)
  ),
  -- A match under the clock always has its next opening and deadline.
  add constraint rps_matches_clock_check check (
    not clock_managed or status <> 'in_progress'
    or (round_opens_at is not null and round_deadline_at is not null and round_deadline_at > round_opens_at)
  );

create index rps_matches_open_deadline_idx on public.rps_matches (round_deadline_at)
  where clock_managed and status = 'in_progress';

-- The seat that did not play in time; it lost the round.
alter table public.rps_match_rounds
  add column timed_out_seat smallint,
  add constraint rps_match_rounds_timed_out_check check (
    timed_out_seat is null or (timed_out_seat in (1, 2) and winner_seat is not null and winner_seat = 3 - timed_out_seat)
  );

-- A room can now close without a leaver (cancelled match). Rooms closed earlier keep close_reason null.
alter table public.rps_rooms
  add column close_reason text check (close_reason is null or close_reason in ('left', 'match_cancelled')),
  drop constraint rps_rooms_closed_check,
  add constraint rps_rooms_closed_check check (
    (status = 'closed' and closed_at is not null
     and (closed_by_seat is not null or (close_reason is not null and close_reason <> 'left')))
    or (status <> 'closed' and closed_at is null and closed_by_seat is null and close_reason is null)
  );

-- A completed OR cancelled match never changes again (trigger unchanged, function replaced).
create or replace function public.rps_matches_completed_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status in ('completed', 'cancelled') and (
       new.status, new.winner_seat, new.end_reason, new.forfeited_seat, new.seat1_wins, new.seat2_wins, new.draws,
       new.tiebreak_draws, new.current_round, new.state_version, new.started_at, new.completed_at,
       new.clock_managed, new.round_attempt, new.round_opens_at, new.round_deadline_at,
       new.seat1_timeouts, new.seat2_timeouts, new.cancelled_at, new.cancel_reason
     ) is distinct from (
       old.status, old.winner_seat, old.end_reason, old.forfeited_seat, old.seat1_wins, old.seat2_wins, old.draws,
       old.tiebreak_draws, old.current_round, old.state_version, old.started_at, old.completed_at,
       old.clock_managed, old.round_attempt, old.round_opens_at, old.round_deadline_at,
       old.seat1_timeouts, old.seat2_timeouts, old.cancelled_at, old.cancel_reason
     ) then
    raise exception 'MATCH_IMMUTABLE';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------------------------------

-- The approved times, in one place (PO-ON-03, PO-ON-15, PO-ON-16).
create function public.rps_clock_interval(p_name text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_name
    when 'get_ready' then interval '3 seconds'
    when 'next_round' then interval '8 seconds'
    when 'both_ready' then interval '2 seconds'
    when 'move' then interval '10 seconds'
  end
$$;

-- Lock level 0. Held to the end of the transaction, so no request runs half under the old and half under the new
-- setting. Take it before any row lock.
create function public.rps_lock_online_settings()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock_shared(hashtextextended('rps_online_settings', 0));
end;
$$;

create function public.rps_match_clock_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.match_clock from public.rps_online_settings s where s.id = 1
$$;

create function public.rps_log_event(
  p_object_type text, p_object_id uuid, p_event text, p_by_request boolean, p_delay interval default null
)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.rps_lifecycle_events (object_type, object_id, event, source, delay_ms)
  values (p_object_type, p_object_id, p_event, case when p_by_request then 'request' else 'sweep' end,
          (extract(epoch from p_delay) * 1000)::bigint)
$$;

-- Close a room whose row lock the caller holds. p_seat: the leaving seat, or null when nobody left.
create function public.rps_close_room_locked(p_room_id uuid, p_reason text, p_seat smallint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  -- No rematch can follow in a closed room.
  update public.rps_match_rematches rr
  set status = 'cancelled', updated_at = clock_timestamp()
  from public.rps_matches m
  where rr.source_match_id = m.id and m.source_room_id = p_room_id and rr.status = 'pending';

  update public.rps_rooms
  set status = 'closed', closed_at = clock_timestamp(), closed_by_seat = p_seat, close_reason = p_reason,
      state_version = state_version + 1, updated_at = clock_timestamp()
  where id = p_room_id and status <> 'closed';
end;
$$;

-- The only place that creates a match (first match and rematch). The caller holds the settings and room locks.
create function public.rps_create_match(p_source_type text, p_room_id uuid, p_format text, p_seat1 uuid, p_seat2 uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_clock boolean := public.rps_match_clock_on();
  v_opens timestamptz := v_now + public.rps_clock_interval('get_ready');
  v_id uuid;
begin
  insert into public.rps_matches (
    source_type, source_room_id, status, state_version, created_at, started_at, match_format,
    clock_managed, round_opens_at, round_deadline_at
  )
  values (
    p_source_type, p_room_id, 'in_progress', 1, v_now, v_now, p_format,
    v_clock,
    case when v_clock then v_opens end,
    case when v_clock then v_opens + public.rps_clock_interval('move') end
  )
  returning id into v_id;

  insert into public.rps_match_players (match_id, rps_user_id, seat)
  values (v_id, p_seat1, 1), (v_id, p_seat2, 2);

  if v_clock then
    perform public.rps_log_event('match', v_id, 'match_created', true);
  end if;
  return v_id;
end;
$$;

-- Record the result of the CURRENT round (match row locked by the caller) and complete the match or move to the next
-- round: the WS-04 scoring, plus timeout streaks and the schedule of the next round. Does not change state_version:
-- the caller increases it BEFORE this call, because a completed match is final.
--   p_timed_out  the seat without a move (it lost the round), or null when both played.
create function public.rps_record_round_locked(
  p_match_id uuid, p_winner smallint, p_timed_out smallint, p_now timestamptz, p_by_request boolean
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_target smallint;
  v_s1 smallint;
  v_s2 smallint;
  v_draws smallint;
  v_tiebreak_draws integer;
  v_t1 smallint;
  v_t2 smallint;
  v_phase text;
  v_done boolean := false;
  v_match_winner smallint;
  v_reason text := 'normal';
  v_opens timestamptz;
begin
  select * into v_match from public.rps_matches m where m.id = p_match_id for update;

  insert into public.rps_match_rounds (match_id, round_number, round_type, winner_seat, resolved_at, timed_out_seat)
  values (p_match_id, v_match.current_round, v_match.phase, p_winner, p_now, p_timed_out);

  v_s1 := v_match.seat1_wins;
  v_s2 := v_match.seat2_wins;
  v_draws := v_match.draws;
  v_tiebreak_draws := v_match.tiebreak_draws;
  v_phase := v_match.phase;
  -- Timeouts in a row, over resolved rounds: a round this seat played resets its streak (PO-ON-03).
  v_t1 := case when p_timed_out = 1 then v_match.seat1_timeouts + 1 else 0 end;
  v_t2 := case when p_timed_out = 2 then v_match.seat2_timeouts + 1 else 0 end;

  if v_match.phase = 'tiebreak' then
    -- The first Tie-break round win decides the match; a Draw is followed by another Tie-break round (no limit).
    if p_winner is null then
      v_tiebreak_draws := v_tiebreak_draws + 1;
    else
      v_done := true;
      v_match_winner := p_winner;
    end if;
  else
    v_target := public.rps_format_target_wins(v_match.match_format);
    v_s1 := v_s1 + case when p_winner = 1 then 1 else 0 end;
    v_s2 := v_s2 + case when p_winner = 2 then 1 else 0 end;
    v_draws := v_draws + case when p_winner is null then 1 else 0 end;
    if v_s1 >= v_target or v_s2 >= v_target then
      v_done := true;
      v_match_winner := case when v_s1 >= v_target then 1 else 2 end;
    elsif v_match.current_round >= public.rps_format_max_rounds(v_match.match_format) then
      if v_match.match_format = 'single' then
        v_done := true; -- a Draw round is a Match Draw
      else
        v_phase := 'tiebreak';
      end if;
    end if;
  end if;

  if v_t1 >= 2 or v_t2 >= 2 then
    v_done := true;
    v_match_winner := 3 - p_timed_out;
    v_reason := 'timeout';
    v_phase := v_match.phase;
  end if;

  if v_match.clock_managed and p_timed_out is not null then
    perform public.rps_log_event('match', p_match_id, 'round_timed_out', p_by_request, p_now - v_match.round_deadline_at);
  end if;

  if v_done then
    update public.rps_matches
    set status = 'completed',
        winner_seat = v_match_winner,
        end_reason = v_reason,
        completed_at = p_now,
        seat1_wins = v_s1, seat2_wins = v_s2, draws = v_draws, tiebreak_draws = v_tiebreak_draws,
        seat1_timeouts = v_t1, seat2_timeouts = v_t2
    where id = p_match_id;
    if v_match.clock_managed then
      perform public.rps_log_event('match', p_match_id, 'match_completed', p_by_request);
    end if;
    return;
  end if;

  if v_match.clock_managed then
    -- While the clock is off the next round can be played at once; switching on again schedules it anew.
    v_opens := p_now + case when public.rps_match_clock_on() then public.rps_clock_interval('next_round')
                            else interval '0' end;
  end if;
  update public.rps_matches
  set current_round = current_round + 1,
      phase = v_phase,
      seat1_wins = v_s1, seat2_wins = v_s2, draws = v_draws, tiebreak_draws = v_tiebreak_draws,
      seat1_timeouts = v_t1, seat2_timeouts = v_t2,
      round_attempt = 1,
      seat1_ready = false, seat2_ready = false,
      round_opens_at = v_opens,
      round_deadline_at = v_opens + public.rps_clock_interval('move'),
      round_result_sent_at = case when v_match.clock_managed and p_by_request then p_now end
  where id = p_match_id;
end;
$$;

-- Resolve the CURRENT round once both participants have a move for it. Same contract as before: takes the match-row
-- lock itself, returns true only when this call resolved a round, does not change state_version.
create or replace function public.rps_resolve_match_locked(p_match_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_seat1 text;
  v_seat2 text;
begin
  select * into v_match from public.rps_matches m where m.id = p_match_id for update;
  if not found or v_match.status <> 'in_progress' then
    return false;
  end if;

  select max(mm.move) filter (where mm.seat = 1), max(mm.move) filter (where mm.seat = 2)
  into v_seat1, v_seat2
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.round_number = v_match.current_round;
  if v_seat1 is null or v_seat2 is null then
    return false;
  end if;

  perform public.rps_record_round_locked(
    p_match_id, public.rps_round_winner_seat(v_seat1, v_seat2), null::smallint, clock_timestamp(), true);
  return true;
end;
$$;

-- Whether the clock has something to write for this match now. Also used without a lock, as a cheap check first.
create function public.rps_match_is_due(p_match public.rps_matches, p_now timestamptz, p_by_request boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    s.match_clock and p_match.clock_managed and p_match.status = 'in_progress' and (
      -- Scheduled before the clock was last switched on.
      p_match.round_opens_at < s.match_clock_resumed_at
      or p_now >= p_match.round_deadline_at
      -- The first player to see a result settled by the sweep (never for the Get Ready countdown).
      or (p_by_request and p_now < p_match.round_opens_at and p_match.round_result_sent_at is null
          and (p_match.current_round > 1 or p_match.round_attempt > 1))
    ), false)
  from public.rps_online_settings s
  where s.id = 1
$$;

-- Apply whatever is overdue, exactly once. The caller holds the settings, room and match locks and reads p_now after
-- taking them. Returns true when something changed (state_version then increased by exactly one).
create function public.rps_settle_match_locked(p_match_id uuid, p_now timestamptz, p_by_request boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_resumed timestamptz;
  v_opens timestamptz := p_now + public.rps_clock_interval('next_round');
  v_moves integer;
  v_played smallint;
  v_late interval;
begin
  select * into v_match from public.rps_matches m where m.id = p_match_id for update;
  if not found or not public.rps_match_is_due(v_match, p_now, p_by_request) then
    return false;
  end if;
  select s.match_clock_resumed_at into v_resumed from public.rps_online_settings s where s.id = 1;

  -- First, because nothing may change once the round below completes or cancels the match.
  update public.rps_matches set state_version = state_version + 1 where id = p_match_id;

  if v_match.round_opens_at < v_resumed or p_now < v_match.round_opens_at then
    -- Clock switched on again: a complete new pause and 10 seconds; moves, attempt and streaks stay.
    -- Or: this response is the first display of a result settled by the sweep; the 8 seconds start now, once.
    update public.rps_matches
    set round_opens_at = v_opens,
        round_deadline_at = v_opens + public.rps_clock_interval('move'),
        round_result_sent_at = case when p_by_request then p_now end,
        seat1_ready = false, seat2_ready = false
    where id = p_match_id;
    return true;
  end if;

  v_late := p_now - v_match.round_deadline_at;
  select count(*), max(mm.seat) into v_moves, v_played
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.round_number = v_match.current_round;

  if v_moves >= 2 then
    perform public.rps_resolve_match_locked(p_match_id); -- safety net: the second move normally resolves the round
  elsif v_moves = 1 then
    perform public.rps_record_round_locked(p_match_id, (v_played)::smallint, (3 - v_played)::smallint, p_now, p_by_request);
  elsif v_match.round_attempt = 1 then
    -- Nobody played: the same round once more. Not an individual timeout, so the streaks stay (PO-ON-03).
    update public.rps_matches
    set round_attempt = 2,
        round_opens_at = v_opens,
        round_deadline_at = v_opens + public.rps_clock_interval('move'),
        round_result_sent_at = case when p_by_request then p_now end,
        seat1_ready = false, seat2_ready = false
    where id = p_match_id;
    perform public.rps_log_event('match', p_match_id, 'round_retried', p_by_request, v_late);
  else
    -- Nobody played in the replay either: cancelled, without winner or loser (PO-ON-04).
    update public.rps_matches
    set status = 'cancelled', cancelled_at = p_now, cancel_reason = 'mutual_timeout'
    where id = p_match_id;
    perform public.rps_log_event('match', p_match_id, 'match_cancelled', p_by_request, v_late);
    if v_match.source_room_id is not null then
      perform public.rps_close_room_locked(v_match.source_room_id, 'match_cancelled', null::smallint);
    end if;
  end if;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Room state: adds closeReason.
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
    'closeReason', r.close_reason,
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
-- Match state (WS-06 version). A match without a clock returns exactly the same fields as before. Added:
--   rounds[].timedOutSeat  only for a round lost by a timeout (its missing move is simply not in moves)
--   clock_managed match:   roundAttempt and serverNow always; syncRequired, roundOpensAt, roundDeadlineAt, viewerReady
--                          and opponentReady only while it is in progress and the clock is on
--   cancelled match:       cancelReason, cancelledAt
-- Read-only: an overdue round is reported as stored; only rps_sync_match and player actions settle it.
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
  v_extra jsonb := '{}'::jsonb;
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

  -- Resolved rounds only: a round row exists only after the round was resolved (both moves, or one timeout).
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
    ) || case when r.timed_out_seat is null then '{}'::jsonb else jsonb_build_object('timedOutSeat', r.timed_out_seat) end
    order by r.round_number
  ), '[]'::jsonb),
  count(*) filter (where r.round_type = 'main')
  into v_rounds, v_main_played
  from public.rps_match_rounds r
  where r.match_id = p_match_id;

  -- The last round's moves, once the match is completed by that round. Never after a forfeit or a cancellation.
  v_moves := null;
  if v_match.status = 'completed' and v_match.end_reason in ('normal', 'timeout') then
    select coalesce(jsonb_agg(jsonb_build_object('seat', mm.seat, 'move', mm.move) order by mm.seat), '[]'::jsonb)
    into v_moves
    from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.round_number = v_match.current_round;
  end if;

  if v_match.clock_managed then
    v_extra := jsonb_build_object('roundAttempt', v_match.round_attempt, 'serverNow', clock_timestamp());
    if v_match.status = 'in_progress' and public.rps_match_clock_on() then
      v_extra := v_extra || jsonb_build_object(
        'syncRequired', true,
        'roundOpensAt', v_match.round_opens_at,
        'roundDeadlineAt', v_match.round_deadline_at,
        'viewerReady', case when v_viewer_seat = 1 then v_match.seat1_ready else v_match.seat2_ready end,
        'opponentReady', case when v_viewer_seat = 1 then v_match.seat2_ready else v_match.seat1_ready end
      );
    end if;
  end if;
  if v_match.status = 'cancelled' then
    v_extra := v_extra || jsonb_build_object('cancelReason', v_match.cancel_reason, 'cancelledAt', v_match.cancelled_at);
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
  ) || v_extra;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Sync: apply what is overdue, then return the caller's state. Called by the visible page (POST) at short intervals.
-- Takes no lock and writes nothing while nothing is due.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_sync_match(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  select * into v_match from public.rps_matches m where m.id = p_match_id;
  if public.rps_match_is_due(v_match, clock_timestamp(), true) then
    perform public.rps_lock_online_settings();
    perform public.rps_lock_rematch_source(p_match_id); -- room, then match
    perform public.rps_settle_match_locked(p_match_id, clock_timestamp(), true);
  end if;
  return public.rps_match_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Next Round, for the named round and attempt only, and only while that round waits to open. Anything else (stale,
-- repeated, too late, Get Ready countdown, clock off) changes nothing and returns the current state.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_ready_next_round(p_match_id uuid, p_round bigint, p_attempt smallint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_seat smallint := public.rps_require_match_participant(p_match_id, v_me);
  v_match public.rps_matches;
  v_now timestamptz;
  v_both boolean;
  v_opens timestamptz;
begin
  perform public.rps_lock_online_settings();
  perform public.rps_lock_rematch_source(p_match_id); -- room, then match
  v_now := clock_timestamp();
  perform public.rps_settle_match_locked(p_match_id, v_now, true);
  select * into v_match from public.rps_matches m where m.id = p_match_id;

  if v_match.status = 'in_progress' and v_match.clock_managed and public.rps_match_clock_on()
     and p_round is not distinct from v_match.current_round and p_attempt is not distinct from v_match.round_attempt
     and v_now < v_match.round_opens_at
     and (v_match.current_round > 1 or v_match.round_attempt > 1)
     and not (case when v_seat = 1 then v_match.seat1_ready else v_match.seat2_ready end) then
    v_both := case when v_seat = 1 then v_match.seat2_ready else v_match.seat1_ready end;
    -- The opening can only move earlier.
    v_opens := case when v_both then least(v_match.round_opens_at, v_now + public.rps_clock_interval('both_ready'))
                    else v_match.round_opens_at end;
    update public.rps_matches
    set seat1_ready = seat1_ready or v_seat = 1,
        seat2_ready = seat2_ready or v_seat = 2,
        round_opens_at = v_opens,
        round_deadline_at = v_opens + public.rps_clock_interval('move'),
        state_version = state_version + 1
    where id = p_match_id;
  end if;
  return public.rps_match_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Submit. A match without a clock: the WS-04 rules, unchanged. A timed match: round AND attempt are required
-- (CLIENT_OUTDATED for a page loaded before the release), and the move counts only from the opening until before the
-- deadline, by the database clock read once after the locks.
-- A raised error would undo a settlement made by this same request, so the result is then returned as the current state
-- with accepted = false.
-- ---------------------------------------------------------------------------------------------------------------------
drop function public.rps_submit_move(uuid, text, bigint);

create function public.rps_submit_move(
  p_match_id uuid, p_move text, p_round bigint default null, p_attempt smallint default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
  v_round bigint;
  v_seat smallint;
  v_existing text;
  v_now timestamptz;
  v_settled boolean := false;
  v_error text;
begin
  -- Participant check first: a non-participant gets the same answer as a missing match and never takes a lock.
  v_seat := public.rps_require_match_participant(p_match_id, v_me);

  -- Serialize every submission, resolution, departure and timeout of this match: settings, room, match.
  perform public.rps_lock_online_settings();
  v_match := public.rps_lock_rematch_source(p_match_id);
  v_now := clock_timestamp();

  if p_move is null or p_move not in ('rock', 'paper', 'scissors') then
    raise exception 'INVALID_MOVE';
  end if;

  if v_match.clock_managed then
    if p_round is null or p_attempt is null then
      raise exception 'CLIENT_OUTDATED';
    end if;
    v_settled := public.rps_settle_match_locked(p_match_id, v_now, true);
    if v_settled then
      select * into v_match from public.rps_matches m where m.id = p_match_id;
    end if;
  end if;

  v_round := coalesce(p_round, v_match.current_round);
  if v_round < 1 then
    v_error := 'ROUND_NOT_ACTIVE';
  elsif v_round > v_match.current_round then
    -- A round that has not started (or, once the match ended, a round that will never exist).
    v_error := case when v_match.status <> 'in_progress' then 'MATCH_NOT_ACTIVE' else 'ROUND_NOT_ACTIVE' end;
  elsif v_match.clock_managed and v_round = v_match.current_round and p_attempt <> v_match.round_attempt then
    v_error := 'ROUND_NOT_ACTIVE'; -- a late move of the first attempt never counts in the replay
  else
    select mm.move into v_existing
    from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.round_number = v_round and mm.rps_user_id = v_me;

    if v_existing is not null then
      if v_existing = p_move then
        -- Same-move retry (current or earlier round, also after completion): no new row, no version change. Completes a
        -- current round that still has both moves unresolved.
        if v_round = v_match.current_round and public.rps_resolve_match_locked(p_match_id) then
          update public.rps_matches set state_version = state_version + 1 where id = p_match_id;
        end if;
        return public.rps_match_state(p_match_id, v_me);
      end if;
      v_error := 'MOVE_ALREADY_SUBMITTED';
    elsif v_match.status <> 'in_progress' then
      v_error := 'MATCH_NOT_ACTIVE';
    elsif v_round < v_match.current_round then
      v_error := 'ROUND_NOT_ACTIVE'; -- an earlier round is already resolved
    elsif v_match.clock_managed and public.rps_match_clock_on() and v_now < v_match.round_opens_at then
      v_error := 'ROUND_NOT_OPEN';
    end if;
    -- No deadline check here: at or after the deadline the settlement above has already ended the round.
  end if;

  if v_error is not null then
    if v_settled then
      return public.rps_match_state(p_match_id, v_me) || jsonb_build_object('accepted', false);
    end if;
    raise exception '%', v_error;
  end if;

  insert into public.rps_match_moves (match_id, rps_user_id, seat, move, round_number, submitted_at)
  values (p_match_id, v_me, v_seat, p_move, v_round, v_now);

  update public.rps_matches
  set state_version = state_version + 1
  where id = p_match_id;

  -- Second move of the round: resolve in this same transaction (no-op after the first move).
  perform public.rps_resolve_match_locked(p_match_id);

  return public.rps_match_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Leave
-- ---------------------------------------------------------------------------------------------------------------------

-- Internal: end the active match (if any) by forfeit of the caller and close the room. Room and match rows are locked.
create function public.rps_depart_room_locked(p_room_id uuid, p_me uuid, p_seat smallint, p_active uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_match_seat smallint;
begin
  if p_active is not null then
    select mp.seat into v_match_seat
    from public.rps_match_players mp
    where mp.match_id = p_active and mp.rps_user_id = p_me;

    if v_match_seat is not null then
      update public.rps_matches
      set status = 'completed',
          winner_seat = 3 - v_match_seat,
          end_reason = 'forfeit',
          forfeited_seat = v_match_seat,
          started_at = coalesce(started_at, clock_timestamp()),
          completed_at = clock_timestamp(),
          state_version = state_version + 1
      where id = p_active;
    end if;
  end if;
  perform public.rps_close_room_locked(p_room_id, 'left', p_seat);
end;
$$;

-- Leave the room while seeing a certain match: p_expected_match_id is the match on the caller's screen, or null for a
-- room without a match. If the room has moved on (for example a rematch started in another tab), nothing changes and
-- accepted is false. Returns { accepted, room, match }. A closed room returns its recorded state.
create function public.rps_leave_room_checked(p_room_id uuid, p_expected_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_seat smallint;
  v_status text;
  v_active uuid;
  v_latest uuid;
  v_accepted boolean := true;
begin
  select rm.seat into v_seat
  from public.rps_room_members rm
  where rm.room_id = p_room_id and rm.rps_user_id = v_me;
  if v_seat is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  perform public.rps_lock_online_settings();
  select r.status into v_status from public.rps_rooms r where r.id = p_room_id for update;

  if v_status <> 'closed' then
    select m.id into v_active
    from public.rps_matches m
    where m.source_room_id = p_room_id and m.status in ('ready', 'in_progress')
    for update;

    -- A timeout that is already due comes first: it may have ended the match and closed the room.
    if v_active is not null and public.rps_settle_match_locked(v_active, clock_timestamp(), true) then
      select m.id into v_active
      from public.rps_matches m
      where m.source_room_id = p_room_id and m.status in ('ready', 'in_progress');
      select r.status into v_status from public.rps_rooms r where r.id = p_room_id;
    end if;
  end if;

  select m.id into v_latest
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_status <> 'closed' then
    v_accepted := p_expected_match_id is not distinct from coalesce(v_active, v_latest);
    if v_accepted then
      perform public.rps_depart_room_locked(p_room_id, v_me, v_seat, v_active);
    end if;
  end if;

  return jsonb_build_object(
    'accepted', v_accepted,
    'room', public.rps_room_state(p_room_id, v_me),
    'match', case when v_latest is null then null else public.rps_match_state(v_latest, v_me) end
  );
end;
$$;

-- Legacy request without the expected match (pages loaded before the release). As before until the clock has been
-- switched on once; from then on it never ends an active match, because it cannot say which match the player sees.
create or replace function public.rps_leave_room(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_seat smallint;
  v_status text;
  v_active uuid;
  v_latest uuid;
begin
  select rm.seat into v_seat
  from public.rps_room_members rm
  where rm.room_id = p_room_id and rm.rps_user_id = v_me;
  if v_seat is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  perform public.rps_lock_online_settings();
  select r.status into v_status from public.rps_rooms r where r.id = p_room_id for update;

  if v_status <> 'closed' then
    -- Locking the active match waits for a move being resolved: a match completed normally in the meantime is no
    -- longer active and keeps its result.
    select m.id into v_active
    from public.rps_matches m
    where m.source_room_id = p_room_id and m.status in ('ready', 'in_progress')
    for update;
    if v_active is not null
       and exists (select 1 from public.rps_online_settings s where s.match_clock_activated_at is not null) then
      raise exception 'LEAVE_MATCH_REQUIRED';
    end if;
    perform public.rps_depart_room_locked(p_room_id, v_me, v_seat, v_active);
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
-- Start and accepted rematch: same rules as before; the match is now created by rps_create_match, with the clock when
-- it is on.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_start_match(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_match_id uuid;
  v_seat1 uuid;
  v_seat2 uuid;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Serialize simultaneous start requests (and rematch acceptance and departure).
  perform public.rps_lock_online_settings();
  select * into v_room from public.rps_rooms where id = p_room_id for update;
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

    select rm.rps_user_id into v_seat1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 1;
    select rm.rps_user_id into v_seat2 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 2;
    if v_room.status <> 'full' or v_seat1 is null or v_seat2 is null then
      raise exception 'ROOM_NOT_FULL';
    end if;

    -- The match inherits the room's format, chosen by the creator; it never changes afterwards.
    v_match_id := public.rps_create_match('private_room', p_room_id, v_room.match_format, v_seat1, v_seat2);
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
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
  v_request public.rps_match_rematches;
  v_seat1 uuid;
  v_seat2 uuid;
  v_new uuid;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  perform public.rps_lock_online_settings();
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
  select mp.rps_user_id into v_seat1 from public.rps_match_players mp where mp.match_id = p_match_id and mp.seat = 1;
  select mp.rps_user_id into v_seat2 from public.rps_match_players mp where mp.match_id = p_match_id and mp.seat = 2;
  if v_seat1 is null or v_seat2 is null then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;
  v_new := public.rps_create_match(v_match.source_type, v_match.source_room_id, v_match.match_format, v_seat1, v_seat2);

  update public.rps_match_rematches
  set status = 'accepted', new_match_id = v_new, updated_at = clock_timestamp()
  where id = v_request.id;

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Background sweep. NOT scheduled by this migration (PO-Q12b). It ends matches that no open browser settles. Safe to
-- run late, twice or at the same time as player requests: each item is checked again under its locks, a busy item is
-- skipped (SKIP LOCKED) and a failing item is rolled back alone.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_sweep_games(p_limit integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_item record;
  v_settled integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('rps_sweep_games', 0)) then
    return jsonb_build_object('running', true);
  end if;
  perform public.rps_lock_online_settings();

  for v_item in
    select m.id, m.source_room_id
    from public.rps_matches m
    cross join public.rps_online_settings s
    where s.match_clock and m.clock_managed and m.status = 'in_progress'
      and (m.round_deadline_at <= clock_timestamp() or m.round_opens_at < s.match_clock_resumed_at)
    order by m.round_deadline_at
    limit least(greatest(coalesce(p_limit, 100), 0), 100)
  loop
    begin
      if v_item.source_room_id is not null then
        perform 1 from public.rps_rooms r where r.id = v_item.source_room_id for update skip locked;
        if not found then
          raise exception 'SWEEP_SKIP';
        end if;
      end if;
      perform 1 from public.rps_matches m where m.id = v_item.id for update skip locked;
      if not found then
        raise exception 'SWEEP_SKIP'; -- also releases the room lock of this item
      end if;
      if public.rps_settle_match_locked(v_item.id, clock_timestamp(), false) then
        v_settled := v_settled + 1;
      end if;
    exception when others then
      if sqlerrm = 'SWEEP_SKIP' then
        v_skipped := v_skipped + 1;
      else
        v_failed := v_failed + 1;
        raise warning 'rps_sweep_games: one match failed (sqlstate %)', sqlstate;
        perform public.rps_log_event('match', v_item.id, 'settlement_failed', false);
      end if;
    end;
  end loop;

  delete from public.rps_lifecycle_events e where e.created_at < clock_timestamp() - interval '30 days';
  return jsonb_build_object('settled', v_settled, 'skipped', v_skipped, 'failed', v_failed);
end;
$$;

-- Counts for monitoring. overdueMatches, playersInTwoActiveMatches and settlementFailures24h should be 0.
create function public.rps_online_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'matchClock', s.match_clock,
    'activeTimedMatches', (select count(*) from public.rps_matches m where m.clock_managed and m.status = 'in_progress'),
    'overdueMatches', (select count(*) from public.rps_matches m
                       where s.match_clock and m.clock_managed and m.status = 'in_progress'
                         and m.round_opens_at >= s.match_clock_resumed_at
                         and m.round_deadline_at < clock_timestamp() - interval '60 seconds'),
    'playersInTwoActiveMatches', (select count(*) from (
                       select mp.rps_user_id
                       from public.rps_match_players mp join public.rps_matches m on m.id = mp.match_id
                       where m.status in ('ready', 'in_progress')
                       group by mp.rps_user_id having count(*) > 1) x),
    'settlementFailures24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'settlement_failed' and e.created_at > clock_timestamp() - interval '24 hours'),
    'timedOutRounds24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'round_timed_out' and e.created_at > clock_timestamp() - interval '24 hours'),
    'cancelledMatches24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'match_cancelled' and e.created_at > clock_timestamp() - interval '24 hours')
  )
  from public.rps_online_settings s
  where s.id = 1
$$;

-- Switch a feature on or off (database owner only). The exclusive lock waits for running requests. Switching on what
-- is already on changes nothing. After switching on again, every open round gets a new pause and a full 10 seconds.
create function public.rps_set_online_switch(p_switch text, p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '10s'
as $$
begin
  if p_switch is distinct from 'match_clock' or p_on is null then
    raise exception 'UNKNOWN_SWITCH';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rps_online_settings', 0));
  update public.rps_online_settings
  set match_clock = p_on,
      match_clock_resumed_at = case when p_on then clock_timestamp() else match_clock_resumed_at end,
      match_clock_activated_at = case when p_on then coalesce(match_clock_activated_at, clock_timestamp())
                                      else match_clock_activated_at end,
      updated_at = clock_timestamp()
  where id = 1 and match_clock is distinct from p_on;
  return (select to_jsonb(s) from public.rps_online_settings s where s.id = 1);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. New and recreated functions receive Supabase's default grants (anon, authenticated, service_role), so
-- everything is revoked first. Helpers, sweep, health and switch: the database owner only.
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function
  public.rps_clock_interval(text),
  public.rps_lock_online_settings(),
  public.rps_match_clock_on(),
  public.rps_log_event(text, uuid, text, boolean, interval),
  public.rps_close_room_locked(uuid, text, smallint),
  public.rps_create_match(text, uuid, text, uuid, uuid),
  public.rps_record_round_locked(uuid, smallint, smallint, timestamptz, boolean),
  public.rps_match_is_due(public.rps_matches, timestamptz, boolean),
  public.rps_settle_match_locked(uuid, timestamptz, boolean),
  public.rps_depart_room_locked(uuid, uuid, smallint, uuid),
  public.rps_sweep_games(integer),
  public.rps_online_health(),
  public.rps_set_online_switch(text, boolean)
  from public, anon, authenticated, service_role;

revoke all on function
  public.rps_resolve_match_locked(uuid),
  public.rps_matches_completed_guard(),
  public.rps_room_state(uuid, uuid),
  public.rps_match_state(uuid, uuid),
  public.rps_sync_match(uuid),
  public.rps_ready_next_round(uuid, bigint, smallint),
  public.rps_submit_move(uuid, text, bigint, smallint),
  public.rps_leave_room_checked(uuid, uuid),
  public.rps_leave_room(uuid),
  public.rps_start_match(uuid),
  public.rps_accept_rematch(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_sync_match(uuid),
  public.rps_ready_next_round(uuid, bigint, smallint),
  public.rps_submit_move(uuid, text, bigint, smallint),
  public.rps_leave_room_checked(uuid, uuid),
  public.rps_leave_room(uuid),
  public.rps_start_match(uuid),
  public.rps_accept_rematch(uuid, uuid)
  to authenticated;

-- The API layer must learn the new functions. Takes effect at the commit; check it afterwards (runbook).
notify pgrst, 'reload schema';

commit;

-- ROLLBACK: only while the clock has never been switched on. See supabase/operations/phase1_rollback.sql.
