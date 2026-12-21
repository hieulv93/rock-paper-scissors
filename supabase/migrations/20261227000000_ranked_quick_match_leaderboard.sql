-- =====================================================================================================================
-- RPS ARENA - F-01 Ranked Mode: the Global Leaderboard counts completed Quick Matches only
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (do not re-run): 20261218000000_public_leaderboard.sql and 20261219000000_ws09_online_presence.sql.
-- Forward-only. Do NOT apply without explicit PO approval. Rollback notes are at the end of this file.
--
-- PO Ranking policy (approved 2026-12-21): Quick Match is the Ranked Mode; Private Room is the Casual Mode and never
-- affects the official Ranking (Wins, Draws, Losses, eligibility, rematches). A Direct Challenge is not ranked either.
--
-- Change: one condition, `m.source_type = 'quick_match'`, in the valid_matches CTE of both leaderboard functions.
-- Everything else is copied verbatim from their current definitions:
--   * rps_get_online_leaderboard from 20261219000000_ws09_online_presence.sql (WS-09: avatarKey, never the avatar
--     object name). Never restore it from 20261216010000_ws08_online_leaderboard.sql.
--   * rps_get_public_leaderboard from 20261218000000_public_leaderboard.sql.
-- Unchanged: signatures, return type and JSON fields, the other eligibility conditions (completed, completed_at, exactly
-- two distinct players in seats 1 and 2, winner 1, 2 or NULL), W/D/L, the threshold of 10, the order
-- Wins DESC, Draws DESC, Losses ASC (equal to W-L DESC once Wins are equal), competition rank(), all-time, pagination,
-- currentPlayer, avatars and grants (CREATE OR REPLACE keeps the existing EXECUTE privileges).
-- No table, column, index, policy, data or switch is changed. Past matches stay as they are; the ranking is calculated
-- from them on every call, so it follows the new rule at once. tests/unit/online-leaderboard-rpc.test.ts checks that
-- both functions differ from their previous definitions by this one line only.
-- =====================================================================================================================

begin;

