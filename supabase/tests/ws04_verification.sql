-- =====================================================================================================================
-- RPS ARENA POC — WS-04 Online Best of 3 / Best of 5 database verification (non-production `rps-arena-dev` only)
--
-- Run AFTER all migrations up to and including 20261211000000_ws04_best_of_matches.sql, in the Supabase SQL Editor,
-- as one statement. Like the earlier scripts it creates SYNTHETIC auth users/identities, impersonates them with
-- `role` + `request.jwt.claims` (what PostgREST does per request) and ALWAYS ends by raising an exception, so the
-- whole block rolls back and nothing persists. Assertions are NULL-safe: a missing field or value always fails.
--
--   Success →  ERROR: ALL WS-04 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                     — also rolled back
--
-- Note: ws03c_verification.sql (WS03C-13) checks the WS-03C two-argument rps_submit_move signature, which WS-04
-- replaces with (uuid, text, smallint); run this script instead after WS-04.
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws04-google-a   creates rooms, seat 1
--   B  google  poc-ws04-google-b   joins A's rooms, seat 2
--   C  google  poc-ws04-google-c   third user / non-participant
--
-- Concurrency note: one SQL Editor statement is one session, so truly parallel second submissions cannot be raised
-- here. Each round resolves under the match-row lock in the same transaction as the second move, guarded by the
-- round row's primary key; WS04-9 shows that a repeated resolution attempt is a no-op.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a5000000-0000-4000-8000-00000000005a';
  b constant uuid := 'b5000000-0000-4000-8000-00000000005b';
  c constant uuid := 'c5000000-0000-4000-8000-00000000005c';
  n integer := 0;
  rps_a uuid; rps_b uuid;
  room jsonb; st jsonb; sa jsonb; sb jsonb;
  v_match uuid;
  v_count integer;
  v_version integer;
  v_text text;
  v_sc record;
  v_i integer;
  v_last integer;
