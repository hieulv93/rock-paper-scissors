-- =====================================================================================================================
-- RPS ARENA - Public RPS RANKING: guest read RPC public.rps_get_public_leaderboard
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (do not re-run): 20261216010000_ws08_online_leaderboard.sql. Forward-only. Do NOT apply without explicit PO
-- approval. Rollback notes are at the end of this file.
--
-- PO decision 2026-12-15: guests may view RPS RANKING (replaces PO-WS08-01 for the ranked list only).
--
-- Security boundary
--   * A new function for role anon only. rps_get_online_leaderboard (authenticated, with currentPlayer) is not changed
--     and stays closed to anon. No table, RLS policy, Storage policy, existing function or existing grant is changed.
--   * anon can call it directly with the publishable key, so its output is treated as public: rank, Display Name, W/D/L,
--     matches and Win Rate of ranked players (10+ eligible matches), and nothing else. It has no currentPlayer, no user,
--     auth or match identifier, no pagination key and no avatar object name (or any hint that an avatar exists).
--   * It accepts only page bounds, reads no session, writes nothing and has no dynamic SQL.
--   * Avatars: signing needs the object name, and the approved design (WS-08 9.5) allows neither anonymous Storage access
--     nor a service-role key. Guests therefore see the default avatar; changing that needs a separate PO decision.
--
-- Ranking: valid_matches, stats, ranked and page_rows are copied verbatim from rps_get_online_leaderboard, so eligibility,
-- qualification, order, ties and pages are identical. Change both functions together
-- (tests/unit/online-leaderboard-rpc.test.ts compares them).
-- =====================================================================================================================

begin;

do $$
begin
  if to_regprocedure('public.rps_get_online_leaderboard(integer,integer)') is null then
    raise exception 'Public leaderboard precondition failed: WS-08 (20261216010000_ws08_online_leaderboard.sql) is not applied';
  end if;
  if to_regprocedure('public.rps_get_public_leaderboard(integer,integer)') is not null then
    raise exception 'Public leaderboard precondition failed: public.rps_get_public_leaderboard already exists';
  end if;
end;
$$;

create function public.rps_get_public_leaderboard(p_page integer default 1, p_page_size integer default 25)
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

-- New functions receive default EXECUTE grants: revoke them all, then grant anon only. Signed-in players keep using
-- rps_get_online_leaderboard.
revoke execute on function public.rps_get_public_leaderboard(integer, integer) from public, anon, authenticated;
grant execute on function public.rps_get_public_leaderboard(integer, integer) to anon;

-- Postconditions: roll back unless the privileges are exactly as intended.
do $$
begin
  if not has_function_privilege('anon', 'public.rps_get_public_leaderboard(integer,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.rps_get_public_leaderboard(integer,integer)', 'execute') then
    raise exception 'Public leaderboard postcondition failed: unexpected privileges on rps_get_public_leaderboard';
  end if;
  if has_function_privilege('anon', 'public.rps_get_online_leaderboard(integer,integer)', 'execute') then
    raise exception 'Public leaderboard postcondition failed: anon can execute rps_get_online_leaderboard';
  end if;
end;
$$;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed). Read-only function: no data or schema to restore.
--   drop function public.rps_get_public_leaderboard(integer, integer);
-- =====================================================================================================================
