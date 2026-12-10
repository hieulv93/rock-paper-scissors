-- =================================================================================================
-- RPS ARENA POC — WS-03C Server-authoritative Match Resolution
-- Target: non-production Supabase project rps-arena-dev ONLY.
-- Requires (already applied, do not re-run): 20261210000000_ws01_ws02_identity_private_room.sql,
--   20261210010000_ws03a_match_foundation.sql, 20261210020000_ws03b_hidden_move_submission.sql.
-- Review and execute manually in Supabase SQL Editor after local migration review.
--
-- WS-03C:
--   * rps_round_winner_seat: the Rock-Paper-Scissors rule (seat 1 vs seat 2). PostgreSQL cannot call the TypeScript
--     engine, so the rule is mirrored here and cross-checked against getRoundResult() (src/features/online/
--     match-result.ts and its unit test) and against all nine combinations in supabase/tests/ws03c_verification.sql.
--   * rps_resolve_match_locked: completes an in_progress match that has both moves, exactly once.
--   * rps_submit_move (replaced): resolves atomically in the same transaction as the second submission; a same-move
--     retry after completion returns the completed state; a different move is still rejected.
--   * rps_match_state (replaced): adds `viewerMove` (the caller's OWN move only) so a refreshed player still sees what
--     they locked in. The opponent's move is still revealed only when the match is completed.
--   * rps_get_room_match: member-only read of a room's latest match (or null), so re-entry recovers the existing match
--     instead of starting a new one.
--   * One-time repair: matches left 'in_progress' with both moves by WS-03B are resolved by this migration.
-- No table grants are added; all access remains RPC-only.
-- =================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Rule: winner seat for (seat 1 move, seat 2 move); NULL means draw. Inputs are guaranteed valid by the table CHECK.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_round_winner_seat(p_seat1_move text, p_seat2_move text)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_seat1_move = p_seat2_move then null::smallint
    when (p_seat1_move = 'rock' and p_seat2_move = 'scissors')
      or (p_seat1_move = 'scissors' and p_seat2_move = 'paper')
      or (p_seat1_move = 'paper' and p_seat2_move = 'rock') then 1::smallint
    else 2::smallint
  end
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: resolve an in_progress match that has exactly two moves (one per seat). Takes the match-row lock itself
-- (re-entrant for a caller that already holds it), so resolution happens at most once. Returns true only when this call
-- completed the match. Does not change state_version; callers do.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_resolve_match_locked(p_match_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_count integer;
  v_seat1 text;
  v_seat2 text;
begin
  select m.status into v_status
  from public.rps_matches m
  where m.id = p_match_id
  for update;

  if not found or v_status <> 'in_progress' then
    return false;
  end if;

  select count(*),
         max(mm.move) filter (where mm.seat = 1),
         max(mm.move) filter (where mm.seat = 2)
  into v_count, v_seat1, v_seat2
  from public.rps_match_moves mm
  where mm.match_id = p_match_id;

  if v_count <> 2 or v_seat1 is null or v_seat2 is null then
    return false;
  end if;

  update public.rps_matches
  set status = 'completed',
      winner_seat = public.rps_round_winner_seat(v_seat1, v_seat2),
      completed_at = now()
  where id = p_match_id and status = 'in_progress';

  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Viewer-specific state (replaces WS-03A version; same signature, same privileges). Adds viewerMove = the caller's own
-- move or null. Both moves (`moves`) are still returned only once the match is completed.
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

  -- The viewer's OWN move only (never the opponent's).
  select mm.move into v_viewer_move
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.rps_user_id = p_viewer;

  select exists (
    select 1 from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.seat = v_opponent_seat
  ) into v_opponent_submitted;

  select coalesce(jsonb_agg(
    jsonb_build_object('seat', mp.seat, 'isViewer', mp.rps_user_id = p_viewer)
    order by mp.seat
  ), '[]'::jsonb)
  into v_players
  from public.rps_match_players mp
  where mp.match_id = p_match_id;

  v_moves := null;
  if v_match.status = 'completed' then
    select coalesce(jsonb_agg(
      jsonb_build_object('seat', mm.seat, 'move', mm.move)
      order by mm.seat
    ), '[]'::jsonb)
    into v_moves
    from public.rps_match_moves mm
    where mm.match_id = p_match_id;
  end if;

  return jsonb_build_object(
    'matchId', v_match.id,
    'sourceType', v_match.source_type,
    'roomId', v_match.source_room_id,
    'status', v_match.status,
    'stateVersion', v_match.state_version,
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
-- Submit (replaces WS-03B version; same signature, same privileges). One transaction: lock, validate, insert, and resolve
-- when the second move arrives. state_version increases by exactly one per accepted new move (the second move's
-- increment covers both the submission and the completion), never on retries or errors.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_submit_move(p_match_id uuid, p_move text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_status text;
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
  select m.status into v_status
  from public.rps_matches m
  where m.id = p_match_id
  for update;

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  if p_move is null or p_move not in ('rock', 'paper', 'scissors') then
    raise exception 'INVALID_MOVE';
  end if;

  select mm.move into v_existing
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.rps_user_id = v_me;

  if v_existing is not null then
    if v_existing <> p_move then
      raise exception 'MOVE_ALREADY_SUBMITTED';
    end if;
    -- Same-move retry (also after completion): no new row. Completes a match that still has both moves unresolved.
    if public.rps_resolve_match_locked(p_match_id) then
      update public.rps_matches set state_version = state_version + 1 where id = p_match_id;
    end if;
    return public.rps_match_state(p_match_id, v_me);
  end if;

  if v_status <> 'in_progress' then
    raise exception 'MATCH_NOT_ACTIVE';
  end if;

  insert into public.rps_match_moves (match_id, rps_user_id, seat, move)
  values (p_match_id, v_me, v_seat, p_move);

  update public.rps_matches
  set state_version = state_version + 1
  where id = p_match_id;

  -- Second move: complete in this same transaction (no-op after the first move).
  perform public.rps_resolve_match_locked(p_match_id);

  return public.rps_match_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Member-only: the room's latest match (any status) as viewer-specific state, or null when none exists. Lets a player
-- who reopens the room recover the existing match (active or completed) without creating a new one.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_get_room_match(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match_id uuid;
begin
  if p_room_id is null or not exists (
    select 1 from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select m.id into v_match_id
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_match_id is null then
    return null;
  end if;

  return public.rps_match_state(v_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- One-time repair: WS-03B left matches with both moves in 'in_progress'. Resolve them now (exactly once, under lock).
-- ---------------------------------------------------------------------------------------------------------------------
do $repair$
declare
  r record;
begin
  for r in
    select m.id
    from public.rps_matches m
    where m.status = 'in_progress'
      and (select count(*) from public.rps_match_moves mm where mm.match_id = m.id) = 2
    order by m.id
  loop
    if public.rps_resolve_match_locked(r.id) then
      update public.rps_matches set state_version = state_version + 1 where id = r.id;
    end if;
  end loop;
end;
$repair$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges: helpers callable by no client role; client RPCs by authenticated only. CREATE OR REPLACE keeps the
-- existing grants of rps_match_state / rps_submit_move; they are restated here so the end state is explicit.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_round_winner_seat(text, text),
  public.rps_resolve_match_locked(uuid),
  public.rps_match_state(uuid, uuid),
  public.rps_submit_move(uuid, text),
  public.rps_get_room_match(uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_submit_move(uuid, text),
  public.rps_get_room_match(uuid)
  to authenticated;

commit;
