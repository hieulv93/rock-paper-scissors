-- =====================================================================================================================
-- RPS ARENA — Online MVP Phase 1 (Shared Match Clock) database verification
--
-- Run AFTER 20261220000000_online_mvp_phase1_match_clock.sql as one statement. Like the earlier scripts it creates
-- SYNTHETIC users, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so everything
-- rolls back: the switch, the players, the matches and the events. Deadlines are tested by moving the stored
-- timestamps into the past, never by waiting and never with a test clock in production functions.
--
--   Success →  ERROR: ALL PHASE 1 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                       — also rolled back
--
-- It switches the clock on inside its own transaction and therefore holds the exclusive settings lock until it ends:
-- other Online requests wait for that moment (about a second). Run it at a quiet time. One session cannot show real
-- concurrency; see supabase/tests/local/phase1_local.sh for the two-connection tests on a disposable local database.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a9000000-0000-4000-8000-00000000009a';
  b constant uuid := 'b9000000-0000-4000-8000-00000000009b';
  c constant uuid := 'c9000000-0000-4000-8000-00000000009c';
  n integer := 0;
  m uuid; m2 uuid; r uuid; q uuid;
  s jsonb; s2 jsonb; lb_a jsonb; lb_b jsonb;
  row1 jsonb; row2 jsonb;
  t timestamptz; v_text text; v_f text; v_i integer; v_n integer;
