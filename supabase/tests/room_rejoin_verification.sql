-- =====================================================================================================================
-- RPS ARENA — Rejoin only into the original room (PR-07): database verification
--
-- Run AFTER 20261226000000_room_rejoin_identity.sql as one statement, with or without the online rate limits. It creates
-- SYNTHETIC users and rooms, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so everything
-- rolls back. It turns the switches on inside its own transaction and holds the settings lock until it ends (about a
-- second): best at a quiet time. Real rooms are not touched.
--
--   Success →  ERROR: ALL ROOM REJOIN CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                 — also rolled back
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'ad000000-0000-4000-8000-0000000000ad';
  b constant uuid := 'bd000000-0000-4000-8000-0000000000bd';
  c constant uuid := 'cd000000-0000-4000-8000-0000000000cd';
  d constant uuid := 'dd000000-0000-4000-8000-0000000000dd';
  n integer := 0;
  r uuid; r2 uuid; v_code text; v_code2 text; v_before jsonb; s jsonb; x text;
begin
  set local lock_timeout = '4s';
  if to_regprocedure('public.rps_rejoin_private_room(uuid,text)') is null then raise exception 'FAIL RJ-0: the migration is not applied'; end if;

  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  -- The room that the request led to, or its refusal: raised, or returned by a database with the rate limits.
  execute $f$create function pg_temp.res(who uuid, q text) returns text language plpgsql as $$
    declare x jsonb; begin x := pg_temp.rpc(who, q); return coalesce(x->>'error', x->>'roomId'); exception when others then return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.rejoin(who uuid, r uuid, code text) returns text language sql as $$
    select pg_temp.res(who, format('public.rps_rejoin_private_room(%L, %L)', r, code)) $$ $f$;
  execute $f$create function pg_temp.enter(who uuid, code text) returns text language sql as $$
    select pg_temp.res(who, format('public.rps_join_private_room(%L)', code)) $$ $f$;
  execute $f$create function pg_temp.who(r uuid) returns text language sql as $$
    select coalesce(string_agg(rm.seat || left(i.auth_user_id::text, 1), ',' order by rm.seat), '-')
    from public.rps_room_members rm join public.rps_user_identities i on i.rps_user_id = rm.rps_user_id where rm.room_id = r $$ $f$;
  -- The player has been away for 20 seconds; the other one asks, as their page does, and the player loses the seat.
  execute $f$create function pg_temp.lose(r uuid, who uuid, other uuid) returns void language plpgsql as $$
    begin
      update public.rps_rooms set pair_formed_at = clock_timestamp() - interval '20 s' where id = r;
      update public.rps_room_members rm set last_seen_at = clock_timestamp() - case when i.auth_user_id = who then interval '20 s' else interval '1 s' end
      from public.rps_user_identities i where i.rps_user_id = rm.rps_user_id and rm.room_id = r;
      perform pg_temp.rpc(other, format('public.rps_sync_room(%L)', r)); end $$ $f$;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-rj-a'), (b, 'poc-rj-b'), (c, 'poc-rj-c'), (d, 'poc-rj-d')) u(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), u.k, u.id, json_build_object('sub', u.k), 'google', now(), now(), now()
  from (values (a, 'poc-rj-a'), (b, 'poc-rj-b'), (c, 'poc-rj-c'), (d, 'poc-rj-d')) u(id, k);
  perform pg_temp.rpc(u, 'public.rps_resolve_identity()') from unnest(array[a, b, c, d]) u;
  if not (select match_clock from public.rps_online_settings) then perform public.rps_set_online_switch('match_clock', true); end if;
  if not (select room_lifecycle from public.rps_online_settings) then perform public.rps_set_online_switch('room_lifecycle', true); end if;
  update public.rps_online_settings set room_lifecycle_resumed_at = clock_timestamp() - interval '1 day';

  -- ----- RJ-1: privileges and security settings -----
  if not has_function_privilege('authenticated', 'public.rps_rejoin_private_room(uuid,text)', 'execute')
     or has_function_privilege('anon', 'public.rps_rejoin_private_room(uuid,text)', 'execute')
     or has_function_privilege('authenticated', 'public.rps_remember_former_member()', 'execute')
     or has_table_privilege('authenticated', 'public.rps_room_former_members', 'select, insert, update, delete')
     or has_table_privilege('anon', 'public.rps_room_former_members', 'select, insert, update, delete')
     or not (select relrowsecurity from pg_class where oid = 'public.rps_room_former_members'::regclass)
     or (select count(*) from pg_proc p where p.proname in ('rps_rejoin_private_room', 'rps_remember_former_member')
         and p.prosecdef and p.proconfig::text like '%search_path=%') <> 2 then raise exception 'FAIL RJ-1'; end if;
  n := n + 1;

  -- ----- RJ-2: the original room is open: back into exactly this room, also after a Host transfer; asking again is harmless -----
  s := pg_temp.rpc(a, 'public.rps_create_private_room(''best_of_3'')'); r := (s->>'roomId')::uuid; v_code := s->>'joinCode';
  perform pg_temp.enter(b, v_code); perform pg_temp.lose(r, a, b);
  if pg_temp.who(r) <> '1b' then raise exception 'FAIL RJ-2: Host transfer (%)', pg_temp.who(r); end if;
  x := pg_temp.rejoin(a, r, v_code);
  if x <> r::text or pg_temp.who(r) <> '1b,2a' then raise exception 'FAIL RJ-2: % %', x, pg_temp.who(r); end if;
  if pg_temp.rejoin(a, r, v_code) <> r::text or pg_temp.who(r) <> '1b,2a' then raise exception 'FAIL RJ-2: again'; end if;
  n := n + 1;

  -- ----- RJ-3: somebody who never had a seat gets nothing from a room ID, also with the right code and a free seat -----
  perform pg_temp.lose(r, a, b);
  if pg_temp.rejoin(c, r, v_code) <> 'ROOM_NOT_FOUND' or pg_temp.rejoin(c, gen_random_uuid(), v_code) <> 'ROOM_NOT_FOUND'
     or pg_temp.rejoin(c, null, v_code) <> 'ROOM_NOT_FOUND' or pg_temp.who(r) <> '1b' then raise exception 'FAIL RJ-3: %', pg_temp.who(r); end if;
  n := n + 1;

  -- ----- RJ-4: the rules of a normal join still apply: active elsewhere, and the seat taken (by a normal join) -----
  s := pg_temp.rpc(a, 'public.rps_create_private_room()'); r2 := (s->>'roomId')::uuid; v_code2 := s->>'joinCode';
  if pg_temp.rejoin(a, r, v_code) <> 'ALREADY_ACTIVE' then raise exception 'FAIL RJ-4: active elsewhere'; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, null)', r2));
  if pg_temp.enter(c, v_code) <> r::text then raise exception 'FAIL RJ-4: normal join'; end if;
  if pg_temp.rejoin(a, r, v_code) <> 'ROOM_FULL' or pg_temp.who(r) <> '1b,2c' then raise exception 'FAIL RJ-4: full (%)', pg_temp.who(r); end if;
  n := n + 1;

  -- ----- RJ-5: the original room is over: past its time but not settled yet, then closed -----
  perform pg_temp.lose(r, c, b);
  update public.rps_rooms set created_at = created_at - interval '2 min', expires_at = clock_timestamp() - interval '1 s' where id = r;
  if pg_temp.rejoin(a, r, v_code) <> 'ROOM_CLOSED' or pg_temp.who(r) <> '1b' then raise exception 'FAIL RJ-5: overdue'; end if;
  perform pg_temp.rpc(b, format('public.rps_sync_room(%L)', r));
  if (select status from public.rps_rooms where id = r) <> 'closed' or pg_temp.rejoin(a, r, v_code) <> 'ROOM_CLOSED' then raise exception 'FAIL RJ-5: closed'; end if;
  n := n + 1;

  -- ----- RJ-6: THE VULNERABILITY. The code now belongs to another player's open room with a free seat -----
  s := pg_temp.rpc(d, 'public.rps_create_private_room(''best_of_3'')'); r2 := (s->>'roomId')::uuid;
  update public.rps_rooms set join_code = v_code where id = r2;
  -- What the page sent before the fix, the code alone, takes the seat in the new room. Undone again.
  begin
    if pg_temp.enter(a, v_code) <> r2::text or pg_temp.who(r2) <> '1d,2a' then raise exception 'FAIL RJ-6: not reproduced'; end if;
    raise exception 'UNDO';
  exception when others then if sqlerrm <> 'UNDO' then raise; end if; end;
  v_before := (select to_jsonb(ro) from public.rps_rooms ro where ro.id = r2);
  x := pg_temp.rejoin(a, r, v_code);
  if x <> 'ROOM_CLOSED' then raise exception 'FAIL RJ-6: %', x; end if;
  -- Neither with the ID of the new room, nor for the member who still had the seat when the old room closed.
  if pg_temp.rejoin(a, r2, v_code) <> 'ROOM_NOT_FOUND' or pg_temp.rejoin(b, r, v_code) <> 'ROOM_CLOSED' then raise exception 'FAIL RJ-6: other ways in'; end if;
  if pg_temp.who(r2) <> '1d' or v_before <> (select to_jsonb(ro) from public.rps_rooms ro where ro.id = r2)
     or exists (select 1 from public.rps_matches m where m.source_room_id = r2) then raise exception 'FAIL RJ-6: the new room changed'; end if;
  n := n + 1;

  -- ----- RJ-7: a normal join of the new room works; a former seat in one open room opens no other room -----
  if pg_temp.enter(c, v_code) <> r2::text or pg_temp.who(r2) <> '1d,2c' then raise exception 'FAIL RJ-7: normal join'; end if;
  perform pg_temp.lose(r2, c, d);
  s := pg_temp.rpc(b, 'public.rps_create_private_room()');
  if pg_temp.rejoin(c, r2, s->>'joinCode') <> 'ROOM_CLOSED' or pg_temp.who((s->>'roomId')::uuid) <> '1b' then raise exception 'FAIL RJ-7: code of another room'; end if;
  if pg_temp.rejoin(c, r2, v_code) <> r2::text or pg_temp.who(r2) <> '1d,2c' then raise exception 'FAIL RJ-7: own room'; end if;
  n := n + 1;

  raise exception 'ALL ROOM REJOIN CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
