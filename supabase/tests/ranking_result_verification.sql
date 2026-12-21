-- =====================================================================================================================
-- RPS ARENA — Ranking after a match: database verification
--
-- For a LOCAL or test database; run by supabase/tests/local/quick_match_local.sh. It needs every migration up to
-- 20261227000000_ranked_quick_match_leaderboard.sql (F-01).
-- Like the other scripts it creates SYNTHETIC users, impersonates them, and ALWAYS ends by raising an exception, so that
-- everything rolls back. It turns the switches on inside its own transaction and holds the settings lock until it ends.
--
--   Success →  ERROR: ALL RANKING RESULT CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                     — also rolled back
--
-- The ranking has no stored totals: it is calculated from the completed matches. Every check compares the players' own
-- Wins/Draws/Losses, "1/0/2", as the Ranking page reads them.
-- PO Ranking policy 2026-12-21 (F-01): only completed Quick Matches (Ranked Mode) count. Private Room matches (Casual
-- Mode), their rematches, Draws and forfeits are played to completion here and must change nothing. A Quick Match is
-- Best of 3 with a Tie-break, so it never ends in a Draw; Ranked Draws are checked in ws08_verification.sql.
-- The Quick Match rate limit (10 new searches per player in 60 seconds, counted from rps_matchmaking_requests.created_at)
-- stays as it is: pg_temp.quick only moves the two synthetic players' ENDED requests 61 seconds back before a new search,
-- inside this rolled-back transaction, so that the 11 Quick Matches below fit. Live requests and the queue are untouched.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'aa000000-0000-4000-8000-0000000000aa';
  b constant uuid := 'ba000000-0000-4000-8000-0000000000ba';
  n integer := 0;
  m uuid; m2 uuid; r uuid; q uuid; s jsonb; k integer; v_rank jsonb; s2 jsonb;