begin
  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws04-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws04-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws04-c@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws04-google-a', a, '{"sub":"poc-ws04-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws04-google-b', b, '{"sub":"poc-ws04-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws04-google-c', c, '{"sub":"poc-ws04-google-c"}', 'google', now(), now(), now());

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_a := public.rps_resolve_identity();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_b := public.rps_resolve_identity();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_resolve_identity();
  execute 'reset role';

  -- ----- WS04-1: format choice at room creation; invalid formats are rejected; the default is Single Round -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room();
  if room->>'matchFormat' is distinct from 'single' then
    execute 'reset role'; raise exception 'FAIL WS04-1: default room format %', room->>'matchFormat';
  end if;
  begin
    perform public.rps_create_private_room('best_of_7');
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text is distinct from 'INVALID_MATCH_FORMAT' then raise exception 'FAIL WS04-1: invalid format (%)', v_text; end if;
  n := n + 1;

  -- ----- WS04-2: full games for every format (Single regression, Best of 3, Best of 5 incl. Draw rules / PD-01 cap) -----
  for v_sc in
    select * from (values
      -- format,        seat 1 (A) moves,                                   seat 2 (B) moves,                                   s1, s2, d, rounds, winner
      ('single'::text,  array['rock']::text[],                               array['scissors']::text[],                          1, 0, 0, 1, 1),
      ('single',        array['paper'],                                      array['paper'],                                     0, 0, 1, 1, null),
      ('best_of_3',     array['rock', 'paper'],                              array['scissors', 'rock'],                          2, 0, 0, 2, 1),
      ('best_of_3',     array['rock', 'rock', 'rock'],                       array['scissors', 'paper', 'paper'],                1, 2, 0, 3, 2),
      ('best_of_3',     array['rock', 'rock', 'rock'],                       array['rock', 'scissors', 'scissors'],              2, 0, 1, 3, 1),
      ('best_of_3',     array['rock', 'paper', 'rock'],                      array['rock', 'paper', 'scissors'],                 1, 0, 2, 3, null),
      ('best_of_5',     array['rock', 'rock', 'rock'],                       array['scissors', 'scissors', 'scissors'],          3, 0, 0, 3, 1),
      ('best_of_5',     array['rock', 'rock', 'rock', 'rock'],               array['paper', 'scissors', 'paper', 'paper'],       1, 3, 0, 4, 2),
      ('best_of_5',     array['rock', 'rock', 'paper', 'rock', 'scissors'],  array['scissors', 'paper', 'paper', 'scissors', 'rock'], 2, 2, 1, 5, null)
    ) as t(fmt, a_moves, b_moves, s1, s2, d, rounds, winner)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    room := public.rps_create_private_room(v_sc.fmt);
    execute 'reset role';
    if room->>'matchFormat' is distinct from v_sc.fmt then raise exception 'FAIL WS04-2: room format % (expected %)', room->>'matchFormat', v_sc.fmt; end if;

    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    st := public.rps_join_private_room(room->>'joinCode');
    if st->>'matchFormat' is distinct from v_sc.fmt then
      execute 'reset role'; raise exception 'FAIL WS04-2: joiner sees format %', st->>'matchFormat';
    end if;
    st := public.rps_start_match((room->>'roomId')::uuid);
    execute 'reset role';
    v_match := (st->>'matchId')::uuid;
    if st->>'matchFormat' is distinct from v_sc.fmt or (st->>'currentRound')::int is distinct from 1
       or (st->>'targetWins')::int is distinct from (case v_sc.fmt when 'best_of_3' then 2 when 'best_of_5' then 3 else 1 end)
       or (st->>'maxRounds')::int is distinct from (case v_sc.fmt when 'best_of_3' then 3 when 'best_of_5' then 5 else 1 end)
       or jsonb_array_length(st->'rounds') is distinct from 0 then
      raise exception 'FAIL WS04-2: unexpected new % match %', v_sc.fmt, st;
    end if;

    v_last := array_length(v_sc.a_moves, 1);
    for v_i in 1 .. v_last loop
      perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      sa := public.rps_submit_move(v_match, v_sc.a_moves[v_i], v_i::smallint);
      execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      sb := public.rps_submit_move(v_match, v_sc.b_moves[v_i], v_i::smallint);
      execute 'reset role';
      if jsonb_array_length(sb->'rounds') is distinct from v_i then
        raise exception 'FAIL WS04-2: % round % not resolved exactly once (%)', v_sc.fmt, v_i, sb->'rounds';
      end if;
      if v_i < v_last and (sb->>'status' is distinct from 'in_progress' or (sb->>'currentRound')::int is distinct from v_i + 1) then
        raise exception 'FAIL WS04-2: % ended or did not advance after round % (%)', v_sc.fmt, v_i, sb;
      end if;
    end loop;

    if sb->>'status' is distinct from 'completed' or (sb->>'seat1Wins')::int is distinct from v_sc.s1
       or (sb->>'seat2Wins')::int is distinct from v_sc.s2 or (sb->>'draws')::int is distinct from v_sc.d
       or (sb->>'currentRound')::int is distinct from v_sc.rounds or (sb->>'winnerSeat')::int is distinct from v_sc.winner
       or sb->>'completedAt' is null or (sb->>'stateVersion')::int is distinct from 1 + 2 * v_sc.rounds then
      raise exception 'FAIL WS04-2: % final state % (expected %-%-% in % rounds, winner %)',
        v_sc.fmt, sb, v_sc.s1, v_sc.s2, v_sc.d, v_sc.rounds, v_sc.winner;
    end if;
    select count(*) into v_count from public.rps_match_rounds where match_id = v_match;
    if v_count is distinct from v_sc.rounds then raise exception 'FAIL WS04-2: % has % round rows', v_sc.fmt, v_count; end if;
    select count(*) into v_count from public.rps_match_moves where match_id = v_match;
    if v_count is distinct from 2 * v_sc.rounds then raise exception 'FAIL WS04-2: % has % move rows', v_sc.fmt, v_count; end if;
    if not exists (
      select 1 from public.rps_matches
      where id = v_match and status = 'completed' and match_format = v_sc.fmt and winner_seat is not distinct from v_sc.winner
        and seat1_wins = v_sc.s1 and seat2_wins = v_sc.s2 and draws = v_sc.d and completed_at is not null
    ) then
      raise exception 'FAIL WS04-2: % result not persisted', v_sc.fmt;
    end if;

    -- Both players see the same rounds, score and winner.
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    sa := public.rps_get_match_state(v_match);
    execute 'reset role';
    if sa->'rounds' is distinct from sb->'rounds' or sa->'winnerSeat' is distinct from sb->'winnerSeat'
       or sa->'seat1Wins' is distinct from sb->'seat1Wins' or sa->'seat2Wins' is distinct from sb->'seat2Wins'
       or sa->'draws' is distinct from sb->'draws' or sa->'stateVersion' is distinct from sb->'stateVersion' then
      raise exception 'FAIL WS04-2: % players see different results (A % / B %)', v_sc.fmt, sa, sb;
    end if;

    -- No further round or move after completion.
    v_version := (sb->>'stateVersion')::int;
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    begin
      perform public.rps_submit_move(v_match, 'rock', (v_last + 1)::smallint);
      v_text := 'accepted';
    exception when others then
      v_text := sqlerrm;
    end;
    if v_text is distinct from 'MATCH_NOT_ACTIVE' then execute 'reset role'; raise exception 'FAIL WS04-2: % next round after completion (%)', v_sc.fmt, v_text; end if;
    sa := public.rps_submit_move(v_match, v_sc.a_moves[v_last]);
    execute 'reset role';
    if sa->>'status' is distinct from 'completed' or (sa->>'stateVersion')::int is distinct from v_version then
      raise exception 'FAIL WS04-2: % same-move retry after completion changed state %', v_sc.fmt, sa;
    end if;
  end loop;
  n := n + 1;

  -- ----- setup for WS04-3 … WS04-9: a Best of 3 match, round 1 = A rock vs B scissors (A wins) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room('best_of_3');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_join_private_room(room->>'joinCode');
  v_match := (public.rps_start_match((room->>'roomId')::uuid)->>'matchId')::uuid;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_submit_move(v_match, 'rock', 1::smallint);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_submit_move(v_match, 'scissors', 1::smallint);
  execute 'reset role';

  -- ----- WS04-3: round 2 — A's move stays hidden from B; round 1 (resolved) is visible to both -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sa := public.rps_submit_move(v_match, 'paper', 2::smallint);
  execute 'reset role';
  if sa->>'viewerMove' is distinct from 'paper' or (sa->>'currentRound')::int is distinct from 2
     or (sa->>'opponentMoveSubmitted')::boolean is not false or sa->'moves' is distinct from 'null'::jsonb then
    raise exception 'FAIL WS04-3: unexpected submitter state %', sa;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sb := public.rps_get_match_state(v_match);
  st := public.rps_get_room_match((room->>'roomId')::uuid);
  execute 'reset role';
  -- Round 1 used only rock and scissors, so "paper" anywhere in B's view would be A's hidden round-2 move.
  if (sb::text ~* 'paper') is not false or (st::text ~* 'paper') is not false
     or (sb->>'opponentMoveSubmitted')::boolean is not true or (sb->>'viewerMoveSubmitted')::boolean is not false
     or sb->'viewerMove' is distinct from 'null'::jsonb or jsonb_array_length(sb->'rounds') is distinct from 1
     or sb->'rounds'->0->'moves' is distinct from '[{"seat": 1, "move": "rock"}, {"seat": 2, "move": "scissors"}]'::jsonb
     or (sb->'rounds'->0->>'winnerSeat')::int is distinct from 1 or (sb->>'seat1Wins')::int is distinct from 1 then
    raise exception 'FAIL WS04-3: hidden move exposed or resolved round missing %', sb;
  end if;
  if (sb::text like '%' || rps_a::text || '%') is not false then raise exception 'FAIL WS04-3: state leaks an opponent RPS User ID'; end if;
  n := n + 1;

  -- ----- WS04-4: duplicate and retried submissions (current round, earlier round, future round) -----
  select state_version into v_version from public.rps_matches where id = v_match;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sa := public.rps_submit_move(v_match, 'paper', 2::smallint);
  if (sa->>'stateVersion')::int is distinct from v_version then execute 'reset role'; raise exception 'FAIL WS04-4: current-round retry changed the version'; end if;
  begin
    perform public.rps_submit_move(v_match, 'rock', 2::smallint);
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MOVE_ALREADY_SUBMITTED' then execute 'reset role'; raise exception 'FAIL WS04-4: changed round-2 move (%)', v_text; end if;
  sa := public.rps_submit_move(v_match, 'rock', 1::smallint);
  if (sa->>'stateVersion')::int is distinct from v_version or (sa->>'currentRound')::int is distinct from 2 then
    execute 'reset role'; raise exception 'FAIL WS04-4: earlier-round retry changed state %', sa;
  end if;
  begin
    perform public.rps_submit_move(v_match, 'paper', 1::smallint);
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MOVE_ALREADY_SUBMITTED' then execute 'reset role'; raise exception 'FAIL WS04-4: changed round-1 move (%)', v_text; end if;
  foreach v_i in array array[3, 0, -1] loop
    begin
      perform public.rps_submit_move(v_match, 'rock', v_i::smallint);
      v_text := 'accepted';
    exception when others then
      v_text := sqlerrm;
    end;
    if v_text is distinct from 'ROUND_NOT_ACTIVE' then execute 'reset role'; raise exception 'FAIL WS04-4: round % (%)', v_i, v_text; end if;
  end loop;
  execute 'reset role';
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count is distinct from 3 then raise exception 'FAIL WS04-4: % move rows after retries (expected 3)', v_count; end if;
  select move into v_text from public.rps_match_moves where match_id = v_match and round_number = 1 and rps_user_id = rps_a;
  if v_text is distinct from 'rock' then raise exception 'FAIL WS04-4: round-1 move replaced by %', v_text; end if;
  n := n + 1;

  -- ----- WS04-5: a third user and guests can neither read nor submit -----
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_match_state(v_match);
    v_text := 'readable';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS04-5: third user read (%)', v_text; end if;
  begin
    perform public.rps_submit_move(v_match, 'rock', 2::smallint);
    v_text := 'submitted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text is distinct from 'MATCH_NOT_FOUND' then raise exception 'FAIL WS04-5: third user submit (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_submit_move(v_match, 'rock', 2::smallint);
    v_text := 'submitted';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text is distinct from '42501' then execute 'reset role'; raise exception 'FAIL WS04-5: guest submit (%)', v_text; end if;
  begin
    perform public.rps_create_private_room('best_of_3');
    v_text := 'created';
  exception when others then
    v_text := sqlstate;
  end;
  execute 'reset role';
  if v_text is distinct from '42501' then raise exception 'FAIL WS04-5: guest create (%)', v_text; end if;
  n := n + 1;

  -- ----- WS04-6: direct table access to the rounds table is denied (read and write) -----
  foreach v_text in array array[a::text, 'anon'] loop
    if v_text = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('role', 'anon', true);
    else
      perform set_config('request.jwt.claims', json_build_object('sub', v_text, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
    end if;
    begin
      execute 'select count(*) from public.rps_match_rounds' into v_count;
      st := '"readable"'::jsonb;
    exception when others then
      st := to_jsonb(sqlstate);
    end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS04-6: % can read rps_match_rounds (%)', v_text, st; end if;
    begin
      execute format('insert into public.rps_match_rounds (match_id, round_number, winner_seat) values (%L, 2, 1)', v_match);
      st := '"inserted"'::jsonb;
    exception when others then
      st := to_jsonb(sqlstate);
    end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS04-6: % can insert a round (%)', v_text, st; end if;
    begin
      execute format('update public.rps_matches set seat1_wins = 2 where id = %L', v_match);
      st := '"updated"'::jsonb;
    exception when others then
      st := to_jsonb(sqlstate);
    end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS04-6: % can update a score (%)', v_text, st; end if;
    execute 'reset role';
  end loop;
  n := n + 1;

  -- ----- WS04-7: B completes round 2 (paper beats rock → A wins 2–0); round resolved once, match completed -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sb := public.rps_submit_move(v_match, 'rock', 2::smallint);
  execute 'reset role';
  if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::int is distinct from 1
     or (sb->>'seat1Wins')::int is distinct from 2 or (sb->>'seat2Wins')::int is distinct from 0
     or jsonb_array_length(sb->'rounds') is distinct from 2
     or sb->'moves' is distinct from '[{"seat": 1, "move": "paper"}, {"seat": 2, "move": "rock"}]'::jsonb then
    raise exception 'FAIL WS04-7: unexpected final state %', sb;
  end if;
  n := n + 1;

  -- ----- WS04-8: completed match accepts no move; the persisted result cannot be changed through the RPC -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_submit_move(v_match, 'paper', 3::smallint);
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_NOT_ACTIVE' then execute 'reset role'; raise exception 'FAIL WS04-8: round 3 after completion (%)', v_text; end if;
  begin
    perform public.rps_submit_move(v_match, 'paper', 2::smallint);
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text is distinct from 'MOVE_ALREADY_SUBMITTED' then raise exception 'FAIL WS04-8: changed final move (%)', v_text; end if;
  if not exists (select 1 from public.rps_matches where id = v_match and status = 'completed' and winner_seat = 1 and current_round = 2) then
    raise exception 'FAIL WS04-8: completed match changed';
  end if;
  n := n + 1;

  -- ----- WS04-9: a repeated resolution attempt is a no-op (as owner; the helper is not client-callable) -----
  select state_version into v_version from public.rps_matches where id = v_match;
  if public.rps_resolve_match_locked(v_match) is not false then raise exception 'FAIL WS04-9: completed match resolved again'; end if;
  select count(*) into v_count from public.rps_match_rounds where match_id = v_match;
  if v_count is distinct from 2 then raise exception 'FAIL WS04-9: % round rows', v_count; end if;
  if not exists (select 1 from public.rps_matches where id = v_match and state_version = v_version) then
    raise exception 'FAIL WS04-9: no-op resolution changed the match';
  end if;
  n := n + 1;

  -- ----- WS04-10: the format of a room and of a match never changes (as owner, bypassing the RPCs) -----
  begin
    update public.rps_matches set match_format = 'best_of_5' where id = v_match;
    v_text := 'updated';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_FORMAT_IMMUTABLE' then raise exception 'FAIL WS04-10: match format mutable (%)', v_text; end if;
  begin
    update public.rps_rooms set match_format = 'single' where id = (room->>'roomId')::uuid;
    v_text := 'updated';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_FORMAT_IMMUTABLE' then raise exception 'FAIL WS04-10: room format mutable (%)', v_text; end if;
  n := n + 1;

  -- ----- WS04-11: function signatures and privileges -----
  select count(*) into v_count from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname = 'rps_submit_move';
  if v_count is distinct from 1 then raise exception 'FAIL WS04-11: % rps_submit_move overloads', v_count; end if;
  select count(*) into v_count from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname = 'rps_create_private_room';
  if v_count is distinct from 1 then raise exception 'FAIL WS04-11: % rps_create_private_room overloads', v_count; end if;
  if has_function_privilege('authenticated', 'public.rps_format_target_wins(text)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_format_max_rounds(text)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_match_format_immutable()', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_resolve_match_locked(uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_match_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_room_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_format_target_wins(text)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_resolve_match_locked(uuid)', 'execute') is not false then
    raise exception 'FAIL WS04-11: internal helper executable by a client role';
  end if;
  if has_function_privilege('authenticated', 'public.rps_submit_move(uuid, text, smallint)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_create_private_room(text)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_start_match(uuid)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_submit_move(uuid, text, smallint)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_create_private_room(text)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_start_match(uuid)', 'execute') is not false then
    raise exception 'FAIL WS04-11: client RPC privileges wrong';
  end if;
  select count(*) into v_count from pg_class t join pg_namespace s on s.oid = t.relnamespace
  where s.nspname = 'public' and t.relname = 'rps_match_rounds' and t.relrowsecurity;
  if v_count is distinct from 1 then raise exception 'FAIL WS04-11: RLS not enabled on rps_match_rounds'; end if;
  n := n + 1;

  raise exception 'ALL WS-04 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
