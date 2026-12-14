-- =====================================================================================================================
-- RPS ARENA - Shared authenticated current-avatar read verification (WS-08 WP-01; reusable by WS-07A.4)
--
-- Run AFTER all migrations up to and including 20261216000000_shared_current_avatar_read.sql, in the Supabase SQL
-- Editor, as ONE complete script (BEGIN ... DO ... ROLLBACK), only once that migration is approved (Gate B) and
-- applied. Like ws07a2_verification.sql it creates SYNTHETIC auth users/identities, impersonates them with `role` +
-- `request.jwt.claims`, and emulates the Storage API with direct statements on storage.objects. In addition it sets
-- the transaction-local `storage.operation` setting the way the Storage API does for each request, so the
-- operation-scoped policy is exercised for signing, listing, download, info, upload and delete. Nothing is committed.
--
--   Success -> no error; NOTICE: ALL SHARED AVATAR READ CHECKS PASSED (n checks) - rolling back synthetic data
--              then the final ROLLBACK discards every synthetic record.
--   Failure -> ERROR: FAIL <test id>: <reason>. The error aborts the transaction; nothing is committed. If the editor
--              reports "current transaction is aborted" on a later query, run `rollback;` once.
--
-- Signing is emulated as the row lookup the Storage API performs for createSignedUrl(s): a SELECT on storage.objects
-- by bucket and name under the caller's role. A row returned = the path can be signed; no row = that path is refused
-- (createSignedUrls reports it per path). Listing is emulated as a SELECT by name prefix under a list operation.
-- The exact Storage API statements, the signed-URL HTTP behaviour and expiry are not reproduced here; they need the
-- authorized dev integration test (Gate B).
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-shared-avatar-google-a   owns avatars in every state
--   B  google  poc-shared-avatar-google-b   another mapped player: the viewer
--   C  google  poc-shared-avatar-google-c   signed in but never resolved: unmapped
-- =====================================================================================================================
begin;
-- One snapshot for the whole run: concurrent activity on the live project (matches completing, avatars changing)
-- cannot make the before/after and reference comparisons disagree. Affects this transaction only.
set transaction isolation level repeatable read;

do $verify$
declare
  a constant uuid := 'a8010000-0000-4000-8000-0000000801aa';
  b constant uuid := 'b8010000-0000-4000-8000-0000000801bb';
  c constant uuid := 'c8010000-0000-4000-8000-0000000801cc';
  v_sign_ops constant text[] := array['storage.object.sign', 'storage.object.sign_many'];
  -- Every other Storage API operation that reads storage.objects (plus "no operation" = direct SQL).
  v_other_ops constant text[] := array[
    '', 'storage.object.list', 'storage.object.list_v2', 'storage.object.get_authenticated',
    'object.get_authenticated_info', 'object.head_authenticated_info', 'storage.object.info_authenticated',
    'storage.object.info_public', 'storage.render.image_authenticated', 'storage.object.upload',
    'storage.object.upload_update', 'storage.object.move', 'storage.object.copy', 'storage.object.delete',
    'storage.object.delete_many'];
  n integer := 0;
  rps_a uuid; rps_b uuid;
  r_del text; r_old text; r_cur text; r_pend text; r_new text; v_unknown text;
  v_op text; v_name text; v_count integer; v_count_old integer; v_text text; v_ok boolean;
  v_users_before text; v_users_after text; v_ids_before text; v_ids_after text;
  v_objects_before integer; v_storage_before integer;
