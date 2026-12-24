-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard Phase 1: rollback of 20261228000000_admin_dashboard.sql
-- Run in the SQL Editor (as postgres) only with PO approval. Removes the Admin role, its functions and the two indexes;
-- nothing else. The Admin list (rps_admins) is DELETED with the table: record it first if it is needed again
-- (select rps_user_id, granted_at, note from public.rps_admins). No game, room, match or player data is touched.
-- Afterwards /admin answers "page not found" to everybody (the app logs that the functions are missing); no data is shown.
-- =====================================================================================================================

begin;

drop function if exists public.rps_admin_live();
drop function if exists public.rps_admin_dashboard(text);
drop function if exists public.rps_is_admin();
drop index if exists public.rps_matches_created_idx;
drop index if exists public.rps_users_created_idx;
drop table if exists public.rps_admins;

do $post$
begin
  if to_regclass('public.rps_admins') is not null
     or to_regprocedure('public.rps_is_admin()') is not null
     or to_regprocedure('public.rps_admin_dashboard(text)') is not null
     or to_regprocedure('public.rps_admin_live()') is not null
     or to_regclass('public.rps_users_created_idx') is not null
     or to_regclass('public.rps_matches_created_idx') is not null then
    raise exception 'admin dashboard rollback postcondition failed: an object is still present';
  end if;
end;
$post$;

commit;
