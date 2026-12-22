-- RPS ARENA — Read-only checks for 20261227010000_identity_cross_provider_guard.sql (SQL Editor, as postgres).
-- Nothing here writes. Results contain counts, settings and a checksum only: no email, provider subject or user id.
-- Run each query on its own (the SQL Editor shows the result of the last statement of a run).

-- C1 (before): who runs the SQL Editor, and may it create a trigger on auth.identities? Expect can_create_trigger = true.
select current_user as run_as,
       (select tableowner from pg_tables where schemaname = 'auth' and tablename = 'identities') as identities_owner,
       has_table_privilege(current_user, 'auth.identities', 'TRIGGER') as can_create_trigger;

-- C2 (before and after): user triggers on auth.identities. Before: the guard must be absent.
-- After: rps_identity_cross_provider_guard, enabled = 'O' (fires for Supabase Auth's inserts and updates).
select t.tgname as trigger_name, t.tgenabled as enabled, p.proname as function_name, pg_get_triggerdef(t.oid) as definition
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
where t.tgrelid = 'auth.identities'::regclass and not t.tgisinternal
order by t.tgname;

-- C3 (before and after): identities per provider. Must be identical before and after the migration.
select provider, count(*) as identities, count(distinct user_id) as auth_users
from auth.identities
group by provider
order by provider;

-- C4 (before and after): checksum of the identity rows' stable columns. Must be identical before and after.
-- (last_sign_in_at / identity_data / updated_at change on every normal login, so they are not included.)
select count(*) as identities,
       md5(coalesce(string_agg(id::text || '|' || user_id::text || '|' || provider || '|' || provider_id, ','
                               order by id), '')) as stable_checksum
from auth.identities;

-- C5 (before): Auth users that ALREADY carry identities of more than one provider. The guard does not change them
-- (they are already rejected by rps_resolve_identity, as before); a non-zero count is reported to the PO.
select count(*) as users_with_mixed_providers
from (
  select user_id from auth.identities group by user_id having count(distinct provider) > 1
) mixed;

-- C6 (after): the guard function: SECURITY DEFINER, fixed search_path, not executable by client roles.
select p.oid::regprocedure as function,
       p.prosecdef as security_definer,
       p.proconfig as settings,
       has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_can_execute,
       has_function_privilege('service_role', p.oid, 'execute') as service_role_can_execute
from pg_proc p
where p.oid = 'public.rps_identity_cross_provider_guard()'::regprocedure;

-- C7 (before): transaction isolation used by Supabase Auth. Expect default = 'read committed' and no
-- default_transaction_isolation override in the supabase_auth_admin role settings (see "Concurrency" in the migration).
select current_setting('default_transaction_isolation') as database_default,
       (select rolconfig from pg_roles where rolname = 'supabase_auth_admin') as auth_role_settings;

-- C8 (before; PostgreSQL 15+): who may set session_replication_role (used only by verification scripts to write
-- synthetic cross-provider rows). Expect editor_can_set = true and every client role = false.
select has_parameter_privilege(current_user, 'session_replication_role', 'SET') as editor_can_set,
       has_parameter_privilege('anon', 'session_replication_role', 'SET') as anon_can_set,
       has_parameter_privilege('authenticated', 'session_replication_role', 'SET') as authenticated_can_set,
       has_parameter_privilege('service_role', 'session_replication_role', 'SET') as service_role_can_set,
       has_parameter_privilege('authenticator', 'session_replication_role', 'SET') as authenticator_can_set;

-- C9 (before): client roles cannot write auth.identities. Expect all false.
select has_table_privilege('anon', 'auth.identities', 'INSERT,UPDATE') as anon_can_write,
       has_table_privilege('authenticated', 'auth.identities', 'INSERT,UPDATE') as authenticated_can_write;
