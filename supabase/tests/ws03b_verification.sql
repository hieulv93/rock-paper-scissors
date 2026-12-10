-- =====================================================================================================================
-- RPS ARENA POC — WS-03A/WS-03B database verification (non-production `rps-arena-dev` only)
--
-- Run AFTER the WS-01/WS-02, WS-03A and WS-03B migrations, in the Supabase SQL Editor, as one statement. Like
-- ws01_ws02_verification.sql it creates SYNTHETIC auth users/identities, impersonates them with `role` +
-- `request.jwt.claims` (what PostgREST does per request) and ALWAYS ends by raising an exception, so the whole block
-- rolls back and nothing persists.
--
--   Success →  ERROR: ALL WS-03A/WS-03B DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                             — also rolled back
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws03-google-a   creates a room, seat 1
--   B  google  poc-ws03-google-b   joins A's room, seat 2
--   C  google  poc-ws03-google-c   third user / non-participant
--   D  google  poc-ws03-google-d   owns a room nobody joins (not full)
--
-- Concurrency note: one SQL Editor statement is one session, so true parallel submissions cannot be raised here. This
-- script verifies the serialized outcome (retries, both seats) and the constraint backstops (primary key, unique seat,
-- participant foreign key, immutability trigger) that make a duplicate row impossible even if the lock were bypassed.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a3000000-0000-4000-8000-00000000003a';
  b constant uuid := 'b3000000-0000-4000-8000-00000000003b';
  c constant uuid := 'c3000000-0000-4000-8000-00000000003c';
  d constant uuid := 'd3000000-0000-4000-8000-00000000003d';
  n integer := 0;
  rps_a uuid; rps_b uuid; rps_c uuid; rps_d uuid;
  room jsonb; room_d jsonb; ma jsonb; mb jsonb; st jsonb;
  v_match uuid;
  v_count integer;
  v_text text;
  v_table text;
  v_move text;
  v_match_tables constant text[] := array['rps_matches', 'rps_match_players', 'rps_match_moves'];
