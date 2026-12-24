-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard: grant (or revoke) Admin. PO ONLY, in the Supabase SQL Editor (as postgres).
-- Requires 20261228000000_admin_dashboard.sql. There is deliberately no API, RPC or page that grants Admin.
--
-- Step 1 (read-only). Sign in to RPS ARENA Online once with the Google account that will be Admin, then find its RPS
-- User ID. Replace the e-mail below with that account's address (it stays in this SQL Editor session only):
--
--   select i.rps_user_id, i.provider, i.linked_at
--   from public.rps_user_identities i
--   join auth.users u on u.id = i.auth_user_id
--   where lower(u.email) = lower('<the Admin Google account e-mail>');
--
--   Expect exactly one row. Zero rows: that account has not signed in to Online yet (or uses another e-mail).
--
-- Step 2. Put that rps_user_id into v_user below and run this whole file. It fails without changing anything when the
-- placeholder is unchanged, when the RPS user does not exist, or when the user is already an Admin.
--
-- Step 3. Open /admin signed in with that account. Every other account keeps getting "page not found".
--
-- Revoke later (keep at least one Admin, or nobody can open /admin):
--   delete from public.rps_admins where rps_user_id = '<rps_user_id>';
-- List Admins:
--   select rps_user_id, granted_at, note from public.rps_admins order by granted_at;
-- =====================================================================================================================

do $grant$
declare
  v_user text := '<rps_user_id>';                 -- Step 2: the rps_user_id from Step 1
  v_note text := 'Admin granted by the PO';        -- optional, at most 200 characters; no e-mail or personal data
  v_id uuid;
begin
  if v_user !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'admin bootstrap: replace <rps_user_id> with the RPS User ID from Step 1';
  end if;
  v_id := v_user::uuid;
  if not exists (select 1 from public.rps_users u where u.id = v_id) then
    raise exception 'admin bootstrap: no RPS user has this ID';
  end if;
  if exists (select 1 from public.rps_admins a where a.rps_user_id = v_id) then
    raise exception 'admin bootstrap: this user is already an Admin';
  end if;
  insert into public.rps_admins (rps_user_id, note) values (v_id, v_note);
  raise notice 'admin bootstrap: Admin granted (% Admin(s) now)', (select count(*) from public.rps_admins);
end;
$grant$;
