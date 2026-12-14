-- =====================================================================================================================
-- RPS ARENA - WS-07A.2 Avatar Upload / Private Storage database and Storage-policy verification
--
-- Run AFTER all migrations up to and including 20261215000000_ws07a2_avatar_storage.sql, in the Supabase SQL Editor,
-- as ONE complete script (BEGIN ... DO ... ROLLBACK), only once the migration is approved and applied. It creates
-- SYNTHETIC auth users/identities, impersonates them with `role` + `request.jwt.claims` (what PostgREST and the Storage
-- API do per request) and emulates the Storage API with direct statements on storage.objects, so the storage.objects
-- RLS policies are exercised exactly as Storage evaluates them. Nothing is ever committed: no player, avatar row or
-- storage.objects row persists (no file bytes are ever written: storage.objects rows here have no object data).
--
--   Success -> no error; NOTICE: ALL WS-07A.2 DATABASE CHECKS PASSED (n checks) - rolling back synthetic data
--              then the final ROLLBACK discards every synthetic record.
--   Failure -> ERROR: FAIL <test id>: <reason>. The error aborts the transaction; the statements after the DO block
--              (including ROLLBACK) are skipped and nothing is committed. If the editor reports "current transaction
--              is aborted" on a later query, run `rollback;` once.
--
-- Assumptions about hosted Supabase Storage (UNRESOLVED: reported, not verified locally; see also S1-S7 in the
-- migration header):
--   * authenticated holds the standard Supabase table privileges on storage.objects (RLS decides);
--   * `storage.allow_delete_query = true` (transaction-local) permits the direct DELETEs that emulate the Storage API;
--   * the postgres role bypasses RLS on storage.objects (used in WS07A2-8 and WS07A2-11 to place an object behind a
--     DELETED row or an expired reservation, and to remove it again);
--   * direct statements on storage.objects evaluate the same policies as the Storage API; the exact statements the
--     Storage API issues (INSERT ... RETURNING for uploads, DELETE ... RETURNING for removals, the SELECT behind
--     createSignedUrl) are not reproduced here and need the authorized dev integration test;
--   * WS07A2-0 only rejects other storage.objects policies that can affect rps-avatars (no bucket_id filter, or naming
--     the bucket); policies for other buckets are allowed. Policies that filter bucket_id only by exclusion are not
--     detected and must be reviewed by hand.
-- Signed-URL expiry is a Storage API behaviour and is covered by the unit tests and the authorized dev integration
-- test, not here.
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws07a2-google-a   uploads, replaces and removes avatars
--   B  google  poc-ws07a2-google-b   second player: cross-user attempts, expired reservation
--   C  google  poc-ws07a2-google-c   signed in but never resolved: unmapped
-- =====================================================================================================================
begin;

do $verify$
declare
  a constant uuid := 'a7200000-0000-4000-8000-0000000072aa';
  b constant uuid := 'b7200000-0000-4000-8000-0000000072bb';
  c constant uuid := 'c7200000-0000-4000-8000-0000000072cc';
  v_name_re constant text := '^v1/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  n integer := 0;
  rps_a uuid; rps_b uuid;
  r1 text; r2 text; r3 text; r4 text; r5 text; r6 text; r7 text; rb text; v_free text;
  v_res jsonb; v_names text[]; v_text text; v_count integer;
  v_users_before text; v_users_after text; v_ids_before text; v_ids_after text; v_objects_before integer;
  v_fn record;
