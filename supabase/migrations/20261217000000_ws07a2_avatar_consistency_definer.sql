-- =====================================================================================================================
-- RPS ARENA - WS-07A.2 fix: run the deferred avatar consistency trigger as its owner (SQLSTATE 42501 on avatar upload)
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): 20261215000000_ws07a2_avatar_storage.sql. Independent of the 20261216*
-- migrations. Forward-only; no earlier migration is edited. Do NOT apply without explicit PO approval. Take a database
-- backup first. Run as the owner of public.rps_avatar_consistency_check() (postgres on rps-arena-dev): ALTER FUNCTION
-- requires ownership. Rollback and post-migration verification queries are at the end of this file.
--
-- Problem (confirmed on Vercel Production and Preview, 2026-12-14)
--   [online-rpc] rps_begin_avatar_upload failed: sqlstate=42501 code=SERVER_ERROR
--   message="permission denied for table rps_users"
--   Every avatar upload fails at the reservation step; nothing is stored (verified: rps_avatar_objects has no rows and
--   bucket rps-avatars has no objects).
--
-- Cause
--   * rps_begin_avatar_upload() (SECURITY DEFINER, owner postgres) inserts into, and may update, public.rps_avatar_objects.
--     Those writes queue the constraint trigger rps_avatar_objects_consistency, which is DEFERRABLE INITIALLY DEFERRED
--     (rps_users_avatar_consistency is the same for UPDATE OF avatar_path on public.rps_users).
--   * Deferred triggers fire at COMMIT, after the SECURITY DEFINER function has returned. PostgREST runs the RPC
--     transaction as role authenticated, and on PostgreSQL < 18 (rps-arena-dev runs 17.12) a deferred trigger runs as
--     the role active when it fires, not the role that queued it (that changed only in PostgreSQL 18). So the trigger
--     function runs as authenticated.
--   * rps_avatar_consistency_check() is SECURITY INVOKER. Its first statement reads public.rps_users, on which
--     authenticated has no privileges (WS-01 revoked all; verified: no SELECT on rps_users or rps_avatar_objects).
--     Result: 42501 "permission denied for table rps_users" at COMMIT, reported as the error of the RPC. Local
--     verification on PostgreSQL >= 18 could not show it.
--   * Affected: every avatar RPC that writes rps_avatar_objects or rps_users.avatar_path (begin, commit, abandon,
--     cleanup, remove when an avatar exists). Display Name saves do not fire the trigger and are unaffected.
--
-- Change
--   * public.rps_avatar_consistency_check() becomes SECURITY DEFINER, so at COMMIT it runs as its owner (postgres,
--     which owns and can read both tables), whichever role fires it. This is the same execution model as every other
--     avatar function. Its body, its only setting search_path = '' (kept by ALTER FUNCTION), its ACL, both triggers and
--     their DEFERRABLE INITIALLY DEFERRED timing are unchanged: the "avatar_path equals the single CURRENT object"
--     invariant is still checked at commit.
--   * EXECUTE stays revoked from PUBLIC, anon and authenticated. WS-07A.2 already revoked it and granted it to no client
--     role; the preconditions require that state, so the REVOKE below is a defensive no-op and the ACL is unchanged
--     (verified in the postconditions, including the service_role privilege). Trigger firing does not check EXECUTE,
--     and a trigger function cannot be called outside a trigger, so the function is not reachable as an RPC.
--
-- Unchanged
--   No table privilege is granted to anon or authenticated. RLS, table privileges, RPCs, Storage policies, the bucket,
--   the 2 MiB limit, object naming and every other function stay exactly as they are. No data is changed.
--
-- Safety of SECURITY DEFINER here (body as created by WS-07A.2; the preconditions require it unchanged)
--   * Two read-only scalar subqueries on public.rps_users and public.rps_avatar_objects, both schema-qualified, for the
--     single user taken from the trigger row (NEW.id / NEW.rps_user_id). No INSERT, UPDATE, DELETE or DDL; no dynamic
--     SQL (no EXECUTE / format()); no function calls, only built-in operators.
--   * It raises the constant AVATAR_STATE_INCONSISTENT or returns NULL. No data is returned or put in a message.
--   * No caller input: the only input is the row being written, and only owner-run SECURITY DEFINER avatar RPCs can
--     write these tables (anon and authenticated hold no table privileges). It cannot be called as an RPC.
--   * search_path is exactly '' (required before and after), so nothing can be resolved through a caller-controlled
--     search_path; pg_catalog is still searched implicitly for the built-in operators.
-- =====================================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Preconditions: fail without changing anything unless the database is in the verified WS-07A.2 state.
-- ---------------------------------------------------------------------------------------------------------------------
do $$
declare
  v_fn regprocedure := to_regprocedure('public.rps_avatar_consistency_check()');
  v_fn_owner oid;
