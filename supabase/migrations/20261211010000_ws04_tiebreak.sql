-- =================================================================================================
-- RPS ARENA POC — WS-04 Online Best of 3 / Best of 5: Main Rounds + Tie-break (replaces the Match Draw rule)
-- Target: non-production Supabase project rps-arena-dev ONLY.
-- Requires (already applied, do not re-run): WS-01/WS-02, WS-03A, WS-03B, WS-03C and
-- 20261211000000_ws04_best_of_matches.sql. Forward-only: nothing from earlier migrations is edited or re-run.
-- Review and execute manually in Supabase SQL Editor after local migration review.
--
-- Approved rules (Single Round unchanged):
--   single     1 round; the round decides the match (a Draw round is a Match Draw) — unchanged.
--   best_of_3  at most 3 Main Rounds; first to 2 round wins wins immediately; a Draw consumes a Main Round without a
--              win. If 3 Main Rounds finish without 2 wins for either player, the match enters Tie-break.
--   best_of_5  at most 5 Main Rounds; first to 3 round wins; otherwise as best_of_3 (Tie-break after round 5).
--   Tie-break  no round limit; a Tie-break Draw consumes that Tie-break round and another follows; the first player to
--              win a Tie-break round wins the match. There is no Match Draw for best_of_3 / best_of_5.
--
-- Changes:
--   * rps_matches.phase ('main' | 'tiebreak') and rps_matches.tiebreak_draws. seat1_wins / seat2_wins / draws stay
--     MAIN ROUND counters (their existing limits are unchanged); the Tie-break winner is the match winner_seat.
--   * rps_match_rounds.round_type ('main' | 'tiebreak'). round_number stays one sequence per match (Best of 3:
--     Main Rounds 1–3, Tie-break rounds 4, 5, …), so the per-round move key, the stale-round guard of
--     rps_submit_move(p_round) and idempotent retries work unchanged; the round type tells the two apart.
--   * current_round, rps_match_rounds.round_number and rps_match_moves.round_number change from smallint to bigint
--     (Tie-break has no round limit; existing values convert losslessly). Their 1–5 limits are replaced by >= 1, plus
--     a consistency check that a Main Round is numbered 1–5 and a Tie-break round at least 4.
--   * rps_submit_move(p_match_id, p_move, p_round bigint default NULL): same logic, bigint round number (recreated
--     because the parameter type is part of the signature; same privileges: authenticated only).
--   * rps_resolve_match_locked: Main Round / Tie-break resolution, still exactly once under the match-row lock.
--   * rps_match_state: adds phase, tiebreakRound, tiebreakDraws, mainRoundsPlayed and per round roundType/typeRound.
--     The opponent's move for an unresolved round is still never included.
--   * Room functions and all other privileges are unchanged (RPC-only access).
--
-- Existing data: every existing round is a Main Round and every existing match is in the main phase (the column
-- defaults). Matches still in progress continue under the new rule. Best of 3 / Best of 5 matches that already
-- completed as a Match Draw under the previous rule are kept as historical records, unchanged.
-- =================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_matches
  add column phase text not null default 'main' check (phase in ('main', 'tiebreak')),
  add column tiebreak_draws integer not null default 0 check (tiebreak_draws >= 0);

alter table public.rps_matches
  add constraint rps_matches_tiebreak_format_check
    check (phase = 'main' or match_format in ('best_of_3', 'best_of_5'));

alter table public.rps_match_rounds
  add column round_type text not null default 'main' check (round_type in ('main', 'tiebreak'));

-- Drop the WS-04 1–5 range checks on the round columns, whatever name Postgres gave them, then add open-ended ones.
do $drop_round_limits$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'c'
      and array_length(c.conkey, 1) = 1
      and (
        (c.conrelid = 'public.rps_matches'::regclass and a.attname = 'current_round')
        or (c.conrelid = 'public.rps_match_rounds'::regclass and a.attname = 'round_number')
        or (c.conrelid = 'public.rps_match_moves'::regclass and a.attname = 'round_number')
      )
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end;
$drop_round_limits$;

-- smallint → bigint. Widening keeps every existing value; the primary keys and unique constraints that include
-- round_number are rebuilt by Postgres. No view or foreign key depends on these columns.
alter table public.rps_matches alter column current_round type bigint;
alter table public.rps_match_rounds alter column round_number type bigint;
alter table public.rps_match_moves alter column round_number type bigint;

alter table public.rps_matches
  add constraint rps_matches_current_round_check check (current_round >= 1);
alter table public.rps_match_rounds
  add constraint rps_match_rounds_round_number_check check (round_number >= 1),
  add constraint rps_match_rounds_round_type_number_check
    check ((round_type = 'main' and round_number <= 5) or (round_type = 'tiebreak' and round_number >= 4));
alter table public.rps_match_moves
  add constraint rps_match_moves_round_number_check check (round_number >= 1);

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: resolve the CURRENT round of an in_progress match once both participants have a move for it. Takes the
-- match-row lock itself (re-entrant for callers that hold it), so each round resolves exactly once; the round row's
-- primary key is the backstop. Returns true only when this call resolved a round. Does not change state_version.
--   Main phase:  record a Main Round; complete with a winner when a seat reaches the target. After the last Main Round
--                without a winner: Single Round completes as a Match Draw (unchanged); Best of 3 / 5 enter Tie-break.
--   Tie-break:   record a Tie-break round; a win completes the match with that winner, a Draw opens the next one.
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

-- ---------------------------------------------------------------------------------------------------------------------
-- Viewer-specific match state (replaces the WS-04 version; same signature, same privileges). Adds:
--   phase            'main' | 'tiebreak' (stays 'tiebreak' once a match is decided in Tie-break)
--   mainRoundsPlayed resolved Main Rounds
--   tiebreakRound    the Tie-break round being played (the deciding one once completed); null in the main phase
--   tiebreakDraws    Tie-break Draw rounds
--   rounds[]         + roundType ('main' | 'tiebreak') and typeRound (1-based number within its type)
-- seat1Wins / seat2Wins / draws are Main Round counters. Everything else is unchanged: viewerMove /
-- viewerMoveSubmitted / opponentMoveSubmitted describe the CURRENT round, and the opponent's move for an unresolved
-- round is never included.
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
    'createdAt', v_match.created_at,
    'startedAt', v_match.started_at,
    'completedAt', v_match.completed_at
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Submit: same logic as the WS-04 function; only the round number type changes from smallint to bigint (Tie-break has
-- no round limit). A parameter type is part of the signature, so the WS-04 function is dropped and recreated, and its
-- privileges are restated below. state_version increases by exactly one per accepted new move, never on retries.
-- ---------------------------------------------------------------------------------------------------------------------
drop function public.rps_submit_move(uuid, text, smallint);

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

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges: CREATE OR REPLACE keeps the existing (revoked) grants of both internal helpers; restated so the end
-- state is explicit. The recreated rps_submit_move received Supabase's default grants, so it is revoked from every
-- client role before authenticated is granted again (as in WS-04). No client role may execute the helpers.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_resolve_match_locked(uuid),
  public.rps_match_state(uuid, uuid),
  public.rps_submit_move(uuid, text, bigint)
  from public, anon, authenticated;

grant execute on function public.rps_submit_move(uuid, text, bigint) to authenticated;

commit;