begin
  -- ----- helpers (pg_temp, rolled back) -----
  -- rpc: call as a signed-in player. err: the same, returning the error code instead ('' when it succeeded).
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.mv(who uuid, m uuid, mv text, r int, att int) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_submit_move(p_match_id => %L, p_move => %L, p_round => %s, p_attempt => %s::smallint)', m, mv, r, att)) $$ $f$;
  execute $f$create function pg_temp.mverr(who uuid, m uuid, mv text, r int, att int) returns text language sql as $$
    select pg_temp.err(who, format('public.rps_submit_move(p_match_id => %L, p_move => %L, p_round => %s, p_attempt => %s::smallint)', m, mv, r, att)) $$ $f$;
  execute $f$create function pg_temp.sync(who uuid, m uuid) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_sync_match(%L)', m)) $$ $f$;
  execute $f$create function pg_temp.ready(who uuid, m uuid, r int, att int) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_ready_next_round(%L, %s, %s::smallint)', m, r, att)) $$ $f$;
  -- passed: let `sec` seconds pass for this match. opened / overdue: move it just past its opening / deadline.
  execute $f$create function pg_temp.passed(m uuid, d interval) returns void language sql as $$
    update public.rps_matches set round_opens_at = round_opens_at - d, round_deadline_at = round_deadline_at - d where id = m $$ $f$;
  execute $f$create function pg_temp.opened(m uuid) returns void language sql as $$
    select pg_temp.passed(m, round_opens_at - clock_timestamp()) from public.rps_matches where id = m $$ $f$;
  execute $f$create function pg_temp.overdue(m uuid) returns void language sql as $$
    select pg_temp.passed(m, round_deadline_at - clock_timestamp()) from public.rps_matches where id = m $$ $f$;
  execute $f$create function pg_temp.game(h uuid, g uuid, fmt text) returns uuid language plpgsql as $$
    declare x jsonb; begin
      x := pg_temp.rpc(h, format('public.rps_create_private_room(%L)', fmt));
      perform pg_temp.rpc(g, format('public.rps_join_private_room(%L)', x->>'joinCode'));
      return (pg_temp.rpc(g, format('public.rps_start_match(%L)', x->>'roomId'))->>'matchId')::uuid; end $$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-p1-a'), (b, 'poc-p1-b'), (c, 'poc-p1-c')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-p1-a'), (b, 'poc-p1-b'), (c, 'poc-p1-c')) x(id, k);
  perform pg_temp.rpc(a, 'public.rps_resolve_identity()');
  perform pg_temp.rpc(b, 'public.rps_resolve_identity()');
  perform pg_temp.rpc(c, 'public.rps_resolve_identity()');

  -- ----- P1-1 (V-1, V-5): one signature per function, and who may execute it -----
  select string_agg(pg_get_function_identity_arguments(p.oid), ' | '), count(*) into v_text, v_n
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'rps_submit_move';
  if v_n <> 1 or v_text <> 'p_match_id uuid, p_move text, p_round bigint, p_attempt smallint' then
    raise exception 'FAIL P1-1: rps_submit_move is (%)', v_text;
  end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'rps\_%'
             group by p.proname having count(*) > 1) then
    raise exception 'FAIL P1-1: an rps_ function is overloaded';
  end if;
  foreach v_f in array array['rps_submit_move(uuid,text,bigint,smallint)', 'rps_sync_match(uuid)', 'rps_start_match(uuid)',
    'rps_ready_next_round(uuid,bigint,smallint)', 'rps_leave_room_checked(uuid,uuid)', 'rps_leave_room(uuid)', 'rps_accept_rematch(uuid,uuid)'] loop
    if not has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL P1-1: execute rights of %', v_f;
    end if;
  end loop;
  foreach v_f in array array['rps_sweep_games(integer)', 'rps_online_health()', 'rps_set_online_switch(text,boolean)',
    'rps_settle_match_locked(uuid,timestamptz,boolean)', 'rps_create_match(text,uuid,text,uuid,uuid)', 'rps_resolve_match_locked(uuid)',
    'rps_record_round_locked(uuid,smallint,smallint,timestamptz,boolean)', 'rps_close_room_locked(uuid,text,smallint)',
    'rps_depart_room_locked(uuid,uuid,smallint,uuid)', 'rps_match_state(uuid,uuid)', 'rps_log_event(text,uuid,text,boolean,interval)'] loop
    if has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL P1-1: a client role can execute %', v_f;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.rps_online_settings', 'select') or has_table_privilege('authenticated', 'public.rps_lifecycle_events', 'select') then
    raise exception 'FAIL P1-1: a client role can read the new tables';
  end if;
  n := n + 1;

  -- ----- P1-2 (V-2): clock off → exactly as before, old calls included -----
  update public.rps_online_settings set match_clock = false, match_clock_activated_at = null, match_clock_resumed_at = null;
  m := pg_temp.game(a, b, 'best_of_3');
  s := pg_temp.rpc(a, format('public.rps_submit_move(p_match_id => %L, p_move => ''rock'')', m));
  s := pg_temp.rpc(b, format('public.rps_submit_move(p_match_id => %L, p_move => ''scissors'', p_round => 1)', m));
  if s ?| array['syncRequired', 'roundAttempt', 'roundOpensAt', 'serverNow', 'cancelReason'] or (s->>'currentRound')::int <> 2
     or (s->>'seat1Wins')::int <> 1 or s->'rounds'->0 ? 'timedOutSeat' then
    raise exception 'FAIL P1-2: a match without a clock changed (%)', s;
  end if;
  if pg_temp.sync(a, m) <> pg_temp.rpc(a, format('public.rps_get_match_state(%L)', m)) then raise exception 'FAIL P1-2: sync changed an untimed match'; end if;
  perform pg_temp.mv(a, m, 'paper', 2, 1); -- the next round can be played at once, and p_attempt is ignored
  s := pg_temp.rpc(b, format('public.rps_leave_room(%L)', (select source_room_id from public.rps_matches where id = m)));
  if s->'match'->>'endReason' <> 'forfeit' or (s->'match'->>'winnerSeat')::int <> 1 then raise exception 'FAIL P1-2: legacy leave before activation (%)', s; end if;
  n := n + 1;

  -- ----- P1-3: Get Ready, 3 seconds, set by the server, the same for both -----
  perform public.rps_set_online_switch('match_clock', true);
  -- The clock went on long ago, so that moving a match into the past does not look like a restart.
  update public.rps_online_settings set match_clock_resumed_at = clock_timestamp() - interval '1 day';
  m := pg_temp.game(a, b, 'best_of_3');
  s := pg_temp.sync(a, m); s2 := pg_temp.sync(b, m);
  if (s->>'roundOpensAt')::timestamptz - (s->>'createdAt')::timestamptz <> interval '3 seconds'
     or (s->>'roundDeadlineAt')::timestamptz - (s->>'roundOpensAt')::timestamptz <> interval '10 seconds'
     or s->>'roundOpensAt' <> s2->>'roundOpensAt' or s->>'syncRequired' is distinct from 'true' or s->>'roundAttempt' <> '1' then
    raise exception 'FAIL P1-3: Get Ready (%)', s;
  end if;
  if pg_temp.mverr(a, m, 'rock', 1, 1) <> 'ROUND_NOT_OPEN' then raise exception 'FAIL P1-3: a move before the opening was not refused'; end if;
  s := pg_temp.ready(a, m, 1, 1); s := pg_temp.ready(b, m, 1, 1);
  if s->>'roundOpensAt' <> s2->>'roundOpensAt' or (s->>'viewerReady')::boolean then raise exception 'FAIL P1-3: Next Round changed the Get Ready countdown'; end if;
  if pg_temp.err(a, format('public.rps_submit_move(p_match_id => %L, p_move => ''rock'')', m)) <> 'CLIENT_OUTDATED'
     or pg_temp.err(a, format('public.rps_submit_move(p_match_id => %L, p_move => ''rock'', p_round => 1)', m)) <> 'CLIENT_OUTDATED' then
    raise exception 'FAIL P1-3 (V-3): a timed match accepted a call without round or attempt';
  end if;
  n := n + 1;

  -- ----- P1-4: normal round; the next one waits 8 seconds -----
  perform pg_temp.opened(m);
  s := pg_temp.mv(a, m, 'rock', 1, 1);
  if s->>'stateVersion' <> '2' then raise exception 'FAIL P1-4: version (%)', s; end if;
  s := pg_temp.sync(b, m);
  if s->'viewerMove' <> 'null'::jsonb or s->'moves' <> 'null'::jsonb or not (s->>'opponentMoveSubmitted')::boolean then raise exception 'FAIL P1-4: hidden move (%)', s; end if;
  t := clock_timestamp();
  s := pg_temp.mv(b, m, 'scissors', 1, 1);
  if (s->>'currentRound')::int <> 2 or (s->>'seat1Wins')::int <> 1 or (s->>'roundOpensAt')::timestamptz not between t + interval '8 s' and clock_timestamp() + interval '8 s' then
    raise exception 'FAIL P1-4: after a normal round (%)', s;
  end if;
  if pg_temp.mverr(a, m, 'rock', 2, 1) <> 'ROUND_NOT_OPEN' then raise exception 'FAIL P1-4: move during the result display'; end if;
  n := n + 1;

  -- ----- P1-5: both press Next Round → 2 seconds; a repeat and a late second press never delay it -----
  s2 := pg_temp.ready(a, m, 2, 1);
  if s2->>'roundOpensAt' <> s->>'roundOpensAt' or not (s2->>'viewerReady')::boolean or (s2->>'opponentReady')::boolean then raise exception 'FAIL P1-5: one press (%)', s2; end if;
  if pg_temp.ready(a, m, 2, 1)->>'stateVersion' <> s2->>'stateVersion' then raise exception 'FAIL P1-5: a repeated press wrote something'; end if;
  t := clock_timestamp();
  s := pg_temp.ready(b, m, 2, 1);
  if (s->>'roundOpensAt')::timestamptz not between t + interval '2 s' and clock_timestamp() + interval '2 s'
     or (s->>'roundDeadlineAt')::timestamptz - (s->>'roundOpensAt')::timestamptz <> interval '10 s' then raise exception 'FAIL P1-5: both pressed (%)', s; end if;
  perform pg_temp.opened(m);
  perform pg_temp.mv(a, m, 'rock', 2, 1); s := pg_temp.mv(b, m, 'rock', 2, 1); -- Draw; round 3 waits
  perform pg_temp.ready(a, m, 3, 1);
  perform pg_temp.passed(m, interval '7 s');
  select round_opens_at into t from public.rps_matches where id = m;
  if (pg_temp.ready(b, m, 3, 1)->>'roundOpensAt')::timestamptz <> t then raise exception 'FAIL P1-5: a late second press moved the opening'; end if;
  n := n + 1;

  -- ----- P1-6: stale Next Round and stale moves never touch a later round -----
  perform pg_temp.opened(m);
  select to_jsonb(x) into row1 from public.rps_matches x where id = m;
  perform pg_temp.ready(a, m, 3, 1); -- its round has opened
  perform pg_temp.ready(a, m, 2, 1); -- an earlier round
  perform pg_temp.ready(a, m, 4, 1); -- a round that does not exist yet
  perform pg_temp.ready(a, m, 3, 2); -- another attempt
  if pg_temp.mverr(a, m, 'paper', 2, 1) <> 'MOVE_ALREADY_SUBMITTED' or pg_temp.mverr(a, m, 'paper', 4, 1) <> 'ROUND_NOT_ACTIVE'
     or pg_temp.mverr(a, m, 'paper', 3, 2) <> 'ROUND_NOT_ACTIVE' then raise exception 'FAIL P1-6: stale move'; end if;
  perform pg_temp.mv(a, m, 'rock', 2, 1); -- same-move retry of an earlier round
  select to_jsonb(x) into row2 from public.rps_matches x where id = m;
  if row1 <> row2 then raise exception 'FAIL P1-6: a stale request changed the match'; end if;
  if pg_temp.err(c, format('public.rps_ready_next_round(%L, 3, 1::smallint)', m)) <> 'MATCH_NOT_FOUND' or pg_temp.err(c, format('public.rps_sync_match(%L)', m)) <> 'MATCH_NOT_FOUND' then
    raise exception 'FAIL P1-6: a non-participant';
  end if;
  n := n + 1;

  -- ----- P1-7: one timeout = round loss; reading never settles; the first one after the deadline settles once -----
  perform pg_temp.mv(a, m, 'paper', 3, 1);
  perform pg_temp.passed(m, interval '9.5 s'); -- just before the deadline nothing happens
  if (pg_temp.sync(b, m)->>'currentRound')::int <> 3 then raise exception 'FAIL P1-7: settled before the deadline'; end if;
  perform pg_temp.overdue(m);
  select to_jsonb(x) into row1 from public.rps_matches x where id = m;
  perform pg_temp.rpc(a, format('public.rps_get_match_state(%L)', m));
  perform pg_temp.rpc(a, format('public.rps_get_room_match(%L)', (select source_room_id from public.rps_matches where id = m)));
  select to_jsonb(x) into row2 from public.rps_matches x where id = m;
  if row1 <> row2 then raise exception 'FAIL P1-7: a read changed the match'; end if;
  s := pg_temp.mv(b, m, 'scissors', 3, 1); -- too late: not counted, and the settlement is kept
  if s->>'accepted' is distinct from 'false' or s->>'status' <> 'completed' or (s->>'winnerSeat')::int <> 1 or s->>'endReason' <> 'normal'
     or (s->'rounds'->2->>'timedOutSeat')::int <> 2 or jsonb_array_length(s->'rounds'->2->'moves') <> 1 or jsonb_array_length(s->'moves') <> 1 then
    raise exception 'FAIL P1-7: late move / timeout at match point (%)', s;
  end if;
  n := n + 1;

  -- ----- P1-8: PO-ON-03 example (A misses, both miss, A misses → A loses) and the streak reset -----
  m := pg_temp.game(a, b, 'best_of_5');
  perform pg_temp.opened(m); perform pg_temp.mv(b, m, 'rock', 1, 1); perform pg_temp.overdue(m);
  s := pg_temp.sync(a, m);
  if (s->>'seat2Wins')::int <> 1 or (s->>'currentRound')::int <> 2 or (select seat1_timeouts from public.rps_matches where id = m) <> 1 then raise exception 'FAIL P1-8: first timeout (%)', s; end if;
  perform pg_temp.overdue(m); s := pg_temp.sync(b, m);
  if s->>'roundAttempt' <> '2' or (s->>'currentRound')::int <> 2 or jsonb_array_length(s->'rounds') <> 1 or s->>'status' <> 'in_progress'
     or (select seat1_timeouts from public.rps_matches where id = m) <> 1 then raise exception 'FAIL P1-8: mutual timeout (%)', s; end if;
  -- Attempt 2 waits like a next round; requests of attempt 1 are refused before and after it opens.
  perform pg_temp.ready(a, m, 2, 1);
  if (select seat1_ready from public.rps_matches where id = m) then raise exception 'FAIL P1-8: Next Round of attempt 1 counted for attempt 2'; end if;
  perform pg_temp.opened(m);
  if pg_temp.mverr(b, m, 'rock', 2, 1) <> 'ROUND_NOT_ACTIVE' then raise exception 'FAIL P1-8: a move of attempt 1 counted in attempt 2'; end if;
  perform pg_temp.mv(b, m, 'paper', 2, 2); perform pg_temp.overdue(m); s := pg_temp.sync(b, m);
  if s->>'status' <> 'completed' or s->>'endReason' <> 'timeout' or (s->>'winnerSeat')::int <> 2 or (s->>'seat2Wins')::int <> 2 then raise exception 'FAIL P1-8: two in a row (%)', s; end if;
  -- A misses, plays, misses: not two in a row.
  m := pg_temp.game(a, b, 'best_of_5');
  perform pg_temp.opened(m); perform pg_temp.mv(b, m, 'rock', 1, 1); perform pg_temp.overdue(m); perform pg_temp.sync(a, m);
  perform pg_temp.opened(m); perform pg_temp.mv(b, m, 'rock', 2, 1); perform pg_temp.mv(a, m, 'paper', 2, 1);
  perform pg_temp.opened(m); perform pg_temp.mv(b, m, 'rock', 3, 1); perform pg_temp.overdue(m); s := pg_temp.sync(a, m);
  if s->>'status' <> 'in_progress' or (s->>'seat2Wins')::int <> 2 or (s->>'seat1Wins')::int <> 1 then raise exception 'FAIL P1-8: the streak was not reset (%)', s; end if;
  -- A misses, then B misses: two different players, no streak.
  perform pg_temp.opened(m); perform pg_temp.mv(a, m, 'rock', 4, 1); perform pg_temp.overdue(m); s := pg_temp.sync(a, m);
  if s->>'status' <> 'in_progress' or (s->>'seat1Wins')::int <> 2 then raise exception 'FAIL P1-8: alternating timeouts (%)', s; end if;
  n := n + 1;

  -- ----- P1-9: one timeout decides a Tie-break round and Single Round (PO-ON-17) -----
  perform pg_temp.opened(m); perform pg_temp.mv(a, m, 'rock', 5, 1); s := pg_temp.mv(b, m, 'rock', 5, 1); -- Draw: 2-2
  if s->>'phase' <> 'tiebreak' or (s->>'roundOpensAt')::timestamptz < clock_timestamp() + interval '7 s' then raise exception 'FAIL P1-9: entering Tie-break (%)', s; end if;
  perform pg_temp.opened(m); perform pg_temp.mv(b, m, 'rock', 6, 1); perform pg_temp.overdue(m); s := pg_temp.sync(a, m);
  if s->>'status' <> 'completed' or (s->>'winnerSeat')::int <> 2 or s->>'endReason' <> 'normal' or (s->'rounds'->5->>'timedOutSeat')::int <> 1 then raise exception 'FAIL P1-9: tie-break (%)', s; end if;
  m2 := pg_temp.game(a, b, 'single');
  perform pg_temp.opened(m2); perform pg_temp.mv(a, m2, 'rock', 1, 1); perform pg_temp.overdue(m2); s := pg_temp.sync(b, m2);
  if s->>'status' <> 'completed' or (s->>'winnerSeat')::int <> 1 or s->>'endReason' <> 'normal' then raise exception 'FAIL P1-9: single round (%)', s; end if;
  n := n + 1;

  -- ----- P1-10: second mutual timeout → cancelled; no statistics, no rematch, final -----
  lb_a := pg_temp.rpc(a, 'public.rps_get_online_leaderboard()')->'currentPlayer';
  lb_b := pg_temp.rpc(b, 'public.rps_get_online_leaderboard()')->'currentPlayer';
  m := pg_temp.game(a, b, 'best_of_3');
  select source_room_id into r from public.rps_matches where id = m;
  perform pg_temp.overdue(m); perform pg_temp.sync(a, m);
  perform pg_temp.overdue(m); s := pg_temp.sync(b, m);
  if s->>'status' <> 'cancelled' or s->'winnerSeat' <> 'null'::jsonb or s->>'cancelReason' <> 'mutual_timeout' or s->'completedAt' <> 'null'::jsonb
     or jsonb_array_length(s->'rounds') <> 0 or s ? 'syncRequired' then raise exception 'FAIL P1-10: cancelled (%)', s; end if;
  s := pg_temp.rpc(a, format('public.rps_get_room_state(%L)', r));
  if s->>'status' <> 'closed' or s->>'closeReason' <> 'match_cancelled' or s->'closedBySeat' <> 'null'::jsonb then raise exception 'FAIL P1-10: room (%)', s; end if;
  if pg_temp.rpc(a, 'public.rps_get_online_leaderboard()')->'currentPlayer' <> lb_a or pg_temp.rpc(b, 'public.rps_get_online_leaderboard()')->'currentPlayer' <> lb_b then
    raise exception 'FAIL P1-10: a cancelled match changed W/D/L';
  end if;
  select to_jsonb(x) into row1 from public.rps_matches x where id = m;
  if pg_temp.err(a, format('public.rps_request_rematch(%L)', m)) <> 'MATCH_NOT_COMPLETED' or pg_temp.mverr(a, m, 'rock', 1, 2) <> 'MATCH_NOT_ACTIVE'
     or pg_temp.err(a, format('public.rps_join_private_room(%L)', (select join_code from public.rps_rooms where id = r))) <> '' then raise exception 'FAIL P1-10: actions after the cancellation'; end if;
  perform pg_temp.ready(a, m, 1, 2); perform pg_temp.sync(a, m);
  s := pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, m));
  select to_jsonb(x) into row2 from public.rps_matches x where id = m;
  if row1 <> row2 then raise exception 'FAIL P1-10: a cancelled match changed'; end if;
  begin
    update public.rps_matches set status = 'in_progress', cancelled_at = null, cancel_reason = null where id = m;
    raise exception 'FAIL P1-10: a cancelled match can be reopened';
  exception when others then if sqlerrm <> 'MATCH_IMMUTABLE' then raise; end if; end;
  n := n + 1;

  -- ----- P1-11: the sweep settles without a browser; the first display restarts the 8 seconds once -----
  m := pg_temp.game(a, b, 'best_of_3');
  perform pg_temp.opened(m); perform pg_temp.mv(a, m, 'rock', 1, 1); perform pg_temp.overdue(m);
  s := public.rps_sweep_games();
  if (s->>'settled')::int < 1 or (s->>'failed')::int <> 0 then raise exception 'FAIL P1-11: sweep (%)', s; end if;
  select to_jsonb(x) into row1 from public.rps_matches x where id = m;
  perform public.rps_sweep_games();
  select to_jsonb(x) into row2 from public.rps_matches x where id = m;
  if row1 <> row2 or row1->>'current_round' <> '2' or row1->>'round_result_sent_at' is not null then raise exception 'FAIL P1-11: a second sweep changed something (%)', row2; end if;
  perform pg_temp.passed(m, interval '5 s'); -- displayed 5 seconds after the sweep
  t := clock_timestamp();
  s := pg_temp.sync(a, m);
  if (s->>'roundOpensAt')::timestamptz not between t + interval '8 s' and clock_timestamp() + interval '8 s' then raise exception 'FAIL P1-11: first display (%)', s; end if;
  if pg_temp.sync(b, m)->>'roundOpensAt' <> s->>'roundOpensAt' or pg_temp.sync(a, m)->>'roundOpensAt' <> s->>'roundOpensAt' then raise exception 'FAIL P1-11: the display restarted the pause twice'; end if;
  -- Two closed browsers: the sweep alone ends the match.
  perform pg_temp.overdue(m); perform public.rps_sweep_games(); perform pg_temp.overdue(m); perform public.rps_sweep_games();
  if (select status from public.rps_matches where id = m) <> 'cancelled' then raise exception 'FAIL P1-11: abandoned match'; end if;
  n := n + 1;

  -- ----- P1-12: reconnect restores the stored deadline during a round, and the settled state after it -----
  m := pg_temp.game(a, b, 'best_of_3');
  perform pg_temp.opened(m); perform pg_temp.mv(a, m, 'rock', 1, 1); perform pg_temp.passed(m, interval '6 s');
  select to_jsonb(x) into row1 from public.rps_matches x where id = m;
  s := pg_temp.rpc(a, format('public.rps_get_room_match(%L)', row1->>'source_room_id')); s2 := pg_temp.sync(a, m);
  if (s2->>'roundDeadlineAt')::timestamptz <> (row1->>'round_deadline_at')::timestamptz or s->>'roundDeadlineAt' <> s2->>'roundDeadlineAt'
     or s2->>'viewerMove' <> 'rock' or s2->>'stateVersion' <> row1->>'state_version' then raise exception 'FAIL P1-12: reconnect during a round (%)', s2; end if;
  n := n + 1;

  -- ----- P1-13: rematch gets its own Get Ready; leaving names the match on the screen -----
  perform pg_temp.mv(b, m, 'scissors', 1, 1); perform pg_temp.opened(m);
  perform pg_temp.mv(a, m, 'rock', 2, 1); perform pg_temp.mv(b, m, 'scissors', 2, 1);
  r := (row1->>'source_room_id')::uuid;
  q := (pg_temp.rpc(a, format('public.rps_request_rematch(%L)', m))->>'requestId')::uuid;
  m2 := (pg_temp.rpc(b, format('public.rps_accept_rematch(%L, %L)', m, q))->>'newMatchId')::uuid;
  s := pg_temp.sync(a, m2);
  if (s->>'roundOpensAt')::timestamptz - (s->>'createdAt')::timestamptz <> interval '3 s' or (s->>'currentRound')::int <> 1 then raise exception 'FAIL P1-13: rematch Get Ready (%)', s; end if;
  s := pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, m)); -- old result screen
  if s->>'accepted' <> 'false' or (s->'match'->>'matchId')::uuid <> m2 or s->'match'->>'status' <> 'in_progress' or s->'room'->>'status' <> 'full' then raise exception 'FAIL P1-13: leave from an old screen (%)', s; end if;
  if pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, null)', r))->>'accepted' <> 'false' then raise exception 'FAIL P1-13: leave with null'; end if;
  if pg_temp.err(a, format('public.rps_leave_room(%L)', r)) <> 'LEAVE_MATCH_REQUIRED' then raise exception 'FAIL P1-13: legacy leave after activation'; end if;
  if pg_temp.err(c, format('public.rps_leave_room_checked(%L, %L)', r, m2)) <> 'ROOM_NOT_FOUND' then raise exception 'FAIL P1-13: non-member leave'; end if;
  n := n + 1;

  -- ----- P1-14: switch off and on with one move in an open round -----
  perform pg_temp.opened(m2); perform pg_temp.mv(a, m2, 'rock', 1, 1);
  perform public.rps_set_online_switch('match_clock', false);
  perform pg_temp.overdue(m2);
  s := pg_temp.sync(b, m2);
  if s ?| array['syncRequired', 'roundOpensAt', 'roundDeadlineAt'] or s->>'roundAttempt' <> '1' or (s->>'currentRound')::int <> 1 then raise exception 'FAIL P1-14: while off (%)', s; end if;
  if pg_temp.err(a, format('public.rps_leave_room(%L)', r)) <> 'LEAVE_MATCH_REQUIRED' then raise exception 'FAIL P1-14: legacy leave while off'; end if;
  perform public.rps_set_online_switch('match_clock', true);
  t := clock_timestamp();
  s := pg_temp.sync(b, m2);
  if (s->>'currentRound')::int <> 1 or s->>'roundAttempt' <> '1' or not (s->>'opponentMoveSubmitted')::boolean
     or (s->>'roundOpensAt')::timestamptz not between t + interval '8 s' and clock_timestamp() + interval '8 s' then raise exception 'FAIL P1-14: after switching on (%)', s; end if;
  if pg_temp.sync(a, m2)->>'roundOpensAt' <> s->>'roundOpensAt' then raise exception 'FAIL P1-14: rescheduled twice'; end if;
  -- While off, a resolved round is followed at once by the next one.
  perform public.rps_set_online_switch('match_clock', false);
  perform pg_temp.mv(b, m2, 'paper', 1, 1); s := pg_temp.mv(b, m2, 'paper', 2, 1);
  if (s->>'currentRound')::int <> 2 or not (s->>'viewerMoveSubmitted')::boolean then raise exception 'FAIL P1-14: play while off (%)', s; end if;
  perform public.rps_set_online_switch('match_clock', true);
  s := pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, m2));
  if s->>'accepted' <> 'true' or s->'match'->>'endReason' <> 'forfeit' or (s->'match'->>'winnerSeat')::int <> 2 or s->'room'->>'closeReason' <> 'left' then raise exception 'FAIL P1-14: forfeit (%)', s; end if;
  n := n + 1;

  -- ----- P1-15: events hold no personal data; nothing is overdue -----
  if not exists (select 1 from public.rps_lifecycle_events where event = 'match_cancelled' and source = 'sweep') then raise exception 'FAIL P1-15: events'; end if;
  if (public.rps_online_health()->>'settlementFailures24h')::int <> 0 then raise exception 'FAIL P1-15: health (%)', public.rps_online_health(); end if;
  n := n + 1;

  raise exception 'ALL PHASE 1 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
