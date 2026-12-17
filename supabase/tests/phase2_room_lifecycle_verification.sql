-- =====================================================================================================================
-- RPS ARENA — Online MVP Phase 2 (Private Room Lifecycle) database verification
--
-- Run AFTER 20261223000000_room_expiry_30s_numeric_codes.sql (waiting time and retention are 30 seconds since the PO
-- decision of 2026-12-16) as one statement. Like the earlier scripts it creates
-- SYNTHETIC users, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so everything
-- rolls back: the switch, the players, the rooms and the events. Time is tested by moving the stored timestamps into
-- the past, never by waiting.
--
--   Success →  ERROR: ALL PHASE 2 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                       — also rolled back
--
-- It turns room_lifecycle on inside its own transaction and runs the sweep there, so it also holds locks on real
-- overdue rooms until it ends (about a second). Use a test database; on a shared one only at a quiet time.
-- Real concurrency: supabase/tests/local/phase2_local.sh.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a8000000-0000-4000-8000-00000000008a';
  b constant uuid := 'b8000000-0000-4000-8000-00000000008b';
  c constant uuid := 'c8000000-0000-4000-8000-00000000008c';
  n integer := 0;
  r uuid; r2 uuid; m uuid; m2 uuid; q uuid; old_r uuid; old_m uuid;
  s jsonb; s2 jsonb; v_f text; v_code text; t timestamptz; t2 timestamptz; v_before jsonb;
