-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard Phase 1: database verification
--
-- Run AFTER 20261228000000_admin_dashboard.sql as one statement. It creates SYNTHETIC users and an Admin, impersonates
-- them the way PostgREST does, plays matches through the real game functions, and ALWAYS ends by raising an exception,
-- so everything rolls back (including the switches, the Admin row and the set-aside searches).
--
--   Success →  ERROR: ALL ADMIN DASHBOARD CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                       — also rolled back
--
-- KPIs are checked as CHANGES against a baseline taken in the same transaction, so existing data does not matter.
-- While it runs (about a second) it holds the Quick Match queue, so real searches wait; real searches are set aside
-- inside this transaction so that nobody is paired with a synthetic player. Best at a quiet time.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'ad000000-0000-4000-8000-0000000000a1';
  b constant uuid := 'ad000000-0000-4000-8000-0000000000b2';
  c constant uuid := 'ad000000-0000-4000-8000-0000000000c3';
  d constant uuid := 'ad000000-0000-4000-8000-0000000000d4'; -- the synthetic Admin
  e constant uuid := 'ad000000-0000-4000-8000-0000000000f6'; -- seated only in a match that has not started
  x constant uuid := 'ad000000-0000-4000-8000-0000000000e5'; -- signed in to Auth, but no RPS identity
  c_tz constant text := 'Asia/Ho_Chi_Minh';
  n integer := 0;
  v_err text;
  d_rps uuid; a_rps uuid; b_rps uuid; c_rps uuid;
  m1 uuid; m2 uuid; m3 uuid; m4 uuid; m5 uuid; r uuid;
  t0 jsonb; s0 jsonb; l0 jsonb; t1 jsonb; s1 jsonb; w1 jsonb; l1 jsonb; t2 jsonb; s2 jsonb; z jsonb;
  v_range text;
