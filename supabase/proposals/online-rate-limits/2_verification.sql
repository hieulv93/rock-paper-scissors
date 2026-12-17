-- =====================================================================================================================
-- Verification of 1_migration.sql. Run by the PO only, after it, as one statement.
-- Executed on the shared Supabase project: PASS, 6 checks (docs/TEST_RECORD.md, DB-04).
--
-- Creates SYNTHETIC users, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so
-- everything rolls back. Real rooms, players and avatars are not touched.
--
--   Success →  ERROR: ALL ONLINE RATE LIMIT CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                       — also rolled back
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a7000000-0000-4000-8000-00000000007a';
  b constant uuid := 'b7000000-0000-4000-8000-00000000007b';
  c constant uuid := 'c7000000-0000-4000-8000-00000000007c';
  n integer := 0;
  s jsonb; v_code text; v_free text; v_room uuid; v_f text; v_rows integer;
begin
  set local lock_timeout = '4s';
  if to_regclass('public.rps_rate_limit_hits') is null then
    raise exception 'FAIL OL-0: the migration is not applied';
  end if;

  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;

  -- ----- OL-1: privileges and security settings -----
  foreach v_f in array array['rps_join_private_room(text)', 'rps_create_private_room(text)', 'rps_begin_avatar_upload()'] loop
    if not has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL OL-1: execute rights of %', v_f; end if;
  end loop;
  foreach v_f in array array['rps_join_private_room_unlimited(text)', 'rps_create_private_room_unlimited(text)', 'rps_begin_avatar_upload_unlimited()',
                             'rps_count_attempt(uuid,text,integer,interval)'] loop
    if has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL OL-1: a client role can execute %', v_f; end if;
  end loop;
  if has_table_privilege('authenticated', 'public.rps_rate_limit_hits', 'select, insert, update, delete')
     or has_table_privilege('anon', 'public.rps_rate_limit_hits', 'select, insert, update, delete')
     or not (select relrowsecurity from pg_class where oid = 'public.rps_rate_limit_hits'::regclass) then raise exception 'FAIL OL-1: table access'; end if;
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'rps\_%'
             and (p.proconfig is null or p.proconfig::text not like '%search_path=%')) then raise exception 'FAIL OL-1: search_path'; end if;
  n := n + 1;

  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-ol-a'), (b, 'poc-ol-b'), (c, 'poc-ol-c')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-ol-a'), (b, 'poc-ol-b'), (c, 'poc-ol-c')) x(id, k);
  perform pg_temp.rpc(x, 'public.rps_resolve_identity()') from unnest(array[a, b, c]) x;
  select lpad(g::text, 5, '0') into v_free from generate_series(0, 99999) g
  where not exists (select 1 from public.rps_rooms r where r.join_code = lpad(g::text, 5, '0')) limit 1;

  -- ----- OL-2: a room is created and joined as before; the same player again is not an attempt -----
  s := pg_temp.rpc(a, 'public.rps_create_private_room(''best_of_3'')'); v_code := s->>'joinCode'; v_room := (s->>'roomId')::uuid;
  if s->>'status' <> 'waiting' or s->>'matchFormat' <> 'best_of_3' then raise exception 'FAIL OL-2: create %', s; end if;
  if pg_temp.err(a, 'public.rps_create_private_room(''wrong'')') <> 'INVALID_MATCH_FORMAT' then raise exception 'FAIL OL-2: format'; end if;
  s := pg_temp.rpc(b, format('public.rps_join_private_room(%L)', v_code));
  if s->>'status' <> 'full' or s->>'viewerSeat' <> '2' or s ? 'error' then raise exception 'FAIL OL-2: join %', s; end if;
  for i in 1..12 loop
    if pg_temp.rpc(b, format('public.rps_join_private_room(%L)', v_code))->>'roomId' <> v_room::text then raise exception 'FAIL OL-2: joining again'; end if;
  end loop;
  select count(*) into v_rows from public.rps_rate_limit_hits h join public.rps_user_identities i using (rps_user_id) where i.auth_user_id = b;
  if v_rows <> 1 then raise exception 'FAIL OL-2: % attempts counted instead of 1', v_rows; end if;
  n := n + 1;

  -- ----- OL-3: refused codes are answers and stay counted; the 11th attempt is refused, also with a right code -----
  if pg_temp.rpc(c, format('public.rps_join_private_room(%L)', v_code))->>'error' <> 'ROOM_FULL' then raise exception 'FAIL OL-3: full room'; end if;
  if pg_temp.rpc(c, 'public.rps_join_private_room(''12'')')->>'error' <> 'INVALID_CODE' then raise exception 'FAIL OL-3: malformed code'; end if;
  for i in 3..10 loop
    if pg_temp.rpc(c, format('public.rps_join_private_room(%L)', v_free)) <> '{"error": "ROOM_NOT_FOUND"}' then raise exception 'FAIL OL-3: attempt %', i; end if;
  end loop;
  if pg_temp.err(c, format('public.rps_join_private_room(%L)', v_free)) <> 'RATE_LIMITED'
     or pg_temp.err(c, format('public.rps_join_private_room(%L)', v_code)) <> 'RATE_LIMITED' then raise exception 'FAIL OL-3: not refused'; end if;
  n := n + 1;

  -- ----- OL-4: the limited player can still create a room, the others are not affected, and a minute later it is over -----
  s := pg_temp.rpc(c, 'public.rps_create_private_room()');
  if s->>'status' <> 'waiting' then raise exception 'FAIL OL-4: create %', s; end if;
  perform pg_temp.rpc(c, format('public.rps_leave_room_checked(%L, null)', s->>'roomId'));
  if pg_temp.rpc(b, format('public.rps_join_private_room(%L)', v_free))->>'error' <> 'ROOM_NOT_FOUND' then raise exception 'FAIL OL-4: another player'; end if;
  update public.rps_rate_limit_hits set created_at = created_at - interval '61 seconds' where action = 'join_room'
    and rps_user_id = (select rps_user_id from public.rps_user_identities where auth_user_id = c);
  if pg_temp.rpc(c, format('public.rps_join_private_room(%L)', v_free))->>'error' <> 'ROOM_NOT_FOUND' then raise exception 'FAIL OL-4: after a minute'; end if;
  select count(*) into v_rows from public.rps_rate_limit_hits h join public.rps_user_identities i using (rps_user_id) where i.auth_user_id = c and h.action = 'join_room';
  if v_rows <> 1 then raise exception 'FAIL OL-4: outdated attempts are kept'; end if;
  n := n + 1;

  -- ----- OL-5: ten rooms in a minute, the next one is refused and not stored -----
  for i in 2..10 loop
    s := pg_temp.rpc(c, 'public.rps_create_private_room()');
    perform pg_temp.rpc(c, format('public.rps_leave_room_checked(%L, null)', s->>'roomId'));
  end loop;
  if pg_temp.err(c, 'public.rps_create_private_room()') <> 'RATE_LIMITED' then raise exception 'FAIL OL-5: the 11th room'; end if;
  if (select count(*) from public.rps_rooms r join public.rps_user_identities i on i.rps_user_id = r.created_by where i.auth_user_id = c) <> 10 then
    raise exception 'FAIL OL-5: rooms stored'; end if;
  n := n + 1;

  -- ----- OL-6: ten avatar uploads in an hour -----
  for i in 1..10 loop
    if pg_temp.rpc(c, 'public.rps_begin_avatar_upload()')->>'objectName' not like 'v1/%' then raise exception 'FAIL OL-6: upload %', i; end if;
  end loop;
  if pg_temp.err(c, 'public.rps_begin_avatar_upload()') <> 'RATE_LIMITED' then raise exception 'FAIL OL-6: the 11th upload'; end if;
  if pg_temp.err(gen_random_uuid(), 'public.rps_join_private_room(''12345'')') <> 'IDENTITY_NOT_MAPPED' then raise exception 'FAIL OL-6: unknown user'; end if;
  n := n + 1;

  raise exception 'ALL ONLINE RATE LIMIT CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