begin
  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.mk(who uuid) returns uuid language sql as $$
    select (pg_temp.rpc(who, 'public.rps_create_private_room(''best_of_3'')')->>'roomId')::uuid $$ $f$;
  execute $f$create function pg_temp.joinq(r uuid) returns text language sql as $$
    select format('public.rps_join_private_room(%L)', join_code) from public.rps_rooms where id = r $$ $f$;
  execute $f$create function pg_temp.sync(who uuid, r uuid) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_sync_room(%L)', r)) $$ $f$;
  -- passed: let time pass for a room. away: one player was last seen `d` ago.
  execute $f$create function pg_temp.passed(r uuid, d interval) returns void language sql as $$
    update public.rps_rooms set created_at = created_at - d, expires_at = expires_at - d, pair_formed_at = pair_formed_at - d where id = r;
    update public.rps_room_members set last_seen_at = last_seen_at - d where room_id = r $$ $f$;
  execute $f$create function pg_temp.away(r uuid, who uuid, d interval) returns void language sql as $$
    update public.rps_room_members rm set last_seen_at = clock_timestamp() - d
    from public.rps_user_identities i where i.rps_user_id = rm.rps_user_id and rm.room_id = r and i.auth_user_id = who $$ $f$;
  -- members: "1:<player>,2:<player>" by test player letter.
  execute $f$create function pg_temp.who(r uuid) returns text language sql as $$
    select coalesce(string_agg(rm.seat || left(i.auth_user_id::text, 1), ',' order by rm.seat), '-')
    from public.rps_room_members rm join public.rps_user_identities i on i.rps_user_id = rm.rps_user_id where rm.room_id = r $$ $f$;
  execute $f$create function pg_temp.st(r uuid) returns text language sql as $$
    select status || coalesce(':' || close_reason, '') from public.rps_rooms where id = r $$ $f$;
  execute $f$create function pg_temp.win(m uuid, w uuid, l uuid) returns void language plpgsql as $$
    begin
      for i in 1..2 loop
        update public.rps_matches set round_opens_at = clock_timestamp() - interval '1 s', round_deadline_at = clock_timestamp() + interval '9 s' where id = m and clock_managed;
        perform pg_temp.rpc(w, format('public.rps_submit_move(%L, ''rock'', %s, 1::smallint)', m, i));
        perform pg_temp.rpc(l, format('public.rps_submit_move(%L, ''scissors'', %s, 1::smallint)', m, i));
      end loop; end $$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-p2-a'), (b, 'poc-p2-b'), (c, 'poc-p2-c')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-p2-a'), (b, 'poc-p2-b'), (c, 'poc-p2-c')) x(id, k);
  perform pg_temp.rpc(a, 'public.rps_resolve_identity()');
  perform pg_temp.rpc(b, 'public.rps_resolve_identity()');
  perform pg_temp.rpc(c, 'public.rps_resolve_identity()');

  -- ----- P2-1: execute rights, no overloads -----
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'rps\_%'
             group by p.proname having count(*) > 1) then
    raise exception 'FAIL P2-1: an rps_ function is overloaded';
  end if;
  foreach v_f in array array['rps_sync_room(uuid)', 'rps_get_my_activity()', 'rps_create_private_room(text)', 'rps_join_private_room(text)',
    'rps_start_match(uuid)', 'rps_sync_match(uuid)', 'rps_request_rematch(uuid)', 'rps_accept_rematch(uuid,uuid)'] loop
    if not has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL P2-1: execute rights of %', v_f;
    end if;
  end loop;
  foreach v_f in array array['rps_settle_room_locked(uuid,timestamptz,boolean)', 'rps_touch_member(uuid,uuid)', 'rps_lock_players(uuid,uuid)',
    'rps_player_activity(uuid,uuid)', 'rps_member_connected(uuid,uuid,timestamptz)', 'rps_room_lifecycle_on()', 'rps_matches_room_expiry()',
    'rps_room_state(uuid,uuid)', 'rps_rematch_state(uuid,uuid)', 'rps_sweep_games(integer)', 'rps_online_health()', 'rps_set_online_switch(text,boolean)'] loop
    if has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL P2-1: a client role can execute %', v_f;
    end if;
  end loop;
  n := n + 1;

  -- ----- P2-2: switch off → as before: several rooms, no expiry, nobody removed, no new fields -----
  perform public.rps_set_online_switch('match_clock', true);
  perform public.rps_set_online_switch('room_lifecycle', false);
  r := pg_temp.mk(a); r2 := pg_temp.mk(a);
  perform pg_temp.rpc(b, pg_temp.joinq(r)); perform pg_temp.rpc(b, pg_temp.joinq(r2));
  perform pg_temp.passed(r, interval '1 hour');
  perform public.rps_sweep_games();
  s := pg_temp.sync(a, r);
  if s->'room' ?| array['syncRequired', 'expiresAt', 'opponentConnection'] or s->>'removed' <> 'false' or s->'match' <> 'null'
     or pg_temp.st(r) <> 'full' or pg_temp.who(r) <> '1a,2b' then raise exception 'FAIL P2-2: room changed while off (%)', s; end if;
  if pg_temp.rpc(a, 'public.rps_get_my_activity()') <> '{"roomLifecycle": false, "activity": null}' then raise exception 'FAIL P2-2: activity while off'; end if;
  if pg_temp.rpc(a, format('public.rps_start_match(%L)', r))->>'status' <> 'in_progress' or pg_temp.rpc(b, format('public.rps_start_match(%L)', r2))->>'status' <> 'in_progress' then
    raise exception 'FAIL P2-2: start while off'; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, (public.rps_get_room_match(%L)->>''matchId'')::uuid)', x, x)) from unnest(array[r, r2]) x;

  -- A record from before the migration: no lifecycle metadata, with and without a match.
  old_r := pg_temp.mk(c); update public.rps_rooms set lifecycle_managed = false, expires_at = null, created_at = now() - interval '5 days' where id = old_r;
  n := n + 1;

  perform public.rps_set_online_switch('room_lifecycle', true);
  update public.rps_online_settings set room_lifecycle_resumed_at = clock_timestamp() - interval '1 day', match_clock_resumed_at = clock_timestamp() - interval '1 day';

  -- ----- P2-3: waiting expiry: 30 seconds from creation, not moved by contact; expired = closed for everybody -----
  r := pg_temp.mk(a);
  s := pg_temp.sync(a, r)->'room';
  if (s->>'expiresAt')::timestamptz - (s->>'createdAt')::timestamptz <> interval '30 seconds' or s->>'syncRequired' <> 'true' then raise exception 'FAIL P2-3: expiry (%)', s; end if;
  t := (s->>'expiresAt')::timestamptz;
  perform pg_temp.sync(a, r); perform pg_temp.rpc(a, pg_temp.joinq(r)); perform pg_temp.rpc(a, format('public.rps_get_room_state(%L)', r));
  if (select expires_at from public.rps_rooms where id = r) <> t then raise exception 'FAIL P2-3: contact moved the expiry'; end if;
  perform pg_temp.passed(r, interval '28 s');
  if pg_temp.sync(a, r)->'room'->>'status' <> 'waiting' then raise exception 'FAIL P2-3: expired early'; end if;
  perform pg_temp.passed(r, interval '2 s');
  if pg_temp.err(b, pg_temp.joinq(r)) <> 'ROOM_CLOSED' then raise exception 'FAIL P2-3: joined an expired room'; end if;
  if pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity' <> 'null' then raise exception 'FAIL P2-3: an overdue room still counts'; end if;
  s := pg_temp.sync(a, r)->'room';
  if s->>'status' <> 'closed' or s->>'closeReason' <> 'waiting_expired' or s->'closedBySeat' <> 'null' then raise exception 'FAIL P2-3: not closed (%)', s; end if;
  n := n + 1;

  -- ----- P2-4: automatic start; the running match has no room expiry; both see the same match -----
  r := pg_temp.mk(a); s := pg_temp.rpc(b, pg_temp.joinq(r));
  if s->>'status' <> 'full' or s->>'opponentConnection' <> 'reconnecting' then raise exception 'FAIL P2-4: the Host counts before being seen again (%)', s; end if;
  if pg_temp.sync(b, r)->'match' <> 'null' then raise exception 'FAIL P2-4: started without the Host'; end if;
  s := pg_temp.sync(a, r); m := (s->'match'->>'matchId')::uuid;
  if m is null or pg_temp.sync(b, r)->'match'->>'matchId' <> m::text or (select expires_at from public.rps_rooms where id = r) is not null then raise exception 'FAIL P2-4: start (%)', s; end if;
  perform pg_temp.passed(r, interval '10 minutes'); perform public.rps_sweep_games();
  if pg_temp.st(r) <> 'full' or pg_temp.who(r) <> '1a,2b' then raise exception 'FAIL P2-4: the lifecycle touched a running match'; end if;
  n := n + 1;

  -- ----- P2-5: one activity per player, on the server -----
  if pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity' <> jsonb_build_object('kind', 'match', 'roomId', r, 'matchId', m) then raise exception 'FAIL P2-5: activity'; end if;
  if pg_temp.err(a, 'public.rps_create_private_room(''single'')') <> 'ALREADY_ACTIVE' then raise exception 'FAIL P2-5: second room created'; end if;
  perform pg_temp.rpc(c, format('public.rps_leave_room_checked(%L, null)', old_r));
  r2 := pg_temp.mk(c);
  if pg_temp.err(b, pg_temp.joinq(r2)) <> 'ALREADY_ACTIVE' or pg_temp.err(c, 'public.rps_create_private_room()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL P2-5: second activity'; end if;
  if pg_temp.rpc(c, 'public.rps_get_my_activity()')->'activity'->>'kind' <> 'room' then raise exception 'FAIL P2-5: waiting room activity'; end if;
  n := n + 1;

  -- ----- P2-6: retention: 30 seconds from completed_at; an accepted rematch stops it -----
  perform pg_temp.win(m, a, b);
  if (select ro.expires_at - ma.completed_at from public.rps_rooms ro join public.rps_matches ma on ma.source_room_id = ro.id where ma.id = m) <> interval '30 seconds' then raise exception 'FAIL P2-6: retention start'; end if;
  t := (select expires_at from public.rps_rooms where id = r);
  perform pg_temp.rpc(a, format('public.rps_sync_match(%L)', m));
  if (select expires_at from public.rps_rooms where id = r) <> t then raise exception 'FAIL P2-6: contact moved the retention'; end if;
  q := (pg_temp.rpc(a, format('public.rps_request_rematch(%L)', m))->>'requestId')::uuid;
  -- ----- P2-7: not while the inviter is away; again after they are back -----
  perform pg_temp.away(r, a, interval '6 s');
  s := pg_temp.rpc(b, format('public.rps_get_rematch_state(%L)', m));
  if s->>'requesterAway' <> 'true' or pg_temp.err(b, format('public.rps_accept_rematch(%L, %L)', m, q)) <> 'OPPONENT_AWAY' then raise exception 'FAIL P2-7: accepted while away (%)', s; end if;
  perform pg_temp.rpc(a, format('public.rps_get_rematch_state(%L)', m)); -- reading is no contact
  if pg_temp.err(b, format('public.rps_accept_rematch(%L, %L)', m, q)) <> 'OPPONENT_AWAY' then raise exception 'FAIL P2-7: a read counted as contact'; end if;
  perform pg_temp.rpc(a, format('public.rps_sync_match(%L)', m));
  s := pg_temp.rpc(b, format('public.rps_accept_rematch(%L, %L)', m, q)); m2 := (s->>'newMatchId')::uuid;
  if s->>'status' <> 'accepted' or (select expires_at from public.rps_rooms where id = r) is not null then raise exception 'FAIL P2-7: rematch (%)', s; end if;
  perform pg_temp.passed(r, interval '10 minutes'); perform public.rps_sweep_games();
  if pg_temp.st(r) <> 'full' then raise exception 'FAIL P2-7: the old retention closed the rematch'; end if;
  perform pg_temp.win(m2, b, a);
  n := n + 2;

  -- ----- P2-8: the retention ends: reported as closed when read, closed once by the sweep, the result stays -----
  q := (pg_temp.rpc(a, format('public.rps_request_rematch(%L)', m2))->>'requestId')::uuid;
  update public.rps_rooms set expires_at = clock_timestamp() where id = r;
  perform pg_temp.away(r, a, interval '0 s');
  s := pg_temp.rpc(b, format('public.rps_get_rematch_state(%L)', m2));
  if s->>'roomClosed' <> 'true' or s->>'roomExpired' <> 'true' or pg_temp.st(r) <> 'full' then raise exception 'FAIL P2-8: reading (%)', s; end if;
  if pg_temp.err(b, format('public.rps_accept_rematch(%L, %L)', m2, q)) <> 'ROOM_CLOSED' then raise exception 'FAIL P2-8: accepted after the retention'; end if;
  s := public.rps_sweep_games(); s2 := public.rps_sweep_games();
  if pg_temp.st(r) <> 'closed:retention_expired' or (select status from public.rps_match_rematches where id = q) <> 'cancelled'
     or (s->>'rooms')::int < 1 or (s2->>'rooms')::int <> 0
     or (select count(*) from public.rps_lifecycle_events where object_id = r and event = 'room_expired') <> 1 then raise exception 'FAIL P2-8: sweep (% / %)', s, s2; end if;
  if (select status || winner_seat from public.rps_matches where id = m2) <> 'completed2' then raise exception 'FAIL P2-8: result changed'; end if;
  if pg_temp.err(a, format('public.rps_request_rematch(%L)', m2)) not in ('ROOM_CLOSED') then raise exception 'FAIL P2-8: rematch in a closed room'; end if;
  perform pg_temp.rpc(c, format('public.rps_leave_room_checked(%L, null)', r2));
  n := n + 1;

  -- ----- P2-9: the 15 seconds start when the second player joins, not at the Host's older contact -----
  r := pg_temp.mk(a); perform pg_temp.passed(r, interval '25 s');
  s := pg_temp.rpc(b, pg_temp.joinq(r));
  if pg_temp.who(r) <> '1a,2b' or (s->>'opponentReconnectBy')::timestamptz - (select pair_formed_at from public.rps_rooms where id = r) <> interval '15 s' then raise exception 'FAIL P2-9: window (%)', s; end if;
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '14 s' where id = r;
  if pg_temp.sync(b, r)->>'removed' <> 'false' or pg_temp.who(r) <> '1a,2b' then raise exception 'FAIL P2-9: removed before 15 s'; end if;
  s := pg_temp.sync(a, r); -- back within the time: the match starts
  if s->'match'->>'status' <> 'in_progress' then raise exception 'FAIL P2-9: reconnect in time (%)', s; end if;
  if pg_temp.sync(a, r)->'match'->>'matchId' <> s->'match'->>'matchId' then raise exception 'FAIL P2-9: a reload gets another match'; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', r, s->'match'->>'matchId'));
  n := n + 1;

  -- ----- P2-10: Host away for 15 s: removed once, Guest becomes Host, same code, a full waiting time again -----
  r := pg_temp.mk(a); v_code := (select join_code from public.rps_rooms where id = r);
  perform pg_temp.rpc(b, pg_temp.joinq(r));
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '15 s' where id = r; perform pg_temp.away(r, a, interval '20 s');
  s := pg_temp.sync(b, r)->'room';
  if pg_temp.who(r) <> '1b' or s->>'status' <> 'waiting' or s->>'viewerSeat' <> '1' or s->>'joinCode' <> v_code
     or (s->>'expiresAt')::timestamptz not between clock_timestamp() + interval '28 s' and clock_timestamp() + interval '30 s' then raise exception 'FAIL P2-10: removal (%)', s; end if;
  if (select count(*) from public.rps_lifecycle_events where object_id = r and event = 'host_transferred') <> 1 or exists (select 1 from public.rps_matches x where x.source_room_id = r) then raise exception 'FAIL P2-10: transferred once, no match'; end if;
  t := (s->>'expiresAt')::timestamptz;
  if pg_temp.err(a, format('public.rps_sync_room(%L)', r)) <> 'ROOM_NOT_FOUND' or pg_temp.who(r) <> '1b' then raise exception 'FAIL P2-10: a late sync brought the player back'; end if;
  if pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity' <> 'null' then raise exception 'FAIL P2-10: the removed player is not free'; end if;
  -- ----- P2-11: re-entry: normal join, seat 2, same expiry; not while in another activity, not into a full or closed room -----
  r2 := pg_temp.mk(a);
  if pg_temp.err(a, pg_temp.joinq(r)) <> 'ALREADY_ACTIVE' then raise exception 'FAIL P2-11: rejoined while active elsewhere'; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, null)', r2));
  s := pg_temp.rpc(a, pg_temp.joinq(r));
  if pg_temp.who(r) <> '1b,2a' or (s->>'expiresAt')::timestamptz <> t then raise exception 'FAIL P2-11: rejoin (%)', s; end if;
  if pg_temp.err(c, pg_temp.joinq(r)) <> 'ROOM_FULL' then raise exception 'FAIL P2-11: third player'; end if;
  n := n + 2;

  -- ----- P2-12: the late request itself: removed and told so, without an error that would undo it -----
  perform pg_temp.away(r, b, interval '1 s');
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '30 s' where id = r; perform pg_temp.away(r, a, interval '16 s');
  s := pg_temp.sync(a, r);
  if s->>'removed' <> 'true' or s->'room' <> 'null' or pg_temp.who(r) <> '1b' then raise exception 'FAIL P2-12: (%)', s; end if;
  n := n + 1;

  -- ----- P2-13: both away: only the first to run out goes; the other waits a full waiting time; the room then closes -----
  perform pg_temp.rpc(a, pg_temp.joinq(r));
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '60 s' where id = r;
  perform pg_temp.away(r, b, interval '40 s'); perform pg_temp.away(r, a, interval '30 s');
  perform public.rps_sweep_games(); perform public.rps_sweep_games();
  if pg_temp.who(r) <> '1a' or pg_temp.st(r) <> 'waiting' or (select expires_at from public.rps_rooms where id = r) not between clock_timestamp() + interval '28 s' and clock_timestamp() + interval '30 s' then raise exception 'FAIL P2-13: both away (%)', pg_temp.who(r); end if;
  perform pg_temp.rpc(b, pg_temp.joinq(r)); -- equal deadlines: the Host stays
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '20 s' where id = r;
  perform pg_temp.away(r, a, interval '50 s'); perform pg_temp.away(r, b, interval '50 s');
  perform public.rps_sweep_games();
  if pg_temp.who(r) <> '1a' then raise exception 'FAIL P2-13: tie (%)', pg_temp.who(r); end if;
  -- A room with two players is not closed by its waiting time: the late player is removed, the other waits again.
  perform pg_temp.rpc(b, pg_temp.joinq(r));
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '20 s', expires_at = clock_timestamp() - interval '5 s' where id = r;
  perform pg_temp.away(r, a, interval '20 s'); perform pg_temp.away(r, b, interval '1 s');
  perform public.rps_sweep_games();
  if pg_temp.st(r) <> 'waiting' or pg_temp.who(r) <> '1b' then raise exception 'FAIL P2-13: two players at the expiry (% %)', pg_temp.st(r), pg_temp.who(r); end if;
  -- Nobody comes back: closed without a match, and both are free.
  perform pg_temp.passed(r, interval '31 s'); perform public.rps_sweep_games();
  if pg_temp.st(r) <> 'closed:waiting_expired' or pg_temp.rpc(b, 'public.rps_get_my_activity()')->'activity' <> 'null' then raise exception 'FAIL P2-13: not closed (%)', pg_temp.st(r); end if;
  n := n + 1;

  -- ----- P2-14: switched on again: a full 15 seconds, but the same expiry -----
  r := pg_temp.mk(a); perform pg_temp.rpc(b, pg_temp.joinq(r)); t := (select expires_at from public.rps_rooms where id = r);
  perform public.rps_set_online_switch('room_lifecycle', false);
  update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '60 s' where id = r; perform pg_temp.away(r, a, interval '60 s'); perform pg_temp.away(r, b, interval '60 s');
  if pg_temp.sync(a, r)->'room' ? 'syncRequired' then raise exception 'FAIL P2-14: off'; end if;
  perform public.rps_set_online_switch('room_lifecycle', true); perform public.rps_sweep_games();
  if pg_temp.who(r) <> '1a,2b' or (select expires_at from public.rps_rooms where id = r) <> t then raise exception 'FAIL P2-14: on again'; end if;
  perform pg_temp.sync(a, r); s := pg_temp.sync(b, r);
  if s->'match'->>'status' <> 'in_progress' then raise exception 'FAIL P2-14: start after on (%)', s; end if;
  update public.rps_online_settings set room_lifecycle_resumed_at = clock_timestamp() - interval '1 day';
  -- A cancelled match closes the room as in Phase 1; no retention.
  m := (s->'match'->>'matchId')::uuid;
  for i in 1..2 loop
    update public.rps_matches set round_opens_at = clock_timestamp() - interval '11 s', round_deadline_at = clock_timestamp() - interval '1 s' where id = m; perform public.rps_sweep_games();
  end loop;
  if pg_temp.st(r) <> 'closed:match_cancelled' then raise exception 'FAIL P2-14: cancelled match (%)', pg_temp.st(r); end if;
  n := n + 1;

  -- ----- P2-15: records from before the migration are never expired, emptied, cancelled or closed (PO-Q10) -----
  old_r := pg_temp.mk(a); perform pg_temp.rpc(b, pg_temp.joinq(old_r)); perform pg_temp.sync(a, old_r); old_m := (pg_temp.sync(b, old_r)->'match'->>'matchId')::uuid;
  update public.rps_matches set clock_managed = false, round_opens_at = null, round_deadline_at = null, created_at = now() - interval '5 days' where id = old_m;
  update public.rps_rooms set lifecycle_managed = false, expires_at = null, pair_formed_at = null, created_at = now() - interval '5 days' where id = old_r;
  r := pg_temp.mk(c); update public.rps_rooms set lifecycle_managed = false, expires_at = null, created_at = now() - interval '5 days' where id = r;
  update public.rps_room_members set last_seen_at = null where room_id in (old_r, r);
  v_before := (select jsonb_agg(x) from (select to_jsonb(ro) x from public.rps_rooms ro where ro.id in (old_r, r) union all select to_jsonb(ma) from public.rps_matches ma where ma.id = old_m union all select to_jsonb(rm) from public.rps_room_members rm where rm.room_id in (old_r, r)) y);
  perform public.rps_sweep_games(); perform pg_temp.sync(a, old_r); perform pg_temp.sync(c, r); perform pg_temp.rpc(a, format('public.rps_sync_match(%L)', old_m));
  if v_before is distinct from (select jsonb_agg(x) from (select to_jsonb(ro) x from public.rps_rooms ro where ro.id in (old_r, r) union all select to_jsonb(ma) from public.rps_matches ma where ma.id = old_m union all select to_jsonb(rm) from public.rps_room_members rm where rm.room_id in (old_r, r)) y) then
    raise exception 'FAIL P2-15: a legacy record changed'; end if;
  if (public.rps_online_health()->>'legacyActiveMatches')::int < 1 or (public.rps_online_health()->>'legacyOpenRooms')::int < 1 then raise exception 'FAIL P2-15: not reported (%)', public.rps_online_health(); end if;
  -- It still counts as an activity; its player can return or leave. The match then gets no retention.
  if pg_temp.err(a, 'public.rps_create_private_room()') <> 'ALREADY_ACTIVE' or pg_temp.rpc(a, 'public.rps_get_my_activity()')->'activity'->>'matchId' <> old_m::text then raise exception 'FAIL P2-15: activity'; end if;
  perform pg_temp.win(old_m, a, b);
  if (select expires_at from public.rps_rooms where id = old_r) is not null or pg_temp.err(a, 'public.rps_create_private_room()') <> '' then raise exception 'FAIL P2-15: after finishing it'; end if;
  n := n + 1;

  -- ----- P2-16: no settlement failed, nobody is in two matches, outsiders learn nothing -----
  if (public.rps_online_health()->>'settlementFailures24h')::int <> 0 or (public.rps_online_health()->>'overdueRooms')::int <> 0 then raise exception 'FAIL P2-16: health (%)', public.rps_online_health(); end if;
  if pg_temp.err(b, format('public.rps_sync_room(%L)', r)) <> 'ROOM_NOT_FOUND' or pg_temp.err(b, 'public.rps_sync_room(null)') <> 'ROOM_NOT_FOUND' then raise exception 'FAIL P2-16: outsider'; end if;
  n := n + 1;

  raise exception 'ALL PHASE 2 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