do $$
begin
  if to_regprocedure('public.rps_get_online_leaderboard(integer,integer)') is null
     or to_regprocedure('public.rps_get_public_leaderboard(integer,integer)') is null then
    raise exception 'F-01 precondition failed: 20261218000000_public_leaderboard.sql is not applied';
  end if;
  if to_regprocedure('public.rps_avatar_key(uuid)') is null then
    raise exception 'F-01 precondition failed: 20261219000000_ws09_online_presence.sql is not applied';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Signed-in leaderboard: the WS-09 definition plus the Ranked Mode condition.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_get_online_leaderboard(p_page integer default 1, p_page_size integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Fail closed: NOT_AUTHENTICATED without a session, IDENTITY_NOT_MAPPED without a valid RPS identity mapping. The
  -- caller is always derived from the session; no user identifier is accepted.
  v_me uuid := public.rps_require_user();
  v_offset bigint;
  v_total bigint;
  v_entries jsonb;
  v_player jsonb;
begin
  -- The RPC is directly callable by authenticated browsers: validate bounds here too (the API also returns HTTP 400).
  if p_page is null or p_page < 1 then
    raise exception 'INVALID_LEADERBOARD_PAGE';
  end if;
  if p_page_size is null or p_page_size < 1 or p_page_size > 50 then
    raise exception 'INVALID_LEADERBOARD_PAGE_SIZE';
  end if;
  v_offset := (p_page::bigint - 1) * p_page_size;          -- bigint: a huge page number cannot overflow

  with valid_matches as (
    select m.id, m.winner_seat
    from public.rps_matches m
    join public.rps_match_players mp on mp.match_id = m.id
    where m.status = 'completed'
      and m.source_type = 'quick_match'                -- Ranked Mode only: Quick Match (PO 2026-12-21)
      and m.completed_at is not null
      and (m.winner_seat is null or m.winner_seat in (1, 2))
    group by m.id, m.winner_seat
    having count(*) = 2
       and count(distinct mp.rps_user_id) = 2
       and count(distinct mp.seat) = 2
       and bool_and(mp.seat in (1, 2))
  ),
  stats as (
    select mp.rps_user_id,
           count(*) filter (where v.winner_seat = mp.seat)                                as wins,
           count(*) filter (where v.winner_seat is null)                                  as draws,
           count(*) filter (where v.winner_seat is not null and v.winner_seat <> mp.seat) as losses
    from valid_matches v
    join public.rps_match_players mp on mp.match_id = v.id
    group by mp.rps_user_id
  ),
  ranked as (
    select s.rps_user_id, s.wins, s.draws, s.losses,
           rank() over (order by s.wins desc, s.draws desc, s.losses asc) as player_rank
    from stats s
    where s.wins + s.draws + s.losses >= 10
  ),
  page_rows as (
    select r.rps_user_id, r.wins, r.draws, r.losses, r.player_rank
    from ranked r
    order by r.wins desc, r.draws desc, r.losses asc, r.rps_user_id    -- private tie order for stable pages only
    offset v_offset
    limit p_page_size
  )
  select
    (select count(*) from ranked),
    coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'rank', p.player_rank,
                 'displayName', u.display_name,
                 'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end,
                 'wins', p.wins,
                 'draws', p.draws,
                 'losses', p.losses,
                 'eligibleMatches', p.wins + p.draws + p.losses,
                 'winRate', case when p.wins + p.losses = 0 then null
                                 else round(100.0 * p.wins / (p.wins + p.losses), 1) end)
               order by p.wins desc, p.draws desc, p.losses asc, p.rps_user_id)
      from page_rows p
      join public.rps_users u on u.id = p.rps_user_id
    ), '[]'::jsonb),
    (
      -- The caller's own statistics and rank, independent of the requested page (rank NULL below 10 matches).
      select jsonb_build_object(
               'rank', (select r.player_rank from ranked r where r.rps_user_id = v_me),
               'wins', coalesce(s.wins, 0),
               'draws', coalesce(s.draws, 0),
               'losses', coalesce(s.losses, 0),
               'eligibleMatches', coalesce(s.wins + s.draws + s.losses, 0),
               'winRate', case when coalesce(s.wins + s.losses, 0) = 0 then null
                               else round(100.0 * s.wins / (s.wins + s.losses), 1) end)
      from (select 1) as one_row
      left join stats s on s.rps_user_id = v_me
    )
  into v_total, v_entries, v_player;

  return jsonb_build_object(
    'page', p_page,
    'pageSize', p_page_size,
    'totalRankedPlayers', v_total,
    'totalPages', ceil(v_total::numeric / p_page_size)::bigint,
    'entries', v_entries,
    'currentPlayer', v_player
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Guest leaderboard: the 20261218000000 definition plus the same condition. Its ranking stays identical to the signed-in
-- one (tests/unit/online-leaderboard-rpc.test.ts compares them).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_get_public_leaderboard(p_page integer default 1, p_page_size integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_offset bigint;
  v_total bigint;
  v_entries jsonb;
begin
  -- Directly callable by anyone: validate bounds here too (the API also returns HTTP 400).
  if p_page is null or p_page < 1 then
    raise exception 'INVALID_LEADERBOARD_PAGE';
  end if;
  if p_page_size is null or p_page_size < 1 or p_page_size > 50 then
    raise exception 'INVALID_LEADERBOARD_PAGE_SIZE';
  end if;
  v_offset := (p_page::bigint - 1) * p_page_size;          -- bigint: a huge page number cannot overflow

  with valid_matches as (
    select m.id, m.winner_seat
    from public.rps_matches m
    join public.rps_match_players mp on mp.match_id = m.id
    where m.status = 'completed'
      and m.source_type = 'quick_match'                -- Ranked Mode only: Quick Match (PO 2026-12-21)
      and m.completed_at is not null
      and (m.winner_seat is null or m.winner_seat in (1, 2))
    group by m.id, m.winner_seat
    having count(*) = 2
       and count(distinct mp.rps_user_id) = 2
       and count(distinct mp.seat) = 2
       and bool_and(mp.seat in (1, 2))
  ),
  stats as (
    select mp.rps_user_id,
           count(*) filter (where v.winner_seat = mp.seat)                                as wins,
           count(*) filter (where v.winner_seat is null)                                  as draws,
           count(*) filter (where v.winner_seat is not null and v.winner_seat <> mp.seat) as losses
    from valid_matches v
    join public.rps_match_players mp on mp.match_id = v.id
    group by mp.rps_user_id
  ),
  ranked as (
    select s.rps_user_id, s.wins, s.draws, s.losses,
           rank() over (order by s.wins desc, s.draws desc, s.losses asc) as player_rank
    from stats s
    where s.wins + s.draws + s.losses >= 10
  ),
  page_rows as (
    select r.rps_user_id, r.wins, r.draws, r.losses, r.player_rank
    from ranked r
    order by r.wins desc, r.draws desc, r.losses asc, r.rps_user_id    -- private tie order for stable pages only
    offset v_offset
    limit p_page_size
  )
  select
    (select count(*) from ranked),
    coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'rank', p.player_rank,
                 'displayName', u.display_name,
                 'wins', p.wins,
                 'draws', p.draws,
                 'losses', p.losses,
                 'eligibleMatches', p.wins + p.draws + p.losses,
                 'winRate', case when p.wins + p.losses = 0 then null
                                 else round(100.0 * p.wins / (p.wins + p.losses), 1) end)
               order by p.wins desc, p.draws desc, p.losses asc, p.rps_user_id)
      from page_rows p
      join public.rps_users u on u.id = p.rps_user_id
    ), '[]'::jsonb)
  into v_total, v_entries;

  return jsonb_build_object(
    'page', p_page,
    'pageSize', p_page_size,
    'totalRankedPlayers', v_total,
    'totalPages', ceil(v_total::numeric / p_page_size)::bigint,
    'entries', v_entries
  );
