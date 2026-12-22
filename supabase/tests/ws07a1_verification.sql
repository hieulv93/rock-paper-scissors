-- =====================================================================================================================
-- RPS ARENA - WS-07A.1 Player Profile (Database Profile Foundation) database verification
--
-- Run AFTER all migrations up to and including 20261214000000_ws07a1_profile_foundation.sql, in the Supabase SQL
-- Editor, as ONE complete script (BEGIN ... DO ... ROLLBACK), only once the migration is approved and applied. It
-- creates SYNTHETIC auth users/identities and impersonates them with `role` + `request.jwt.claims` (what PostgREST does
-- per request). Nothing is ever committed: no player, profile, room or identity data persists and existing data is
-- untouched (WS07A1-14 proves it inside the run).
--
--   Success -> no error; NOTICE: ALL WS-07A.1 DATABASE CHECKS PASSED (n checks) - rolling back synthetic data
--              then the final ROLLBACK discards every synthetic record.
--   Failure -> ERROR: FAIL <test id>: <reason>. The error aborts the transaction; the statements after the DO block
--              (including ROLLBACK) are skipped and nothing is committed. If the editor reports "current transaction
--              is aborted" on a later query, run `rollback;` once.
--
-- v_strict_backfill: TRUE only right after applying the WS-07A.1 migration on a fresh project (every pre-existing
-- player must still hold the default name). FALSE (default) once real players can rename themselves, as on Hosted;
-- then every name must still be valid, and a non-default name must come from a later profile update (updated_at after
-- created_at: no player is ever created with a custom name).
-- Avatars: once WS-07A.2 is installed (public.rps_avatar_objects exists) players may hold an avatar; every non-NULL
-- avatar_path must then be the player's own CURRENT avatar object. Before WS-07A.2 every avatar_path must be NULL.
--
-- Identity guard (20261227010000): required (WS07A1-0 stops otherwise). WS07A1-11 attempts a cross-provider automatic
-- link and expects the guard to reject it; the RPC rejection behind the guard is exercised with a second identity of
-- the same provider, which the guard permits. No bypass of any kind (no session_replication_role, no disabled
-- trigger): the script runs under the non-superuser SQL Editor role `postgres` of Supabase Hosted.
--
-- WS07A1-V uses the SAME 43 Display Name vectors as tests/unit/online-profile.test.ts (SHARED_VECTORS); keep both lists
-- synchronized. Non-ASCII characters are written as U&'...' escapes. Lone UTF-16 surrogates (R1) and U+0000 cannot
-- exist in PostgreSQL text, so they are covered by the TypeScript tests only.
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws07a1-google-a   mapped player; renames themself
--   B  google  poc-ws07a1-google-b   mapped player; second player (duplicates, cross-user, room)
--   C  google  poc-ws07a1-google-c   signed in but never resolved: unmapped
--   D  google  poc-ws07a1-google-d   mapped; an email identity link is attempted (guard rejects), then an unrecorded
--                                    second Google identity poc-ws07a1-google-d2 is attached (PD-12: RPCs reject)
-- =====================================================================================================================
begin;

do $verify$
declare
  a constant uuid := 'a7000000-0000-4000-8000-00000000007a';
  b constant uuid := 'b7000000-0000-4000-8000-00000000007b';
  c constant uuid := 'c7000000-0000-4000-8000-00000000007c';
  d constant uuid := 'd7000000-0000-4000-8000-00000000007d';
  v_strict_backfill constant boolean := false;
  v_vector_count constant integer := 43;
  n integer := 0;
  rps_a uuid; rps_a_again uuid; rps_b uuid; rps_d uuid; v_new uuid;
  v_labels text[]; v_inputs text[]; v_expected text[];
  v_i integer; v_canon text; v_result text; v_text text; v_count integer;
  v_profile jsonb; v_before jsonb; v_after jsonb; v_map_before jsonb; v_map_after jsonb; room jsonb; st jsonb;
  v_users_before text; v_users_after text; v_ids_before text; v_ids_after text;
  v_fn record;
  v_vietnamese constant text := U&'Vi\1EC7t Nam';
