-- =====================================================================================================================
-- RPS ARENA - WS-08 Online Leaderboard database verification (WP-02: public.rps_get_online_leaderboard)
--
-- Run AFTER all migrations up to and including 20261227000000_ranked_quick_match_leaderboard.sql (F-01: the Leaderboard
-- counts completed Quick Matches only; WS-09: entries carry avatarKey), in the Supabase SQL Editor,
-- as ONE complete script (BEGIN ... DO ... ROLLBACK), only once that migration is approved and applied. It
-- creates SYNTHETIC auth users/identities, players and completed matches, impersonates players with `role` +
-- `request.jwt.claims` (what PostgREST does per request) and calls the RPC exactly as a browser could. Nothing is
-- committed: no player, match or avatar row persists.
--
--   Success -> no error; NOTICE: ALL WS-08 LEADERBOARD CHECKS PASSED (n checks) - rolling back synthetic data
--              then the final ROLLBACK discards every synthetic record.
--   Failure -> ERROR: FAIL <test id>: <reason>. The error aborts the transaction; nothing is committed. If the editor
--              reports "current transaction is aborted" on a later query, run `rollback;` once.
--
-- Existing players and matches stay in place and appear on the Leaderboard together with the synthetic ones. The
-- checks therefore (a) compare the complete RPC listing with an independent reference computation over all data, and
-- (b) check the synthetic players' exact statistics through currentPlayer, which does not depend on other data.
--
-- Counted synthetic matches are inserted directly (as postgres) with source_type 'quick_match', which needs no room:
-- since F-01 (PO 2026-12-21) the Leaderboard is Ranked Mode and counts completed Quick Matches only. Completed Private
-- Room matches (Casual) and Direct Challenge matches are added as well and must not change any statistic. One forfeit
-- goes through ready -> completed exactly as rps_leave_room records it.
--
-- Synthetic actors (fake subjects; no real accounts or emails); Z is the common opponent of every match:
--   A  20 W ( 2 opponent forfeits, 1 Tie-break win)  5 D (2 legacy Best of 3 Match Draws)  3 L (1 own forfeit from ready)
--      plus one ready, one in_progress, one cancelled and one one-participant Quick Match, one completed Private Room
--      win and one completed Direct Challenge win that must NOT count
--   B  20 W  4 D  2 L      C  20 W  4 D  2 L (ties B)      D  18 W  8 D  1 L
--   E   9 W (below the threshold; 5 Private Room and 2 Direct Challenge wins would rank E if they counted)
--   F  10 D (all Draws: ranked, Win Rate null)   G  7 W 3 L (3 Private Room wins must not raise G)
--   H   no matches (the viewer)     U  signed in, never resolved (unmapped)
-- =====================================================================================================================
begin;
-- One snapshot for the whole run: concurrent activity on the live project (matches completing, avatars changing)
-- cannot make the before/after and reference comparisons disagree. Affects this transaction only.
set transaction isolation level repeatable read;

do $verify$
declare
  v_letters constant text[] := array['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Z', 'U'];
  v_entry_keys constant text[] := array['avatarKey', 'displayName', 'draws', 'eligibleMatches', 'losses', 'rank', 'winRate', 'wins'];
  v_player_keys constant text[] := array['draws', 'eligibleMatches', 'losses', 'rank', 'winRate', 'wins'];
  v_top_keys constant text[] := array['currentPlayer', 'entries', 'page', 'pageSize', 'totalPages', 'totalRankedPlayers'];
  v_uuid_re constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  n integer := 0;
  i integer;
  v_letter text;
  v_auth jsonb := '{}';            -- letter -> auth user id
  v_rps jsonb := '{}';             -- letter -> RPS User ID
  v_rec record;
  v_mid uuid; v_seat smallint; v_winner smallint;
  v_res jsonb; v_res2 jsonb; v_all jsonb; v_ref jsonb; v_part jsonb; v_player jsonb;
  v_text text; v_count integer; v_page integer; v_total bigint;
  v_avatar text;
  v_room uuid;
  v_public_entries text[] := array['displayName', 'draws', 'eligibleMatches', 'losses', 'rank', 'winRate', 'wins'];
  v_users_before text; v_users_after text; v_ids_before text; v_ids_after text;
  v_matches_before text; v_matches_after text;