end;
$$;

-- Postconditions: roll back unless both functions count Quick Matches only and their privileges are unchanged.
do $$
begin
  if position('m.source_type = ''quick_match''' in
       (select prosrc from pg_proc where oid = 'public.rps_get_online_leaderboard(integer,integer)'::regprocedure)) = 0
     or position('m.source_type = ''quick_match''' in
       (select prosrc from pg_proc where oid = 'public.rps_get_public_leaderboard(integer,integer)'::regprocedure)) = 0
     or position('avatarObjectName' in
       (select prosrc from pg_proc where oid = 'public.rps_get_online_leaderboard(integer,integer)'::regprocedure)) > 0 then
    raise exception 'F-01 postcondition failed: unexpected leaderboard function body';
  end if;
  if not has_function_privilege('authenticated', 'public.rps_get_online_leaderboard(integer,integer)', 'execute')
     or has_function_privilege('anon', 'public.rps_get_online_leaderboard(integer,integer)', 'execute')
     or not has_function_privilege('anon', 'public.rps_get_public_leaderboard(integer,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.rps_get_public_leaderboard(integer,integer)', 'execute') then
    raise exception 'F-01 postcondition failed: leaderboard function privileges changed';
  end if;
end;
$$;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if the PO decides to count Private Room matches again). Read-only functions: no data or schema
-- to restore. Re-run exactly these two definitions, nothing else:
--   * create or replace function public.rps_get_online_leaderboard ... from 20261219000000_ws09_online_presence.sql
--     (NOT from 20261216010000_ws08_online_leaderboard.sql, which returns avatar object names);
--   * rps_get_public_leaderboard from 20261218000000_public_leaderboard.sql, written as "create or replace function".
-- Both keep their grants.
-- =====================================================================================================================