begin
  -- ----- WS07A1-0: schema, trigger, constraint and function configuration -----
  select count(*) into v_count
  from information_schema.columns
  where table_schema = 'public' and table_name = 'rps_users'
    and ((column_name = 'display_name' and data_type = 'text' and is_nullable = 'NO')
      or (column_name = 'avatar_path' and data_type = 'text' and is_nullable = 'YES')
      or (column_name = 'updated_at' and data_type = 'timestamp with time zone' and is_nullable = 'NO'));
  if v_count <> 3 then raise exception 'FAIL WS07A1-0: rps_users profile columns missing or wrong (% of 3)', v_count; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.rps_users'::regclass and conname = 'rps_users_display_name_check' and contype = 'c') then
    raise exception 'FAIL WS07A1-0: display name CHECK constraint missing';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.rps_users'::regclass and tgname = 'rps_users_profile_defaults' and not tgisinternal) then
    raise exception 'FAIL WS07A1-0: profile defaults trigger missing';
  end if;
  for v_fn in
    select * from (values
      ('rps_normalize_display_name', false, 'i'),
      ('rps_is_valid_display_name', false, 'i'),
      ('rps_default_display_name', false, 'i'),
      ('rps_users_profile_defaults', false, 'v'),
      ('rps_get_my_profile', true, 's'),
      ('rps_update_my_profile', true, 'v')
    ) as t(name, definer, volatility)
  loop
    select count(*) into v_count
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.proname = v_fn.name
      and p.prosecdef = v_fn.definer and p.provolatile = v_fn.volatility
      and 'search_path=""' = any (p.proconfig);
    if v_count <> 1 then
      raise exception 'FAIL WS07A1-0: % must exist once with security definer=%, volatility %, empty search_path', v_fn.name, v_fn.definer, v_fn.volatility;
    end if;
  end loop;
  -- Q1: no profile lookup by RPS User ID; the RPCs take no user identifier.
  if exists (select 1 from pg_proc where proname = 'rps_get_online_profile') then
    raise exception 'FAIL WS07A1-0: rps_get_online_profile must not exist (Q1)';
  end if;
  if pg_get_function_identity_arguments('public.rps_get_my_profile()'::regprocedure) <> ''
     or pg_get_function_identity_arguments('public.rps_update_my_profile(text)'::regprocedure) <> 'p_display_name text' then
    raise exception 'FAIL WS07A1-0: profile RPC signatures changed';
  end if;
  -- Identity guard installed and enabled (WS07A1-11 relies on it); triggers fire normally in this session.
  if not exists (
    select 1
    from pg_trigger t
    where t.tgrelid = 'auth.identities'::regclass
      and t.tgname = 'rps_identity_cross_provider_guard'
      and not t.tgisinternal
      and t.tgenabled = 'O'
      and t.tgfoid = to_regprocedure('public.rps_identity_cross_provider_guard()')
      and pg_get_triggerdef(t.oid) like '%BEFORE INSERT OR UPDATE OF user_id, provider ON auth.identities FOR EACH ROW%'
  ) or current_setting('session_replication_role') <> 'origin' then
    raise exception 'FAIL WS07A1-0: identity guard not installed/enabled as expected, or triggers not firing';
  end if;
  n := n + 1;

  -- ----- WS07A1-1: backfill of the players that existed before this run -----
  select count(*) into v_count from public.rps_users where not public.rps_is_valid_display_name(display_name);
  if v_count <> 0 then raise exception 'FAIL WS07A1-1: % existing rows hold an invalid Display Name', v_count; end if;
  if to_regclass('public.rps_avatar_objects') is null then
    -- Before WS-07A.2: nothing writes an avatar.
    select count(*) into v_count from public.rps_users where avatar_path is not null;
    if v_count <> 0 then raise exception 'FAIL WS07A1-1: % existing rows have an avatar path (WS-07A.1 writes none)', v_count; end if;
  else
    -- WS-07A.2: an avatar path is only ever the player's own CURRENT uploaded object.
    select count(*) into v_count
    from public.rps_users u
    where u.avatar_path is not null
      and not exists (
        select 1 from public.rps_avatar_objects o
        where o.rps_user_id = u.id and o.object_name = u.avatar_path and o.state = 'current'
      );
    if v_count <> 0 then raise exception 'FAIL WS07A1-1: % existing rows reference an avatar that is not their own current object', v_count; end if;
  end if;
  if v_strict_backfill then
    select count(*) into v_count from public.rps_users where display_name <> public.rps_default_display_name(id);
    if v_count <> 0 then
      raise exception 'FAIL WS07A1-1: % existing rows do not hold the default name (set v_strict_backfill false once players rename)', v_count;
    end if;
  else
    -- Players start with the default name; a different name can only come from a later update.
    select count(*) into v_count
    from public.rps_users
    where display_name <> public.rps_default_display_name(id) and updated_at <= created_at;
    if v_count <> 0 then
      raise exception 'FAIL WS07A1-1: % existing rows hold a non-default name that was never updated', v_count;
    end if;
  end if;
  -- Snapshot of all pre-existing players and identity mappings (WS07A1-14 compares it at the end).
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_before from public.rps_users u;
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_before from public.rps_user_identities m;
  n := n + 1;

  -- ----- WS07A1-V: shared Display Name vectors (same list as tests/unit/online-profile.test.ts) -----
  select array_agg(t.label order by t.ord), array_agg(t.input order by t.ord), array_agg(t.expected order by t.ord)
  into v_labels, v_inputs, v_expected
  from (values
    -- 3-20 code-point boundaries
    (1, '3 code points', 'abc'::text, 'abc'::text),
    (2, '20 code points', repeat('a', 20), repeat('a', 20)),
    (3, '2 code points', 'ab', null),
    (4, '21 code points', repeat('a', 21), null),
    (5, '2 code points after trimming', '  ab  ', null),
    (6, '20 code points after trimming', '  ' || repeat('a', 20) || U&'\3000', repeat('a', 20)),
    (7, 'default name format', 'Player-A1B2C3D4', 'Player-A1B2C3D4'),
    -- Vietnamese and combining marks (NFC)
    (8, 'Vietnamese precomposed', U&'Vi\1EC7t', U&'Vi\1EC7t'),
    (9, 'Vietnamese decomposed -> NFC', U&'Vie\0323\0302t', U&'Vi\1EC7t'),
    (10, 'Vietnamese full name', U&'Nguy\1EC5n V\0103n A', U&'Nguy\1EC5n V\0103n A'),
    (11, 'combining mark composes to 2 code points', U&'A\0301b', null),
    (12, 'stacked combining marks count individually', U&'q\0301\0302', U&'q\0301\0302'),
    (13, 'one combining mark: 2 code points', U&'q\0301', null),
    -- Emoji and supplementary characters
    (14, '3 emoji', repeat(U&'\+01F600', 3), repeat(U&'\+01F600', 3)),
    (15, '20 emoji', repeat(U&'\+01F600', 20), repeat(U&'\+01F600', 20)),
    (16, '21 emoji', repeat(U&'\+01F600', 21), null),
    (17, 'CJK Extension B', U&'\+020000\+020001\+020002', U&'\+020000\+020001\+020002'),
    (18, 'ZWJ family emoji (5 code points)', U&'\+01F468\200D\+01F469\200D\+01F467', U&'\+01F468\200D\+01F469\200D\+01F467'),
    (19, 'ZWJ between letters', U&'a\200Db\200Dc', U&'a\200Db\200Dc'),
    (20, 'ZWNJ is not restricted', U&'ab\200Cc', U&'ab\200Cc'),
    -- Whitespace normalization
    (21, 'repeated spaces collapse', 'a  b   c', 'a b c'),
    (22, 'ideographic spaces collapse', U&'A\3000\3000B', 'A B'),
    (23, 'NBSP and space collapse', U&'A\00A0\00A0 B', 'A B'),
    (24, 'en/em/thin spaces collapse', U&'A\2002\2003\2009B', 'A B'),
    (25, 'BOM is whitespace', U&'\FEFFabc\FEFF', 'abc'),
    (26, 'only spaces', '     ', null),
    (27, 'empty', '', null),
    -- Control characters and line breaks (rejected, never collapsed)
    (28, 'tab', U&'ab\0009c', null),
    (29, 'line feed', U&'ab\000Ac', null),
    (30, 'CRLF', U&'ab\000D\000Ac', null),
    (31, 'leading line feed', U&'\000Aabc', null),
    (32, 'NEL U+0085', U&'ab\0085c', null),
    (33, 'DEL U+007F', U&'ab\007Fc', null),
    (34, 'ESC U+001B', U&'ab\001Bc', null),
    (35, 'U+009F', U&'ab\009Fc', null),
    (36, 'line separator U+2028', U&'ab\2028c', null),
    (37, 'paragraph separator U+2029', U&'ab\2029c', null),
    -- Q2: bidi controls, bidi isolates, zero-width space
    (38, 'bidi U+202A', U&'\202Aabc', null),
    (39, 'bidi U+202E', U&'abc\202E', null),
    (40, 'bidi isolate U+2066', U&'\2066abc', null),
    (41, 'bidi isolate U+2067', U&'ab\2067c', null),
    (42, 'bidi isolate U+2069', U&'abc\2069', null),
    (43, 'zero-width space U+200B', U&'ab\200Bc', null)
  ) as t(ord, label, input, expected);

  if coalesce(array_length(v_inputs, 1), 0) <> v_vector_count then
    raise exception 'FAIL WS07A1-V: expected % shared vectors, found %', v_vector_count, coalesce(array_length(v_inputs, 1), 0);
  end if;
  for v_i in 1 .. v_vector_count loop
    v_canon := public.rps_normalize_display_name(v_inputs[v_i]);
    v_result := case when public.rps_is_valid_display_name(v_canon) then v_canon end;
    if v_result is distinct from v_expected[v_i] then
      raise exception 'FAIL WS07A1-V %: expected %, got %', v_labels[v_i], coalesce(v_expected[v_i], '<rejected>'), coalesce(v_result, '<rejected>');
    end if;
    -- A canonical name is a fixed point and passes the CHECK rule.
    if v_expected[v_i] is not null
       and (public.rps_normalize_display_name(v_expected[v_i]) is distinct from v_expected[v_i]
            or not public.rps_is_valid_display_name(v_expected[v_i])) then
      raise exception 'FAIL WS07A1-V %: canonical value is not a valid fixed point', v_labels[v_i];
    end if;
  end loop;
  if public.rps_is_valid_display_name(null) is distinct from false or public.rps_normalize_display_name(null) is not null then
    raise exception 'FAIL WS07A1-V: NULL must be invalid (never NULL from the validity check)';
  end if;
  n := n + 1;

  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a1-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a1-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a1-c@example.invalid', '{}', '{}', now(), now()),
    (d, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a1-d@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws07a1-google-a', a, '{"sub":"poc-ws07a1-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws07a1-google-b', b, '{"sub":"poc-ws07a1-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws07a1-google-c', c, '{"sub":"poc-ws07a1-google-c"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws07a1-google-d', d, '{"sub":"poc-ws07a1-google-d"}', 'google', now(), now(), now());

  -- ----- WS07A1-2: a new player receives the UUID8 default name in the identity-resolution transaction -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_a := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_b := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_d := public.rps_resolve_identity(); execute 'reset role';

  select count(*) into v_count
  from public.rps_users u
  where u.id in (rps_a, rps_b, rps_d)
    and u.display_name = 'Player-' || upper(left(u.id::text, 8))
    and u.display_name ~ '^Player-[0-9A-F]{8}$'
    and u.avatar_path is null
    and u.updated_at = now();
  if v_count <> 3 then raise exception 'FAIL WS07A1-2: new players did not receive the UUID8 default profile (% of 3)', v_count; end if;
  select count(*) into v_count from public.rps_user_identities where rps_user_id in (rps_a, rps_b, rps_d) and link_method = 'first_login';
  if v_count <> 3 then raise exception 'FAIL WS07A1-2: identity mappings not created as before (% of 3)', v_count; end if;
  n := n + 1;

  -- ----- WS07A1-3: database backstops (as postgres): trigger default, explicit valid name kept, CHECK rejects -----
  insert into public.rps_users default values returning id into v_new;
  if (select display_name from public.rps_users where id = v_new) is distinct from public.rps_default_display_name(v_new) then
    raise exception 'FAIL WS07A1-3: trigger did not set the default name on a direct insert';
  end if;
  insert into public.rps_users (display_name) values ('Custom Name') returning id into v_new;
  if (select display_name from public.rps_users where id = v_new) is distinct from 'Custom Name' then
    raise exception 'FAIL WS07A1-3: trigger overwrote an explicit Display Name';
  end if;
  begin
    insert into public.rps_users (display_name) values ('ab');
    raise exception 'FAIL WS07A1-3: CHECK accepted a 2-code-point name';
  exception when check_violation then null;
  end;
  begin
    update public.rps_users set display_name = U&'ab\2028cd' where id = rps_b;
    raise exception 'FAIL WS07A1-3: CHECK accepted a line separator';
  exception when check_violation then null;
  end;
  begin
    update public.rps_users set display_name = ' abc' where id = rps_b;
    raise exception 'FAIL WS07A1-3: CHECK accepted a non-canonical name';
  exception when check_violation then null;
  end;
  n := n + 1;

  -- ----- WS07A1-4: rps_get_my_profile returns only the caller's own profile fields (no IDs) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_profile := public.rps_get_my_profile();
  execute 'reset role';
  if (select array_agg(k order by k) from jsonb_object_keys(v_profile) k) <> array['avatarPath', 'displayName', 'updatedAt'] then
    raise exception 'FAIL WS07A1-4: unexpected profile fields %', v_profile;
  end if;
  if v_profile->>'displayName' <> public.rps_default_display_name(rps_a) or v_profile->'avatarPath' <> 'null'::jsonb then
    raise exception 'FAIL WS07A1-4: wrong profile %', v_profile;
  end if;
  if position(rps_a::text in v_profile::text) > 0 or position(a::text in v_profile::text) > 0 then
    raise exception 'FAIL WS07A1-4: profile exposes an RPS User ID or auth user id';
  end if;
  n := n + 1;

  -- ----- WS07A1-5: rps_update_my_profile canonicalizes and updates only the caller's row -----
  select to_jsonb(u) into v_before from public.rps_users u where u.id = rps_b;
  select jsonb_agg(to_jsonb(m) order by m.id) into v_map_before from public.rps_user_identities m where m.rps_user_id in (rps_a, rps_b);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_profile := public.rps_update_my_profile(U&'  Vie\0323\0302t \3000 Nam ');
  execute 'reset role';
  if v_profile->>'displayName' is distinct from v_vietnamese
     or (select array_agg(k order by k) from jsonb_object_keys(v_profile) k) <> array['avatarPath', 'displayName', 'updatedAt'] then
    raise exception 'FAIL WS07A1-5: unexpected update result %', v_profile;
  end if;
  if position(rps_a::text in v_profile::text) > 0 then raise exception 'FAIL WS07A1-5: update result exposes the RPS User ID'; end if;
  if (select display_name from public.rps_users where id = rps_a) is distinct from v_vietnamese
     or (select updated_at from public.rps_users where id = rps_a) <> now() then
    raise exception 'FAIL WS07A1-5: caller row not updated to the canonical name';
  end if;
  select to_jsonb(u) into v_after from public.rps_users u where u.id = rps_b;
  if v_after is distinct from v_before then raise exception 'FAIL WS07A1-5: another player''s row changed'; end if;
  select jsonb_agg(to_jsonb(m) order by m.id) into v_map_after from public.rps_user_identities m where m.rps_user_id in (rps_a, rps_b);
  if v_map_after is distinct from v_map_before then raise exception 'FAIL WS07A1-5: identity mappings changed by a profile update'; end if;
  n := n + 1;

  -- ----- WS07A1-6: every rejected vector (and NULL) raises INVALID_DISPLAY_NAME and changes nothing -----
  select to_jsonb(u) into v_before from public.rps_users u where u.id = rps_a;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  for v_i in 1 .. v_vector_count + 1 loop
    continue when v_i <= v_vector_count and v_expected[v_i] is not null;
    begin
      perform public.rps_update_my_profile(case when v_i <= v_vector_count then v_inputs[v_i] end);
      v_text := 'accepted';
    exception when others then
      v_text := sqlerrm;
    end;
    if v_text <> 'INVALID_DISPLAY_NAME' then
      execute 'reset role';
      raise exception 'FAIL WS07A1-6 %: expected INVALID_DISPLAY_NAME, got %', coalesce(v_labels[v_i], 'NULL input'), v_text;
    end if;
  end loop;
  execute 'reset role';
  select to_jsonb(u) into v_after from public.rps_users u where u.id = rps_a;
  if v_after is distinct from v_before then raise exception 'FAIL WS07A1-6: a rejected update changed the profile'; end if;
  n := n + 1;

  -- ----- WS07A1-7: re-login keeps the RPS User ID and the customized name -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  rps_a_again := public.rps_resolve_identity();
  v_profile := public.rps_get_my_profile();
  execute 'reset role';
  if rps_a_again is distinct from rps_a or v_profile->>'displayName' is distinct from v_vietnamese then
    raise exception 'FAIL WS07A1-7: re-login changed the RPS User ID or reset the Display Name';
  end if;
  n := n + 1;

  -- ----- WS07A1-8: duplicate Display Names are allowed; B's update leaves A's row untouched -----
  select to_jsonb(u) into v_before from public.rps_users u where u.id = rps_a;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_profile := public.rps_update_my_profile(v_vietnamese);
  execute 'reset role';
  select count(*) into v_count from public.rps_users where id in (rps_a, rps_b) and display_name = v_vietnamese;
  if v_count <> 2 then raise exception 'FAIL WS07A1-8: duplicate Display Name rejected (% of 2)', v_count; end if;
  select to_jsonb(u) into v_after from public.rps_users u where u.id = rps_a;
  if v_after is distinct from v_before then raise exception 'FAIL WS07A1-8: B''s update changed A''s row'; end if;
  n := n + 1;

  -- ----- WS07A1-9: anonymous callers are denied before any logic runs -----
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_get_my_profile();
    v_text := 'allowed';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS07A1-9: anon rps_get_my_profile -> %', v_text; end if;
  begin
    perform public.rps_update_my_profile('Anon Name');
    v_text := 'allowed';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS07A1-9: anon rps_update_my_profile -> %', v_text; end if;
  execute 'reset role';
  n := n + 1;

  -- ----- WS07A1-10: a signed-in but unmapped user is rejected and nothing is created -----
  select count(*) into v_count from public.rps_users;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_my_profile();
    v_text := 'allowed';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL WS07A1-10: unmapped get -> %', v_text; end if;
  begin
    perform public.rps_update_my_profile('Unmapped Name');
    v_text := 'allowed';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL WS07A1-10: unmapped update -> %', v_text; end if;
  execute 'reset role';
  if (select count(*) from public.rps_users) <> v_count then raise exception 'FAIL WS07A1-10: an unmapped call created a player'; end if;
  n := n + 1;

  -- ----- WS07A1-11: PD-12 - an auto-linked (unrecorded) identity makes the session unmapped for profile RPCs -----
  -- Guard layer: the automatic email link onto Google player D is rejected at the source; nothing is written and D's
  -- profile RPCs keep working.
  select to_jsonb(u) into v_before from public.rps_users u where u.id = rps_d;
  begin
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), d::text, d, jsonb_build_object('sub', d::text, 'email', 'poc-ws07a1-d@example.invalid'), 'email', now(), now(), now());
    v_text := 'inserted';
  exception when others then
    v_text := sqlstate || ':' || sqlerrm;
  end;
  if v_text <> 'P0001:CROSS_PROVIDER_IDENTITY_BLOCKED' then raise exception 'FAIL WS07A1-11: guard did not reject the email link (%)', v_text; end if;
  if (select count(*) from auth.identities where user_id = d) <> 1 then raise exception 'FAIL WS07A1-11: rejected link left identity rows on D'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_profile := public.rps_get_my_profile();
  execute 'reset role';
  if v_profile->>'displayName' is distinct from public.rps_default_display_name(rps_d) then
    raise exception 'FAIL WS07A1-11: D lost its profile after the rejected link (%)', v_profile;
  end if;
  -- RPC layer (defence in depth): an unrecorded identity of D's own provider (permitted by the guard) still makes the
  -- session unmapped; the rule is provider-independent. The email variant is not executable under the guard.
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), 'poc-ws07a1-google-d2', d, '{"sub":"poc-ws07a1-google-d2"}', 'google', now(), now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', d, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_get_my_profile();
    v_text := 'allowed';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL WS07A1-11: PD-12 get -> %', v_text; end if;
  begin
    perform public.rps_update_my_profile('Linked Name');
    v_text := 'allowed';
  exception when others then
    v_text := sqlerrm;
  end;
  if v_text <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL WS07A1-11: PD-12 update -> %', v_text; end if;
  execute 'reset role';
  select to_jsonb(u) into v_after from public.rps_users u where u.id = rps_d;
  if v_after is distinct from v_before then raise exception 'FAIL WS07A1-11: PD-12-rejected session changed its profile'; end if;
  n := n + 1;

  -- ----- WS07A1-12: RPC-only access - no direct table access, helpers not callable, privileges and RLS -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    execute 'select display_name from public.rps_users limit 1' into v_text;
    v_text := 'readable';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS07A1-12: authenticated can read rps_users (%)', v_text; end if;
  begin
    execute format('update public.rps_users set display_name = %L where id = %L', 'Hacked Name', rps_b);
    v_text := 'writable';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS07A1-12: authenticated can update rps_users (%)', v_text; end if;
  begin
    perform public.rps_normalize_display_name('abc');
    v_text := 'callable';
  exception when others then
    v_text := sqlstate;
  end;
  if v_text <> '42501' then execute 'reset role'; raise exception 'FAIL WS07A1-12: authenticated can call an internal helper (%)', v_text; end if;
  execute 'reset role';
  if (select display_name from public.rps_users where id = rps_b) is distinct from v_vietnamese then
    raise exception 'FAIL WS07A1-12: direct update attempt changed B''s row';
  end if;

  if has_function_privilege('authenticated', 'public.rps_get_my_profile()', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_update_my_profile(text)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_get_my_profile()', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_update_my_profile(text)', 'execute') is not false then
    raise exception 'FAIL WS07A1-12: profile RPC EXECUTE grants are wrong';
  end if;
  for v_text in
    select unnest(array[
      'public.rps_normalize_display_name(text)', 'public.rps_is_valid_display_name(text)',
      'public.rps_default_display_name(uuid)', 'public.rps_users_profile_defaults()'])
  loop
    if has_function_privilege('authenticated', v_text, 'execute') is not false
       or has_function_privilege('anon', v_text, 'execute') is not false then
      raise exception 'FAIL WS07A1-12: client role can execute internal function %', v_text;
    end if;
  end loop;
  if has_table_privilege('authenticated', 'public.rps_users', 'select, insert, update, delete') is not false
     or has_table_privilege('anon', 'public.rps_users', 'select, insert, update, delete') is not false
     or has_column_privilege('authenticated', 'public.rps_users', 'display_name', 'select, update') is not false
     or has_column_privilege('authenticated', 'public.rps_users', 'avatar_path', 'select, update') is not false
     or has_column_privilege('anon', 'public.rps_users', 'display_name', 'select, update') is not false then
    raise exception 'FAIL WS07A1-12: client roles hold table or column privileges on rps_users';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.rps_users'::regclass)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rps_users') then
    raise exception 'FAIL WS07A1-12: rps_users must keep RLS enabled with no policies';
  end if;
  n := n + 1;

  -- ----- WS07A1-13: room state is unchanged - seats only, no profile fields or user IDs (profiles are WS-07A.4) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  room := public.rps_create_private_room('single');
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform public.rps_join_private_room(room->>'joinCode');
  st := public.rps_get_room_state((room->>'roomId')::uuid);
  execute 'reset role';
  if jsonb_array_length(st->'members') <> 2
     or exists (
       select 1 from jsonb_array_elements(st->'members') mbr
       where (select array_agg(k order by k) from jsonb_object_keys(mbr) k) <> array['isViewer', 'joinedAt', 'seat']
     )
     or st ? 'displayName' or st ? 'profile'
     or position(rps_a::text in st::text) > 0 or position(rps_b::text in st::text) > 0
     or position(v_vietnamese in st::text) > 0 then
    raise exception 'FAIL WS07A1-13: room state changed or exposes profile/user data: %', st;
  end if;
  n := n + 1;

  -- ----- WS07A1-14: pre-existing players and identity mappings were not touched by this run -----
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_after
  from public.rps_users u
  where u.id not in (select m.rps_user_id from public.rps_user_identities m where m.auth_user_id in (a, b, c, d))
    and u.created_at < now();
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_after
  from public.rps_user_identities m
  where m.auth_user_id not in (a, b, c, d);
  if v_users_after <> v_users_before or v_ids_after <> v_ids_before then
    raise exception 'FAIL WS07A1-14: pre-existing players or identity mappings changed';
  end if;
  n := n + 1;

  raise notice 'ALL WS-07A.1 DATABASE CHECKS PASSED (% checks) - rolling back synthetic data', n;
end;
$verify$;

-- Always discard the synthetic data, even after a full pass. Never replace this with COMMIT.
rollback;
