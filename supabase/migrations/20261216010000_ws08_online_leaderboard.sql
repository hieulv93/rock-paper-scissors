-- =====================================================================================================================
-- RPS ARENA - WS-08 Online Leaderboard: aggregation RPC public.rps_get_online_leaderboard (WP-02)
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02 ... 20261213000000_ws06_room_lifecycle.sql,
-- 20261214000000_ws07a1_profile_foundation.sql and 20261215000000_ws07a2_avatar_storage.sql. Independent of WP-01
-- (20261216000000). Forward-only; no existing table, function, policy, index or grant is changed. Do NOT apply without
-- explicit Gate B approval. Rollback notes are at the end of this file.
--
-- Authority: WS-08 Technical Design V1.0 (PO approved 2026-12-14) and the WS-08 Gate A decisions (camelCase response,
-- separate currentPlayer object, Win Rate rounded to one decimal, empty list past the last page, no new index).
--
-- Eligible match (V1.0 5.1/5.2), checked against the schema:
--   * rps_matches.status = 'completed' (ready and in_progress never count; there is no cancelled status). The existing
--     rps_matches_completion_check guarantees completed_at/started_at for completed matches and winner_seat IS NULL
--     otherwise; completed_at IS NOT NULL is restated here as a defensive guard.
--   * exactly two rps_match_players rows, two distinct RPS users, seats 1 and 2 - counted, not inferred from the
--     (match_id, seat) and (match_id, rps_user_id) keys.
--   * winner_seat is 1, 2 or NULL.
-- Outcome per participant (V1.0 4.3): winner_seat = seat -> Win; winner_seat IS NULL -> Draw; otherwise -> Loss.
--   * Forfeits (WS-06) are completed matches with winner_seat = 3 - forfeited_seat (rps_matches_forfeit_check), also
--     when the forfeited match was still ready (rps_leave_room fills started_at): they count as a win and a loss.
--   * Single Round draws and legacy Best of 3/5 Match Draws are completed with winner_seat NULL: a Draw for both.
--   * Best of 3/5 Tie-break matches complete with the Tie-break winner as winner_seat.
-- Qualification (6.2): wins + draws + losses >= 10; all-Draw players qualify.
-- Ranking (6.3/6.4): rank() over (wins desc, draws desc, losses asc) - competition ranking; nothing else is a criterion.
-- Win Rate (6.1): display only, round(100 * wins / (wins + losses), 1); NULL when wins + losses = 0.
-- Pagination (6.5/10.1/10.2): page >= 1, 1 <= pageSize <= 50 (default 25); rps_users.id orders tied players only to
--   keep pages stable. It is not in rank() and is never returned. A page past the end returns an empty list.
-- Output (8.3/8.4, camelCase): no RPS User ID, auth user id, provider identity, email, match id or pagination key.
--   avatarObjectName is the opaque v1/<uuid> name of the player's current avatar (or null), used only by the server to
--   sign; the HTTP API does not return it.
-- Query plan (10.4): no new index; reuses existing keys. Review EXPLAIN (ANALYZE, BUFFERS) on representative data
--   before adding any (separately authorized).
-- =====================================================================================================================

begin;

-- Preconditions: migrations are applied in order; fail before changing anything.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'rps_matches' and column_name = 'forfeited_seat') then
    raise exception 'WS-08 precondition failed: WS-06 (20261213000000_ws06_room_lifecycle.sql) is not applied';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'rps_users' and column_name = 'display_name') then
    raise exception 'WS-08 precondition failed: WS-07A.1 (20261214000000_ws07a1_profile_foundation.sql) is not applied';
  end if;
  if to_regclass('public.rps_avatar_objects') is null then
    raise exception 'WS-08 precondition failed: WS-07A.2 (20261215000000_ws07a2_avatar_storage.sql) is not applied';
  end if;
  if to_regprocedure('public.rps_get_online_leaderboard(integer,integer)') is not null then
    raise exception 'WS-08 precondition failed: public.rps_get_online_leaderboard already exists';
  end if;
end;
$$;

create function public.rps_get_online_leaderboard(p_page integer default 1, p_page_size integer default 25)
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
                 'avatarObjectName', u.avatar_path,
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
-- Privileges: authenticated only (V1.0 8.2). New functions receive default EXECUTE grants (PUBLIC, and Supabase's
-- anon/authenticated defaults): revoke them all, then grant authenticated.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function public.rps_get_online_leaderboard(integer, integer) from public, anon, authenticated;
grant execute on function public.rps_get_online_leaderboard(integer, integer) to authenticated;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed). Read-only function: no data or schema to restore.
--   drop function public.rps_get_online_leaderboard(integer, integer);
-- =====================================================================================================================
