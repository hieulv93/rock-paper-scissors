-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard: read-only user directory (F-03)
-- Target: the current Supabase project, AFTER 20261228000000_admin_dashboard.sql. Run once in the SQL Editor (as
-- postgres), only with PO approval. Rollback: supabase/operations/admin_user_directory_rollback.sql. Verification:
-- supabase/tests/admin_user_directory_verification.sql.
--
-- What
--  * public.rps_admin_list_users(p_search, p_limit, p_offset): one page of RPS users for the Admin Users table, newest
--    first, with the total number of matches. Each row has exactly three fields: rpsUserId, email, registeredAt.
--  * SECURITY DEFINER with an empty search_path, STABLE, read only. Its first statement checks public.rps_is_admin()
--    and raises ADMIN_REQUIRED for anybody else, before any user row is read. Only authenticated may EXECUTE it (anon
--    gets "permission denied"); no grant on auth.users, rps_user_identities or rps_admins changes.
--
-- E-mail rule (deterministic)
--  * An RPS user's identities (rps_user_identities, at most one per provider) each point to an Auth user; the e-mail is
--    auth.users.email of that Auth user (the address the provider gave Supabase Auth). Empty or missing e-mails are
--    ignored.
--  * Shown e-mail: the one of the EARLIEST linked identity that has an e-mail (linked_at ascending, then provider name
--    ascending), i.e. normally the sign-in method the account was created with. Not "Google first": a Facebook-created
--    account shows its Facebook e-mail.
--  * One row per RPS user, whatever the number of identities. No e-mail at all → email is null.
--
-- Search
--  * p_search is trimmed (any surrounding whitespace); empty (or null) lists everybody. Otherwise case-insensitive "contains" on the e-mails of ALL
--    the user's identities (so a user is also found by a second identity's e-mail; the row still shows the rule above).
--    It is compared with strpos(), never as a pattern: %, _ and \ are ordinary characters. At most 254 characters.
--  * p_limit 1–50, p_offset >= 0; anything else raises INVALID_PAGE. Order: registered newest first, then RPS User ID.
--
-- Not changed: every existing table, function, trigger, grant and policy, the identity guard and OAuth.
-- =====================================================================================================================

begin;

do $pre$
begin
  if to_regprocedure('public.rps_is_admin()') is null or to_regclass('public.rps_admins') is null then
    raise exception 'admin user directory precondition failed: apply 20261228000000_admin_dashboard.sql first';
  end if;
  if to_regclass('auth.users') is null or to_regclass('public.rps_user_identities') is null then
    raise exception 'admin user directory precondition failed: auth.users or rps_user_identities is missing';
  end if;
  if to_regprocedure('public.rps_admin_list_users(text, integer, integer)') is not null then
    raise exception 'admin user directory precondition failed: rps_admin_list_users already exists';
  end if;
end;
$pre$;

create function public.rps_admin_list_users(p_search text, p_limit integer, p_offset integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Surrounding whitespace of any kind (spaces, tabs, line breaks) is removed, not only spaces as btrim() would.
  v_search text := lower(nullif(regexp_replace(coalesce(p_search, ''), '^\s+|\s+$', '', 'g'), ''));
  v_result jsonb;
begin
  -- Authorization first: nothing is read for anybody who is not an Admin.
  if not public.rps_is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = 'P0001';
  end if;
  if char_length(v_search) > 254 then
    raise exception 'INVALID_SEARCH' using errcode = 'P0001';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 50 or p_offset is null or p_offset < 0 then
    raise exception 'INVALID_PAGE' using errcode = 'P0001';
  end if;

  with emails as (
    select i.rps_user_id, i.provider, i.linked_at, nullif(regexp_replace(coalesce(au.email, ''), '^\s+|\s+$', '', 'g'), '') as email
    from public.rps_user_identities i
    join auth.users au on au.id = i.auth_user_id
  ), shown as (
    select distinct on (e.rps_user_id) e.rps_user_id, e.email
    from emails e
    where e.email is not null
    order by e.rps_user_id, e.linked_at, e.provider
  ), matched as (
    select u.id, u.created_at, s.email
    from public.rps_users u
    left join shown s on s.rps_user_id = u.id
    where v_search is null
       or exists (select 1 from emails e where e.rps_user_id = u.id and strpos(lower(e.email), v_search) > 0)
  ), page as (
    select m.id, m.created_at, m.email
    from matched m
    order by m.created_at desc, m.id desc
    limit p_limit offset p_offset
  )
  select jsonb_build_object(
    'search', coalesce(v_search, ''),
    'limit', p_limit,
    'offset', p_offset,
    'total', (select count(*) from matched),
    'users', coalesce((
      select jsonb_agg(jsonb_build_object('rpsUserId', p.id, 'email', p.email, 'registeredAt', p.created_at)
                       order by p.created_at desc, p.id desc)
      from page p), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

revoke all on function public.rps_admin_list_users(text, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.rps_admin_list_users(text, integer, integer) to authenticated;

do $post$
begin
  if has_function_privilege('anon', 'public.rps_admin_list_users(text, integer, integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_list_users(text, integer, integer)', 'execute') then
    raise exception 'admin user directory postcondition failed: unexpected EXECUTE privileges';
  end if;
  if exists (
    select 1 from pg_proc p
    where p.oid = 'public.rps_admin_list_users(text, integer, integer)'::regprocedure
      and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'] or p.provolatile <> 's')
  ) then
    raise exception 'admin user directory postcondition failed: not a STABLE SECURITY DEFINER with an empty search_path';
  end if;
  -- Nothing else changed: the client roles still cannot read the tables this function reads (checked, never granted
  -- or revoked here).
  if exists (
    select 1
    from unnest(array['anon', 'authenticated']) r(role_name)
    cross join unnest(array['public.rps_admins', 'public.rps_user_identities', 'auth.users']) t(table_name)
    where has_table_privilege(r.role_name, t.table_name, 'select')
  ) then
    raise exception 'admin user directory postcondition failed: a client role can read rps_admins, rps_user_identities or auth.users';
  end if;
end;
$post$;

commit;
