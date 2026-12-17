-- =====================================================================================================================
-- RPS ARENA — Quick Match database verification
--
-- Run AFTER 20261224000000_quick_match.sql as one statement, BEFORE the switch is turned on. Like the earlier scripts it
-- creates SYNTHETIC users, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so
-- everything rolls back: the switches, the players, the searches and the matches. Time is tested by moving the stored
-- timestamps into the past, never by waiting.
--
--   Success →  ERROR: ALL QUICK MATCH DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                          — also rolled back
--
-- While it runs (about a second) it holds the settings lock, so other Online requests wait. On a shared database run it
-- at a quiet time. Real concurrency: supabase/tests/local/quick_match_local.sh.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a9000000-0000-4000-8000-00000000009a';
  b constant uuid := 'b9000000-0000-4000-8000-00000000009b';
  c constant uuid := 'c9000000-0000-4000-8000-00000000009c';
  d constant uuid := 'd9000000-0000-4000-8000-00000000009d';
  n integer := 0;
  ra uuid; rb uuid; rc uuid; rd uuid; m uuid; room uuid; s jsonb; s2 jsonb; v_f text; v_before bigint; t timestamptz;
begin
  if (select quick_match from public.rps_online_settings where id = 1) then
    raise exception 'FAIL QM-0: quick_match is on; run this before the switch is turned on';
  end if;

  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.find(who uuid) returns uuid language sql as $$
    select (pg_temp.rpc(who, 'public.rps_search_start()')->>'requestId')::uuid $$ $f$;
  execute $f$create function pg_temp.sync(who uuid, r uuid) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_search_sync(%L)', r)) $$ $f$;
  execute $f$create function pg_temp.press(who uuid, r uuid) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_search_confirm(%L, %L)', r, (select pair_id from public.rps_matchmaking_requests where id = r))) $$ $f$;
  execute $f$create function pg_temp.st(r uuid) returns text language sql as $$
    select status from public.rps_matchmaking_requests where id = r $$ $f$;
  -- passed: let time pass for requests. seen: they were just heard from.
  execute $f$create function pg_temp.passed(i interval, variadic r uuid[]) returns void language sql as $$
    update public.rps_matchmaking_requests set created_at = created_at - i, expires_at = expires_at - i, last_seen_at = last_seen_at - i,
      paired_at = paired_at - i, start_pressed_at = start_pressed_at - i where id = any (r) $$ $f$;
  execute $f$create function pg_temp.seen(variadic r uuid[]) returns void language sql as $$
    update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() where id = any (r) $$ $f$;
  execute $f$create function pg_temp.clear() returns void language sql as $$
    update public.rps_matchmaking_requests set status = 'cancelled', ended_at = clock_timestamp(), pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null where ended_at is null;
    update public.rps_matches set status = 'cancelled', cancelled_at = clock_timestamp(), cancel_reason = 'mutual_timeout' where source_type = 'quick_match' and status = 'in_progress' $$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-qm-a'), (b, 'poc-qm-b'), (c, 'poc-qm-c'), (d, 'poc-qm-d')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-qm-a'), (b, 'poc-qm-b'), (c, 'poc-qm-c'), (d, 'poc-qm-d')) x(id, k);
  perform pg_temp.rpc(x, 'public.rps_resolve_identity()') from unnest(array[a, b, c, d]) x;

  -- ----- QM-1: execute rights, no overloads, no table access -----
  if exists (select 1 from pg_proc x where x.pronamespace = 'public'::regnamespace and x.proname like 'rps\_%' group by x.proname having count(*) > 1) then
    raise exception 'FAIL QM-1: an rps_ function is overloaded';
  end if;
  foreach v_f in array array['rps_search_start()', 'rps_search_sync(uuid)', 'rps_search_confirm(uuid,uuid)', 'rps_search_cancel(uuid)', 'rps_leave_match(uuid)'] loop
    if not has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL QM-1: execute rights of %', v_f; end if;
  end loop;
  foreach v_f in array array['rps_search_interval(text)', 'rps_quick_match_on()', 'rps_lock_matchmaking()', 'rps_player_activity(uuid,uuid)', 'rps_player_game_activity(uuid,uuid)',
    'rps_settle_searches_locked(timestamptz)', 'rps_requeue_unpaired()', 'rps_pair_searches_locked(timestamptz)', 'rps_start_pair_locked(uuid,timestamptz)', 'rps_search_state(uuid)',
    'rps_require_search(uuid,uuid)', 'rps_search_advance(uuid,uuid)', 'rps_sweep_games(integer)', 'rps_sweep_rooms_and_matches(integer)', 'rps_set_online_switch(text,boolean)'] loop
    if has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL QM-1: a client role can execute %', v_f; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.rps_matchmaking_requests', 'select, insert, update, delete') or has_table_privilege('anon', 'public.rps_matchmaking_requests', 'select, insert, update, delete')
     or not (select relrowsecurity from pg_class where oid = 'public.rps_matchmaking_requests'::regclass) then raise exception 'FAIL QM-1: table access'; end if;
  n := n + 1;

  -- ----- QM-2: the switch: off by default, needs the other two -----
  if pg_temp.err(a, 'public.rps_search_start()') <> 'FEATURE_OFF' then raise exception 'FAIL QM-2: search while off'; end if;
  perform public.rps_set_online_switch('room_lifecycle', false);
  begin
    perform public.rps_set_online_switch('quick_match', true);
    raise exception 'FAIL QM-2: on without room_lifecycle';
  exception when others then if sqlerrm <> 'QUICK_MATCH_NEEDS_CLOCK_AND_LIFECYCLE' then raise; end if; end;
  perform public.rps_set_online_switch('match_clock', true);
  perform public.rps_set_online_switch('room_lifecycle', true);
  perform public.rps_set_online_switch('quick_match', true);
  update public.rps_online_settings set match_clock_resumed_at = clock_timestamp() - interval '1 day', room_lifecycle_resumed_at = clock_timestamp() - interval '1 day';
  n := n + 1;

  -- ----- QM-3: one player alone: searching, 3 minutes, contact does not move the end; a second request is refused -----
  s := pg_temp.rpc(a, 'public.rps_search_start()'); ra := (s->>'requestId')::uuid;
  if s->>'status' <> 'searching' or s->'pair' <> 'null' or (s->>'expiresAt')::timestamptz - (s->>'createdAt')::timestamptz <> interval '3 minutes' then raise exception 'FAIL QM-3: %', s; end if;
  if pg_temp.err(a, 'public.rps_search_start()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL QM-3: duplicate request'; end if;
  if pg_temp.sync(a, ra)->>'expiresAt' <> s->>'expiresAt' or pg_temp.sync(a, ra)->>'stateVersion' <> '1' then raise exception 'FAIL QM-3: sync changed the request'; end if;
  if pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity' <> jsonb_build_object('kind', 'search', 'roomId', null, 'matchId', null, 'requestId', ra) then raise exception 'FAIL QM-3: activity'; end if;
  n := n + 1;

  -- ----- QM-4: the two modes exclude each other -----
  if pg_temp.err(a, 'public.rps_create_private_room()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL QM-4: room while searching'; end if;
  s := pg_temp.rpc(c, 'public.rps_create_private_room()'); room := (s->>'roomId')::uuid;
  if pg_temp.err(a, format('public.rps_join_private_room(%L)', s->>'joinCode')) <> 'ALREADY_ACTIVE' then raise exception 'FAIL QM-4: join while searching'; end if;
  if pg_temp.err(c, 'public.rps_search_start()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL QM-4: search while in a room'; end if;
  perform pg_temp.rpc(c, format('public.rps_leave_room_checked(%L, null)', room));
  n := n + 1;

  -- ----- QM-5: pairing, the right opponent on both sides, nothing internal in the answer -----
  s2 := pg_temp.rpc(b, 'public.rps_search_start()'); rb := (s2->>'requestId')::uuid; s := pg_temp.sync(a, ra);
  if s->>'status' <> 'paired' or s2->>'status' <> 'paired' or s#>>'{pair,pairId}' <> s2#>>'{pair,pairId}' or s->'matchId' <> 'null' then raise exception 'FAIL QM-5: % / %', s, s2; end if;
  if s#>>'{pair,opponent,displayName}' <> (select u.display_name from public.rps_users u join public.rps_user_identities i on i.rps_user_id = u.id where i.auth_user_id = b)
     or s2#>>'{pair,opponent,displayName}' <> (select u.display_name from public.rps_users u join public.rps_user_identities i on i.rps_user_id = u.id where i.auth_user_id = a) then raise exception 'FAIL QM-5: opponent'; end if;
  if s::text like '%' || (select rps_user_id from public.rps_user_identities where auth_user_id = b) || '%' then raise exception 'FAIL QM-5: user id in the answer'; end if;
  rc := pg_temp.find(c);
  if pg_temp.st(rc) <> 'searching' or pg_temp.sync(c, rc)->>'status' <> 'searching' then raise exception 'FAIL QM-5: a third player in the pair'; end if;
  n := n + 1;

  -- ----- QM-6: START MATCH: one press waits; a press for another pair or request does nothing; both presses: ONE match -----
  perform pg_temp.rpc(a, format('public.rps_search_confirm(%L, gen_random_uuid())', ra));
  if (pg_temp.sync(a, ra)#>>'{pair,viewerStarted}')::boolean then raise exception 'FAIL QM-6: stale press counted'; end if;
  if pg_temp.err(b, format('public.rps_search_confirm(%L, %L)', ra, s#>>'{pair,pairId}')) <> 'SEARCH_NOT_FOUND' or pg_temp.err(b, format('public.rps_search_sync(%L)', ra)) <> 'SEARCH_NOT_FOUND'
     or pg_temp.err(b, format('public.rps_search_cancel(%L)', ra)) <> 'SEARCH_NOT_FOUND' then raise exception 'FAIL QM-6: another player''s request'; end if;
  s := pg_temp.press(a, ra); s := pg_temp.press(a, ra); s2 := pg_temp.sync(b, rb);
  if s->>'status' <> 'paired' or not (s#>>'{pair,viewerStarted}')::boolean or not (s2#>>'{pair,opponentStarted}')::boolean or (s2#>>'{pair,viewerStarted}')::boolean then raise exception 'FAIL QM-6: one press (%)', s; end if;
  s2 := pg_temp.press(b, rb); s := pg_temp.sync(a, ra); m := (s2->>'matchId')::uuid;
  if s2->>'status' <> 'matched' or s->>'matchId' is distinct from m::text or (select count(*) from public.rps_match_players mp join public.rps_matches x on x.id = mp.match_id where x.id = m and x.source_type = 'quick_match' and x.source_room_id is null) <> 2 then raise exception 'FAIL QM-6: match (% / %)', s, s2; end if;
  s := pg_temp.rpc(a, format('public.rps_sync_match(%L)', m)); s2 := pg_temp.rpc(b, format('public.rps_sync_match(%L)', m));
  if s->>'matchFormat' <> 'best_of_3' or s->>'status' <> 'in_progress' or s->>'syncRequired' <> 'true' or s->'roomId' <> 'null' or (s->>'viewerSeat')::int + (s2->>'viewerSeat')::int <> 3 or s->>'roundOpensAt' <> s2->>'roundOpensAt' then raise exception 'FAIL QM-6: state %', s; end if;
  if pg_temp.err(c, format('public.rps_sync_match(%L)', m)) <> 'MATCH_NOT_FOUND' or pg_temp.err(c, format('public.rps_leave_match(%L)', m)) <> 'MATCH_NOT_FOUND' then raise exception 'FAIL QM-6: outsider'; end if;
  if pg_temp.err(a, 'public.rps_search_start()') <> 'ALREADY_ACTIVE' or pg_temp.rpc(a, format('public.rps_search_cancel(%L)', ra))->>'status' <> 'matched' then raise exception 'FAIL QM-6: during the match'; end if;
  n := n + 1;

  -- ----- QM-7: the existing engine plays it to the end; it counts; no rematch; both are free again -----
  select count(*) into v_before from public.rps_matches where status = 'completed';
  for i in 1..2 loop
    update public.rps_matches set round_opens_at = clock_timestamp() - interval '1 s', round_deadline_at = clock_timestamp() + interval '9 s' where id = m;
    perform pg_temp.rpc(a, format('public.rps_submit_move(%L, ''rock'', %s, 1::smallint)', m, i));
    s := pg_temp.rpc(b, format('public.rps_submit_move(%L, ''scissors'', %s, 1::smallint)', m, i));
  end loop;
  if s->>'status' <> 'completed' or s->>'winnerSeat' is distinct from (pg_temp.rpc(a, format('public.rps_get_match_state(%L)', m))->>'viewerSeat') or (select count(*) from public.rps_matches where status = 'completed') <> v_before + 1 then raise exception 'FAIL QM-7: result %', s; end if;
  if pg_temp.err(a, format('public.rps_request_rematch(%L)', m)) <> 'REMATCH_NOT_AVAILABLE' then raise exception 'FAIL QM-7: rematch'; end if;
  if pg_temp.rpc(a, format('public.rps_leave_match(%L)', m))->>'endReason' <> 'normal' then raise exception 'FAIL QM-7: leaving changed a result'; end if;
  perform pg_temp.clear(); ra := pg_temp.find(a);
  if pg_temp.st(ra) <> 'searching' then raise exception 'FAIL QM-7: not free again'; end if;
  n := n + 1;

  -- ----- QM-8: cancel: alone, in a pair (the other keeps place and end), repeated; a cancelled request never matches -----
  if pg_temp.rpc(a, format('public.rps_search_cancel(%L)', ra))->>'status' <> 'cancelled' or pg_temp.rpc(a, format('public.rps_search_cancel(%L)', ra))->>'status' <> 'cancelled' then raise exception 'FAIL QM-8: cancel'; end if;
  rb := pg_temp.find(b);
  if pg_temp.st(rb) <> 'searching' or pg_temp.sync(a, ra)->>'status' <> 'cancelled' then raise exception 'FAIL QM-8: matched with a cancelled request'; end if;
  rc := pg_temp.find(c); select expires_at into t from public.rps_matchmaking_requests where id = rb;
  perform pg_temp.press(c, rc); perform pg_temp.rpc(c, format('public.rps_search_cancel(%L)', rc)); s := pg_temp.sync(b, rb);
  if s->>'status' <> 'searching' or s->>'failedPairs' <> '1' or (s->>'expiresAt')::timestamptz <> t then raise exception 'FAIL QM-8: partner (%)', s; end if;
  n := n + 1;

  -- ----- QM-9: retry: a new request, behind those who waited; the ended one stays ended -----
  ra := pg_temp.find(a); -- pairs with b
  rc := pg_temp.find(c); perform pg_temp.rpc(a, format('public.rps_search_cancel(%L)', ra)); -- b waited longest and gets c
  if (select pair_id from public.rps_matchmaking_requests where id = rb) is distinct from (select pair_id from public.rps_matchmaking_requests where id = rc) or pg_temp.st(rb) <> 'paired' then raise exception 'FAIL QM-9: queue order'; end if;
  if pg_temp.find(a) = ra or pg_temp.st(ra) <> 'cancelled' then raise exception 'FAIL QM-9: retry'; end if;
  n := n + 1;

  -- ----- QM-10: expiry at 3 minutes, not before; expired never matches and does not block, also before the sweep -----
  perform pg_temp.clear(); ra := pg_temp.find(a);
  perform pg_temp.passed(interval '176 s', ra);
  if pg_temp.sync(a, ra)->>'status' <> 'searching' then raise exception 'FAIL QM-10: too early'; end if;
  rb := pg_temp.find(b);
  if pg_temp.st(rb) <> 'searching' then raise exception 'FAIL QM-10: paired in the last seconds'; end if;
  perform pg_temp.passed(interval '4 s', ra);
  if pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity' <> 'null' then raise exception 'FAIL QM-10: still an activity'; end if;
  if pg_temp.sync(a, ra)->>'status' <> 'expired' or pg_temp.sync(b, rb)->>'status' <> 'searching' then raise exception 'FAIL QM-10: expiry'; end if;
  ra := pg_temp.find(a);
  if pg_temp.st(ra) <> 'paired' then raise exception 'FAIL QM-10: search again'; end if;
  -- In a pair the 3 minutes still come first.
  perform pg_temp.press(a, ra); update public.rps_matchmaking_requests set expires_at = clock_timestamp() where id = rb;
  if pg_temp.press(b, rb)->>'status' <> 'expired' or pg_temp.sync(a, ra)->>'status' <> 'searching' then raise exception 'FAIL QM-10: expiry in a pair'; end if;
  n := n + 1;

  -- ----- QM-11: not connected: skipped, not removed, and back in the queue with the next request -----
  perform pg_temp.clear(); ra := pg_temp.find(a); perform pg_temp.passed(interval '20 s', ra);
  rb := pg_temp.find(b); rc := pg_temp.find(c);
  if pg_temp.st(ra) <> 'searching' or pg_temp.st(rb) <> 'paired' or pg_temp.st(rc) <> 'paired' then raise exception 'FAIL QM-11: skip'; end if;
  rd := pg_temp.find(d);
  if pg_temp.sync(a, ra)->>'status' <> 'paired' or pg_temp.st(rd) <> 'paired' then raise exception 'FAIL QM-11: back'; end if;
  n := n + 1;

  -- ----- QM-12: the 15 seconds of a pair -----
  -- One did not press: dropped; the one who pressed searches again.
  perform pg_temp.press(a, ra); perform pg_temp.passed(interval '13 s', ra, rd); perform pg_temp.seen(ra, rd);
  if pg_temp.sync(a, ra)->>'status' <> 'paired' then raise exception 'FAIL QM-12: too early'; end if;
  perform pg_temp.passed(interval '2 s', ra, rd); perform pg_temp.seen(ra, rd);
  if pg_temp.sync(a, ra)->>'status' <> 'searching' or pg_temp.sync(d, rd)->>'status' <> 'dropped' then raise exception 'FAIL QM-12: not pressed'; end if;
  -- One pressed and disappeared: no match is created without them, and they are dropped.
  perform pg_temp.clear(); ra := pg_temp.find(a); rb := pg_temp.find(b); perform pg_temp.press(a, ra);
  update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() - interval '6 s' where id = ra;
  if pg_temp.press(b, rb)->>'status' <> 'paired' then raise exception 'FAIL QM-12: match with an absent player'; end if;
  perform pg_temp.passed(interval '15 s', ra, rb); perform pg_temp.seen(rb);
  if pg_temp.sync(b, rb)->>'status' <> 'searching' or pg_temp.sync(a, ra)->>'status' <> 'dropped' then raise exception 'FAIL QM-12: absent'; end if;
  -- Back in time: the match starts with the next request.
  perform pg_temp.clear(); ra := pg_temp.find(a); rb := pg_temp.find(b); perform pg_temp.press(a, ra);
  update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() - interval '6 s' where id = ra;
  perform pg_temp.press(b, rb);
  if pg_temp.sync(a, ra)->>'status' <> 'matched' then raise exception 'FAIL QM-12: back in time'; end if;
  -- Both gone: the sweep drops both; nobody needs a browser.
  perform pg_temp.clear(); ra := pg_temp.find(a); rb := pg_temp.find(b); perform pg_temp.passed(interval '20 s', ra, rb);
  if (public.rps_sweep_games()->>'searches')::int <> 2 or pg_temp.st(ra) <> 'dropped' or pg_temp.st(rb) <> 'dropped' then raise exception 'FAIL QM-12: sweep'; end if;
  n := n + 1;

  -- ----- QM-13: a busy player never gets a second match (backstop) -----
  perform pg_temp.clear(); ra := pg_temp.find(a); rb := pg_temp.find(b);
  insert into public.rps_matches (source_type, status, match_format, created_at, started_at) values ('quick_match', 'in_progress', 'best_of_3', now(), now()) returning id into m;
  insert into public.rps_match_players (match_id, rps_user_id, seat) select m, q.rps_user_id, 1 from public.rps_matchmaking_requests q where q.id = rb;
  perform pg_temp.press(a, ra); s := pg_temp.press(b, rb);
  if s->>'status' <> 'cancelled' or pg_temp.sync(a, ra)->>'status' <> 'searching' then raise exception 'FAIL QM-13: %', s; end if;
  n := n + 1;

  -- ----- QM-14: leaving a Quick Match is a forfeit, once; it cannot be used for a Private Room match -----
  perform pg_temp.clear(); ra := pg_temp.find(a); rb := pg_temp.find(b); perform pg_temp.press(a, ra); m := (pg_temp.press(b, rb)->>'matchId')::uuid;
  s := pg_temp.rpc(a, format('public.rps_leave_match(%L)', m)); s2 := pg_temp.rpc(b, format('public.rps_leave_match(%L)', m));
  if s->>'endReason' <> 'forfeit' or s->>'forfeitedSeat' <> s->>'viewerSeat' or s2->>'winnerSeat' <> s2->>'viewerSeat' then raise exception 'FAIL QM-14: % / %', s, s2; end if;
  s := pg_temp.rpc(a, 'public.rps_create_private_room()'); room := (s->>'roomId')::uuid; perform pg_temp.rpc(b, format('public.rps_join_private_room(%L)', s->>'joinCode'));
  perform pg_temp.rpc(a, format('public.rps_sync_room(%L)', room)); m := (pg_temp.rpc(b, format('public.rps_sync_room(%L)', room))#>>'{match,matchId}')::uuid;
  if m is null or pg_temp.err(a, format('public.rps_leave_match(%L)', m)) <> 'MATCH_NOT_FOUND' or pg_temp.err(a, 'public.rps_search_start()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL QM-14: private room match'; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', room, m));
  n := n + 1;

  -- ----- QM-15: both closed their browsers during the match: the existing sweep cancels it -----
  ra := pg_temp.find(a); rb := pg_temp.find(b); perform pg_temp.press(a, ra); m := (pg_temp.press(b, rb)->>'matchId')::uuid;
  for i in 1..2 loop
    update public.rps_matches set round_opens_at = clock_timestamp() - interval '11 s', round_deadline_at = clock_timestamp() - interval '1 s' where id = m;
    perform public.rps_sweep_games();
  end loop;
  if (select status from public.rps_matches where id = m) <> 'cancelled' then raise exception 'FAIL QM-15'; end if;
  n := n + 1;

  -- ----- QM-16: the database refuses a second live request by itself; ended requests are deleted after a week -----
  ra := pg_temp.find(a);
  begin
    insert into public.rps_matchmaking_requests (rps_user_id, expires_at, last_seen_at) select rps_user_id, now(), now() from public.rps_matchmaking_requests where id = ra;
    raise exception 'FAIL QM-16: two live requests';
  exception when unique_violation then null; end;
  update public.rps_matchmaking_requests set ended_at = now() - interval '8 days' where id = rb; perform public.rps_sweep_games();
  if exists (select 1 from public.rps_matchmaking_requests where id = rb) or pg_temp.st(ra) <> 'searching' then raise exception 'FAIL QM-16: cleanup'; end if;
  n := n + 1;

  -- ----- QM-17: switching off ends searches only -----
  perform public.rps_set_online_switch('room_lifecycle', false);
  if (select quick_match from public.rps_online_settings) or pg_temp.sync(a, ra)->>'status' <> 'cancelled' or pg_temp.err(a, 'public.rps_search_start()') <> 'FEATURE_OFF' then raise exception 'FAIL QM-17'; end if;
  n := n + 1;

  raise exception 'ALL QUICK MATCH DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