begin
  -- Snapshot of all pre-existing players, identity mappings and matches (WS08-11 compares at the end).
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_before from public.rps_users u;
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_before from public.rps_user_identities m;
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_matches_before from public.rps_matches m;

  -- ----- WS08-0: function configuration and privileges -----
  select count(*) into v_count
  from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'rps_get_online_leaderboard'
    and p.oid = to_regprocedure('public.rps_get_online_leaderboard(integer,integer)')
    and p.prosecdef and p.provolatile = 's' and p.pronargdefaults = 2
    and 'search_path=""' = any (p.proconfig)
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute')
    and not exists (select 1 from aclexplode(p.proacl) x where x.grantee = 0 and x.privilege_type = 'EXECUTE');
  if v_count <> 1 or (select count(*) from pg_proc where proname = 'rps_get_online_leaderboard') <> 1 then
    raise exception 'FAIL WS08-0: rps_get_online_leaderboard(integer, integer) must exist once: SECURITY DEFINER, STABLE, empty search_path, both defaults, EXECUTE for authenticated only';
  end if;
  n := n + 1;

  -- ----- synthetic auth users and identities (as postgres); every letter but U is resolved to an RPS player -----
  for i in 1 .. array_length(v_letters, 1) loop
    v_letter := v_letters[i];
    v_auth := v_auth || jsonb_build_object(v_letter, ('a8020000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid);
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ((v_auth->>v_letter)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'poc-ws08-' || lower(v_letter) || '@example.invalid', '{}', '{}', now(), now());
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), 'poc-ws08-google-' || lower(v_letter), (v_auth->>v_letter)::uuid,
            jsonb_build_object('sub', 'poc-ws08-google-' || lower(v_letter)), 'google', now(), now(), now());
    if v_letter <> 'U' then
      perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>v_letter, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      v_rps := v_rps || jsonb_build_object(v_letter, public.rps_resolve_identity());
      perform public.rps_update_my_profile('LBV ' || v_letter || ' ws08');
      execute 'reset role';
    end if;
  end loop;

  -- ----- synthetic completed matches: each row is (player, outcome for the player, kind, count) against Z -----
  for v_rec in
    select * from (values
      ('A', 'W', 'normal', 17), ('A', 'W', 'opponent_forfeit', 2), ('A', 'W', 'tiebreak', 1),
      ('A', 'D', 'normal', 3), ('A', 'D', 'legacy_match_draw', 2),
      ('A', 'L', 'normal', 2), ('A', 'L', 'own_forfeit_from_ready', 1),
      ('B', 'W', 'normal', 20), ('B', 'D', 'normal', 4), ('B', 'L', 'normal', 2),
      ('C', 'W', 'normal', 20), ('C', 'D', 'normal', 4), ('C', 'L', 'normal', 2),
      ('D', 'W', 'normal', 18), ('D', 'D', 'normal', 8), ('D', 'L', 'normal', 1),
      ('E', 'W', 'normal', 9),
      ('F', 'D', 'normal', 10),
      ('G', 'W', 'normal', 7), ('G', 'L', 'normal', 3)
    ) t(player, outcome, kind, cnt)
  loop
    for i in 1 .. v_rec.cnt loop
      v_mid := gen_random_uuid();
      v_seat := case when i % 2 = 1 then 1 else 2 end;            -- the player sits in both seats across matches
      v_winner := case v_rec.outcome when 'W' then v_seat when 'L' then 3 - v_seat else null end;
      if v_rec.kind = 'own_forfeit_from_ready' then
        -- WS-06: a ready match ends by the player's forfeit; rps_leave_room fills started_at.
        insert into public.rps_matches (id, source_type, status) values (v_mid, 'quick_match', 'ready');
        insert into public.rps_match_players (match_id, rps_user_id, seat)
        values (v_mid, (v_rps->>v_rec.player)::uuid, v_seat), (v_mid, (v_rps->>'Z')::uuid, 3 - v_seat);
        update public.rps_matches
        set status = 'completed', winner_seat = 3 - v_seat, end_reason = 'forfeit', forfeited_seat = v_seat,
            started_at = coalesce(started_at, now()), completed_at = now(), state_version = state_version + 1
        where id = v_mid;
      else
        insert into public.rps_matches (id, source_type, status, started_at, completed_at, winner_seat, match_format, phase,
                                        end_reason, forfeited_seat)
        values (v_mid, 'quick_match', 'completed', now(), now(), v_winner,
                case when v_rec.kind in ('tiebreak', 'legacy_match_draw') then 'best_of_3' else 'single' end,
                case when v_rec.kind = 'tiebreak' then 'tiebreak' else 'main' end,
                case when v_rec.kind = 'opponent_forfeit' then 'forfeit' else 'normal' end,
                case when v_rec.kind = 'opponent_forfeit' then 3 - v_winner end);
        insert into public.rps_match_players (match_id, rps_user_id, seat)
        values (v_mid, (v_rps->>v_rec.player)::uuid, v_seat), (v_mid, (v_rps->>'Z')::uuid, 3 - v_seat);
      end if;
    end loop;
  end loop;
  -- Quick Matches that must NOT count for A (or Z): ready, in_progress, cancelled, and a completed match with one
  -- participant row.
  v_mid := gen_random_uuid();
  insert into public.rps_matches (id, source_type, status) values (v_mid, 'quick_match', 'ready');
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_mid, (v_rps->>'A')::uuid, 1), (v_mid, (v_rps->>'Z')::uuid, 2);
  v_mid := gen_random_uuid();
  insert into public.rps_matches (id, source_type, status, started_at) values (v_mid, 'quick_match', 'in_progress', now());
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_mid, (v_rps->>'A')::uuid, 1), (v_mid, (v_rps->>'Z')::uuid, 2);
  v_mid := gen_random_uuid();
  insert into public.rps_matches (id, source_type, status, started_at, cancelled_at, cancel_reason)
  values (v_mid, 'quick_match', 'cancelled', now(), now(), 'mutual_timeout');
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_mid, (v_rps->>'A')::uuid, 1), (v_mid, (v_rps->>'Z')::uuid, 2);
  v_mid := gen_random_uuid();
  insert into public.rps_matches (id, source_type, status, started_at, completed_at, winner_seat)
  values (v_mid, 'quick_match', 'completed', now(), now(), 1);
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_mid, (v_rps->>'A')::uuid, 1);
  -- Completed matches of the other sources (F-01): Private Room is Casual and Direct Challenge is not ranked. None may
  -- change W/D/L or eligibility. One synthetic room (created by Z, never lifecycle-managed) holds the Private Room ones.
  insert into public.rps_rooms (join_code, created_by)
  values (translate(upper(substr(md5(random()::text), 1, 8)), '01', 'XY'), (v_rps->>'Z')::uuid)
  returning id into v_room;
  for v_rec in
    select * from (values ('A', 'private_room', 1), ('A', 'direct_challenge', 1), ('E', 'private_room', 5),
                          ('E', 'direct_challenge', 2), ('G', 'private_room', 3)) t(player, source, cnt)
  loop
    for i in 1 .. v_rec.cnt loop
      v_mid := gen_random_uuid();
      insert into public.rps_matches (id, source_type, source_room_id, status, started_at, completed_at, winner_seat)
      values (v_mid, v_rec.source, case when v_rec.source = 'private_room' then v_room end, 'completed', now(), now(), 1);
      insert into public.rps_match_players (match_id, rps_user_id, seat)
      values (v_mid, (v_rps->>v_rec.player)::uuid, 1), (v_mid, (v_rps->>'Z')::uuid, 2);
    end loop;
  end loop;
  -- A has a current avatar (WS-07A.2 flow) so avatarKey can be checked.
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'A', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  v_avatar := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', v_avatar);
  perform public.rps_commit_avatar_upload(v_avatar);
  execute 'reset role';

  -- ----- WS08-1: anonymous, signed-in-but-unmapped and session-less callers are refused -----
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  begin
    perform public.rps_get_online_leaderboard();
    execute 'reset role';
    raise exception 'FAIL WS08-1: anon may run rps_get_online_leaderboard';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'U', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_online_leaderboard();
    v_text := 'returned';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'IDENTITY_NOT_MAPPED' then raise exception 'FAIL WS08-1: unmapped caller -> %', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_online_leaderboard();
    v_text := 'returned';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'NOT_AUTHENTICATED' then raise exception 'FAIL WS08-1: caller without a session -> %', v_text; end if;
  n := n + 1;

  -- ----- WS08-2: page and page size are validated independently -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'H', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  for v_rec in
    select * from (values
      (0, 25, 'INVALID_LEADERBOARD_PAGE'), (-1, 25, 'INVALID_LEADERBOARD_PAGE'), (null, 25, 'INVALID_LEADERBOARD_PAGE'),
      (1, 0, 'INVALID_LEADERBOARD_PAGE_SIZE'), (1, -5, 'INVALID_LEADERBOARD_PAGE_SIZE'), (1, 51, 'INVALID_LEADERBOARD_PAGE_SIZE'),
      (1, null, 'INVALID_LEADERBOARD_PAGE_SIZE'), (0, 51, 'INVALID_LEADERBOARD_PAGE')
    ) t(pg, sz, expected)
  loop
    begin
      perform public.rps_get_online_leaderboard(v_rec.pg::integer, v_rec.sz::integer);
      v_text := 'returned';
    exception when others then
      v_text := sqlerrm;
    end;
    if v_text <> v_rec.expected then
      execute 'reset role';
      raise exception 'FAIL WS08-2: page %, size % -> % (expected %)', v_rec.pg, v_rec.sz, v_text, v_rec.expected;
    end if;
  end loop;
  v_res := public.rps_get_online_leaderboard();                                   -- defaults
  v_res2 := public.rps_get_online_leaderboard(2147483647, 50);                    -- far past the end
  v_part := public.rps_get_online_leaderboard(1, 50);                             -- the maximum
  execute 'reset role';
  if (v_res->>'page')::int <> 1 or (v_res->>'pageSize')::int <> 25 or jsonb_array_length(v_res->'entries') > 25 then
    raise exception 'FAIL WS08-2: defaults are not page 1 / size 25: % / %', v_res->'page', v_res->'pageSize';
  end if;
  if v_res2->'entries' <> '[]'::jsonb or (v_res2->>'totalRankedPlayers')::bigint <> (v_res->>'totalRankedPlayers')::bigint
     or v_res2->'currentPlayer' <> v_res->'currentPlayer' then
    raise exception 'FAIL WS08-2: a page past the end must return an empty list with the same totals';
  end if;
  if (v_part->>'pageSize')::int <> 50 or jsonb_array_length(v_part->'entries') > 50 then
    raise exception 'FAIL WS08-2: page size 50 must be accepted';
  end if;
  n := n + 1;

  -- ----- WS08-3: response shape - exactly the approved camelCase fields, no identifiers -----
  if (select array_agg(k order by k collate "C") from jsonb_object_keys(v_part) k) <> v_top_keys then
    raise exception 'FAIL WS08-3: unexpected top-level fields %', (select array_agg(k order by k collate "C") from jsonb_object_keys(v_part) k);
  end if;
  if (select array_agg(k order by k collate "C") from jsonb_object_keys(v_part->'currentPlayer') k) <> v_player_keys then
    raise exception 'FAIL WS08-3: unexpected currentPlayer fields %', v_part->'currentPlayer';
  end if;
  if exists (select 1 from jsonb_array_elements(v_part->'entries') e
             where (select array_agg(k order by k collate "C") from jsonb_object_keys(e) k) <> v_entry_keys
                or (e->>'avatarKey' is not null and e->>'avatarKey' !~ ('^' || v_uuid_re || '$'))) then
    raise exception 'FAIL WS08-3: an entry has unexpected fields or a malformed avatarKey';
  end if;
  -- Apart from avatarKey values, no UUID (RPS User ID, auth id, match id, pagination key) may appear anywhere.
  select string_agg((x.value - 'avatarKey')::text, '') into v_text
  from jsonb_array_elements(v_part->'entries') x;
  if coalesce(v_text, '') ~ v_uuid_re or (v_part - 'entries')::text ~ v_uuid_re then
    raise exception 'FAIL WS08-3: the response contains an identifier';
  end if;
  n := n + 1;

  -- ----- WS08-4: each synthetic player's own statistics (eligibility, W/D/L, forfeits, draws, threshold, Win Rate) -----
  -- The expected values count Quick Matches only: A's, E's and G's Private Room / Direct Challenge wins are not here.
  for v_rec in
    select * from (values
      ('A', 20, 5, 3, true,  87.0::numeric), ('B', 20, 4, 2, true, 90.9), ('C', 20, 4, 2, true, 90.9),
      ('D', 18, 8, 1, true, 94.7), ('E', 9, 0, 0, false, 100.0), ('F', 0, 10, 0, true, null),
      ('G', 7, 0, 3, true, 70.0), ('H', 0, 0, 0, false, null)
    ) t(player, w, d, l, ranked, win_rate)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>v_rec.player, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    v_player := public.rps_get_online_leaderboard(1, 25)->'currentPlayer';
    execute 'reset role';
    if (v_player->>'wins')::int <> v_rec.w or (v_player->>'draws')::int <> v_rec.d or (v_player->>'losses')::int <> v_rec.l
       or (v_player->>'eligibleMatches')::int <> v_rec.w + v_rec.d + v_rec.l
       or (v_player->'rank' <> 'null'::jsonb) <> v_rec.ranked
       or (v_player->>'winRate')::numeric is distinct from v_rec.win_rate then
      raise exception 'FAIL WS08-4: player % statistics %', v_rec.player, v_player;
    end if;
  end loop;
  n := n + 1;

  -- ----- WS08-5: the complete listing equals an independent reference computation over all data -----
  -- Reference: per player correlated counts (no shared CTE with the RPC) and rank = 1 + players strictly better.
  -- Ranked Mode (F-01): completed Quick Matches only.
  with ref as (
    select u.id, u.display_name, case when u.avatar_path is not null then public.rps_avatar_key(u.id) end as avatar_key,
           (select count(*) from public.rps_match_players mp join public.rps_matches m on m.id = mp.match_id
            where mp.rps_user_id = u.id and m.status = 'completed' and m.source_type = 'quick_match' and m.winner_seat = mp.seat
              and (select count(*) from public.rps_match_players x where x.match_id = m.id) = 2) as w,
           (select count(*) from public.rps_match_players mp join public.rps_matches m on m.id = mp.match_id
            where mp.rps_user_id = u.id and m.status = 'completed' and m.source_type = 'quick_match' and m.winner_seat is null
              and (select count(*) from public.rps_match_players x where x.match_id = m.id) = 2) as d,
           (select count(*) from public.rps_match_players mp join public.rps_matches m on m.id = mp.match_id
            where mp.rps_user_id = u.id and m.status = 'completed' and m.source_type = 'quick_match' and m.winner_seat = 3 - mp.seat
              and (select count(*) from public.rps_match_players x where x.match_id = m.id) = 2) as l
    from public.rps_users u
  ), q as (
    select * from ref where w + d + l >= 10
  )
  select coalesce(jsonb_agg(jsonb_build_array(
           1 + (select count(*) from q q2 where q2.w > q.w or (q2.w = q.w and q2.d > q.d)
                                              or (q2.w = q.w and q2.d = q.d and q2.l < q.l)),
           q.display_name, q.avatar_key, q.w, q.d, q.l)
         order by q.w desc, q.d desc, q.l asc, q.id), '[]'::jsonb)
  into v_ref
  from q;
  -- Every page of 50, in order, as the viewer H.
  v_all := '[]'; v_page := 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'H', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  loop
    v_res := public.rps_get_online_leaderboard(v_page, 50);
    exit when jsonb_array_length(v_res->'entries') = 0 or v_page > 100000;
    v_all := v_all || (v_res->'entries');
    v_page := v_page + 1;
  end loop;
  execute 'reset role';
  v_total := (v_res->>'totalRankedPlayers')::bigint;
  select coalesce(jsonb_agg(jsonb_build_array(e->'rank', e->'displayName', e->'avatarKey', e->'wins', e->'draws', e->'losses')
                            order by o), '[]'::jsonb)
  into v_part from jsonb_array_elements(v_all) with ordinality as x(e, o);
  if v_part <> v_ref then
    raise exception 'FAIL WS08-5: the Leaderboard differs from the reference computation (% entries vs % expected)',
      jsonb_array_length(v_part), jsonb_array_length(v_ref);
  end if;
  if jsonb_array_length(v_all) <> v_total or (v_res->>'totalPages')::bigint <> ceil(v_total / 50.0)::bigint then
    raise exception 'FAIL WS08-5: totalRankedPlayers % / totalPages % do not match % listed entries',
      v_total, v_res->'totalPages', jsonb_array_length(v_all);
  end if;
  if exists (select 1 from jsonb_array_elements(v_all) e
             where (e->>'eligibleMatches')::int < 10
                or (e->>'eligibleMatches')::int <> (e->>'wins')::int + (e->>'draws')::int + (e->>'losses')::int
                or (e->>'winRate')::numeric is distinct from
                   case when (e->>'wins')::int + (e->>'losses')::int = 0 then null
                        else round(100.0 * (e->>'wins')::int / ((e->>'wins')::int + (e->>'losses')::int), 1) end) then
    raise exception 'FAIL WS08-5: an entry is below the threshold or has an inconsistent eligibleMatches / winRate';
  end if;
  n := n + 1;

  -- ----- WS08-6: competition ranking on the synthetic players (V1.0 6.4 example; Win Rate is not a criterion) -----
  select jsonb_object_agg(e->>'displayName', (e->>'rank')::int) into v_res
  from jsonb_array_elements(v_all) e where e->>'displayName' like 'LBV _ ws08';
  if v_res is null
     or coalesce((v_res->>'LBV B ws08')::int <> (v_res->>'LBV C ws08')::int, true)      -- identical W/D/L share a rank
     or coalesce((v_res->>'LBV A ws08')::int >= (v_res->>'LBV B ws08')::int, true)      -- more Draws beat fewer
     or coalesce((v_res->>'LBV D ws08')::int < (v_res->>'LBV B ws08')::int + 2, true)   -- skips the tied position
     or v_res ? 'LBV E ws08' or v_res ? 'LBV H ws08'                                    -- unqualified: no entry
     or not v_res ? 'LBV F ws08' then                                                   -- all Draws: ranked
    raise exception 'FAIL WS08-6: unexpected synthetic ranks %', v_res;
  end if;
  -- D has the best Win Rate of A-D but ranks below them; A (most Draws among the 20-win players) ranks first of them.
  n := n + 1;

  -- ----- WS08-7: pages are stable and complete for other page sizes; repeated calls are identical -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'H', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_count in array array[1, 7] loop
    v_part := '[]';
    for i in 1 .. ceil(least(v_total, 21)::numeric / v_count)::int loop
      v_part := v_part || (public.rps_get_online_leaderboard(i, v_count)->'entries');
    end loop;
    if (select jsonb_agg(e order by o) from jsonb_array_elements(v_part) with ordinality x(e, o) where o <= least(v_total, 21))
       is distinct from (select jsonb_agg(e order by o) from jsonb_array_elements(v_all) with ordinality x(e, o) where o <= least(v_total, 21)) then
      execute 'reset role';
      raise exception 'FAIL WS08-7: pages of size % do not match the size-50 listing', v_count;
    end if;
  end loop;
  v_res := public.rps_get_online_leaderboard(1, 50);
  v_res2 := public.rps_get_online_leaderboard(1, 50);
  execute 'reset role';
  if v_res <> v_res2 then raise exception 'FAIL WS08-7: repeated calls returned different results'; end if;
  n := n + 1;

  -- ----- WS08-8: currentPlayer does not depend on the requested page -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'A', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_res := public.rps_get_online_leaderboard(1, 1)->'currentPlayer';
  v_res2 := public.rps_get_online_leaderboard(2147483647, 1)->'currentPlayer';
  v_player := public.rps_get_online_leaderboard(1, 50)->'currentPlayer';
  execute 'reset role';
  if v_res <> v_res2 or v_res <> v_player
     or (v_res->>'rank')::int <> (select (e->>'rank')::int from jsonb_array_elements(v_all) e where e->>'displayName' = 'LBV A ws08') then
    raise exception 'FAIL WS08-8: currentPlayer changes with the page or disagrees with the listing: % / %', v_res, v_res2;
  end if;
  n := n + 1;

  -- ----- WS08-9: avatarKey is the opaque key of a player with an avatar (WS-09), or null; never the object name -----
  if (select e->>'avatarKey' from jsonb_array_elements(v_all) e where e->>'displayName' = 'LBV A ws08')
       is distinct from public.rps_avatar_key((v_rps->>'A')::uuid)::text
     or (select e->>'avatarKey' from jsonb_array_elements(v_all) e where e->>'displayName' = 'LBV B ws08') is not null
     or position(v_avatar in v_all::text) > 0 then
    raise exception 'FAIL WS08-9: avatarKey must be A''s opaque key and null for players without an avatar';
  end if;
  n := n + 1;

  -- ----- WS08-10: the RPC writes nothing (STABLE; matches unchanged by all the calls above) -----
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_text from public.rps_matches m;
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'H', 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform public.rps_get_online_leaderboard(1, 50);
  execute 'reset role';
  if (select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') from public.rps_matches m) <> v_text then
    raise exception 'FAIL WS08-10: calling the Leaderboard changed match data';
  end if;
  n := n + 1;

  -- ----- WS08-11: pre-existing players, identity mappings and matches untouched -----
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_after
  from public.rps_users u where u.created_at < now();
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_after
  from public.rps_user_identities m
  where m.auth_user_id not in (select (value #>> '{}')::uuid from jsonb_each(v_auth));
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_matches_after
  from public.rps_matches m where m.created_at < now();
  if v_users_after <> v_users_before or v_ids_after <> v_ids_before or v_matches_after <> v_matches_before then
    raise exception 'FAIL WS08-11: pre-existing players, identity mappings or matches changed';
  end if;
  n := n + 1;

  -- ----- WS08-12: the public (anon) Leaderboard applies the same Ranked filter: same players, ranks and W/D/L -----
  v_part := '[]'; v_page := 1;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  loop
    v_res := public.rps_get_public_leaderboard(v_page, 50);
    exit when jsonb_array_length(v_res->'entries') = 0 or v_page > 100000;
    v_part := v_part || (v_res->'entries');
    v_page := v_page + 1;
  end loop;
  execute 'reset role';
  if exists (select 1 from jsonb_array_elements(v_part) e
             where (select array_agg(k order by k collate "C") from jsonb_object_keys(e) k) <> v_public_entries) then
    raise exception 'FAIL WS08-12: a public entry has unexpected fields';
  end if;
  if v_part <> (select coalesce(jsonb_agg(e - 'avatarKey' order by o), '[]'::jsonb)
                from jsonb_array_elements(v_all) with ordinality x(e, o))
     or (v_res->>'totalRankedPlayers')::bigint <> v_total then
    raise exception 'FAIL WS08-12: the public Leaderboard differs from the signed-in one (% vs % entries)',
      jsonb_array_length(v_part), jsonb_array_length(v_all);
  end if;
  n := n + 1;

  raise notice 'ALL WS-08 LEADERBOARD CHECKS PASSED (% checks) - rolling back synthetic data', n;
end;
$verify$;

-- Always discard the synthetic data, even after a full pass. Never replace this with COMMIT.
rollback;