begin
  if v_fn is null or to_regclass('public.rps_users') is null or to_regclass('public.rps_avatar_objects') is null then
    raise exception 'WS-07A.2 fix precondition failed: 20261215000000_ws07a2_avatar_storage.sql is not applied';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    raise exception 'WS-07A.2 fix precondition failed: role service_role does not exist';
  end if;

  -- Exactly the WS-07A.2 trigger function: plpgsql, no arguments, returns trigger, SECURITY INVOKER.
  if not exists (
    select 1 from pg_proc p
    where p.oid = v_fn
      and p.prolang = (select l.oid from pg_language l where l.lanname = 'plpgsql')
      and p.pronargs = 0
      and p.prorettype = 'trigger'::regtype
      and not p.prosecdef
  ) then
    raise exception 'WS-07A.2 fix precondition failed: rps_avatar_consistency_check() is not the SECURITY INVOKER plpgsql trigger function of WS-07A.2';
  end if;
  -- Its only setting is search_path = '' (stored as search_path="").
  if (select p.proconfig from pg_proc p where p.oid = v_fn) is distinct from array['search_path=""']::text[] then
    raise exception 'WS-07A.2 fix precondition failed: rps_avatar_consistency_check() settings are not exactly search_path = empty';
  end if;
  -- Its body is identical to 20261215000000_ws07a2_avatar_storage.sql (MD5 of the body with carriage returns removed).
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = v_fn)
     <> 'f3291d838fcc98e02d2dd43f2e938e8a' then
    raise exception 'WS-07A.2 fix precondition failed: rps_avatar_consistency_check() body differs from WS-07A.2';
  end if;

  select p.proowner into v_fn_owner from pg_proc p where p.oid = v_fn;
  if v_fn_owner <> (select c.relowner from pg_class c where c.oid = 'public.rps_users'::regclass)
     or v_fn_owner <> (select c.relowner from pg_class c where c.oid = 'public.rps_avatar_objects'::regclass) then
    raise exception 'WS-07A.2 fix precondition failed: rps_avatar_consistency_check() and the avatar tables have different owners';
  end if;
  if not has_table_privilege(v_fn_owner, 'public.rps_users', 'select')
     or not has_table_privilege(v_fn_owner, 'public.rps_avatar_objects', 'select') then
    raise exception 'WS-07A.2 fix precondition failed: the function owner cannot read the avatar tables';
  end if;
  if not pg_has_role(current_user, v_fn_owner, 'member') then
    raise exception 'WS-07A.2 fix precondition failed: run this migration as the owner of rps_avatar_consistency_check()';
  end if;

  -- ACL: no client role may hold EXECUTE, explicitly or through PUBLIC (the WS-07A.2 state), so the REVOKE below removes
  -- nothing. The ACL and the service_role privilege are recorded (transaction-local) for the postconditions.
  if exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
             where p.oid = v_fn and a.privilege_type = 'EXECUTE'
               and (a.grantee = 0
                 or a.grantee in (select r.oid from pg_roles r where r.rolname in ('anon', 'authenticated'))))
     or has_function_privilege('anon', v_fn::oid, 'execute')
     or has_function_privilege('authenticated', v_fn::oid, 'execute') then
    raise exception 'WS-07A.2 fix precondition failed: PUBLIC, anon or authenticated can execute rps_avatar_consistency_check(); review the ACL first';
  end if;
  perform set_config('rps_ws07a2_fix.acl_before',
                     coalesce((select p.proacl::text from pg_proc p where p.oid = v_fn), '<default>'), true);
  perform set_config('rps_ws07a2_fix.service_role_execute_before',
                     has_function_privilege('service_role', v_fn::oid, 'execute')::text, true);

  -- Exactly the two deferred WS-07A.2 triggers use this function.
  if (select count(*) from pg_trigger t
      where t.tgfoid = v_fn and not t.tgisinternal and t.tgdeferrable and t.tginitdeferred
        and ((t.tgrelid = 'public.rps_avatar_objects'::regclass and t.tgname = 'rps_avatar_objects_consistency')
          or (t.tgrelid = 'public.rps_users'::regclass and t.tgname = 'rps_users_avatar_consistency'))) <> 2
     or (select count(*) from pg_trigger t where t.tgfoid = v_fn and not t.tgisinternal) <> 2 then
    raise exception 'WS-07A.2 fix precondition failed: the two deferred avatar consistency triggers are not as expected';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- The fix. Only the security mode changes; ALTER FUNCTION keeps the search_path = '' setting, the body and the ACL.
