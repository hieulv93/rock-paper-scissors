-- =================================================================================================
-- RPS ARENA POC — WS-04 Online Best of 3 / Best of 5
-- Target: non-production Supabase project rps-arena-dev ONLY.
-- Requires (already applied, do not re-run): WS-01/WS-02, WS-03A, WS-03B and WS-03C migrations.
-- Review and execute manually in Supabase SQL Editor after local migration review.
--
-- Online match formats (PD-01, approved; Online ruleset separate from Computer Mode per DOM-OPEN-01/03):
--   single     1 round;  the round decides the match (a Draw round is a Match Draw) — existing behaviour.
--   best_of_3  at most 3 rounds; first to 2 round wins wins immediately; a Draw round uses up a round but awards no
--              win; if nobody has 2 wins after round 3 the match is a Draw.
--   best_of_5  at most 5 rounds; first to 3 round wins wins immediately; otherwise as best_of_3 (Draw after round 5).
-- The room creator chooses the format when creating the room; the match copies it at start; it never changes.
--
-- Changes:
--   * rps_rooms.match_format, rps_matches.match_format / current_round / seat1_wins / seat2_wins / draws.
--   * rps_match_rounds: one row per resolved round (winner seat or NULL for a Draw round).
--   * rps_match_moves.round_number: one immutable move per participant per round (PK and unique seat per round).
--   * Round resolution in the same transaction and match-row lock as the second submission (exactly once).
--   * rps_submit_move(p_match_id, p_move, p_round default NULL): optional round number so a retry can never be
--     applied to a later round; NULL means the current round (existing clients keep working).
--   * rps_create_private_room(p_match_format default 'single'); room/match state expose the format and score.
--   * Existing Single Round data is backfilled (round 1 rows and scores); no existing row loses information.
-- No table grants are added; all access remains RPC-only.
-- =================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_rooms
  add column match_format text not null default 'single'
    check (match_format in ('single', 'best_of_3', 'best_of_5'));

alter table public.rps_matches
  add column match_format text not null default 'single'
    check (match_format in ('single', 'best_of_3', 'best_of_5')),
  add column current_round smallint not null default 1 check (current_round between 1 and 5),
  add column seat1_wins smallint not null default 0 check (seat1_wins between 0 and 3),
  add column seat2_wins smallint not null default 0 check (seat2_wins between 0 and 3),
  add column draws smallint not null default 0 check (draws between 0 and 5);

create table public.rps_match_rounds (
  match_id uuid not null references public.rps_matches (id) on delete cascade,
  round_number smallint not null check (round_number between 1 and 5),
  winner_seat smallint check (winner_seat is null or winner_seat in (1, 2)),
  resolved_at timestamptz not null default now(),
  primary key (match_id, round_number)
);

alter table public.rps_match_moves
  add column round_number smallint not null default 1 check (round_number between 1 and 5);
alter table public.rps_match_moves drop constraint rps_match_moves_pkey;
alter table public.rps_match_moves add primary key (match_id, round_number, rps_user_id);
alter table public.rps_match_moves drop constraint rps_match_moves_seat_key;
alter table public.rps_match_moves add constraint rps_match_moves_round_seat_key unique (match_id, round_number, seat);

-- Backfill: every existing match is Single Round. A completed one has exactly one resolved round.
insert into public.rps_match_rounds (match_id, round_number, winner_seat, resolved_at)
select m.id, 1, m.winner_seat, m.completed_at
from public.rps_matches m
where m.status = 'completed';

update public.rps_matches
set seat1_wins = case when winner_seat = 1 then 1 else 0 end,
    seat2_wins = case when winner_seat = 2 then 1 else 0 end,
    draws = case when winner_seat is null then 1 else 0 end
where status = 'completed';

-- The format of a room and of a match never changes (defence in depth; clients have no table privileges at all).
create function public.rps_match_format_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.match_format is distinct from old.match_format then
    raise exception 'MATCH_FORMAT_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger rps_rooms_match_format_immutable
  before update on public.rps_rooms
  for each row execute function public.rps_match_format_immutable();

create trigger rps_matches_match_format_immutable
  before update on public.rps_matches
  for each row execute function public.rps_match_format_immutable();