begin
  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03-c@example.invalid', '{}', '{}', now(), now()),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03-d@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws03-google-a', a, '{"sub":"poc-ws03-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws03-google-b', b, '{"sub":"poc-ws03-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws03-google-c', c, '{"sub":"poc-ws03-google-c"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws03-google-d', d, '{"sub":"poc-ws03-google-d"}', 'google', now(), now(), now());

  -- ----- setup: identities resolved; A's room is full (A + B); D's room is waiting -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_a := public.rps_resolve_identity();
  room := public.rps_create_private_room();
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_b := public.rps_resolve_identity();
  perform public.rps_join_private_room(room->>'joinCode');
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_c := public.rps_resolve_identity();
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_d := public.rps_resolve_identity();
  room_d := public.rps_create_private_room();
  execute 'reset role';

  -- ----- WS-03A-1: a room that is not full cannot start a match -----
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_start_match((room_d->>'roomId')::uuid);
    v_text := 'started';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'ROOM_NOT_FULL' then raise exception 'FAIL WS03A-1: not-full room start (%)', v_text; end if;
  select count(*) into v_count from public.rps_matches where source_room_id = (room_d->>'roomId')::uuid;
  if v_count <> 0 then raise exception 'FAIL WS03A-1: match created for a not-full room'; end if;
  n := n + 1;

  -- ----- WS-03A-2: full room starts exactly one match with two participants; repeated start returns it -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  ma := public.rps_start_match((room->>'roomId')::uuid);
  if public.rps_start_match((room->>'roomId')::uuid)->>'matchId' <> ma->>'matchId' then
    execute 'reset role'; raise exception 'FAIL WS03A-2: repeated start by A returned another match';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  mb := public.rps_start_match((room->>'roomId')::uuid);
  execute 'reset role';
  v_match := (ma->>'matchId')::uuid;
  if mb->>'matchId' <> ma->>'matchId' then raise exception 'FAIL WS03A-2: B started a different match'; end if;
  if ma->>'status' <> 'in_progress' or (ma->>'stateVersion')::int <> 1 or (ma->>'viewerSeat')::int <> 1
     or (mb->>'viewerSeat')::int <> 2 or jsonb_array_length(ma->'players') <> 2 or ma->'moves' is distinct from 'null'::jsonb
     or (ma->>'viewerMoveSubmitted')::boolean or (ma->>'opponentMoveSubmitted')::boolean then
    raise exception 'FAIL WS03A-2: unexpected started match state %', ma;
  end if;
  select count(*) into v_count from public.rps_matches where source_room_id = (room->>'roomId')::uuid;
  if v_count <> 1 then raise exception 'FAIL WS03A-2: % matches for one room', v_count; end if;
  select count(*) into v_count from public.rps_match_players
  where match_id = v_match and ((rps_user_id = rps_a and seat = 1) or (rps_user_id = rps_b and seat = 2));
  if v_count <> 2 then raise exception 'FAIL WS03A-2: participants not registered as A=1, B=2'; end if;
  if ma::text like '%' || rps_b::text || '%' or mb::text like '%' || rps_a::text || '%' then
    raise exception 'FAIL WS03A-2: match state leaks an opponent RPS User ID';
  end if;
  n := n + 1;

  -- ----- WS-03A-3 / WS-03B-1: third user cannot start, read or submit; nothing is written -----
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_start_match((room->>'roomId')::uuid);
    v_text := 'started';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'ROOM_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS03A-3: non-member start (%)', v_text; end if;
  begin
    perform public.rps_get_match_state(v_match);
    v_text := 'readable';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'MATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS03A-3: non-participant read (%)', v_text; end if;
  begin
    perform public.rps_submit_move(v_match, 'rock');
    v_text := 'submitted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'MATCH_NOT_FOUND' then raise exception 'FAIL WS03B-1: non-participant submit (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count <> 0 then raise exception 'FAIL WS03B-1: non-participant submission wrote a row'; end if;
  n := n + 1;

  -- ----- WS-03B-2: guest (anon) cannot submit or read -----
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_submit_move(v_match, 'rock');
    v_text := 'submitted';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-2: guest submit (%)', v_text; end if;
  begin
    perform public.rps_get_match_state(v_match);
    v_text := 'readable';
  exception when others then
    v_text := sqlstate;
  end;
  execute 'reset role';
  if v_text <> '42501' then raise exception 'FAIL WS03B-2: guest read (%)', v_text; end if;
  n := n + 1;

  -- ----- WS-03B-3: invalid moves are rejected exactly; nothing is written and the version is unchanged -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  foreach v_move in array array['lizard', 'Rock', ' rock', 'rock ', ''] loop
    begin
      perform public.rps_submit_move(v_match, v_move);
      v_text := 'submitted';
    exception when others then
      v_text := sqlerrm;
    end;
    if v_text <> 'INVALID_MOVE' then execute 'reset role'; raise exception 'FAIL WS03B-3: move % (%)', quote_literal(v_move), v_text; end if;
  end loop;
  begin
    perform public.rps_submit_move(v_match, null);
    v_text := 'submitted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'INVALID_MOVE' then raise exception 'FAIL WS03B-3: null move (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count <> 0 then raise exception 'FAIL WS03B-3: invalid move wrote a row'; end if;
  select state_version into v_count from public.rps_matches where id = v_match;
  if v_count <> 1 then raise exception 'FAIL WS03B-3: invalid move changed state_version (%)', v_count; end if;
  n := n + 1;

  -- ----- WS-03B-4: A submits; A's own response carries flags only, never a move value -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_submit_move(v_match, 'rock');
  execute 'reset role';
  if not (st->>'viewerMoveSubmitted')::boolean or (st->>'opponentMoveSubmitted')::boolean
     or st->>'status' <> 'in_progress' or (st->>'stateVersion')::int <> 2 or st->'moves' is distinct from 'null'::jsonb
     or st->'winnerSeat' is distinct from 'null'::jsonb then
    raise exception 'FAIL WS03B-4: unexpected state after first submit %', st;
  end if;
  if st::text ~* '(rock|paper|scissors)' then raise exception 'FAIL WS03B-4: response contains a move value'; end if;
  select count(*) into v_count from public.rps_match_moves
  where match_id = v_match and rps_user_id = rps_a and seat = 1 and move = 'rock';
  if v_count <> 1 then raise exception 'FAIL WS03B-4: A move not persisted with derived identity and seat'; end if;
  n := n + 1;

  -- ----- WS-03B-5: B cannot see A's move before submitting (read and start paths) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_get_match_state(v_match);
  mb := public.rps_start_match((room->>'roomId')::uuid);
  execute 'reset role';
  if (st->>'viewerMoveSubmitted')::boolean or not (st->>'opponentMoveSubmitted')::boolean
     or st->'moves' is distinct from 'null'::jsonb or st::text ~* '(rock|paper|scissors)' or mb::text ~* '(rock|paper|scissors)' then
    raise exception 'FAIL WS03B-5: opponent move exposed or flags wrong %', st;
  end if;
  n := n + 1;

  -- ----- WS-03B-6: same-move retry is idempotent; a different move is rejected and the original is kept -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_submit_move(v_match, 'rock');
  if (st->>'stateVersion')::int <> 2 or st::text ~* '(rock|paper|scissors)' then
    execute 'reset role'; raise exception 'FAIL WS03B-6: retry changed version or exposed a move %', st;
  end if;
  begin
    perform public.rps_submit_move(v_match, 'paper');
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'MOVE_ALREADY_SUBMITTED' then raise exception 'FAIL WS03B-6: changed move (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count <> 1 then raise exception 'FAIL WS03B-6: retries created % rows', v_count; end if;
  select move into v_text from public.rps_match_moves where match_id = v_match and rps_user_id = rps_a;
  if v_text <> 'rock' then raise exception 'FAIL WS03B-6: original move was changed to %', v_text; end if;
  select state_version into v_count from public.rps_matches where id = v_match;
  if v_count <> 2 then raise exception 'FAIL WS03B-6: state_version is % after retries', v_count; end if;
  n := n + 1;

  -- ----- WS-03B-7: the caller cannot act for another user (no user/seat parameter exists) -----
  select count(*) into v_count from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname = 'rps_submit_move';
  if v_count <> 1 then raise exception 'FAIL WS03B-7: % rps_submit_move overloads', v_count; end if;
  select count(*) into v_count from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname = 'rps_submit_move'
    and pg_get_function_identity_arguments(p.oid) = 'p_match_id uuid, p_move text';
  if v_count <> 1 then raise exception 'FAIL WS03B-7: unexpected rps_submit_move signature'; end if;
  n := n + 1;

  -- ----- WS-03B-8: B submits; both moves persisted, both still hidden, match not resolved (WS-03C) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_submit_move(v_match, 'scissors');
  execute 'reset role';
  if not (st->>'viewerMoveSubmitted')::boolean or not (st->>'opponentMoveSubmitted')::boolean
     or st->>'status' <> 'in_progress' or (st->>'stateVersion')::int <> 3 or st->'moves' is distinct from 'null'::jsonb
     or st->'winnerSeat' is distinct from 'null'::jsonb or st::text ~* '(rock|paper|scissors)' then
    raise exception 'FAIL WS03B-8: unexpected state after second submit %', st;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_get_match_state(v_match);
  execute 'reset role';
  if st->'moves' is distinct from 'null'::jsonb or st::text ~* '(rock|paper|scissors)' or (st->>'stateVersion')::int <> 3 then
    raise exception 'FAIL WS03B-8: A sees moves before resolution %', st;
  end if;
  select count(*) into v_count from public.rps_match_moves
  where match_id = v_match and rps_user_id = rps_b and seat = 2 and move = 'scissors';
  if v_count <> 1 then raise exception 'FAIL WS03B-8: B move not persisted with derived identity and seat'; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count <> 2 then raise exception 'FAIL WS03B-8: % move rows (expected 2)', v_count; end if;
  n := n + 1;

  -- ----- WS-03B-9: direct table access is denied for members, non-members and guests (read and write) -----
  foreach v_text in array array[a::text, c::text, 'anon'] loop
    if v_text = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('role', 'anon', true);
    else
      perform set_config('request.jwt.claims', json_build_object('sub', v_text, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
    end if;
    foreach v_table in array v_match_tables loop
      begin
        execute format('select count(*) from public.%I', v_table) into v_count;
        v_move := 'readable';
      exception when others then
        v_move := sqlstate;
      end;
      if v_move <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-9: % can read % (%)', v_text, v_table, v_move; end if;
    end loop;
    begin
      execute format('insert into public.rps_match_moves (match_id, rps_user_id, seat, move) values (%L, %L, 2, %L)',
        v_match, rps_c, 'rock');
      v_move := 'inserted';
    exception when others then
      v_move := sqlstate;
    end;
    if v_move <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-9: % direct insert (%)', v_text, v_move; end if;
    begin
      execute format('update public.rps_match_moves set move = %L where match_id = %L', 'paper', v_match);
      v_move := 'updated';
    exception when others then
      v_move := sqlstate;
    end;
    if v_move <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-9: % direct update (%)', v_text, v_move; end if;
    begin
      execute format('delete from public.rps_match_moves where match_id = %L', v_match);
      v_move := 'deleted';
    exception when others then
      v_move := sqlstate;
    end;
    if v_move <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-9: % direct delete (%)', v_text, v_move; end if;
    begin
      execute format('update public.rps_matches set status = %L where id = %L', 'completed', v_match);
      v_move := 'updated';
    exception when others then
      v_move := sqlstate;
    end;
    if v_move <> '42501' then execute 'reset role'; raise exception 'FAIL WS03B-9: % direct match update (%)', v_text, v_move; end if;
    execute 'reset role';
  end loop;
  n := n + 1;

  -- ----- WS-03B-10: function privileges: helpers callable by no client role; RPCs by authenticated only -----
  if has_function_privilege('authenticated', 'public.rps_match_state(uuid, uuid)', 'execute')
     or has_function_privilege('anon', 'public.rps_match_state(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.rps_match_moves_immutable()', 'execute')
     or has_function_privilege('anon', 'public.rps_match_moves_immutable()', 'execute') then
    raise exception 'FAIL WS03B-10: internal helper executable by a client role';
  end if;
  if not has_function_privilege('authenticated', 'public.rps_submit_move(uuid, text)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_start_match(uuid)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_get_match_state(uuid)', 'execute') then
    raise exception 'FAIL WS03B-10: client RPC not executable by authenticated';
  end if;
  if has_function_privilege('anon', 'public.rps_submit_move(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.rps_start_match(uuid)', 'execute')
     or has_function_privilege('anon', 'public.rps_get_match_state(uuid)', 'execute') then
    raise exception 'FAIL WS03B-10: client RPC executable by anon';
  end if;
  select count(*) into v_count from pg_class t join pg_namespace s on s.oid = t.relnamespace
  where s.nspname = 'public' and t.relname = any (v_match_tables) and t.relrowsecurity;
  if v_count <> 3 then raise exception 'FAIL WS03B-10: RLS not enabled on all match tables'; end if;
  n := n + 1;

  -- ----- WS-03B-11: constraint backstops (as table owner, bypassing the RPC and its lock) -----
  begin
    insert into public.rps_match_moves (match_id, rps_user_id, seat, move) values (v_match, rps_a, 1, 'paper');
    v_text := 'inserted';
  exception when unique_violation then
    v_text := 'unique_violation';
  end;
  if v_text <> 'unique_violation' then raise exception 'FAIL WS03B-11: duplicate participant move accepted'; end if;
  begin
    insert into public.rps_match_moves (match_id, rps_user_id, seat, move) values (v_match, rps_c, 1, 'paper');
    v_text := 'inserted';
  exception when unique_violation or foreign_key_violation then
    v_text := 'rejected';
  end;
  if v_text <> 'rejected' then raise exception 'FAIL WS03B-11: non-participant move row accepted'; end if;
  begin
    update public.rps_match_moves set move = 'paper' where match_id = v_match and rps_user_id = rps_a;
    v_text := 'updated';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'MOVE_IMMUTABLE' then raise exception 'FAIL WS03B-11: persisted move is mutable (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count <> 2 then raise exception 'FAIL WS03B-11: backstop checks changed move rows (%)', v_count; end if;
  n := n + 1;

  -- ----- WS-03B-12: a match that is not in_progress accepts no move (simulated completion, rolled back) -----
  delete from public.rps_match_moves where match_id = v_match and rps_user_id = rps_b;
  update public.rps_matches set status = 'completed', completed_at = now(), winner_seat = null where id = v_match;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_submit_move(v_match, 'paper');
    v_text := 'submitted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'MATCH_NOT_ACTIVE' then raise exception 'FAIL WS03B-12: submit to completed match (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match and rps_user_id = rps_b;
  if v_count <> 0 then raise exception 'FAIL WS03B-12: completed match accepted a move'; end if;
  n := n + 1;

  raise exception 'ALL WS-03A/WS-03B DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
