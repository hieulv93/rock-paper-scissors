-- =====================================================================================================================
-- RPS ARENA — Admin user directory: rollback of 20261229000000_admin_user_directory.sql
-- Run in the SQL Editor (as postgres) only with PO approval. Removes only rps_admin_list_users(); the Admin Dashboard,
-- the Admin role (rps_admins) and every user, identity and Auth row stay as they are.
-- Afterwards /admin/users answers "page not found" (the app logs that the function is missing); /admin is unaffected.
-- =====================================================================================================================

begin;

drop function if exists public.rps_admin_list_users(text, integer, integer);

do $post$
begin
  if to_regprocedure('public.rps_admin_list_users(text, integer, integer)') is not null then
    raise exception 'admin user directory rollback postcondition failed: the function is still present';
  end if;
  if to_regprocedure('public.rps_admin_dashboard(text)') is null or to_regclass('public.rps_admins') is null then
    raise exception 'admin user directory rollback postcondition failed: the Admin Dashboard objects are missing';
  end if;
end;
$post$;

commit;