alter table public.rps_match_rounds enable row level security;
revoke all on public.rps_match_rounds from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Format rules (internal). Mirrored by getOnlineFormatRules() in src/features/online/match-result.ts.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_format_target_wins(p_format text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case p_format when 'best_of_3' then 2::smallint when 'best_of_5' then 3::smallint else 1::smallint end
$$;

create function public.rps_format_max_rounds(p_format text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case p_format when 'best_of_3' then 3::smallint when 'best_of_5' then 5::smallint else 1::smallint end
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: resolve the CURRENT round of an in_progress match once both participants have a move for it. Takes the
-- match-row lock itself (re-entrant for callers that hold it), so each round resolves exactly once; the round row's
-- primary key is the backstop. Then either completes the match (target wins reached, or the last round played) or
-- opens the next round. Returns true only when this call resolved a round. Does not change state_version.
-- ---------------------------------------------------------------------------------------------------------------------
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

  insert into public.rps_match_rounds (match_id, round_number, winner_seat)
  values (p_match_id, v_match.current_round, v_winner);

  v_s1 := v_match.seat1_wins + case when v_winner = 1 then 1 else 0 end;
  v_s2 := v_match.seat2_wins + case when v_winner = 2 then 1 else 0 end;
  v_draws := v_match.draws + case when v_winner is null then 1 else 0 end;
  v_target := public.rps_format_target_wins(v_match.match_format);

  if v_s1 >= v_target or v_s2 >= v_target
     or v_match.current_round >= public.rps_format_max_rounds(v_match.match_format) then
    -- Match over: a winner only if someone reached the target; otherwise a Match Draw (PD-01).
    update public.rps_matches
    set status = 'completed',
        seat1_wins = v_s1,
        seat2_wins = v_s2,
        draws = v_draws,
        winner_seat = case when v_s1 >= v_target then 1 when v_s2 >= v_target then 2 else null end,
        completed_at = now()
    where id = p_match_id and status = 'in_progress';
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

-- ---------------------------------------------------------------------------------------------------------------------
-- Viewer-specific match state (replaces the WS-03C version; same signature, same privileges).
--   * viewerMove / viewerMoveSubmitted / opponentMoveSubmitted describe the CURRENT round (the last round once the
--     match is completed). The opponent's move for an unresolved round is never included.
--   * rounds: every RESOLVED round with both moves and its winner seat (public to both participants).
--   * moves: both moves of the last round once the match is completed (unchanged meaning for Single Round).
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
      'winnerSeat', r.winner_seat,
      'moves', (
        select coalesce(jsonb_agg(jsonb_build_object('seat', mm.seat, 'move', mm.move) order by mm.seat), '[]'::jsonb)
        from public.rps_match_moves mm
        where mm.match_id = r.match_id and mm.round_number = r.round_number
      )
    )
    order by r.round_number
  ), '[]'::jsonb)
  into v_rounds
  from public.rps_match_rounds r
  where r.match_id = p_match_id;

  v_moves := null;
  if v_match.status = 'completed' then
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
    'maxRounds', public.rps_format_max_rounds(v_match.match_format),
    'currentRound', v_match.current_round,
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
    'createdAt', v_match.created_at,
    'startedAt', v_match.started_at,
    'completedAt', v_match.completed_at
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Submit (replaces the WS-03C function; the 2-argument signature is dropped and replaced by one function with an
-- optional round). One transaction under the match-row lock: validate, insert, and resolve the round when the second
-- move arrives. state_version increases by exactly one per accepted new move, never on retries or errors.
-- ---------------------------------------------------------------------------------------------------------------------
drop function public.rps_submit_move(uuid, text);

create function public.rps_submit_move(p_match_id uuid, p_move text, p_round smallint default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_status text;
  v_current smallint;
  v_round smallint;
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

-- ---------------------------------------------------------------------------------------------------------------------
-- Rooms: the creator chooses the format (replaces the WS-02 zero-argument create; the default keeps existing callers
-- working). Room state exposes the format. Start copies the room's format to the match.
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

drop function public.rps_create_private_room();

create function public.rps_create_private_room(p_match_format text default 'single')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room uuid;
  v_attempt integer := 0;
  v_format text := coalesce(p_match_format, 'single');
begin
  if v_format not in ('single', 'best_of_3', 'best_of_5') then
    raise exception 'INVALID_MATCH_FORMAT';
  end if;

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.rps_rooms (join_code, created_by, match_format)
      values (public.rps_new_join_code(), v_me, v_format)
      returning id into v_room;
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise exception 'SERVER_ERROR';
      end if;
    end;
  end loop;

  insert into public.rps_room_members (room_id, rps_user_id, seat) values (v_room, v_me, 1);

  return public.rps_room_state(v_room, v_me);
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

  -- Lock the room to serialize simultaneous start requests.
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

  select count(*) into v_member_count
  from public.rps_room_members rm
  where rm.room_id = p_room_id;

  if v_room.status <> 'full' or v_member_count <> 2 then
    raise exception 'ROOM_NOT_FULL';
  end if;

  select m.id into v_match_id
  from public.rps_matches m
  where m.source_room_id = p_room_id
    and m.status in ('ready', 'in_progress')
  order by m.created_at desc
  limit 1;

  if v_match_id is null then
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
-- Privileges: helpers callable by no client role; client RPCs by authenticated only. Dropped-and-recreated functions
-- receive Supabase's default grants, so every function is revoked explicitly before the client grants.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_match_format_immutable(),
  public.rps_format_target_wins(text),
  public.rps_format_max_rounds(text),
  public.rps_resolve_match_locked(uuid),
  public.rps_match_state(uuid, uuid),
  public.rps_room_state(uuid, uuid),
  public.rps_submit_move(uuid, text, smallint),
  public.rps_create_private_room(text),
  public.rps_start_match(uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_submit_move(uuid, text, smallint),
  public.rps_create_private_room(text),
  public.rps_start_match(uuid)
  to authenticated;

commit;