begin
  -- Snapshot of all pre-existing players, identity mappings, avatar rows and stored avatar objects (SAR-10).
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_before from public.rps_users u;
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_before from public.rps_user_identities m;
  select count(*) into v_objects_before from public.rps_avatar_objects;
  select count(*) into v_storage_before from storage.objects where bucket_id = 'rps-avatars';

  -- ----- SAR-0: bucket, the four avatar policies, the shared helper and the Storage operation helper -----
  if not exists (select 1 from storage.buckets where id = 'rps-avatars' and public = false) then
    raise exception 'FAIL SAR-0: bucket rps-avatars missing or public';
  end if;
  select count(*) into v_count from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and roles = '{authenticated}' and permissive = 'PERMISSIVE'
    and ((policyname = 'rps_avatars_insert_own_reservation' and cmd = 'INSERT')
      or (policyname = 'rps_avatars_select_own' and cmd = 'SELECT')
      or (policyname = 'rps_avatars_delete_own_retired' and cmd = 'DELETE')
      or (policyname = 'rps_avatars_select_current_shared' and cmd = 'SELECT'));
  if v_count <> 4 then raise exception 'FAIL SAR-0: storage.objects avatar policies missing or wrong (% of 4)', v_count; end if;
  -- The shared policy: bucket-scoped, signing operations only, through the shared helper; nothing else.
  select qual into v_text from pg_policies
  where schemaname = 'storage' and tablename = 'objects' and policyname = 'rps_avatars_select_current_shared';
  if v_text not like '%bucket_id = ''rps-avatars''%'
     or v_text not like '%allow_any_operation%'
     or v_text not like '%''storage.object.sign''%'
     or v_text not like '%''storage.object.sign_many''%'
     or v_text not like '%rps_avatar_can_read_shared(name)%'
     or v_text ~ '(list|get_authenticated|info|render|upload|move|copy|delete)'
     or (select with_check from pg_policies where schemaname = 'storage' and tablename = 'objects'
         and policyname = 'rps_avatars_select_current_shared') is not null then
    raise exception 'FAIL SAR-0: rps_avatars_select_current_shared is not limited to signing current avatars: %', v_text;
  end if;
  -- No other policy may widen rps-avatars access (same heuristic as WS07A2-0; exclusion-only filters need a manual review).
  select string_agg(policyname || ' (' || cmd || ')', ', ' order by policyname), count(*) into v_text, v_count
  from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname not in ('rps_avatars_insert_own_reservation', 'rps_avatars_select_own', 'rps_avatars_delete_own_retired',
                           'rps_avatars_select_current_shared')
    and (coalesce(qual, '') || ' ' || coalesce(with_check, '') like '%rps-avatars%'
      or coalesce(qual, '') || ' ' || coalesce(with_check, '') not like '%bucket_id%');
  if v_count <> 0 then
    raise exception 'FAIL SAR-0: % other storage.objects policies can affect bucket rps-avatars: %', v_count, v_text;
  end if;
  select count(*) into v_count
  from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
  where ns.nspname = 'public' and p.proname = 'rps_avatar_can_read_shared' and p.prosecdef
    and 'search_path=""' = any (p.proconfig)
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute');
  if v_count <> 1 then
    raise exception 'FAIL SAR-0: rps_avatar_can_read_shared must exist once, SECURITY DEFINER, empty search_path, authenticated-only EXECUTE';
  end if;
  if to_regprocedure('storage.allow_any_operation(text[])') is null then
    raise exception 'FAIL SAR-0: storage.allow_any_operation(text[]) is missing';
  end if;
  if not has_function_privilege('authenticated', 'storage.allow_any_operation(text[])', 'execute') then
    raise exception 'FAIL SAR-0: authenticated cannot execute storage.allow_any_operation(text[])';
  end if;
  -- The WS-07A.2 owner-only helper is unchanged in scope: still granted, still SECURITY DEFINER.
  if not exists (select 1 from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace
                 where ns.nspname = 'public' and p.proname = 'rps_avatar_can_read' and p.prosecdef
                   and has_function_privilege('authenticated', p.oid, 'execute')
                   and not has_function_privilege('anon', p.oid, 'execute')) then
    raise exception 'FAIL SAR-0: rps_avatar_can_read (owner-only) changed';
  end if;
  n := n + 1;

  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-shared-avatar-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-shared-avatar-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-shared-avatar-c@example.invalid', '{}', '{}', now(), now());
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-shared-avatar-google-a', a, '{"sub":"poc-shared-avatar-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-shared-avatar-google-b', b, '{"sub":"poc-shared-avatar-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-shared-avatar-google-c', c, '{"sub":"poc-shared-avatar-google-c"}', 'google', now(), now(), now());
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_a := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_b := public.rps_resolve_identity(); execute 'reset role';
  -- Emulated Storage API deletes are direct DELETEs; Supabase blocks those unless this transaction-local flag is set.
  perform set_config('storage.allow_delete_query', 'true', true);
  v_unknown := 'v1/' || gen_random_uuid()::text;

  -- ----- SAR-1: A owns one object in every state, each with stored bytes (storage.objects row) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.upload', true);
  -- DELETED: reserved, stored, abandoned (retired), removed by the owner, settled by cleanup.
  r_del := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r_del);
  perform public.rps_abandon_avatar_upload(r_del);
  perform set_config('storage.operation', 'storage.object.delete_many', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r_del;
  perform public.rps_cleanup_my_avatars();
  -- RETIRED (r_old, replaced) and CURRENT (r_cur).
  perform set_config('storage.operation', 'storage.object.upload', true);
  r_old := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r_old);
  perform public.rps_commit_avatar_upload(r_old);
  r_cur := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r_cur);
  perform public.rps_commit_avatar_upload(r_cur);
  -- PENDING with bytes (an upload stored but not yet committed).
  r_pend := public.rps_begin_avatar_upload()->>'objectName';
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r_pend);
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  -- An object behind the DELETED row (a late upload after cleanup), placed as postgres (bypasses RLS).
  insert into storage.objects (bucket_id, name) values ('rps-avatars', r_del);
  if (select state from public.rps_avatar_objects where object_name = r_del) <> 'deleted'
     or (select state from public.rps_avatar_objects where object_name = r_old) <> 'retired'
     or (select state from public.rps_avatar_objects where object_name = r_cur) <> 'current'
     or (select state from public.rps_avatar_objects where object_name = r_pend) <> 'pending'
     or (select avatar_path from public.rps_users where id = rps_a) is distinct from r_cur
     or (select count(*) from storage.objects where bucket_id = 'rps-avatars' and name in (r_del, r_old, r_cur, r_pend)) <> 4 then
    raise exception 'FAIL SAR-1: synthetic avatar states were not set up as expected';
  end if;
  n := n + 1;

  -- ----- SAR-2: another mapped player can sign A's CURRENT avatar (single and batch signing) -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_op in array v_sign_ops loop
    perform set_config('storage.operation', v_op, true);
    select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
    if v_count <> 1 then execute 'reset role'; raise exception 'FAIL SAR-2: B cannot sign A''s current avatar under %', v_op; end if;
  end loop;
  -- Unprefixed operation names are normalized by Storage; both spellings must behave the same.
  perform set_config('storage.operation', 'object.sign_many', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  if v_count <> 1 then raise exception 'FAIL SAR-2: unprefixed object.sign_many was not treated as storage.object.sign_many'; end if;
  n := n + 1;

  -- ----- SAR-3: never PENDING, RETIRED, DELETED or unknown objects - also not inside a mixed batch -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_op in array v_sign_ops loop
    perform set_config('storage.operation', v_op, true);
    foreach v_name in array array[r_pend, r_old, r_del, v_unknown] loop
      select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = v_name;
      if v_count <> 0 then
        execute 'reset role';
        raise exception 'FAIL SAR-3: B can sign A''s non-current object % (state %) under %', v_name,
          coalesce((select state from public.rps_avatar_objects where object_name = v_name), 'unknown'), v_op;
      end if;
    end loop;
  end loop;
  -- A createSignedUrls batch with every state: only the current avatar comes back.
  perform set_config('storage.operation', 'storage.object.sign_many', true);
  select string_agg(name, ',') into v_text from storage.objects
  where bucket_id = 'rps-avatars' and name = any (array[r_cur, r_pend, r_old, r_del, v_unknown]);
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  if v_text is distinct from r_cur then raise exception 'FAIL SAR-3: mixed batch returned % (expected only the current avatar)', v_text; end if;
  n := n + 1;

  -- ----- SAR-4: no listing, download, info, write-path or direct-SQL read of another player's objects -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_op in array v_other_ops loop
    perform set_config('storage.operation', v_op, true);
    -- By name (download / info / write paths) ...
    select count(*) into v_count from storage.objects
    where bucket_id = 'rps-avatars' and name in (r_cur, r_pend, r_old, r_del);
    -- ... and by prefix (list / list_v2): B owns no avatar, so no object of any player may be visible.
    if v_count = 0 then
      select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name like 'v1/%';
    end if;
    if v_count <> 0 then
      execute 'reset role';
      raise exception 'FAIL SAR-4: B sees % avatar objects under operation "%"', v_count, v_op;
    end if;
  end loop;
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  n := n + 1;

  -- ----- SAR-5: unmapped and anonymous callers are denied; the helper answers only for current avatars -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_ok := public.rps_avatar_can_read_shared(r_cur)
          and not public.rps_avatar_can_read_shared(r_pend)
          and not public.rps_avatar_can_read_shared(r_old)
          and not public.rps_avatar_can_read_shared(r_del)
          and not public.rps_avatar_can_read_shared(v_unknown)
          and not coalesce(public.rps_avatar_can_read_shared(null), false);
  execute 'reset role';
  if not v_ok then raise exception 'FAIL SAR-5: rps_avatar_can_read_shared answers wrongly for a mapped viewer'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  v_ok := public.rps_avatar_can_read_shared(r_cur);
  foreach v_op in array v_sign_ops loop
    perform set_config('storage.operation', v_op, true);
    select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
    if v_count <> 0 then execute 'reset role'; raise exception 'FAIL SAR-5: unmapped user can sign A''s current avatar under %', v_op; end if;
  end loop;
  execute 'reset role';
  if v_ok then raise exception 'FAIL SAR-5: rps_avatar_can_read_shared is TRUE for an unmapped user'; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  foreach v_op in array v_sign_ops loop
    perform set_config('storage.operation', v_op, true);
    begin
      select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars';
    exception when insufficient_privilege then
      v_count := 0;
    end;
    if v_count <> 0 then execute 'reset role'; raise exception 'FAIL SAR-5: anon can sign avatar objects under %', v_op; end if;
  end loop;
  begin
    perform public.rps_avatar_can_read_shared(r_cur);
    execute 'reset role';
    raise exception 'FAIL SAR-5: anon may execute rps_avatar_can_read_shared';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  n := n + 1;

  -- ----- SAR-6: write paths stay owner-only; the current avatar stays undeletable -----
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.delete_many', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name in (r_cur, r_old, r_del, r_pend);
  get diagnostics v_count = row_count;
  if v_count <> 0 then execute 'reset role'; raise exception 'FAIL SAR-6: B deleted % of A''s avatar objects', v_count; end if;
  perform set_config('storage.operation', 'storage.object.upload_update', true);
  begin
    update storage.objects set metadata = '{}'::jsonb where bucket_id = 'rps-avatars' and name = r_cur;
    get diagnostics v_count = row_count;
  exception when insufficient_privilege then
    v_count := 0;                                                  -- no UPDATE policy exists; either outcome is a denial
  end;
  if v_count <> 0 then execute 'reset role'; raise exception 'FAIL SAR-6: B updated A''s current avatar object'; end if;
  perform set_config('storage.operation', 'storage.object.upload', true);
  begin
    insert into storage.objects (bucket_id, name) values ('rps-avatars', 'v1/' || gen_random_uuid()::text);
    execute 'reset role';
    raise exception 'FAIL SAR-6: B stored an object without a reservation';
  exception when insufficient_privilege then null;
  end;
  -- Signing operations grant nothing on the write paths either.
  perform set_config('storage.operation', 'storage.object.sign_many', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
  get diagnostics v_count = row_count;
  execute 'reset role';
  if v_count <> 0 then raise exception 'FAIL SAR-6: B deleted A''s current avatar under a signing operation'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.delete_many', true);
  delete from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
  get diagnostics v_count = row_count;
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  if v_count <> 0 then raise exception 'FAIL SAR-6: the owner deleted their current avatar object'; end if;
  n := n + 1;

  -- ----- SAR-7: the owner's own WS-07A.2 reads are unchanged (sign own current, list own, read own deletable) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.sign', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name = r_cur;
  if v_count <> 1 then execute 'reset role'; raise exception 'FAIL SAR-7: the owner cannot sign their own current avatar'; end if;
  perform set_config('storage.operation', 'storage.object.list', true);
  select count(*) into v_count from storage.objects where bucket_id = 'rps-avatars' and name in (r_cur, r_pend, r_old, r_del);
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  -- Owner-only helper: current (referenced), live pending, and the unreferenced retired/deleted objects.
  if v_count <> 4 then raise exception 'FAIL SAR-7: the owner sees % of their 4 objects (WS-07A.2 owner read changed)', v_count; end if;
  n := n + 1;

  -- ----- SAR-8: after a replacement only the NEW current avatar can be signed by others -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.upload', true);
  perform public.rps_commit_avatar_upload(r_pend);                 -- r_pend becomes current, r_cur retired
  execute 'reset role';
  r_new := r_pend;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.sign_many', true);
  select count(*) filter (where name = r_new), count(*) filter (where name = r_cur) into v_count, v_count_old
  from storage.objects where bucket_id = 'rps-avatars' and name in (r_new, r_cur);
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  if v_count <> 1 or v_count_old <> 0 then
    raise exception 'FAIL SAR-8: after replacement B signs new=% old=% (expected 1 / 0)', v_count, v_count_old;
  end if;
  n := n + 1;

  -- ----- SAR-9: after removal (Display Name initial, D6) nothing of A can be signed by others -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform public.rps_remove_my_avatar();
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  perform set_config('storage.operation', 'storage.object.sign_many', true);
  select count(*) into v_count from storage.objects
  where bucket_id = 'rps-avatars' and name in (r_new, r_cur, r_old, r_del, r_pend);
  execute 'reset role';
  perform set_config('storage.operation', '', true);
  if v_count <> 0 or (select avatar_path from public.rps_users where id = rps_a) is not null then
    raise exception 'FAIL SAR-9: after removal B can still sign % of A''s objects', v_count;
  end if;
  n := n + 1;

  -- ----- SAR-10: pre-existing players, identity mappings, avatar rows and stored objects untouched -----
  select coalesce(md5(string_agg(to_jsonb(u)::text, ',' order by u.id)), 'empty') into v_users_after
  from public.rps_users u where u.created_at < now();
  select coalesce(md5(string_agg(to_jsonb(m)::text, ',' order by m.id)), 'empty') into v_ids_after
  from public.rps_user_identities m where m.auth_user_id not in (a, b, c);
  if v_users_after <> v_users_before or v_ids_after <> v_ids_before
     or (select count(*) from public.rps_avatar_objects where rps_user_id not in (rps_a, rps_b)) <> v_objects_before
     or (select count(*) from storage.objects where bucket_id = 'rps-avatars'
         and name not in (r_del, r_old, r_cur, r_pend)) <> v_storage_before then
    raise exception 'FAIL SAR-10: pre-existing players, identity mappings, avatar rows or stored objects changed';
  end if;
  n := n + 1;

  raise notice 'ALL SHARED AVATAR READ CHECKS PASSED (% checks) - rolling back synthetic data', n;
end;
$verify$;

-- Always discard the synthetic data, even after a full pass. Never replace this with COMMIT.
rollback;