-- The REVOKE is defensive: the preconditions proved that PUBLIC, anon and authenticated hold no EXECUTE.
-- ---------------------------------------------------------------------------------------------------------------------
alter function public.rps_avatar_consistency_check() security definer;

revoke execute on function public.rps_avatar_consistency_check() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Postconditions: roll the whole migration back unless the result is exactly as intended.
-- ---------------------------------------------------------------------------------------------------------------------
do $$
declare
  v_fn regprocedure := 'public.rps_avatar_consistency_check()'::regprocedure;
begin
  if not (select p.prosecdef from pg_proc p where p.oid = v_fn) then
    raise exception 'WS-07A.2 fix postcondition failed: rps_avatar_consistency_check() is not SECURITY DEFINER';
  end if;
  if (select p.proconfig from pg_proc p where p.oid = v_fn) is distinct from array['search_path=""']::text[] then
    raise exception 'WS-07A.2 fix postcondition failed: settings are no longer exactly search_path = empty';
  end if;
  if (select md5(replace(p.prosrc, chr(13), '')) from pg_proc p where p.oid = v_fn)
     <> 'f3291d838fcc98e02d2dd43f2e938e8a' then
    raise exception 'WS-07A.2 fix postcondition failed: the function body changed';
  end if;

  if coalesce((select p.proacl::text from pg_proc p where p.oid = v_fn), '<default>')
     <> current_setting('rps_ws07a2_fix.acl_before') then
    raise exception 'WS-07A.2 fix postcondition failed: the function ACL changed';
  end if;
  if has_function_privilege('service_role', v_fn::oid, 'execute')::text
     <> current_setting('rps_ws07a2_fix.service_role_execute_before') then
    raise exception 'WS-07A.2 fix postcondition failed: the service_role EXECUTE privilege changed';
  end if;
  if has_function_privilege('anon', v_fn::oid, 'execute') or has_function_privilege('authenticated', v_fn::oid, 'execute')
     or exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                where p.oid = v_fn and a.grantee = 0 and a.privilege_type = 'EXECUTE') then
    raise exception 'WS-07A.2 fix postcondition failed: a client role can execute rps_avatar_consistency_check()';
  end if;
  if has_table_privilege('authenticated', 'public.rps_users', 'select')
     or has_table_privilege('authenticated', 'public.rps_avatar_objects', 'select')
     or has_table_privilege('anon', 'public.rps_users', 'select')
     or has_table_privilege('anon', 'public.rps_avatar_objects', 'select') then
    raise exception 'WS-07A.2 fix postcondition failed: a client role can read the avatar tables';
  end if;

  if (select count(*) from pg_trigger t
      where t.tgfoid = v_fn and not t.tgisinternal and t.tgdeferrable and t.tginitdeferred) <> 2 then
    raise exception 'WS-07A.2 fix postcondition failed: the deferred avatar consistency triggers changed';
  end if;
