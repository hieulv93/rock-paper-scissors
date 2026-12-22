-- =====================================================================================================================
-- RPS ARENA POC — WS-01/WS-02 database verification (non-production `rps-arena-dev` only)
--
-- Run AFTER the migration, in the Supabase SQL Editor, as one statement. It creates SYNTHETIC auth users/identities,
-- impersonates them with `role` + `request.jwt.claims` (exactly what PostgREST does per request), checks every rule,
-- and ALWAYS ends by raising an exception, so the whole block rolls back and nothing persists.
--
--   Success →  ERROR: ALL WS-01/WS-02 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                         — also rolled back
--
-- Requires the identity guard (20261227010000_identity_cross_provider_guard.sql) installed and enabled; the script
-- stops (PRE) otherwise. The guard makes a cross-provider auth user impossible, so the script never creates one and
-- uses NO bypass: no session_replication_role, no disabled trigger, no role or grant change. It runs under the
-- non-superuser SQL Editor role `postgres` of Supabase Hosted.
-- Every simulated automatic cross-provider link is instead ATTEMPTED and must be rejected by the guard
-- (CROSS_PROVIDER_IDENTITY_BLOCKED, nothing written, the user keeps working). The RPC defence in depth behind the guard
-- (unrecorded identity, several identities at first login, missing mapped identity, two RPS users) is still exercised,
-- with states the guard legitimately allows: a second identity of the SAME provider, or a mapping row whose identity is
-- absent. Not executable under the guard (no state can reach the RPCs): the cross-provider variants of those cases.
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-google-a      creates a room; an automatic Facebook link onto A is attempted (PD-12, guard), then
--                                an unrecorded second Google identity poc-google-a2 is attached (RPC rejects)
--   B  google  poc-google-b      joins A's room
--   C  google  poc-google-c      third user / non-member
--   E  google  poc-google-e      mapped user; an EMAIL identity link is attempted (H2, guard), then an unrecorded
--                                second Google identity poc-google-e2 is attached (RPC rejects)
--   F  google x2                 never-mapped user carrying two Google identities (H2 first login: nothing created);
--                                an EMAIL identity on F is attempted (guard)
--   G  email only                email/password-only user (H2: never mapped)
--   M  google  poc-google-m      mapped user whose identity row then disappears / is unreadable (M1: fail closed)
--   K  google  poc-google-k      mapped user; a second identity (facebook) is attempted (guard), then a recorded
--                                facebook mapping without any identity row is added (M1: resolve must reject)
--   Q  google x2                 mapped user whose two mappings (poc-google-q, poc-google-q2) point to two different
--                                RPS User IDs (inconsistent state: rps_current_user_id must fail closed)
--
-- Synthetic rows are inserted into auth.users / auth.identities, and auth.identities rows of the synthetic users only
-- are updated (POC-05, provider_id only) and deleted (M1). Everything is rolled back by the final RAISE; existing data
-- is never touched.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a0000000-0000-4000-8000-00000000000a';
  b constant uuid := 'b0000000-0000-4000-8000-00000000000b';
  c constant uuid := 'c0000000-0000-4000-8000-00000000000c';
  e constant uuid := 'e0000000-0000-4000-8000-00000000000e';
  f constant uuid := 'f0000000-0000-4000-8000-00000000000f';
  g constant uuid := '10000000-0000-4000-8000-000000000010';
  m constant uuid := '20000000-0000-4000-8000-000000000020';
  k constant uuid := '30000000-0000-4000-8000-000000000030';
  q constant uuid := '40000000-0000-4000-8000-000000000040';
  n integer := 0;
  rps_a uuid; rps_a_again uuid; rps_b uuid; rps_c uuid; rps_e uuid; rps_m uuid; rps_k uuid; rps_q uuid; rps_q_other uuid;
  room jsonb; room_b jsonb; state_a jsonb; state_b jsonb;
  v_count integer;
  v_rps_users_before integer;
  v_text text;
  v_table text;
  v_rps_tables constant text[] := array['rps_users', 'rps_user_identities', 'rps_rooms', 'rps_room_members'];
  -- Approved RPS-owned columns that match %name% / %avatar% (WS-07A.1 profile, WS-07A.2 avatar storage keys).
  v_profile_columns constant text[] := array['rps_avatar_objects.object_name', 'rps_users.avatar_path', 'rps_users.display_name'];
  v_guard_rejected constant text := 'P0001:CROSS_PROVIDER_IDENTITY_BLOCKED';