begin
  set local lock_timeout = '4s';
  if to_regprocedure('public.rps_admin_dashboard(text)') is null then
    raise exception 'FAIL AD-0: the migration is not applied';
  end if;

  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare v jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into v;
      execute 'reset role'; return v; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then execute 'reset role'; return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.exec_err(who uuid, stmt text) returns text language plpgsql as $$
    begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute stmt;
      execute 'reset role'; return '';
    exception when others then execute 'reset role'; return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.anon_err(q text) returns text language plpgsql as $$
    begin
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('role', 'anon', true);
      execute 'select to_jsonb(' || q || ')';
      execute 'reset role'; return '';
    exception when others then execute 'reset role'; return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.quick(a uuid, b uuid) returns uuid language plpgsql as $$
    declare ra uuid; rb uuid; k uuid; begin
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
  -- change of a number at a JSON path between two answers
  execute $f$create function pg_temp.dx(new jsonb, old jsonb, p text[]) returns bigint language sql as $$
    select coalesce((new #>> p)::bigint, 0) - coalesce((old #>> p)::bigint, 0) $$ $f$;
  execute $f$create function pg_temp.sum(j jsonb, k text) returns bigint language sql as $$
    select coalesce(sum((e->>k)::bigint), 0) from jsonb_array_elements(j->'series') e $$ $f$;

  -- ----- setup: synthetic players, the Admin, Quick Match on, real searches set aside -----
  if not public.rps_quick_match_on() then
    perform public.rps_set_online_switch('match_clock', true);
    perform public.rps_set_online_switch('room_lifecycle', true);
    perform public.rps_set_online_switch('quick_match', true);
  end if;
  update public.rps_online_settings set room_lifecycle_resumed_at = clock_timestamp() - interval '1 day',
    match_clock_resumed_at = clock_timestamp() - interval '1 day';
  perform public.rps_lock_online_settings();
  perform public.rps_lock_matchmaking();
  update public.rps_matchmaking_requests set status = 'cancelled', ended_at = clock_timestamp(), pair_id = null, pair_seat = null,
    paired_at = null, start_pressed_at = null where ended_at is null;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-ad-a'), (b, 'poc-ad-b'), (c, 'poc-ad-c'), (d, 'poc-ad-d'), (e, 'poc-ad-e'), (x, 'poc-ad-x')) u(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), u.k, u.id, json_build_object('sub', u.k), 'google', now(), now(), now()
  from (values (a, 'poc-ad-a'), (b, 'poc-ad-b'), (c, 'poc-ad-c'), (d, 'poc-ad-d'), (e, 'poc-ad-e'), (x, 'poc-ad-x')) u(id, k);

  -- The Admin first (only to take the baseline before the synthetic players exist).
  perform pg_temp.rpc(d, 'public.rps_resolve_identity()');
  select rps_user_id into d_rps from public.rps_user_identities where auth_user_id = d;
  insert into public.rps_admins (rps_user_id, note) values (d_rps, 'verification');

  -- ----- AD-1: structure: RLS, no policy, no client privilege, SECURITY DEFINER, empty search_path, EXECUTE -----
  if not (select relrowsecurity from pg_class where oid = 'public.rps_admins'::regclass)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rps_admins') then
    raise exception 'FAIL AD-1: rps_admins must have RLS on and no policy';
  end if;
  if has_table_privilege('anon', 'public.rps_admins', 'select, insert, update, delete, truncate, references, trigger')
     or has_table_privilege('authenticated', 'public.rps_admins', 'select, insert, update, delete, truncate, references, trigger') then
    raise exception 'FAIL AD-1: a client role has a privilege on rps_admins';
  end if;
  if has_function_privilege('anon', 'public.rps_is_admin()', 'execute')
     or has_function_privilege('authenticated', 'public.rps_is_admin()', 'execute')
     or has_function_privilege('anon', 'public.rps_admin_dashboard(text)', 'execute')
     or has_function_privilege('anon', 'public.rps_admin_live()', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_dashboard(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_live()', 'execute') then
    raise exception 'FAIL AD-1: unexpected EXECUTE privileges';
  end if;
  if exists (select 1 from pg_proc p
             where p.oid in ('public.rps_is_admin()'::regprocedure, 'public.rps_admin_dashboard(text)'::regprocedure,
                             'public.rps_admin_live()'::regprocedure)
               and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'] or p.provolatile <> 's')) then
    raise exception 'FAIL AD-1: a function is not a STABLE SECURITY DEFINER with an empty search_path';
  end if;
  -- No function other than the two dashboard functions reads rps_admins for a client (nothing grants or lists Admins).
  if exists (select 1 from pg_proc p
             where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%rps_admins%'
               and p.oid not in ('public.rps_is_admin()'::regprocedure)
               and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
               and p.oid not in ('public.rps_admin_dashboard(text)'::regprocedure, 'public.rps_admin_live()'::regprocedure)) then
    raise exception 'FAIL AD-1: another client-callable function reads rps_admins';
  end if;
  n := n + 1;

  -- Baselines as the Admin (existing data stays as it is; only changes are checked below).
  t0 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''today'')');
  s0 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''7d'')');
  l0 := pg_temp.rpc(d, 'public.rps_admin_live()');

  perform pg_temp.rpc(u, 'public.rps_resolve_identity()') from unnest(array[a, b, c, e]) u;
  select rps_user_id into a_rps from public.rps_user_identities where auth_user_id = a;
  select rps_user_id into b_rps from public.rps_user_identities where auth_user_id = b;
  select rps_user_id into c_rps from public.rps_user_identities where auth_user_id = c;

  -- ----- AD-2: a normal signed-in player gets nothing: no data, no table, no Admin check, no way to become Admin -----
  if pg_temp.err(a, 'public.rps_admin_dashboard(''7d'')') <> 'ADMIN_REQUIRED'
     or pg_temp.err(a, 'public.rps_admin_live()') <> 'ADMIN_REQUIRED'
     or pg_temp.err(a, 'public.rps_admin_dashboard(''bogus'')') <> 'ADMIN_REQUIRED' then
    raise exception 'FAIL AD-2: a normal player reached the dashboard functions';
  end if;
  v_err := pg_temp.err(a, '(select count(*) from public.rps_admins)');
  if v_err not like 'permission denied for table rps_admins%' then raise exception 'FAIL AD-2: read rps_admins: %', v_err; end if;
  foreach v_range in array array[
    format('insert into public.rps_admins (rps_user_id) values (%L)', a_rps),
    'update public.rps_admins set note = null',
    'delete from public.rps_admins'] loop
    v_err := pg_temp.exec_err(a, v_range);
    if v_err not like 'permission denied for table rps_admins%' then raise exception 'FAIL AD-2: % → %', v_range, v_err; end if;
  end loop;
  v_err := pg_temp.err(a, 'public.rps_is_admin()');
  if v_err not like 'permission denied for function rps_is_admin%' then raise exception 'FAIL AD-2: rps_is_admin: %', v_err; end if;
  if exists (select 1 from public.rps_admins where rps_user_id = a_rps) then raise exception 'FAIL AD-2: a player became Admin'; end if;
  n := n + 1;

  -- ----- AD-3: guests (anon) cannot even call them; an Auth user without an RPS identity is not an Admin -----
  v_err := pg_temp.anon_err('public.rps_admin_dashboard(''7d'')');
  if v_err not like 'permission denied for function rps_admin_dashboard%' then raise exception 'FAIL AD-3: anon dashboard: %', v_err; end if;
  v_err := pg_temp.anon_err('public.rps_admin_live()');
  if v_err not like 'permission denied for function rps_admin_live%' then raise exception 'FAIL AD-3: anon live: %', v_err; end if;
  if pg_temp.err(x, 'public.rps_admin_dashboard(''7d'')') <> 'ADMIN_REQUIRED' then raise exception 'FAIL AD-3: unmapped Auth user'; end if;
  -- The Admin's own Auth user with a broken identity mapping (WS-01 M1, fail closed) is not an Admin either.
  update auth.identities set provider_id = 'poc-ad-d-changed' where user_id = d;
  if pg_temp.err(d, 'public.rps_admin_dashboard(''7d'')') <> 'ADMIN_REQUIRED' then raise exception 'FAIL AD-3: broken mapping still Admin'; end if;
  update auth.identities set provider_id = 'poc-ad-d' where user_id = d;
  n := n + 1;

  -- ----- AD-4: the Admin: every period answers; an unknown period is refused -----
  foreach v_range in array array['today', '7d', '30d', 'all'] loop
    z := pg_temp.rpc(d, format('public.rps_admin_dashboard(%L)', v_range));
    if z->>'range' <> v_range or z->>'timeZone' <> c_tz or jsonb_typeof(z->'series') <> 'array' or jsonb_array_length(z->'series') < 1 then
      raise exception 'FAIL AD-4: % answered %', v_range, z;
    end if;
  end loop;
  if pg_temp.err(d, 'public.rps_admin_dashboard(''90d'')') <> 'INVALID_RANGE'
     or pg_temp.err(d, 'public.rps_admin_dashboard(null)') <> 'INVALID_RANGE' then
    raise exception 'FAIL AD-4: an unknown period was accepted';
  end if;
  if (pg_temp.rpc(d, 'public.rps_admin_dashboard(''today'')')->>'unit') <> 'hour'
     or (pg_temp.rpc(d, 'public.rps_admin_dashboard(''7d'')')->>'unit') <> 'day'
     or jsonb_array_length(pg_temp.rpc(d, 'public.rps_admin_dashboard(''7d'')')->'series') <> 7
     or jsonb_array_length(pg_temp.rpc(d, 'public.rps_admin_dashboard(''30d'')')->'series') <> 30
     or jsonb_array_length(pg_temp.rpc(d, 'public.rps_admin_dashboard(''today'')')->'series')
        <> extract(hour from now() at time zone c_tz)::integer + 1 then
    raise exception 'FAIL AD-4: buckets';
  end if;
  n := n + 1;

  -- ----- Synthetic activity through the real game functions -----
  m1 := pg_temp.quick(a, b);                                   -- Quick Match, a wins (completed, decided, normal)
  perform pg_temp.play(m1, a, 'rock', b, 'scissors', 2);
  m2 := pg_temp.room(a, c, 'single');                          -- Private Room Single Round, Draw (completed)
  perform pg_temp.play(m2, a, 'rock', c, 'rock', 1);
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, %L)', (select source_room_id from public.rps_matches where id = m2), m2));
  m3 := pg_temp.quick(b, c);                                   -- Quick Match, b leaves (completed, forfeit)
  perform pg_temp.rpc(b, format('public.rps_leave_match(%L)', m3));
  m4 := pg_temp.quick(a, c);                                   -- Quick Match, cancelled (both missed their moves)
  update public.rps_matches set status = 'cancelled', cancelled_at = clock_timestamp(), cancel_reason = 'mutual_timeout' where id = m4;
  m5 := pg_temp.room(b, e, 'best_of_3');                       -- Private Room Best of 3, not started yet (live)
  -- The room flow starts at once; put this one back into its pre-start state (Get Ready), as a fresh match would be.
  update public.rps_matches set status = 'ready', started_at = null where id = m5;
  r := (pg_temp.rpc(a, 'public.rps_create_private_room()')->>'roomId')::uuid; -- a waiting room whose expiry has passed
  update public.rps_rooms set expires_at = clock_timestamp() - interval '1 second' where id = r;
  perform pg_temp.rpc(d, 'public.rps_search_start()');         -- the Admin searches for a Quick Match
  -- A search whose expiry has passed but that the sweep has not ended yet: not live, its player not in play.
  insert into public.rps_matchmaking_requests (rps_user_id, status, expires_at, last_seen_at)
  values (c_rps, 'searching', clock_timestamp() - interval '1 second', clock_timestamp() - interval '5 seconds');

  if (select string_agg(status || '/' || end_reason || '/' || coalesce(winner_seat::text, 'draw'), ' ' order by created_at)
      from public.rps_matches where id in (m1, m2, m3, m4))
     <> 'completed/normal/1 completed/normal/draw completed/forfeit/2 cancelled/normal/draw'
     or (select status || '/' || (started_at is null) from public.rps_matches where id = m5) <> 'ready/true'
     or (select r2.status from public.rps_rooms r2 join public.rps_matches m on m.source_room_id = r2.id where m.id = m2) <> 'closed' then
    raise exception 'FAIL AD-5: setup did not produce the expected matches: %',
      (select jsonb_agg(jsonb_build_object('status', status, 'end', end_reason, 'winner', winner_seat)) from public.rps_matches where id in (m1, m2, m3, m4, m5));
  end if;

  -- ----- AD-5: users and matches, as changes against the baseline (today and 7 days) -----
  t1 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''today'')');
  s1 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''7d'')');
  foreach v_range in array array['today', '7d'] loop
    z := case v_range when 'today' then jsonb_build_array(t1, t0) else jsonb_build_array(s1, s0) end;
    -- e sits only in the match that has not started, so e is registered but did not take part.
    if pg_temp.dx(z->0, z->1, '{users,registeredTotal}') <> 4 or pg_temp.dx(z->0, z->1, '{users,newInPeriod}') <> 4
       or pg_temp.dx(z->0, z->1, '{users,matchParticipantsInPeriod}') <> 3 then
      raise exception 'FAIL AD-5 % users: % vs %', v_range, z->0->'users', z->1->'users';
    end if;
    if pg_temp.dx(z->0, z->1, '{matches,total}') <> 5 or pg_temp.dx(z->0, z->1, '{matches,completed}') <> 3
       or pg_temp.dx(z->0, z->1, '{matches,cancelled}') <> 1 or pg_temp.dx(z->0, z->1, '{matches,inProgress}') <> 1
       or pg_temp.dx(z->0, z->1, '{matches,decided}') <> 2 or pg_temp.dx(z->0, z->1, '{matches,draws}') <> 1
       or pg_temp.dx(z->0, z->1, '{matches,endReasons,normal}') <> 2 or pg_temp.dx(z->0, z->1, '{matches,endReasons,forfeit}') <> 1
       or pg_temp.dx(z->0, z->1, '{matches,endReasons,timeout}') <> 0
       or pg_temp.dx(z->0, z->1, '{matches,bySource,quick_match,total}') <> 3
       or pg_temp.dx(z->0, z->1, '{matches,bySource,quick_match,completed}') <> 2
       or pg_temp.dx(z->0, z->1, '{matches,bySource,quick_match,cancelled}') <> 1
       or pg_temp.dx(z->0, z->1, '{matches,bySource,private_room,total}') <> 2
       or pg_temp.dx(z->0, z->1, '{matches,bySource,private_room,inProgress}') <> 1
       or pg_temp.dx(z->0, z->1, '{matches,formats,single}') + pg_temp.dx(z->0, z->1, '{matches,formats,best_of_3}')
          + pg_temp.dx(z->0, z->1, '{matches,formats,best_of_5}') <> 5
       or pg_temp.dx(z->0, z->1, '{matches,formats,best_of_3}') < 1 then
      raise exception 'FAIL AD-5 % matches: % vs %', v_range, z->0->'matches', z->1->'matches';
    end if;
    -- Internal consistency: statuses add up, sources add up, the rate is completed / (completed + cancelled).
    z := z->0;
    if (z#>>'{matches,total}')::bigint <> (z#>>'{matches,completed}')::bigint + (z#>>'{matches,cancelled}')::bigint + (z#>>'{matches,inProgress}')::bigint
       or (z#>>'{matches,completed}')::bigint <> (z#>>'{matches,decided}')::bigint + (z#>>'{matches,draws}')::bigint
       or (select sum((e.value->>'total')::bigint) from jsonb_each(z#>'{matches,bySource}') e) <> (z#>>'{matches,total}')::bigint
       or (z#>>'{matches,completionRate}')::numeric
          <> round((z#>>'{matches,completed}')::numeric / ((z#>>'{matches,completed}')::numeric + (z#>>'{matches,cancelled}')::numeric), 4) then
      raise exception 'FAIL AD-5 % consistency: %', v_range, z->'matches';
    end if;
    if pg_temp.sum(z, 'newUsers') <> (z#>>'{users,newInPeriod}')::bigint or pg_temp.sum(z, 'matchesCreated') <> (z#>>'{matches,total}')::bigint
       or pg_temp.sum(z, 'matchesCompleted') <> (z#>>'{matches,completed}')::bigint or pg_temp.sum(z, 'matchesCancelled') <> (z#>>'{matches,cancelled}')::bigint then
      raise exception 'FAIL AD-5 % series do not add up to the totals: %', v_range, z;
    end if;
  end loop;
  w1 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''all'')');
  if pg_temp.sum(w1, 'newUsers') <> (w1#>>'{users,newInPeriod}')::bigint or pg_temp.sum(w1, 'matchesCreated') <> (w1#>>'{matches,total}')::bigint
     or (w1#>>'{users,newInPeriod}') <> (w1#>>'{users,registeredTotal}') then
    raise exception 'FAIL AD-5 all: %', w1->'users';
  end if;
  n := n + 1;

  -- ----- AD-6: live: the open room of the unplayed match, its two players, the searching Admin; the expired room is
  --       reported apart and its player is not "in play", and so is an expired search; completed, cancelled and closed things are not live -----
  l1 := pg_temp.rpc(d, 'public.rps_admin_live()');
  if pg_temp.dx(l1, l0, '{rooms,full}') <> 1 or pg_temp.dx(l1, l0, '{rooms,waiting}') <> 0 or pg_temp.dx(l1, l0, '{rooms,overdue}') <> 1
     or pg_temp.dx(l1, l0, '{matches,ready}') + pg_temp.dx(l1, l0, '{matches,inProgress}') <> 1
     or pg_temp.dx(l1, l0, '{matches,untimed}') <> 0
     or pg_temp.dx(l1, l0, '{quickMatch,searching}') <> 1 or pg_temp.dx(l1, l0, '{quickMatch,paired}') <> 0
     or pg_temp.dx(l1, l0, '{playersInPlay}') <> 3 then
    raise exception 'FAIL AD-6: % vs %', l1, l0;
  end if;
  n := n + 1;

  -- ----- AD-7: periods follow Asia/Ho_Chi_Minh: one second before local midnight is yesterday, midnight is today -----
  update public.rps_users set created_at = (date_trunc('day', now() at time zone c_tz) at time zone c_tz) - interval '1 second' where id = a_rps;
  update public.rps_users set created_at = date_trunc('day', now() at time zone c_tz) at time zone c_tz where id = b_rps;
  t2 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''today'')');
  s2 := pg_temp.rpc(d, 'public.rps_admin_dashboard(''7d'')');
  if pg_temp.dx(t2, t0, '{users,newInPeriod}') <> 3 or pg_temp.dx(s2, s0, '{users,newInPeriod}') <> 4
     or pg_temp.dx(t2, t0, '{users,registeredTotal}') <> 4
     or coalesce((t2->'series'->0->>'newUsers')::bigint, 0) - coalesce((t0->'series'->0->>'newUsers')::bigint, 0) < 1
     or t2->'series'->0->>'bucket' <> to_char(date_trunc('day', now() at time zone c_tz), 'YYYY-MM-DD"T"HH24:MI') then
    raise exception 'FAIL AD-7: time zone: today % / 7d %', t2->'users', s2->'users';
  end if;
  n := n + 1;

  -- ----- AD-8: removing the Admin row takes effect at once -----
  delete from public.rps_admins where rps_user_id = d_rps;
  if pg_temp.err(d, 'public.rps_admin_dashboard(''7d'')') <> 'ADMIN_REQUIRED' or pg_temp.err(d, 'public.rps_admin_live()') <> 'ADMIN_REQUIRED' then
    raise exception 'FAIL AD-8: a removed Admin still gets data';
  end if;
  n := n + 1;

  raise exception 'ALL ADMIN DASHBOARD CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
