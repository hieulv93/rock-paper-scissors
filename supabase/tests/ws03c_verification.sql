-- =====================================================================================================================
-- RPS ARENA POC — WS-03C database verification (non-production `rps-arena-dev` only)
--
-- Run AFTER all migrations up to and including 20261210030000_ws03c_match_resolution.sql, in the Supabase SQL Editor,
-- as one statement. Like the earlier scripts it creates SYNTHETIC auth users/identities, impersonates them with `role`
-- + `request.jwt.claims` (what PostgREST does per request) and ALWAYS ends by raising an exception, so the whole block
-- rolls back and nothing persists.
--
--   Success →  ERROR: ALL WS-03C DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                       — also rolled back
--
-- Note: ws03b_verification.sql describes the WS-03B slice and is expected to fail once WS-03C is applied: it first
-- fails at WS03B-4, because the submitter's own response now carries `viewerMove` (accepted WS-03C behaviour); its
-- WS03B-8 check (match left unresolved after two moves) is superseded as well. Do not re-run it after WS-03C; this
-- script is the current end-to-end check.
--
-- Assertions are NULL-safe: a missing field or value always fails (IS DISTINCT FROM, IS [NOT] TRUE/FALSE).
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws03c-google-a   creates rooms, seat 1
--   B  google  poc-ws03c-google-b   joins A's rooms, seat 2
--   C  google  poc-ws03c-google-c   third user / non-participant
--
-- Concurrency note: one SQL Editor statement is one session, so truly parallel second submissions cannot be raised
-- here. Resolution runs under the match-row lock in the same transaction as the second insert, and is guarded by
-- status = 'in_progress'; WS03C-8 shows that a repeated resolution attempt is a no-op.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a4000000-0000-4000-8000-00000000004a';
  b constant uuid := 'b4000000-0000-4000-8000-00000000004b';
  c constant uuid := 'c4000000-0000-4000-8000-00000000004c';
  n integer := 0;
  rps_a uuid; rps_b uuid;
  room jsonb; st jsonb; sa jsonb; sb jsonb;
  v_match uuid;
  v_room uuid;
  v_count integer;
  v_text text;
  v_completed timestamptz;
  v_pair record;