begin
  -- ----- PRE: the identity guard is installed, enabled, bound to its function, with the expected scope -----
  if not exists (
    select 1
    from pg_trigger t
    where t.tgrelid = 'auth.identities'::regclass
      and t.tgname = 'rps_identity_cross_provider_guard'
      and not t.tgisinternal
      and t.tgenabled = 'O'
      and t.tgfoid = to_regprocedure('public.rps_identity_cross_provider_guard()')
      and pg_get_triggerdef(t.oid) like '%BEFORE INSERT OR UPDATE OF user_id, provider ON auth.identities FOR EACH ROW%'
  ) then
    raise exception 'FAIL PRE: identity guard rps_identity_cross_provider_guard not installed/enabled as expected';
  end if;
  if current_setting('session_replication_role') <> 'origin' then
    raise exception 'FAIL PRE: session_replication_role is %, expected origin', current_setting('session_replication_role');
  end if;
  n := n + 1;

  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-c@example.invalid', '{}', '{}', now(), now()),
    (e, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-e@example.invalid', '{}', '{}', now(), now()),
    (f, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-f@example.invalid', '{}', '{}', now(), now()),
    (g, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-g@example.invalid', '{}', '{}', now(), now()),
    (m, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-m@example.invalid', '{}', '{}', now(), now()),
    (k, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-k@example.invalid', '{}', '{}', now(), now()),
    (q, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-q@example.invalid', '{}', '{}', now(), now());

  -- Email identities follow Supabase's shape: provider 'email', provider_id = auth user id, identity_data.sub = same.
  -- Every auth user holds identities of ONE provider only (the guard allows nothing else). F holds two Google
  -- identities: the guard permits a second identity of the same provider (inserted in the same statement, the second
  -- row's check sees the first).
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-google-a', a, '{"sub":"poc-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-b', b, '{"sub":"poc-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-c', c, '{"sub":"poc-google-c"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-e', e, '{"sub":"poc-google-e"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-f', f, '{"sub":"poc-google-f"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-f2', f, '{"sub":"poc-google-f2"}', 'google', now(), now(), now()),
    (gen_random_uuid(), g::text, g, jsonb_build_object('sub', g::text, 'email', 'poc-g@example.invalid'), 'email', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-m', m, '{"sub":"poc-google-m"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-k', k, '{"sub":"poc-google-k"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-google-q', q, '{"sub":"poc-google-q"}', 'google', now(), now(), now());
  select count(*) into v_count from auth.identities where user_id in (a, b, c, e, f, g, m, k, q);
  if v_count <> 10 then raise exception 'FAIL GUARD-0: guard rejected single-provider identities (% of 10 stored)', v_count; end if;
  n := n + 1;

  -- ----- POC-02: first Google login creates a stable RPS User ID; returning login resolves to the same ID -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_a := public.rps_resolve_identity();
  rps_a_again := public.rps_resolve_identity();
  execute 'reset role';
  if rps_a is null or rps_a <> rps_a_again then raise exception 'FAIL POC-02: returning login changed RPS User ID'; end if;
  if rps_a = a then raise exception 'FAIL POC-02: RPS User ID equals auth user id (identities not separated)'; end if;
  n := n + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_b := public.rps_resolve_identity();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_c := public.rps_resolve_identity();
  execute 'reset role';
  if rps_b = rps_a or rps_c = rps_a or rps_c = rps_b then raise exception 'FAIL POC-02: distinct users share an RPS User ID'; end if;
  n := n + 1;

  -- ----- Identity mapping stores no email / provider profile data -----
  -- WS-07A added RPS-owned profile columns (Display Name, avatar storage key). They are never copied from a provider:
  -- the name is the generated default or a player-chosen canonical name (CHECK), the avatar path can only reference
  -- the player's own uploaded object (FK; object keys are v1/<uuid>). So: no email column anywhere, the mapping table
  -- keeps exactly its identity columns, and any other %name% / %avatar% column must be one of the approved ones.
  select count(*) into v_count
  from information_schema.columns
  where table_schema = 'public' and table_name like 'rps\_%' and column_name ilike '%email%';
  if v_count <> 0 then raise exception 'FAIL WS-01: public RPS tables contain an email column'; end if;
  select string_agg(column_name::text, ',' order by column_name) into v_text
  from information_schema.columns
  where table_schema = 'public' and table_name = 'rps_user_identities';
  if v_text is distinct from 'auth_user_id,id,link_method,linked_at,provider,provider_subject,rps_user_id' then
    raise exception 'FAIL WS-01: identity mapping columns changed (%)', v_text;
  end if;
  select string_agg(table_name || '.' || column_name, ', ' order by table_name, column_name) into v_text
  from information_schema.columns
  where table_schema = 'public' and table_name like 'rps\_%' and column_name ilike any (array['%name%', '%avatar%'])
    and (table_name || '.' || column_name) <> all (v_profile_columns);
  if v_text is not null then raise exception 'FAIL WS-01: unapproved name/avatar columns in public RPS tables: %', v_text; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.rps_users'::regclass and conname = 'rps_users_display_name_check' and contype = 'c')
     or not exists (select 1 from pg_constraint where conrelid = 'public.rps_users'::regclass and conname = 'rps_users_avatar_object_fkey' and contype = 'f')
     or not exists (select 1 from pg_constraint where conrelid = 'public.rps_avatar_objects'::regclass and contype = 'c'
                    and pg_get_constraintdef(oid) like '%object_name ~ ''^v1/%') then
    raise exception 'FAIL WS-01: profile columns lost their RPS-owned constraints (name CHECK, avatar FK, object key format)';
  end if;
  n := n + 1;

  -- ----- POC-05: provider subject is unique; a second mapping of the same subject is rejected -----
  begin
    insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method)
    values (rps_b, 'google', 'poc-google-a', b, 'explicit_link');
    raise exception 'FAIL POC-05: duplicate provider subject accepted';
  exception when unique_violation then null;
  end;
  select count(*) into v_count from public.rps_user_identities where provider_subject = 'poc-google-a' and rps_user_id = rps_a;
  if v_count <> 1 then raise exception 'FAIL POC-05: original mapping was mutated'; end if;
  n := n + 1;

  -- ----- WS-02 POC-07: A creates a private room; B joins as the second participant -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room();
  execute 'reset role';
  if room->>'status' <> 'waiting' or (room->>'viewerSeat')::int <> 1 or jsonb_array_length(room->'members') <> 1 then
    raise exception 'FAIL POC-07: unexpected new room state %', room;
  end if;
  n := n + 1;

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  room_b := public.rps_join_private_room(lower(room->>'joinCode'));
  -- Re-joining is idempotent and does not change state.
  if public.rps_join_private_room(room->>'joinCode')->>'stateVersion' <> room_b->>'stateVersion' then
    raise exception 'FAIL POC-07: re-join changed state';
  end if;
  execute 'reset role';
  if room_b->>'status' <> 'full' or (room_b->>'viewerSeat')::int <> 2 or jsonb_array_length(room_b->'members') <> 2 then
    raise exception 'FAIL POC-07: unexpected joined room state %', room_b;
  end if;
  n := n + 1;

  -- ----- Both members read the same persisted state -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  state_a := public.rps_get_room_state((room->>'roomId')::uuid);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  state_b := public.rps_get_room_state((room->>'roomId')::uuid);
  execute 'reset role';
  if state_a->'status' <> state_b->'status' or state_a->'stateVersion' <> state_b->'stateVersion'
     or state_a->'joinCode' <> state_b->'joinCode' or (state_a->>'viewerSeat') = (state_b->>'viewerSeat') then
    raise exception 'FAIL WS-02: members see inconsistent state';
  end if;
  if state_a::text like '%' || rps_b::text || '%' or state_b::text like '%' || rps_a::text || '%' then
    raise exception 'FAIL WS-02: room state leaks the opponent RPS User ID';
  end if;
  n := n + 1;

  -- ----- H1: a room MEMBER cannot read any RPS table directly, so cannot obtain the opponent's RPS User ID -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  foreach v_table in array v_rps_tables loop
    begin
      execute format('select count(*) from public.%I', v_table) into v_count;
      v_text := 'readable';
    exception when others then
      v_text := sqlstate;
    end;
    if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL H1: member can read table % (%)', v_table, v_text; end if;
  end loop;
  -- Opponent (seat 1 = A) RPS User ID through room membership rows.
  begin
    execute format('select rps_user_id::text from public.rps_room_members where room_id = %L and seat = 1', room->>'roomId')
      into v_text;
    v_text := 'readable:' || coalesce(v_text, 'null');
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL H1: member read opponent RPS User ID via rps_room_members (%)', v_text; end if;
  -- Room creator (= opponent) RPS User ID through the room row.
  begin
    execute format('select created_by::text from public.rps_rooms where id = %L', room->>'roomId') into v_text;
    v_text := 'readable:' || coalesce(v_text, 'null');
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL H1: member read creator RPS User ID via rps_rooms (%)', v_text; end if;
  -- Access through the member-checked function is preserved.
  if public.rps_get_room_state((room->>'roomId')::uuid)->>'roomId' <> room->>'roomId' then
    execute 'reset role'; raise exception 'FAIL H1: member lost room access through rps_get_room_state';
  end if;
  execute 'reset role';
  n := n + 1;

  -- ----- Internal helper rps_is_room_member is not callable by an authenticated client (even a member) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_is_room_member((room->>'roomId')::uuid);
    v_text := 'callable';
  exception when others then
    v_text := sqlstate;
  end;
  execute 'reset role';
  if v_text <> '42501' then raise exception 'FAIL WS-02: rps_is_room_member callable by authenticated (%)', v_text; end if;
  n := n + 1;

  -- ----- POC-08: third user cannot join a full room, read it, or read its rows directly -----
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  -- A refusal is either raised (migrations only) or, with the approved room-code rate limit (Hosted), answered as
  -- {"error": "ROOM_FULL"} so the attempt stays counted. Either way it must be ROOM_FULL and give no seat.
  begin
    v_text := coalesce(public.rps_join_private_room(room->>'joinCode')->>'error', 'joined');
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'ROOM_FULL' then execute 'reset role'; raise exception 'FAIL POC-08 third join: %', v_text; end if;
  execute 'reset role';
  select count(*) into v_count from public.rps_room_members where room_id = (room->>'roomId')::uuid;
  if v_count <> 2 or exists (select 1 from public.rps_room_members where rps_user_id = rps_c) then
    raise exception 'FAIL POC-08 third join: membership changed (% members)', v_count;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_room_state((room->>'roomId')::uuid);
    raise exception 'expected ROOM_NOT_FOUND';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'ROOM_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL POC-08 non-member read: %', v_text; end if;
  -- H1: direct table reads are denied outright (no grant), not merely filtered to zero rows.
  foreach v_table in array v_rps_tables loop
    begin
      execute format('select count(*) from public.%I', v_table) into v_count;
      v_text := 'readable';
    exception when others then
      v_text := sqlstate;
    end;
    if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL POC-08/H1: non-member can read table % (%)', v_table, v_text; end if;
  end loop;
  begin
    insert into public.rps_room_members (room_id, rps_user_id, seat) values ((room->>'roomId')::uuid, rps_c, 2);
    raise exception 'expected insufficient_privilege';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL POC-09: direct seat insert not denied (%)', v_text; end if;
  execute 'reset role';
  n := n + 1;

  -- ----- POC-08: guest (anon) is denied -----
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_get_room_state((room->>'roomId')::uuid);
    raise exception 'expected insufficient_privilege';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL POC-08 guest read: %', v_text; end if;
  begin
    perform public.rps_create_private_room();
    raise exception 'expected insufficient_privilege';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL POC-08 guest create: %', v_text; end if;
  foreach v_table in array v_rps_tables loop
    begin
      execute format('select count(*) from public.%I', v_table) into v_count;
      v_text := 'readable';
    exception when others then
      v_text := sqlstate;
    end;
    if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL POC-08 guest table read % (%)', v_table, v_text; end if;
  end loop;
  execute 'reset role';
  n := n + 1;

  -- ----- POC-03 / PD-12 (guard layer): Supabase automatic same-email linking of a Facebook identity onto Google user A
  --       is rejected at the source; nothing is written and A keeps its RPS User ID and room access -----
  begin
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), 'poc-facebook-d', a, '{"sub":"poc-facebook-d"}', 'facebook', now(), now(), now());
    v_text := 'inserted';
  exception when others then
    v_text := sqlstate || ':' || sqlerrm;
  end;
  if v_text <> v_guard_rejected then raise exception 'FAIL GUARD-1: cross-provider link onto A not rejected (%)', v_text; end if;
  select count(*) into v_count from auth.identities where user_id = a or provider_id = 'poc-facebook-d';
  if v_count <> 1 then raise exception 'FAIL GUARD-1: rejected link left identity rows (% on A)', v_count; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.rps_resolve_identity() is distinct from rps_a or public.rps_current_user_id() is distinct from rps_a
     or public.rps_get_room_state((room->>'roomId')::uuid)->>'roomId' is distinct from room->>'roomId' then
    execute 'reset role'; raise exception 'FAIL GUARD-1: A lost its RPS user or room access after the rejected link';
  end if;
  execute 'reset role';
  n := n + 1;

  -- ----- POC-03 / PD-12 (RPC layer, defence in depth): an identity attached to A without explicit RPS link is
  --       rejected; A's mapping is not changed and no merge happens. Under the guard the unrecorded identity can only
  --       be of A's own provider (a second Google subject); the rule checked is provider-independent. -----
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), 'poc-google-a2', a, '{"sub":"poc-google-a2"}', 'google', now(), now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    raise exception 'expected UNLINKED_IDENTITY';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'UNLINKED_IDENTITY' then execute 'reset role'; raise exception 'FAIL POC-03: implicit link accepted (%)', v_text; end if;
  if public.rps_current_user_id() is not null then execute 'reset role'; raise exception 'FAIL POC-03: implicitly linked session still resolves an RPS user'; end if;
  begin
    perform public.rps_get_room_state((room->>'roomId')::uuid);
    raise exception 'expected IDENTITY_NOT_MAPPED';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'IDENTITY_NOT_MAPPED' then raise exception 'FAIL POC-03: implicitly linked session kept room access (%)', v_text; end if;
  select count(*) into v_count from public.rps_user_identities where provider_subject in ('poc-facebook-d', 'poc-google-a2');
  if v_count <> 0 then raise exception 'FAIL POC-03: implicit identity was mapped'; end if;
  select count(*) into v_count from public.rps_user_identities where rps_user_id = rps_a;
  if v_count <> 1 then raise exception 'FAIL POC-03: A mapping mutated'; end if;
  n := n + 1;

  -- ----- POC-05: collision — a subject already mapped via another auth user is rejected without reassignment -----
  -- Simulate C's auth user presenting B's provider subject (provider-side subject reuse or tampering). auth.identities
  -- forbids duplicate (provider, provider_id), so B's row is renamed first; B's RPS mapping is left untouched.
  update auth.identities set provider_id = 'poc-google-b-shadow' where user_id = b and provider = 'google';
  update auth.identities set provider_id = 'poc-google-b' where user_id = c and provider = 'google';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    raise exception 'expected IDENTITY_COLLISION';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'IDENTITY_COLLISION' then raise exception 'FAIL POC-05: collision not rejected (%)', v_text; end if;
  select count(*) into v_count from public.rps_user_identities where provider_subject = 'poc-google-b' and rps_user_id = rps_b and auth_user_id = b;
  if v_count <> 1 then raise exception 'FAIL POC-05: collision reassigned the mapping'; end if;
  n := n + 1;

  -- ----- H2 / PD-12 (guard layer): an EMAIL identity auto-linked onto a mapped Google user is rejected at the source
  --       (not only google/facebook); E keeps resolving to its RPS user -----
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_e := public.rps_resolve_identity();
  if public.rps_current_user_id() is distinct from rps_e then
    execute 'reset role'; raise exception 'FAIL H2: mapped Google user E does not resolve before the email link';
  end if;
  execute 'reset role';
  begin
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), e::text, e, jsonb_build_object('sub', e::text, 'email', 'poc-e@example.invalid'), 'email', now(), now(), now());
    v_text := 'inserted';
  exception when others then
    v_text := sqlstate || ':' || sqlerrm;
  end;
  if v_text <> v_guard_rejected then raise exception 'FAIL GUARD-2: email identity link onto E not rejected (%)', v_text; end if;
  select count(*) into v_count from auth.identities where user_id = e;
  if v_count <> 1 then raise exception 'FAIL GUARD-2: rejected email link left identity rows (% on E)', v_count; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.rps_resolve_identity() is distinct from rps_e or public.rps_current_user_id() is distinct from rps_e then
    execute 'reset role'; raise exception 'FAIL GUARD-2: E lost its RPS user after the rejected email link';
  end if;
  execute 'reset role';
  n := n + 1;

  -- ----- H2 / PD-12 (RPC layer, defence in depth): an unrecorded identity on a mapped user is rejected. Under the guard
  --       it can only be of E's own provider (a second Google subject); the email variant is not executable. -----
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), 'poc-google-e2', e, '{"sub":"poc-google-e2"}', 'google', now(), now(), now());
  select count(*) into v_rps_users_before from public.rps_users;
  perform set_config('request.jwt.claims', json_build_object('sub', e, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'UNLINKED_IDENTITY' then execute 'reset role'; raise exception 'FAIL H2: unrecorded identity link accepted (%)', v_text; end if;
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL H2: session with an unmapped identity still resolves an RPS user';
  end if;
  begin
    perform public.rps_create_private_room();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'IDENTITY_NOT_MAPPED' then raise exception 'FAIL H2: session with an unrecorded identity can still create rooms (%)', v_text; end if;
  select count(*) into v_count from public.rps_user_identities where auth_user_id = e;
  if v_count <> 1 then raise exception 'FAIL H2: E mapping changed (% rows)', v_count; end if;
  select count(*) into v_count from public.rps_user_identities where rps_user_id = rps_e and provider = 'google' and provider_subject = 'poc-google-e';
  if v_count <> 1 then raise exception 'FAIL H2: E original mapping mutated'; end if;
  select count(*) into v_count from public.rps_users;
  if v_count <> v_rps_users_before then raise exception 'FAIL H2: rejection created RPS users'; end if;
  n := n + 1;

  -- ----- H2 / PD-12 (guard layer): an EMAIL identity cannot be added to never-mapped Google user F either -----
  begin
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), f::text, f, jsonb_build_object('sub', f::text, 'email', 'poc-f@example.invalid'), 'email', now(), now(), now());
    v_text := 'inserted';
  exception when others then
    v_text := sqlstate || ':' || sqlerrm;
  end;
  if v_text <> v_guard_rejected then raise exception 'FAIL GUARD-3: email identity link onto F not rejected (%)', v_text; end if;
  select count(*) into v_count from auth.identities where user_id = f and provider = 'email';
  if v_count <> 0 then raise exception 'FAIL GUARD-3: rejected email link left an identity row on F'; end if;
  n := n + 1;

  -- ----- H2 / PD-12 (RPC layer): first login of an auth user already carrying several identities creates nothing.
  --       Under the guard they are two Google identities; the email + google variant is not executable. -----
  select count(*) into v_rps_users_before from public.rps_users;
  perform set_config('request.jwt.claims', json_build_object('sub', f, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_COLLISION' then execute 'reset role'; raise exception 'FAIL H2: first login with two identities accepted (%)', v_text; end if;
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL H2: session with two unmapped identities resolves an RPS user';
  end if;
  execute 'reset role';
  select count(*) into v_count from public.rps_user_identities where auth_user_id = f or provider_subject in ('poc-google-f', 'poc-google-f2');
  if v_count <> 0 then raise exception 'FAIL H2: first login with two identities created a mapping'; end if;
  select count(*) into v_count from public.rps_users;
  if v_count <> v_rps_users_before then raise exception 'FAIL H2: first login with two identities created an RPS user'; end if;
  n := n + 1;

  -- ----- H2: an email-only user is never mapped -----
  perform set_config('request.jwt.claims', json_build_object('sub', g, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'UNSUPPORTED_PROVIDER' then execute 'reset role'; raise exception 'FAIL H2: email-only login accepted (%)', v_text; end if;
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL H2: email-only session resolves an RPS user';
  end if;
  execute 'reset role';
  select count(*) into v_count from public.rps_user_identities where auth_user_id = g;
  if v_count <> 0 then raise exception 'FAIL H2: email-only user was mapped'; end if;
  n := n + 1;

  -- ----- M1: a mapped identity that is missing / unreadable in auth.identities fails closed -----
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_m := public.rps_resolve_identity();
  if public.rps_current_user_id() is distinct from rps_m then
    execute 'reset role'; raise exception 'FAIL M1: mapped Google user M does not resolve before identity removal';
  end if;
  execute 'reset role';
  -- Simulates an identity row the definer can no longer see (removed, or hidden by a privilege/RLS change).
  delete from auth.identities where user_id = m and provider = 'google' and provider_id = 'poc-google-m';
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL M1: session resolves an RPS user without a verifiable auth identity';
  end if;
  begin
    perform public.rps_create_private_room();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL M1: unverifiable identity can create rooms (%)', v_text; end if;
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'UNSUPPORTED_PROVIDER' then raise exception 'FAIL M1: resolve accepted a user with no readable identity (%)', v_text; end if;
  select count(*) into v_count from public.rps_user_identities where auth_user_id = m and rps_user_id = rps_m;
  if v_count <> 1 then raise exception 'FAIL M1: M mapping was changed'; end if;
  n := n + 1;

  -- ----- M1: resolve rejects a user with two mapped identities when one identity row is missing -----
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_k := public.rps_resolve_identity();
  execute 'reset role';
  -- The guard rejects a Facebook identity on K's auth user (an explicit cross-provider link is not supported in the
  -- POC), so the intermediate state "two verified mapped identities of two providers" is not executable.
  begin
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), 'poc-facebook-k', k, '{"sub":"poc-facebook-k"}', 'facebook', now(), now(), now());
    v_text := 'inserted';
  exception when others then
    v_text := sqlstate || ':' || sqlerrm;
  end;
  if v_text <> v_guard_rejected then raise exception 'FAIL GUARD-4: second-provider identity on K not rejected (%)', v_text; end if;
  -- The state under test is reached directly (as postgres): K's recorded facebook mapping whose identity row is
  -- missing / unreadable, while the google identity remains and is still mapped. No auth.identities row is written.
  insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method)
  values (rps_k, 'facebook', 'poc-facebook-k', k, 'explicit_link');
  select count(*) into v_count from auth.identities where user_id = k;
  if v_count <> 1 then raise exception 'FAIL M1: K must hold only its google identity (% rows)', v_count; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', k, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL M1: resolve accepted an unverifiable mapping (%)', v_text; end if;
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL M1: session with an unverifiable mapping resolves an RPS user';
  end if;
  execute 'reset role';
  select count(*) into v_count
  from public.rps_user_identities
  where auth_user_id = k and rps_user_id = rps_k
    and ((provider = 'google' and provider_subject = 'poc-google-k')
      or (provider = 'facebook' and provider_subject = 'poc-facebook-k'));
  if v_count <> 2 then raise exception 'FAIL M1: K mappings were changed (% of 2 intact)', v_count; end if;
  select count(*) into v_count from public.rps_user_identities where auth_user_id = k;
  if v_count <> 2 then raise exception 'FAIL M1: K mapping row count changed (%)', v_count; end if;
  n := n + 1;

  -- ----- Integrity: mappings of one auth user pointing to two different RPS User IDs fail closed -----
  perform set_config('request.jwt.claims', json_build_object('sub', q, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  rps_q := public.rps_resolve_identity();
  if public.rps_current_user_id() is distinct from rps_q then
    execute 'reset role'; raise exception 'FAIL INTEGRITY: mapped Google user Q does not resolve before the inconsistency';
  end if;
  execute 'reset role';
  -- Inconsistent state (as postgres): a second, verified identity on Q mapped to a DIFFERENT RPS user. Both identities
  -- exist in auth.identities and both are mapped, so only the single-RPS-user rule can reject this session. The second
  -- identity is of Q's own provider (google), which the guard permits; the rule checked is provider-independent.
  insert into public.rps_users default values returning id into rps_q_other;
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), 'poc-google-q2', q, '{"sub":"poc-google-q2"}', 'google', now(), now(), now());
  insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method)
  values (rps_q_other, 'google', 'poc-google-q2', q, 'explicit_link');
  perform set_config('request.jwt.claims', json_build_object('sub', q, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.rps_current_user_id() is not null then
    execute 'reset role'; raise exception 'FAIL INTEGRITY: session with mappings to two RPS users resolves an RPS user';
  end if;
  begin
    perform public.rps_create_private_room();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL INTEGRITY: inconsistent session can create rooms (%)', v_text; end if;
  begin
    perform public.rps_resolve_identity();
    v_text := 'accepted';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'IDENTITY_COLLISION' then raise exception 'FAIL INTEGRITY: resolve accepted mappings to two RPS users (%)', v_text; end if;
  select count(*) into v_count
  from public.rps_user_identities
  where auth_user_id = q
    and ((provider = 'google' and provider_subject = 'poc-google-q' and rps_user_id = rps_q)
      or (provider = 'google' and provider_subject = 'poc-google-q2' and rps_user_id = rps_q_other));
  if v_count <> 2 then raise exception 'FAIL INTEGRITY: Q mappings were modified or reassigned (% of 2 intact)', v_count; end if;
  select count(*) into v_count from public.rps_user_identities where auth_user_id = q;
  if v_count <> 2 then raise exception 'FAIL INTEGRITY: Q mapping row count changed (%)', v_count; end if;
  n := n + 1;

  raise exception 'ALL WS-01/WS-02 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