begin
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.own(who uuid) returns text language sql as $$
    select concat_ws('/', p->>'wins', p->>'draws', p->>'losses') from (select pg_temp.rpc(who, 'public.rps_get_online_leaderboard(1, 25)')->'currentPlayer' p) x $$ $f$;
  execute $f$create function pg_temp.quick(a uuid, b uuid) returns uuid language plpgsql as $$
    declare ra uuid; rb uuid; k uuid; begin
      -- Test only: earlier, ended searches of these two synthetic players leave the 60-second rate-limit window.
      update public.rps_matchmaking_requests q set created_at = q.created_at - interval '61 seconds'
      from public.rps_user_identities ui
      where ui.auth_user_id in (a, b) and q.rps_user_id = ui.rps_user_id and q.status not in ('searching', 'paired');
      ra := (pg_temp.rpc(a, 'public.rps_search_start()')->>'requestId')::uuid;
      rb := (pg_temp.rpc(b, 'public.rps_search_start()')->>'requestId')::uuid;
      select pair_id into k from public.rps_matchmaking_requests where id = ra;
      perform pg_temp.rpc(a, format('public.rps_search_confirm(%L, %L)', ra, k));
      return (pg_temp.rpc(b, format('public.rps_search_confirm(%L, %L)', rb, k))->>'matchId')::uuid; end $$ $f$;
  execute $f$create function pg_temp.room(a uuid, b uuid, format text) returns uuid language plpgsql as $$
    declare s jsonb; begin
      s := pg_temp.rpc(a, format('public.rps_create_private_room(%L)', format));
      perform pg_temp.rpc(b, format('public.rps_join_private_room(%L)', s->>'joinCode'));
      perform pg_temp.rpc(b, format('public.rps_sync_room(%L)', s->>'roomId'));
      return (pg_temp.rpc(a, format('public.rps_sync_room(%L)', s->>'roomId'))#>>'{match,matchId}')::uuid; end $$ $f$;
  execute $f$create function pg_temp.play(m uuid, a uuid, ma text, b uuid, mb text, rounds integer) returns void language plpgsql as $$
    declare v_round integer; begin
      for i in 1..rounds loop
        update public.rps_matches set round_opens_at = clock_timestamp() - interval '1 s', round_deadline_at = clock_timestamp() + interval '9 s' where id = m returning current_round into v_round;
        perform pg_temp.rpc(a, format('public.rps_submit_move(%L, %L, %s, 1::smallint)', m, ma, v_round));
        perform pg_temp.rpc(b, format('public.rps_submit_move(%L, %L, %s, 1::smallint)', m, mb, v_round));
      end loop; end $$ $f$;
  execute $f$create function pg_temp.late(m uuid) returns void language plpgsql as $$ begin
    update public.rps_matches set round_opens_at = clock_timestamp() - interval '11 s', round_deadline_at = clock_timestamp() - interval '1 s' where id = m and status = 'in_progress';
    perform public.rps_sweep_games(); end $$ $f$;
  execute $f$create function pg_temp.roomof(m uuid) returns uuid language sql as $$ select source_room_id from public.rps_matches where id = m $$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-rk-a'), (b, 'poc-rk-b')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-rk-a'), (b, 'poc-rk-b')) x(id, k);
  perform pg_temp.rpc(x, 'public.rps_resolve_identity()') from unnest(array[a, b]) x;
  perform public.rps_set_online_switch('match_clock', true);
  perform public.rps_set_online_switch('room_lifecycle', true);
  perform public.rps_set_online_switch('quick_match', true);
  update public.rps_online_settings set room_lifecycle_resumed_at = clock_timestamp() - interval '1 day', match_clock_resumed_at = clock_timestamp() - interval '1 day';

  -- ----- RK-1: Quick Match: nothing while it runs; the result at once; once, whatever is sent afterwards -----
  m := pg_temp.quick(a, b);
  perform pg_temp.play(m, a, 'rock', b, 'scissors', 1);
  if pg_temp.own(a) <> '0/0/0' or pg_temp.own(b) <> '0/0/0' then raise exception 'FAIL RK-1: a running match counts'; end if;
  perform pg_temp.play(m, a, 'rock', b, 'scissors', 1);
  if pg_temp.own(a) <> '1/0/0' or pg_temp.own(b) <> '0/0/1' then raise exception 'FAIL RK-1: % %', pg_temp.own(a), pg_temp.own(b); end if;
  n := n + 1;
  for i in 1..3 loop
    perform pg_temp.rpc(a, format('public.rps_sync_match(%L)', m)); perform pg_temp.rpc(b, format('public.rps_get_match_state(%L)', m));
    perform pg_temp.err(b, format('public.rps_submit_move(%L, ''paper'', 2, 1::smallint)', m));
    perform pg_temp.rpc(a, format('public.rps_leave_match(%L)', m)); perform public.rps_sweep_games();
  end loop;
  if pg_temp.own(a) <> '1/0/0' or pg_temp.own(b) <> '0/0/1' then raise exception 'FAIL RK-2: counted again or changed: % %', pg_temp.own(a), pg_temp.own(b); end if;
  n := n + 1;

  -- ----- RK-3: Private Room, Best of 3, and its rematch: completed, and never counted (Casual Mode) -----
  m := pg_temp.room(a, b, 'best_of_3'); r := pg_temp.roomof(m);
  perform pg_temp.play(m, a, 'rock', b, 'paper', 2);
  if (select status || '/' || (winner_seat is not null) from public.rps_matches where id = m) <> 'completed/true' then raise exception 'FAIL RK-3: the Private Room match did not complete'; end if;
  if pg_temp.own(a) <> '1/0/0' or pg_temp.own(b) <> '0/0/1' then raise exception 'FAIL RK-3: a Private Room match counts: % %', pg_temp.own(a), pg_temp.own(b); end if;
  q := (pg_temp.rpc(a, format('public.rps_request_rematch(%L)', m))->>'requestId')::uuid;
  m2 := (pg_temp.rpc(b, format('public.rps_accept_rematch(%L, %L)', m, q))->>'newMatchId')::uuid;
  if pg_temp.own(a) <> '1/0/0' then raise exception 'FAIL RK-3: an accepted rematch counts before it is played'; end if;
  perform pg_temp.play(m2, a, 'rock', b, 'scissors', 2);
  if (select status || '/' || (winner_seat is not null) || '/' || source_type from public.rps_matches where id = m2) <> 'completed/true/private_room' then raise exception 'FAIL RK-3: the rematch did not complete as a Private Room match'; end if;
  if pg_temp.own(a) <> '1/0/0' or pg_temp.own(b) <> '0/0/1' then raise exception 'FAIL RK-3: a Private Room rematch counts: % %', pg_temp.own(a), pg_temp.own(b); end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, m2));
  if pg_temp.own(a) <> '1/0/0' then raise exception 'FAIL RK-3: leaving after the result changed it'; end if;
  n := n + 1;

  -- ----- RK-4: a Private Room Draw counts for nobody; equal rounds in a Quick Match go to the Tie-break -----
  m := pg_temp.room(a, b, 'single'); perform pg_temp.play(m, a, 'rock', b, 'rock', 1);
  if (select status || '/' || coalesce(winner_seat::text, 'draw') from public.rps_matches where id = m) <> 'completed/draw' then raise exception 'FAIL RK-4: the Private Room Draw did not complete'; end if;
  if pg_temp.own(a) <> '1/0/0' or pg_temp.own(b) <> '0/0/1' then raise exception 'FAIL RK-4: a Private Room Draw counts: % %', pg_temp.own(a), pg_temp.own(b); end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', pg_temp.roomof(m), m));
  m := pg_temp.quick(a, b); perform pg_temp.play(m, a, 'rock', b, 'rock', 3);
  if pg_temp.own(a) <> '1/0/0' or (select status from public.rps_matches where id = m) <> 'in_progress' then raise exception 'FAIL RK-4: undecided Best of 3'; end if;
  perform pg_temp.play(m, a, 'scissors', b, 'rock', 1); -- the Tie-break decides
  if pg_temp.own(a) <> '1/0/1' or pg_temp.own(b) <> '1/0/1' then raise exception 'FAIL RK-4: Tie-break % %', pg_temp.own(a), pg_temp.own(b); end if;
  n := n + 1;

  -- ----- RK-5: leaving a running Quick Match: a loss for the leaver, once, also when both leave; a Private Room
  --       forfeit counts for nobody -----
  m := pg_temp.quick(a, b);
  perform pg_temp.rpc(a, format('public.rps_leave_match(%L)', m)); perform pg_temp.rpc(b, format('public.rps_leave_match(%L)', m)); perform pg_temp.rpc(a, format('public.rps_leave_match(%L)', m));
  if pg_temp.own(a) <> '1/0/2' or pg_temp.own(b) <> '2/0/1' then raise exception 'FAIL RK-5: % %', pg_temp.own(a), pg_temp.own(b); end if;
  m := pg_temp.room(a, b, 'best_of_5'); r := pg_temp.roomof(m);
  perform pg_temp.rpc(b, format('public.rps_leave_room_checked(%L, %L)', r, m)); perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, m));
  if (select status || '/' || end_reason || '/' || (winner_seat is not null) from public.rps_matches where id = m) <> 'completed/forfeit/true' then raise exception 'FAIL RK-5: the Private Room forfeit did not complete'; end if;
  if pg_temp.own(a) <> '1/0/2' or pg_temp.own(b) <> '2/0/1' then raise exception 'FAIL RK-5: a Private Room forfeit counts: % %', pg_temp.own(a), pg_temp.own(b); end if;
  n := n + 1;

  -- ----- RK-6: one player gone: two missed rounds in a row lose the match, settled by the sweep alone, once -----
  m := pg_temp.quick(a, b);
  for i in 1..4 loop
    update public.rps_matches set round_opens_at = clock_timestamp() - interval '1 s', round_deadline_at = clock_timestamp() + interval '9 s' where id = m and status = 'in_progress' returning current_round into k;
    exit when not found;
    perform pg_temp.rpc(a, format('public.rps_submit_move(%L, ''rock'', %s, 1::smallint)', m, k)); perform pg_temp.late(m); perform public.rps_sweep_games();
  end loop;
  if pg_temp.own(a) <> '2/0/2' or pg_temp.own(b) <> '2/0/2' then raise exception 'FAIL RK-6: % % (%)', pg_temp.own(a), pg_temp.own(b), (select to_jsonb(x) from public.rps_matches x where id = m); end if;
  n := n + 1;

  -- ----- RK-7: both gone: the match is cancelled and counts for nobody -----
  foreach m in array array[pg_temp.quick(a, b)] loop perform pg_temp.late(m); perform pg_temp.late(m); end loop;
  if (select status from public.rps_matches where id = m) <> 'cancelled' then raise exception 'FAIL RK-7: not cancelled'; end if;
  m := pg_temp.room(a, b, 'best_of_3'); perform pg_temp.late(m); perform pg_temp.late(m);
  if pg_temp.own(a) <> '2/0/2' or pg_temp.own(b) <> '2/0/2' then raise exception 'FAIL RK-7: % %', pg_temp.own(a), pg_temp.own(b); end if;
  n := n + 1;

  -- ----- RK-8: the official list: from 10 completed Quick Matches, in both rankings, with the same numbers. A has 4
  --       completed Private Room matches as well (RK-3 twice, RK-4, RK-5): they never help A reach the threshold -----
  if (select count(*) from public.rps_matches x join public.rps_match_players mp on mp.match_id = x.id
      join public.rps_user_identities ui on ui.rps_user_id = mp.rps_user_id
      where ui.auth_user_id = a and x.source_type = 'private_room' and x.status = 'completed') <> 4 then
    raise exception 'FAIL RK-8: the Private Room fixtures are missing';
  end if;
  if pg_temp.rpc(a, 'public.rps_get_online_leaderboard(1, 25)')->'currentPlayer'->>'rank' is not null then raise exception 'FAIL RK-8: ranked below 10 matches'; end if;
  for i in 1..5 loop m := pg_temp.quick(a, b); perform pg_temp.play(m, a, 'paper', b, 'rock', 2); end loop;
  s := pg_temp.rpc(a, 'public.rps_get_online_leaderboard(1, 50)')->'currentPlayer';
  if pg_temp.own(a) <> '7/0/2' or s->>'rank' is not null then raise exception 'FAIL RK-8: 9 Quick Matches (13 with Private Room) must not rank: %', s; end if;
  m := pg_temp.quick(a, b); perform pg_temp.play(m, a, 'paper', b, 'rock', 2);
  s := pg_temp.rpc(a, 'public.rps_get_online_leaderboard(1, 50)')->'currentPlayer';
  s2 := pg_temp.rpc(b, 'public.rps_get_online_leaderboard(1, 50)')->'currentPlayer';
  if pg_temp.own(a) <> '8/0/2' or s->>'rank' is null or (s->>'eligibleMatches')::int <> 10 or (s->>'winRate')::numeric <> 80.0 then raise exception 'FAIL RK-8: % %', pg_temp.own(a), s; end if;
  if pg_temp.own(b) <> '2/0/8' or s2->>'rank' is null or (s2->>'rank')::int <= (s->>'rank')::int then raise exception 'FAIL RK-8: B % %', pg_temp.own(b), s2; end if;
  perform set_config('request.jwt.claims', '', true); perform set_config('role', 'anon', true);
  v_rank := public.rps_get_public_leaderboard(1, 50); execute 'reset role';
  if not exists (select 1 from jsonb_array_elements(v_rank->'entries') e where e->>'rank' = s->>'rank' and e->>'wins' = '8' and e->>'draws' = '0' and e->>'losses' = '2')
     or not exists (select 1 from jsonb_array_elements(v_rank->'entries') e where e->>'rank' = s2->>'rank' and e->>'wins' = '2' and e->>'draws' = '0' and e->>'losses' = '8') then
    raise exception 'FAIL RK-8: public list %', v_rank;
  end if;
  n := n + 1;

  raise exception 'ALL RANKING RESULT CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