begin
  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03c-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03c-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws03c-c@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws03c-google-a', a, '{"sub":"poc-ws03c-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws03c-google-b', b, '{"sub":"poc-ws03c-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws03c-google-c', c, '{"sub":"poc-ws03c-google-c"}', 'google', now(), now(), now());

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

  -- ----- WS03C-1: the database rule matches the RPS table for all nine combinations -----
  for v_pair in
    select * from (values
      ('rock', 'rock', null::smallint), ('rock', 'paper', 2::smallint), ('rock', 'scissors', 1::smallint),
      ('paper', 'rock', 1::smallint), ('paper', 'paper', null::smallint), ('paper', 'scissors', 2::smallint),
      ('scissors', 'rock', 2::smallint), ('scissors', 'paper', 1::smallint), ('scissors', 'scissors', null::smallint)
    ) as t(s1, s2, winner)
  loop
    if public.rps_round_winner_seat(v_pair.s1, v_pair.s2) is distinct from v_pair.winner then
      raise exception 'FAIL WS03C-1: % vs % gave % (expected %)', v_pair.s1, v_pair.s2,
        public.rps_round_winner_seat(v_pair.s1, v_pair.s2), v_pair.winner;
    end if;
  end loop;
  n := n + 1;

  -- ----- setup: room 1 (A seat 1 + B seat 2) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room();
  execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_join_private_room(room->>'joinCode');

  -- ----- WS03C-2: room match recovery: null before any match; then the started match for both members -----
  if public.rps_get_room_match(v_room) is not null then
    execute 'reset role'; raise exception 'FAIL WS03C-2: room without a match returned a match';
  end if;
  st := public.rps_start_match(v_room);
  v_match := (st->>'matchId')::uuid;
  if public.rps_get_room_match(v_room)->>'matchId' is distinct from v_match::text then
    execute 'reset role'; raise exception 'FAIL WS03C-2: B does not recover the started match';
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_get_room_match(v_room);
  execute 'reset role';
  if st->>'matchId' is distinct from v_match::text or (st->>'viewerSeat')::int is distinct from 1 or st->>'status' is distinct from 'in_progress' then
    raise exception 'FAIL WS03C-2: A room match state %', st;
  end if;
  n := n + 1;

  -- ----- WS03C-3: first move stays hidden from the opponent; the submitter sees only their own move -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sa := public.rps_submit_move(v_match, 'rock');
  execute 'reset role';
  if sa->>'status' is distinct from 'in_progress' or (sa->>'stateVersion')::int is distinct from 2 or sa->>'viewerMove' is distinct from 'rock'
     or sa->'moves' is distinct from 'null'::jsonb or sa->'winnerSeat' is distinct from 'null'::jsonb
     or (sa::text ~* '(paper|scissors)') is not false then
    raise exception 'FAIL WS03C-3: unexpected submitter state %', sa;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sb := public.rps_get_match_state(v_match);
  st := public.rps_get_room_match(v_room);
  execute 'reset role';
  if (sb::text ~* '(rock|paper|scissors)') is not false or (st::text ~* '(rock|paper|scissors)') is not false
     or st->>'matchId' is distinct from v_match::text
     or (sb->>'opponentMoveSubmitted')::boolean is not true or (sb->>'viewerMoveSubmitted')::boolean is not false
     or sb->'viewerMove' is distinct from 'null'::jsonb then
    raise exception 'FAIL WS03C-3: opponent move exposed before completion %', sb;
  end if;
  n := n + 1;

  -- ----- WS03C-4: the second submission resolves atomically (seat 1 rock vs seat 2 scissors → seat 1 wins) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sb := public.rps_submit_move(v_match, 'scissors');
  execute 'reset role';
  if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::int is distinct from 1 or (sb->>'stateVersion')::int is distinct from 3
     or sb->'moves' is distinct from '[{"seat": 1, "move": "rock"}, {"seat": 2, "move": "scissors"}]'::jsonb
     or sb->>'completedAt' is null then
    raise exception 'FAIL WS03C-4: unexpected resolved state %', sb;
  end if;
  select completed_at into v_completed from public.rps_matches where id = v_match and status = 'completed' and winner_seat = 1;
  if v_completed is null then raise exception 'FAIL WS03C-4: result not persisted'; end if;
  n := n + 1;

  -- ----- WS03C-5: both players read the same final result -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sa := public.rps_get_match_state(v_match);
  execute 'reset role';
  if sa->'moves' is distinct from sb->'moves' or sa->'winnerSeat' is distinct from sb->'winnerSeat' or sa->'stateVersion' is distinct from sb->'stateVersion'
     or sa->>'status' is distinct from 'completed' or (sa->>'viewerSeat')::int is distinct from 1 or (sb->>'viewerSeat')::int is distinct from 2 then
    raise exception 'FAIL WS03C-5: players see different results (A % / B %)', sa, sb;
  end if;
  if (sa::text like '%' || rps_b::text || '%') is not false or (sb::text like '%' || rps_a::text || '%') is not false then
    raise exception 'FAIL WS03C-5: match state leaks an opponent RPS User ID';
  end if;
  n := n + 1;

  -- ----- WS03C-6: retries after completion: same move returns the completed state; a different move is rejected -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sa := public.rps_submit_move(v_match, 'rock');
  if sa->>'status' is distinct from 'completed' or (sa->>'stateVersion')::int is distinct from 3 or (sa->>'winnerSeat')::int is distinct from 1 then
    execute 'reset role'; raise exception 'FAIL WS03C-6: same-move retry after completion %', sa;
  end if;
  begin
    perform public.rps_submit_move(v_match, 'paper');
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text is distinct from 'MOVE_ALREADY_SUBMITTED' then raise exception 'FAIL WS03C-6: changed move after completion (%)', v_text; end if;
  select count(*) into v_count from public.rps_match_moves where match_id = v_match;
  if v_count is distinct from 2 then raise exception 'FAIL WS03C-6: % move rows after retries', v_count; end if;
  select move into v_text from public.rps_match_moves where match_id = v_match and rps_user_id = rps_a;
  if v_text is distinct from 'rock' then raise exception 'FAIL WS03C-6: original move replaced by %', v_text; end if;
  n := n + 1;

  -- ----- WS03C-7: resolution happened exactly once (completed_at, winner and version unchanged by retries) -----
  if not exists (
    select 1 from public.rps_matches
    where id = v_match and completed_at = v_completed and winner_seat = 1 and state_version = 3 and status = 'completed'
  ) then
    raise exception 'FAIL WS03C-7: completed match changed after resolution';
  end if;
  n := n + 1;

  -- ----- WS03C-8: a repeated resolution attempt is a no-op (as owner; the helper is not client-callable) -----
  if public.rps_resolve_match_locked(v_match) is not false then raise exception 'FAIL WS03C-8: completed match resolved again'; end if;
  if not exists (select 1 from public.rps_matches where id = v_match and completed_at = v_completed and state_version = 3) then
    raise exception 'FAIL WS03C-8: no-op resolution changed the match';
  end if;
  n := n + 1;

  -- ----- WS03C-9: a third user cannot read, submit or recover through the room -----
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_match_state(v_match);
    v_text := 'readable';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS03C-9: third user read (%)', v_text; end if;
  begin
    perform public.rps_submit_move(v_match, 'rock');
    v_text := 'submitted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text is distinct from 'MATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS03C-9: third user submit (%)', v_text; end if;
  begin
    perform public.rps_get_room_match(v_room);
    v_text := 'readable';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text is distinct from 'ROOM_NOT_FOUND' then raise exception 'FAIL WS03C-9: third user room match read (%)', v_text; end if;
  n := n + 1;

  -- ----- WS03C-10: re-entry after completion recovers the completed match (no new match is started) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  st := public.rps_get_room_match(v_room);
  execute 'reset role';
  if st->>'matchId' is distinct from v_match::text or st->>'status' is distinct from 'completed' then
    raise exception 'FAIL WS03C-10: re-entry did not recover the completed match %', st;
  end if;
  select count(*) into v_count from public.rps_matches where source_room_id = v_room;
  if v_count is distinct from 1 then raise exception 'FAIL WS03C-10: % matches for the room', v_count; end if;
  n := n + 1;

  -- ----- WS03C-11: draw (rock vs rock) completes with winner_seat NULL; seat 2 win (paper vs scissors) -----
  for v_pair in select * from (values ('rock', 'rock', null::smallint), ('paper', 'scissors', 2::smallint)) as t(s1, s2, winner)
  loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    room := public.rps_create_private_room();
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    perform public.rps_join_private_room(room->>'joinCode');
    v_match := (public.rps_start_match((room->>'roomId')::uuid)->>'matchId')::uuid;
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    perform public.rps_submit_move(v_match, v_pair.s1);
    execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    sb := public.rps_submit_move(v_match, v_pair.s2);
    execute 'reset role';
    if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::smallint is distinct from v_pair.winner then
      raise exception 'FAIL WS03C-11: % vs % resolved as %', v_pair.s1, v_pair.s2, sb;
    end if;
    if not exists (
      select 1 from public.rps_matches
      where id = v_match and status = 'completed' and winner_seat is not distinct from v_pair.winner
    ) then
      raise exception 'FAIL WS03C-11: % vs % not persisted correctly', v_pair.s1, v_pair.s2;
    end if;
  end loop;
  n := n + 1;

  -- ----- WS03C-12: a match left unresolved with two moves (WS-03B era) is completed by a same-move retry -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_join_private_room(room->>'joinCode');
  v_match := (public.rps_start_match((room->>'roomId')::uuid)->>'matchId')::uuid;
  execute 'reset role';
  -- Simulate the WS-03B end state as owner: both moves stored, match still in_progress (state_version 3).
  insert into public.rps_match_moves (match_id, rps_user_id, seat, move)
  values (v_match, rps_a, 1, 'scissors'), (v_match, rps_b, 2, 'paper');
  update public.rps_matches set state_version = 3 where id = v_match;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  sb := public.rps_submit_move(v_match, 'paper');
  execute 'reset role';
  if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::int is distinct from 1 or (sb->>'stateVersion')::int is distinct from 4 then
    raise exception 'FAIL WS03C-12: unresolved match not repaired %', sb;
  end if;
  n := n + 1;

  -- ----- WS03C-13: privileges: helpers callable by no client role; RPCs by authenticated only; tables denied -----
  if has_function_privilege('authenticated', 'public.rps_round_winner_seat(text, text)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_round_winner_seat(text, text)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_resolve_match_locked(uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_resolve_match_locked(uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_match_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_match_state(uuid, uuid)', 'execute') is not false then
    raise exception 'FAIL WS03C-13: internal helper executable by a client role';
  end if;
  if has_function_privilege('authenticated', 'public.rps_get_room_match(uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_submit_move(uuid, text)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_get_room_match(uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_submit_move(uuid, text)', 'execute') is not false then
    raise exception 'FAIL WS03C-13: client RPC privileges wrong';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    execute 'select count(*) from public.rps_match_moves' into v_count;
    v_text := 'readable';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text is distinct from '42501' then execute 'reset role'; raise exception 'FAIL WS03C-13: member can read moves table (%)', v_text; end if;
  begin
    execute format('update public.rps_matches set winner_seat = 2 where id = %L', v_match);
    v_text := 'updated';
  exception when others then
    v_text := sqlstate;
  end;
  execute 'reset role';
  if v_text is distinct from '42501' then raise exception 'FAIL WS03C-13: member can update a result (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_get_room_match(v_room);
    v_text := 'readable';
  exception when others then
    v_text := sqlstate;
  end;
  execute 'reset role';
  if v_text is distinct from '42501' then raise exception 'FAIL WS03C-13: guest room match read (%)', v_text; end if;
  n := n + 1;

  raise exception 'ALL WS-03C DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