begin
  -- Snapshot of all pre-existing players, identity mappings and avatar rows (WS07A2-14 compares at the end).
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_before from public.rps_users u;
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_before from public.rps_user_identities m;
  select count(*) into v_objects_before from public.rps_avatar_objects;

  -- ----- WS07A2-0: bucket, policies, table, constraints, triggers and function configuration -----
  if not exists (
    select 1 from storage.buckets
    where id = 'rps-avatars' and public = false and file_size_limit = 2097152 and allowed_mime_types = array['image/webp']
  ) then
    raise exception 'FAIL WS07A2-0: bucket rps-avatars missing, public, or with wrong limits';
  end if;
  select count(*) into v_count from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and roles = '{authenticated}'
    and ((policyname = 'rps_avatars_insert_own_reservation' and cmd = 'INSERT')
      or (policyname = 'rps_avatars_select_own' and cmd = 'SELECT')
      or (policyname = 'rps_avatars_delete_own_retired' and cmd = 'DELETE'));
  if v_count <> 3 then raise exception 'FAIL WS07A2-0: storage.objects avatar policies missing or wrong (% of 3)', v_count; end if;
  -- Permissive policies are OR-ed, so another policy that can match rows of rps-avatars would widen avatar access.
  -- Policies scoped to other buckets are unrelated and allowed. A policy affects rps-avatars when its USING or WITH
  -- CHECK names the bucket, or does not filter on bucket_id at all (it then applies to every bucket). This is a text
  -- heuristic: a policy that filters bucket_id only by exclusion (e.g. bucket_id <> 'x') must be reviewed by hand.
  select string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname), count(*) into v_text, v_count
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    -- rps_avatars_select_current_shared: WS-08 WP-01 (20261216000000), verified by shared_avatar_read_verification.sql.
    and policyname not in ('rps_avatars_insert_own_reservation', 'rps_avatars_select_own', 'rps_avatars_delete_own_retired',
                           'rps_avatars_select_current_shared')
    and (coalesce(qual, '') || ' ' || coalesce(with_check, '') like '%rps-avatars%'
      or coalesce(qual, '') || ' ' || coalesce(with_check, '') not like '%bucket_id%');
  if v_count <> 0 then
    raise exception 'FAIL WS07A2-0: % other storage.objects policies can affect bucket rps-avatars: %', v_count, v_text;
  end if;
  -- The avatar policies themselves must stay scoped to the bucket.
  select count(*) into v_count from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname in ('rps_avatars_insert_own_reservation', 'rps_avatars_select_own', 'rps_avatars_delete_own_retired')
    and coalesce(qual, with_check) like '%bucket_id = ''rps-avatars''%';
  if v_count <> 3 then raise exception 'FAIL WS07A2-0: avatar policies must be scoped to bucket rps-avatars'; end if;
  v_text := null;
  if not (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'FAIL WS07A2-0: RLS is not enabled on storage.objects';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.rps_avatar_objects'::regclass)
     or exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'rps_avatar_objects')
     or has_table_privilege('authenticated', 'public.rps_avatar_objects', 'select, insert, update, delete') is not false
     or has_table_privilege('anon', 'public.rps_avatar_objects', 'select, insert, update, delete') is not false then
    raise exception 'FAIL WS07A2-0: rps_avatar_objects must have RLS, no policies and no client privileges';
  end if;
  select count(*) into v_count from pg_indexes
  where schemaname = 'public' and tablename = 'rps_avatar_objects'
    and indexname in ('rps_avatar_objects_one_pending_idx', 'rps_avatar_objects_one_current_idx') and indexdef like 'CREATE UNIQUE INDEX%';
  if v_count <> 2 then raise exception 'FAIL WS07A2-0: one-pending / one-current unique indexes missing'; end if;
  if not exists (select 1 from pg_constraint where conname = 'rps_users_avatar_object_fkey' and contype = 'f') then
    raise exception 'FAIL WS07A2-0: avatar_path ownership foreign key missing';
  end if;
  select count(*) into v_count from pg_trigger
  where not tgisinternal and tgname in ('rps_avatar_objects_guard', 'rps_avatar_objects_consistency', 'rps_users_avatar_consistency');
  if v_count <> 3 then raise exception 'FAIL WS07A2-0: avatar triggers missing (% of 3)', v_count; end if;
  for v_fn in
    select * from (values
      ('rps_avatar_objects_guard', false, false),
      ('rps_avatar_consistency_check', true, false),   -- SECURITY DEFINER since 20261217000000
      ('rps_lock_my_avatar_owner', true, false),
      ('rps_profile_record', true, false),
      ('rps_avatar_can_insert', true, true),
      ('rps_avatar_can_read', true, true),
      ('rps_avatar_can_delete', true, true),
      ('rps_begin_avatar_upload', true, true),
      ('rps_commit_avatar_upload', true, true),
      ('rps_abandon_avatar_upload', true, true),
      ('rps_remove_my_avatar', true, true),
      ('rps_cleanup_my_avatars', true, true)
    ) as t(name, definer, granted)
  loop
    select count(*) into v_count
    from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public' and p.proname = v_fn.name and p.prosecdef = v_fn.definer
      and 'search_path=""' = any (p.proconfig)
      and has_function_privilege('authenticated', p.oid, 'execute') = v_fn.granted
      and has_function_privilege('anon', p.oid, 'execute') = false;
    if v_count <> 1 then
      raise exception 'FAIL WS07A2-0: % must exist once with definer=%, empty search_path, authenticated EXECUTE=%, no anon EXECUTE', v_fn.name, v_fn.definer, v_fn.granted;
    end if;
  end loop;
  n := n + 1;

  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a2-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a2-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws07a2-c@example.invalid', '{}', '{}', now(), now());
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws07a2-google-a', a, '{"sub":"poc-ws07a2-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws07a2-google-b', b, '{"sub":"poc-ws07a2-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws07a2-google-c', c, '{"sub":"poc-ws07a2-google-c"}', 'google', now(), now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_a := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_b := public.rps_resolve_identity(); execute 'reset role';
  -- Emulated Storage API deletes are direct DELETEs; Supabase blocks those unless this transaction-local flag is set.
  perform set_config('storage.allow_delete_query', 'true', true);

  -- ----- WS07A2-1: reservations are opaque, owned, and a newer one supersedes the older -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_res := public.rps_begin_avatar_upload();
  r1 := v_res->>'objectName';
  r2 := public.rps_begin_avatar_upload()->>'objectName';
  execute 'reset role';
  if (select array_agg(k order by k) from jsonb_object_keys(v_res) k) <> array['expiresAt', 'objectName'] then
    raise exception 'FAIL WS07A2-1: unexpected reservation fields %', v_res;
  end if;
  if r1 !~ v_name_re or r2 !~ v_name_re or r1 = r2
     or position(rps_a::text in v_res::text) > 0 or position(a::text in v_res::text) > 0 then
    raise exception 'FAIL WS07A2-1: object names must be opaque v1/<uuid> without user ids (% / %)', r1, r2;
  end if;
  if (v_res->>'expiresAt')::timestamptz <> now() + interval '10 minutes' then
    raise exception 'FAIL WS07A2-1: reservation must expire after 10 minutes';
  end if;
  if (select state from public.rps_avatar_objects where object_name = r1) <> 'retired'
     or (select state from public.rps_avatar_objects where object_name = r2) <> 'pending'
     or (select count(*) from public.rps_avatar_objects where rps_user_id = rps_a and state = 'pending') <> 1 then
    raise exception 'FAIL WS07A2-1: a new reservation must supersede the previous one (one pending per player)';
  end if;
  n := n + 1;

  -- ----- WS07A2-2: Storage INSERT policy - only into the caller's own live reservation -----
  v_free := 'v1/' || gen_random_uuid()::text;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_text in array array[r1, v_free, 'avatars/' || rps_a::text || '/avatar'] loop
    begin
      insert into storage.objects (bucket_id, name) values ('rps-avatars', v_text);
      execute 'reset role';
      raise exception 'FAIL WS07A2-2: insert accepted outside the caller''s live reservation (%)', v_text;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    insert into storage.objects (bucket_id, name) values ('other-bucket', r2);
    execute 'reset role';
    raise exception 'FAIL WS07A2-2: insert accepted into another bucket';
  exception when insufficient_privilege or foreign_key_violation then null;
  end;
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r2);
  execute 'reset role';
  n := n + 1;

  -- ----- WS07A2-3: commit makes the stored reservation current; only the owner, only once -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_commit_avatar_upload(r2);
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_NOT_FOUND' then raise exception 'FAIL WS07A2-3: B committed A''s reservation (%)', v_text; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_text in array array[v_free, r1] loop
    begin
      perform public.rps_commit_avatar_upload(v_text);
      execute 'reset role';
      raise exception 'FAIL WS07A2-3: committed an unknown or superseded reservation (%)', v_text;
    exception when raise_exception then
      if sqlerrm not in ('AVATAR_UPLOAD_NOT_FOUND', 'AVATAR_UPLOAD_SUPERSEDED') then
        execute 'reset role';
        raise exception 'FAIL WS07A2-3: unexpected error % for %', sqlerrm, v_text;
      end if;
    end;
  end loop;
  v_res := public.rps_commit_avatar_upload(r2);
  begin
    perform public.rps_commit_avatar_upload(r2);
    v_text := 'committed twice';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_SUPERSEDED' then raise exception 'FAIL WS07A2-3: second commit -> %', v_text; end if;
  if (select array_agg(k order by k) from jsonb_object_keys(v_res) k) <> array['avatarPath', 'displayName', 'updatedAt']
     or v_res->>'avatarPath' is distinct from r2
     or (select avatar_path from public.rps_users where id = rps_a) is distinct from r2
     or (select state from public.rps_avatar_objects where object_name = r2) <> 'current'
     or position(rps_a::text in v_res::text) > 0 then
    raise exception 'FAIL WS07A2-3: commit did not make the object current: %', v_res;
  end if;
  n := n + 1;

  -- ----- WS07A2-4: Storage SELECT policy - own objects only (signing needs it) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r2;
  execute 'reset role';
  if v_count <> 1 then raise exception 'FAIL WS07A2-4: owner cannot read their own avatar object'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r2;
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL WS07A2-4: another player can read A''s avatar object'; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  begin
    select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars';
  exception when insufficient_privilege then
    v_count := 0;
  end;
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL WS07A2-4: anon can read avatar objects'; end if;
  n := n + 1;

  -- ----- WS07A2-5: cross-user insert, commit without a stored object, failure keeps the current avatar -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  r3 := public.rps_begin_avatar_upload()->>'objectName';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    insert into storage.objects (bucket_id, name) values ('rps-avatars', r3);
    execute 'reset role';
    raise exception 'FAIL WS07A2-5: B stored an object under A''s reservation';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_commit_avatar_upload(r3);
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_FAILED' then raise exception 'FAIL WS07A2-5: commit without a stored object -> %', v_text; end if;
  if (select avatar_path from public.rps_users where id = rps_a) is distinct from r2
     or (select state from public.rps_avatar_objects where object_name = r3) <> 'pending' then
    raise exception 'FAIL WS07A2-5: a failed commit changed the current avatar or the reservation';
  end if;
  n := n + 1;

  -- ----- WS07A2-6: concurrent uploads - the newer reservation wins; an older one can never overwrite it -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r3);       -- request 1 stored its bytes
  r4 := public.rps_begin_avatar_upload()->>'objectName';                           -- request 2 starts (supersedes 1)
  begin
    perform public.rps_commit_avatar_upload(r3);                                    -- request 1 tries to commit
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_SUPERSEDED' then raise exception 'FAIL WS07A2-6: superseded upload committed (%)', v_text; end if;
  if (select avatar_path from public.rps_users where id = rps_a) is distinct from r2 then
    raise exception 'FAIL WS07A2-6: a failed upload replaced the current avatar';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r4);
  perform public.rps_commit_avatar_upload(r4);
  begin
    perform public.rps_commit_avatar_upload(r3);                                    -- a late retry of request 1
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_SUPERSEDED' then raise exception 'FAIL WS07A2-6: older upload overwrote the newer avatar (%)', v_text; end if;
  if (select avatar_path from public.rps_users where id = rps_a) is distinct from r4
     or (select state from public.rps_avatar_objects where object_name = r2) <> 'retired'
     or (select state from public.rps_avatar_objects where object_name = r3) <> 'retired' then
    raise exception 'FAIL WS07A2-6: replacement did not retire the previous and superseded objects';
  end if;
  if exists (select 1 from public.rps_avatar_objects group by rps_user_id having count(*) filter (where state = 'pending') > 1 or count(*) filter (where state = 'current') > 1) then
    raise exception 'FAIL WS07A2-6: a player has more than one pending or current object';
  end if;
  n := n + 1;

  -- ----- WS07A2-7: Storage DELETE policy - never the current avatar, never another player's object -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r4;
  get diagnostics v_count = row_count;
  if v_count <> 0 then execute 'reset role'; raise exception 'FAIL WS07A2-7: the current avatar object was deletable'; end if;
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r2;
  get diagnostics v_count = row_count;
  execute 'reset role';
  if v_count <> 1 then raise exception 'FAIL WS07A2-7: owner could not delete a retired object'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r3;
  get diagnostics v_count = row_count;
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL WS07A2-7: B deleted A''s retired object'; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  begin
    delete from storage.objects where bucket_id = 'rps-avatars' and name = r3;
    get diagnostics v_count = row_count;
  exception when insufficient_privilege then
    v_count := 0;
  end;
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL WS07A2-7: anon deleted an avatar object'; end if;
  n := n + 1;

  -- ----- WS07A2-8: cleanup is idempotent and also catches objects behind DELETED rows -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_names := public.rps_cleanup_my_avatars();                -- r1 (never stored) and r2 (deleted above) become DELETED
  if v_names is distinct from array[r3] then execute 'reset role'; raise exception 'FAIL WS07A2-8: cleanup list % (expected [%])', v_names, r3; end if;
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r3;
  v_names := public.rps_cleanup_my_avatars();
  if v_names <> '{}' then execute 'reset role'; raise exception 'FAIL WS07A2-8: cleanup not empty after deleting (%)', v_names; end if;
  v_names := public.rps_cleanup_my_avatars();
  execute 'reset role';
  if v_names <> '{}' then raise exception 'FAIL WS07A2-8: repeated cleanup is not idempotent'; end if;
  if (select count(*) from public.rps_avatar_objects where object_name in (r1, r2, r3) and state = 'deleted') <> 3
     or (select state from public.rps_avatar_objects where object_name = r4) <> 'current' then
    raise exception 'FAIL WS07A2-8: cleanup did not record deletions or touched the current avatar';
  end if;
  -- An upload that passed the INSERT policy just before its reservation was superseded may finish after cleanup marked
  -- the row DELETED: such an object must be returned again and stay deletable.
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r1);     -- as postgres (bypasses RLS)
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_names := public.rps_cleanup_my_avatars();
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r1;
  get diagnostics v_count = row_count;
  execute 'reset role';
  if v_names is distinct from array[r1] or v_count <> 1 then
    raise exception 'FAIL WS07A2-8: an object behind a DELETED row was not returned or not deletable';
  end if;
  n := n + 1;

  -- ----- WS07A2-9: removal supersedes an in-flight upload; repeated removal is idempotent -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  r5 := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r5);
  v_res := public.rps_remove_my_avatar();
  begin
    perform public.rps_commit_avatar_upload(r5);
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  v_res := public.rps_remove_my_avatar();
  v_names := public.rps_cleanup_my_avatars();
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_SUPERSEDED' then raise exception 'FAIL WS07A2-9: upload committed after removal (%)', v_text; end if;
  if v_res->'avatarPath' <> 'null'::jsonb or (select avatar_path from public.rps_users where id = rps_a) is not null
     or (select state from public.rps_avatar_objects where object_name = r4) <> 'retired'
     or (select state from public.rps_avatar_objects where object_name = r5) <> 'retired' then
    raise exception 'FAIL WS07A2-9: removal did not restore the default avatar and retire both objects';
  end if;
  if v_names is distinct from (select array_agg(x order by x) from unnest(array[r4, r5]) x) then
    raise exception 'FAIL WS07A2-9: cleanup after removal returned % (expected the two retired objects)', v_names;
  end if;
  n := n + 1;

  -- ----- WS07A2-10: abandon is idempotent and only affects the caller's own pending reservation -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  r6 := public.rps_begin_avatar_upload()->>'objectName';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform public.rps_abandon_avatar_upload(r6);
  execute 'reset role';
  if (select state from public.rps_avatar_objects where object_name = r6) <> 'pending' then
    raise exception 'FAIL WS07A2-10: B abandoned A''s reservation';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform public.rps_abandon_avatar_upload(r6);
  perform public.rps_abandon_avatar_upload(r6);
  perform public.rps_abandon_avatar_upload(r1);
  perform public.rps_abandon_avatar_upload('not-an-object');
  execute 'reset role';
  if (select state from public.rps_avatar_objects where object_name = r6) <> 'retired'
     or (select state from public.rps_avatar_objects where object_name = r1) <> 'deleted' then
    raise exception 'FAIL WS07A2-10: abandon is not idempotent or changed a non-pending object';
  end if;
  n := n + 1;

  -- ----- WS07A2-11: an expired reservation can be neither stored nor committed, and cleanup retires it -----
  rb := 'v1/' || gen_random_uuid()::text;
  insert into public.rps_avatar_objects (object_name, rps_user_id, state, created_at, expires_at)
  values (rb, rps_b, 'pending', now() - interval '20 minutes', now() - interval '10 minutes');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin
    insert into storage.objects (bucket_id, name) values ('rps-avatars', rb);
    execute 'reset role';
    raise exception 'FAIL WS07A2-11: an expired reservation accepted an upload';
  exception when insufficient_privilege then null;
  end;
  -- Restricted SELECT: even if an object exists behind an expired reservation, its owner cannot read (sign) it.
  execute 'reset role';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', rb);     -- as postgres (bypasses RLS)
  perform set_config('role', 'authenticated', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = rb;
  execute 'reset role';
  delete from storage.objects where bucket_id = 'rps-avatars' and name = rb;   -- as postgres
  if v_count <> 0 then raise exception 'FAIL WS07A2-11: an expired reservation''s object was readable'; end if;
  perform set_config('role', 'authenticated', true);
  begin
    perform public.rps_commit_avatar_upload(rb);
    v_text := 'committed';
  exception when others then
    v_text := sqlerrm;
  end;
  v_names := public.rps_cleanup_my_avatars();
  execute 'reset role';
  if v_text <> 'AVATAR_UPLOAD_EXPIRED' then raise exception 'FAIL WS07A2-11: expired commit -> %', v_text; end if;
  if v_names <> '{}' or (select state from public.rps_avatar_objects where object_name = rb) <> 'deleted' then
    raise exception 'FAIL WS07A2-11: cleanup did not retire and settle the expired reservation';
  end if;
  n := n + 1;

  -- ----- WS07A2-12: database backstops - state machine, one pending/current, ownership FK, consistency -----
  begin
    update public.rps_avatar_objects set state = 'retired' where object_name = r1;   -- deleted -> retired
    raise exception 'FAIL WS07A2-12: backward state transition accepted';
  exception when raise_exception then
    if sqlerrm <> 'AVATAR_STATE_TRANSITION' then raise; end if;
  end;
  begin
    update public.rps_avatar_objects set rps_user_id = rps_b where object_name = r4;
    raise exception 'FAIL WS07A2-12: object owner change accepted';
  exception when raise_exception then
    if sqlerrm <> 'AVATAR_OBJECT_IMMUTABLE' then raise; end if;
  end;
  begin
    delete from public.rps_avatar_objects where object_name = r1;
    raise exception 'FAIL WS07A2-12: avatar object row deleted';
  exception when raise_exception then
    if sqlerrm <> 'AVATAR_OBJECT_IMMUTABLE' then raise; end if;
  end;
  begin
    insert into public.rps_avatar_objects (object_name, rps_user_id, state, expires_at)
    values ('v1/' || gen_random_uuid()::text, rps_b, 'current', now() + interval '1 minute');
    raise exception 'FAIL WS07A2-12: object created in a non-pending state';
  exception when raise_exception then
    if sqlerrm <> 'AVATAR_STATE_TRANSITION' then raise; end if;
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  r7 := public.rps_begin_avatar_upload()->>'objectName';
  execute 'reset role';
  begin
    insert into public.rps_avatar_objects (object_name, rps_user_id, state, expires_at)
    values ('v1/' || gen_random_uuid()::text, rps_a, 'pending', now() + interval '1 minute');
    raise exception 'FAIL WS07A2-12: a second pending reservation was stored';
  exception when unique_violation then null;
  end;
  begin
    update public.rps_avatar_objects set state = 'current' where object_name = r7;
    insert into public.rps_avatar_objects (object_name, rps_user_id, state, expires_at)
    values ('v1/' || gen_random_uuid()::text, rps_a, 'pending', now() + interval '1 minute') returning object_name into v_text;
    update public.rps_avatar_objects set state = 'current' where object_name = v_text;
    raise exception 'FAIL WS07A2-12: a second current avatar was stored';
  exception when unique_violation then null;
  end;
  begin
    update public.rps_users set avatar_path = r7 where id = rps_b;
    raise exception 'FAIL WS07A2-12: a player referenced another player''s object';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.rps_users set avatar_path = r6 where id = rps_a;                   -- own, but retired
    set constraints rps_users_avatar_consistency immediate;
    raise exception 'FAIL WS07A2-12: avatar_path accepted a non-current object';
  exception when raise_exception then
    if sqlerrm <> 'AVATAR_STATE_INCONSISTENT' then raise; end if;
  end;
  set constraints all deferred;
  if (select avatar_path from public.rps_users where id = rps_a) is not null
     or (select state from public.rps_avatar_objects where object_name = r7) <> 'pending' then
    raise exception 'FAIL WS07A2-12: a rejected backstop change persisted';
  end if;
  n := n + 1;

  -- ----- WS07A2-13: no direct access; internal helpers closed; unmapped and anonymous callers denied -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_text in array array[
    'select count(*) from public.rps_avatar_objects',
    format('insert into public.rps_avatar_objects (object_name, rps_user_id, state, expires_at) values (%L, %L, ''pending'', now() + interval ''1 minute'')', 'v1/' || gen_random_uuid()::text, rps_a),
    format('update public.rps_users set avatar_path = null where id = %L', rps_a),
    'select public.rps_lock_my_avatar_owner()',
    format('select public.rps_profile_record(%L)', rps_b)
  ] loop
    begin
      execute v_text;
      execute 'reset role';
      raise exception 'FAIL WS07A2-13: authenticated may run: %', v_text;
    exception when insufficient_privilege then null;
    end;
  end loop;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_text in array array['select public.rps_begin_avatar_upload()', 'select public.rps_remove_my_avatar()', 'select public.rps_cleanup_my_avatars()'] loop
    begin
      execute v_text;
      execute 'reset role';
      raise exception 'FAIL WS07A2-13: unmapped user may run: %', v_text;
    exception when raise_exception then
      if sqlerrm <> 'IDENTITY_NOT_MAPPED' then execute 'reset role'; raise exception 'FAIL WS07A2-13: unmapped % -> %', v_text, sqlerrm; end if;
    end;
  end loop;
  begin
    insert into storage.objects (bucket_id, name) values ('rps-avatars', r7);
    execute 'reset role';
    raise exception 'FAIL WS07A2-13: unmapped user stored an object';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  foreach v_text in array array['select public.rps_begin_avatar_upload()', 'select public.rps_remove_my_avatar()',
                                format('select public.rps_commit_avatar_upload(%L)', r7)] loop
    begin
      execute v_text;
      execute 'reset role';
      raise exception 'FAIL WS07A2-13: anon may run: %', v_text;
    exception when insufficient_privilege then null;
    end;
  end loop;
  begin
    insert into storage.objects (bucket_id, name) values ('rps-avatars', r7);
    execute 'reset role';
    raise exception 'FAIL WS07A2-13: anon stored an object';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  n := n + 1;

  -- ----- WS07A2-14: Display Name still works with an avatar; pre-existing data untouched -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r7);
  perform public.rps_commit_avatar_upload(r7);
  v_res := public.rps_update_my_profile('Avatar Tester');
  execute 'reset role';
  if v_res->>'displayName' <> 'Avatar Tester' or v_res->>'avatarPath' is distinct from r7 then
    raise exception 'FAIL WS07A2-14: Display Name update broke or changed the avatar: %', v_res;
  end if;
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_after
  from public.rps_users u where u.created_at < now();
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_after
  from public.rps_user_identities m where m.auth_user_id not in (a, b, c);
  if v_users_after <> v_users_before or v_ids_after <> v_ids_before
     or (select count(*) from public.rps_avatar_objects where rps_user_id not in (rps_a, rps_b)) <> v_objects_before then
    raise exception 'FAIL WS07A2-14: pre-existing players, identity mappings or avatar rows changed';
  end if;
  n := n + 1;

  raise notice 'ALL WS-07A.2 DATABASE CHECKS PASSED (% checks) - rolling back synthetic data', n;
end;
$verify$;

-- Always discard the synthetic data, even after a full pass. Never replace this with COMMIT.
rollback;