end;
$$;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed; review first). This migration changes no data. Its postconditions prove that it
-- changes neither the body, the search_path setting nor the ACL (including service_role): only the security mode.
-- Reverting the security mode is therefore a complete rollback to the WS-07A.2 state, with the ACL exactly as it was
-- before the migration (expected {postgres=X/postgres,service_role=X/postgres}; record the actual value from the
-- pre-migration query below):
--   alter function public.rps_avatar_consistency_check() security invoker;
-- Effect: every avatar upload fails again with SQLSTATE 42501. Changes made to the ACL by anything else after this
-- migration are not covered by this rollback.
--
-- PRE-MIGRATION RECORD (read-only; run and keep the output before applying)
--   select p.prosecdef as security_definer, pg_get_userbyid(p.proowner) as owner, p.proconfig as config,
--          md5(replace(p.prosrc, chr(13), '')) as body_md5, p.proacl as acl,
--          has_function_privilege('service_role', p.oid, 'execute') as service_role_execute,
--          pg_get_functiondef(p.oid) as definition
--   from pg_proc p where p.oid = 'public.rps_avatar_consistency_check()'::regprocedure;
--
-- POST-MIGRATION VERIFICATION (read-only; run in the SQL editor after applying)
--   -- 1. Security mode, owner, search_path, body and ACL. Expected: security_definer = true, owner = postgres,
--   --    config = {search_path=""}, body_md5 = f3291d838fcc98e02d2dd43f2e938e8a, acl equal to the pre-migration record
--   --    (no entry for PUBLIC (=X/...), anon or authenticated), anon/authenticated_execute = false,
--   --    service_role_execute equal to the pre-migration record.
--   select p.oid::regprocedure as fn, p.prosecdef as security_definer, pg_get_userbyid(p.proowner) as owner,
--          p.proconfig as config, md5(replace(p.prosrc, chr(13), '')) as body_md5, p.proacl as acl,
--          has_function_privilege('anon', p.oid, 'execute') as anon_execute,
--          has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute,
--          has_function_privilege('service_role', p.oid, 'execute') as service_role_execute
--   from pg_proc p where p.oid = 'public.rps_avatar_consistency_check()'::regprocedure;
--
--   -- 2. Trigger associations. Expected: 2 rows, both deferrable and initially deferred, both using this function.
--   select t.tgrelid::regclass as tbl, t.tgname, t.tgdeferrable, t.tginitdeferred, t.tgfoid::regprocedure as fn
--   from pg_trigger t
--   where t.tgfoid = 'public.rps_avatar_consistency_check()'::regprocedure and not t.tgisinternal
--   order by t.tgname;
--
--   -- 3. Client roles still cannot read the tables. Expected: all false.
--   select has_table_privilege('authenticated', 'public.rps_users', 'select')          as auth_users,
--          has_table_privilege('authenticated', 'public.rps_avatar_objects', 'select') as auth_objects,
--          has_table_privilege('anon', 'public.rps_users', 'select')                   as anon_users,
--          has_table_privilege('anon', 'public.rps_avatar_objects', 'select')          as anon_objects;
--
--   -- 4. Functional check (after one avatar upload in the app). Expected: exactly one 'current' row for that player,
--   --    one object in rps-avatars, "Profile photo updated successfully!" in the UI and no [online-rpc] log line.
--   select state, count(*) from public.rps_avatar_objects group by state;
--   select count(*) from storage.objects where bucket_id = 'rps-avatars';
-- =====================================================================================================================
