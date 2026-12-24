-- =====================================================================================================================
-- RPS ARENA — Admin Dashboard Phase 1: Admin role and read-only dashboard aggregates (PO approved 2026-12-24)
-- Target: the current Supabase project. Run once in the SQL Editor (as postgres), ONLY after PO approval of this file.
-- Rollback: supabase/operations/admin_dashboard_rollback.sql. Verification: supabase/tests/admin_dashboard_verification.sql.
-- First Admin: supabase/operations/admin_bootstrap.sql (PO only, SQL Editor). Design: docs/implementation/active/
-- ADMIN-DASHBOARD-PHASE-1.md.
--
-- What
--  * public.rps_admins: who is an Admin, by stable RPS User ID (PD-12), never by e-mail or provider. RLS is on with NO
--    policy and every privilege of public, anon and authenticated is revoked: no client can read or write it, through
--    PostgREST or otherwise. It is written only by the PO in the SQL Editor. There is no RPC that grants or revokes Admin.
--  * public.rps_is_admin(): TRUE only for a signed-in, correctly mapped RPS player listed in rps_admins (it reuses
--    rps_current_user_id(), so the WS-01 identity checks apply). Internal: no client role may EXECUTE it.
--  * public.rps_admin_dashboard(p_range) and public.rps_admin_live(): read-only aggregates, returned as dashboard-ready
--    JSON. Each checks rps_is_admin() FIRST and raises ADMIN_REQUIRED for anybody else, before any row is read. Only
--    authenticated may EXECUTE them (anon cannot; the check inside still decides). They never return a name, e-mail,
--    room code, move, presence key or any per-player row: counts only.
--  * Two created_at indexes, so the period filters do not scan whole tables as the data grows.
--
-- Not changed: every existing table, function, trigger, grant and policy; the identity guard; Google / Facebook login;
-- Realtime presence; the sweep. Nothing is written by the dashboard functions.
--
-- Definitions (also in the design document)
--  * Time zone Asia/Ho_Chi_Minh (PO decision). Periods: today (since local midnight), 7d / 30d (the last 7 / 30 local
--    calendar days, today included), all.
--  * Registered Users: rows of rps_users (an RPS identity is created at the first successful Online sign-in).
--  * New Registered Users: rps_users created in the period.
--  * Players in Online matches: distinct players seated in an Online match CREATED in the period that STARTED.
--  * Matches: Online matches created in the period, by their current status. completed and cancelled are final;
--    ready and in_progress are "in progress". Completion rate = completed / (completed + cancelled); null without any.
--  * Live: rooms waiting/full whose expiry is ahead or whose match is live; matches ready/in_progress that the match
--    clock manages; Quick Match searches searching/paired whose expiry is ahead; players in any of them. Nothing here
--    is Realtime presence, so it is never called "online players".
--  * No account is excluded from any KPI (PO decision 2026-12-24: test accounts are confirmed by the PO first).
-- =====================================================================================================================

begin;

do $pre$
begin
  if to_regprocedure('public.rps_current_user_id()') is null then
    raise exception 'admin dashboard precondition failed: public.rps_current_user_id() is missing';
  end if;
  if to_regclass('public.rps_matchmaking_requests') is null or to_regclass('public.rps_rooms') is null then
    raise exception 'admin dashboard precondition failed: the Online tables are missing';
  end if;
  if to_regclass('public.rps_admins') is not null then
    raise exception 'admin dashboard precondition failed: public.rps_admins already exists';
  end if;
end;
$pre$;

-- ----- Admin role -----------------------------------------------------------------------------------------------------
create table public.rps_admins (
  rps_user_id uuid primary key references public.rps_users (id) on delete restrict,
  granted_at timestamptz not null default now(),
  note text check (note is null or char_length(note) <= 200)
);

alter table public.rps_admins enable row level security;
-- No policy on purpose: with RLS on and no policy, even a role that had a privilege would see and change no row.
revoke all on public.rps_admins from public, anon, authenticated;

create function public.rps_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rps_admins a where a.rps_user_id = public.rps_current_user_id()
  );
$$;

revoke all on function public.rps_is_admin() from public, anon, authenticated, service_role;

-- ----- Indexes for the period filters ---------------------------------------------------------------------------------
create index rps_users_created_idx on public.rps_users (created_at);
create index rps_matches_created_idx on public.rps_matches (created_at);

-- ----- Dashboard aggregates for a period ------------------------------------------------------------------------------
create function public.rps_admin_dashboard(p_range text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_tz constant text := 'Asia/Ho_Chi_Minh';
  v_now timestamptz := now();
  v_today timestamp := date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh');
  v_from timestamptz;
  v_unit text;
  v_first timestamptz;
  v_series_from timestamp;
  v_step interval;
  v_users jsonb;
  v_matches jsonb;
  v_series jsonb;
begin
  -- Authorization first: nothing is read for anybody who is not an Admin.
  if not public.rps_is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = 'P0001';
  end if;

  case p_range
    when 'today' then v_from := v_today at time zone c_tz; v_unit := 'hour';
    when '7d' then v_from := (v_today - interval '6 days') at time zone c_tz; v_unit := 'day';
    when '30d' then v_from := (v_today - interval '29 days') at time zone c_tz; v_unit := 'day';
    when 'all' then
      v_from := null;
      select least((select min(u.created_at) from public.rps_users u), (select min(m.created_at) from public.rps_matches m))
        into v_first;
      v_first := coalesce(v_first, v_now);
      v_unit := case
        when v_now - v_first <= interval '62 days' then 'day'
        when v_now - v_first <= interval '730 days' then 'week'
        else 'month' end;
    else
      raise exception 'INVALID_RANGE' using errcode = 'P0001';
  end case;

  v_series_from := date_trunc(v_unit, coalesce(v_from, v_first) at time zone c_tz);
  v_step := ('1 ' || v_unit)::interval;

  select jsonb_build_object(
    'registeredTotal', (select count(*) from public.rps_users),
    'newInPeriod', (select count(*) from public.rps_users u where v_from is null or u.created_at >= v_from),
    'matchParticipantsInPeriod', (
      select count(distinct mp.rps_user_id)
      from public.rps_matches m
      join public.rps_match_players mp on mp.match_id = m.id
      where m.started_at is not null and (v_from is null or m.created_at >= v_from))
  ) into v_users;

  with m as (
    select m.source_type, m.status, m.winner_seat, m.end_reason, m.match_format
    from public.rps_matches m
    where v_from is null or m.created_at >= v_from
  ), by_source as (
    select m.source_type,
           jsonb_build_object(
             'total', count(*),
             'completed', count(*) filter (where m.status = 'completed'),
             'cancelled', count(*) filter (where m.status = 'cancelled'),
             'inProgress', count(*) filter (where m.status in ('ready', 'in_progress'))) as counts
    from m group by m.source_type
  )
  select jsonb_build_object(
    'total', (select count(*) from m),
    'completed', (select count(*) from m where m.status = 'completed'),
    'cancelled', (select count(*) from m where m.status = 'cancelled'),
    'inProgress', (select count(*) from m where m.status in ('ready', 'in_progress')),
    'completionRate', (
      select round(count(*) filter (where m.status = 'completed')::numeric
                   / nullif(count(*) filter (where m.status in ('completed', 'cancelled')), 0), 4)
      from m),
    'decided', (select count(*) from m where m.status = 'completed' and m.winner_seat is not null),
    'draws', (select count(*) from m where m.status = 'completed' and m.winner_seat is null),
    'endReasons', (
      select jsonb_build_object(
        'normal', count(*) filter (where m.end_reason = 'normal'),
        'forfeit', count(*) filter (where m.end_reason = 'forfeit'),
        'timeout', count(*) filter (where m.end_reason = 'timeout'))
      from m where m.status = 'completed'),
    'formats', (
      select jsonb_build_object(
        'single', count(*) filter (where m.match_format = 'single'),
        'best_of_3', count(*) filter (where m.match_format = 'best_of_3'),
        'best_of_5', count(*) filter (where m.match_format = 'best_of_5'))
      from m),
    'bySource', coalesce((select jsonb_object_agg(s.source_type, s.counts) from by_source s), '{}'::jsonb)
  ) into v_matches;

  with buckets as (
    select b as bucket
    from generate_series(v_series_from, date_trunc(v_unit, v_now at time zone c_tz), v_step) b
  ), users as (
    select date_trunc(v_unit, u.created_at at time zone c_tz) as bucket, count(*) as n
    from public.rps_users u
    where u.created_at >= v_series_from at time zone c_tz
    group by 1
  ), matches as (
    select date_trunc(v_unit, m.created_at at time zone c_tz) as bucket,
           count(*) as created,
           count(*) filter (where m.status = 'completed') as completed,
           count(*) filter (where m.status = 'cancelled') as cancelled
    from public.rps_matches m
    where m.created_at >= v_series_from at time zone c_tz
    group by 1
  ), players as (
    select date_trunc(v_unit, m.created_at at time zone c_tz) as bucket, count(distinct mp.rps_user_id) as n
    from public.rps_matches m
    join public.rps_match_players mp on mp.match_id = m.id
    where m.started_at is not null and m.created_at >= v_series_from at time zone c_tz
    group by 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'bucket', to_char(b.bucket, 'YYYY-MM-DD"T"HH24:MI'),
           'newUsers', coalesce(u.n, 0),
           'matchParticipants', coalesce(p.n, 0),
           'matchesCreated', coalesce(mt.created, 0),
           'matchesCompleted', coalesce(mt.completed, 0),
           'matchesCancelled', coalesce(mt.cancelled, 0)) order by b.bucket), '[]'::jsonb)
  into v_series
  from buckets b
  left join users u on u.bucket = b.bucket
  left join matches mt on mt.bucket = b.bucket
  left join players p on p.bucket = b.bucket;

  return jsonb_build_object(
    'range', p_range,
    'timeZone', c_tz,
    'unit', v_unit,
    'from', v_from,
    'generatedAt', v_now,
    'users', v_users,
    'matches', v_matches,
    'series', v_series);
end;
$$;

-- ----- Live monitoring ------------------------------------------------------------------------------------------------
create function public.rps_admin_live()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_result jsonb;
begin
  if not public.rps_is_admin() then
    raise exception 'ADMIN_REQUIRED' using errcode = 'P0001';
  end if;

  with live_matches as (
    select m.id, m.status, m.source_room_id
    from public.rps_matches m
    where m.status in ('ready', 'in_progress') and m.clock_managed
  ), open_rooms as (
    select r.id, r.status,
           (r.expires_at > v_now or exists (select 1 from live_matches lm where lm.source_room_id = r.id)) as active
    from public.rps_rooms r
    where r.status in ('waiting', 'full')
  ), queue as (
    select q.rps_user_id, q.status
    from public.rps_matchmaking_requests q
    where q.status in ('searching', 'paired') and q.expires_at > v_now
  ), players as (
    select rm.rps_user_id from public.rps_room_members rm join open_rooms r on r.id = rm.room_id and r.active
    union
    select mp.rps_user_id from public.rps_match_players mp join live_matches lm on lm.id = mp.match_id
    union
    select q.rps_user_id from queue q
  )
  select jsonb_build_object(
    'generatedAt', v_now,
    'playersInPlay', (select count(*) from players),
    'rooms', jsonb_build_object(
      'waiting', (select count(*) from open_rooms r where r.active and r.status = 'waiting'),
      'full', (select count(*) from open_rooms r where r.active and r.status = 'full'),
      'overdue', (select count(*) from open_rooms r where not r.active)),
    'matches', jsonb_build_object(
      'ready', (select count(*) from live_matches lm where lm.status = 'ready'),
      'inProgress', (select count(*) from live_matches lm where lm.status = 'in_progress'),
      'untimed', (select count(*) from public.rps_matches m where m.status in ('ready', 'in_progress') and not m.clock_managed)),
    'quickMatch', jsonb_build_object(
      'searching', (select count(*) from queue q where q.status = 'searching'),
      'paired', (select count(*) from queue q where q.status = 'paired'))
  ) into v_result;

  return v_result;
end;
$$;

-- Only signed-in callers may call the dashboard functions at all; the Admin check inside decides who gets data.
revoke all on function public.rps_admin_dashboard(text) from public, anon, authenticated, service_role;
revoke all on function public.rps_admin_live() from public, anon, authenticated, service_role;
grant execute on function public.rps_admin_dashboard(text) to authenticated;
grant execute on function public.rps_admin_live() to authenticated;

-- ----- Postconditions -------------------------------------------------------------------------------------------------
do $post$
declare
  r record;
begin
  if not (select c.relrowsecurity from pg_class c where c.oid = 'public.rps_admins'::regclass) then
    raise exception 'admin dashboard postcondition failed: RLS is off on rps_admins';
  end if;
  if exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'rps_admins') then
    raise exception 'admin dashboard postcondition failed: rps_admins has a policy';
  end if;
  for r in select unnest(array['anon', 'authenticated']) as role_name loop
    if has_table_privilege(r.role_name, 'public.rps_admins', 'select, insert, update, delete, truncate, references, trigger') then
      raise exception 'admin dashboard postcondition failed: % has a privilege on rps_admins', r.role_name;
    end if;
    if has_function_privilege(r.role_name, 'public.rps_is_admin()', 'execute') then
      raise exception 'admin dashboard postcondition failed: % may execute rps_is_admin', r.role_name;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.rps_admin_dashboard(text)', 'execute')
     or has_function_privilege('anon', 'public.rps_admin_live()', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_dashboard(text)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_live()', 'execute') then
    raise exception 'admin dashboard postcondition failed: unexpected EXECUTE privileges on the dashboard functions';
  end if;
  if exists (
    select 1 from pg_proc p
    where p.oid in ('public.rps_is_admin()'::regprocedure, 'public.rps_admin_dashboard(text)'::regprocedure,
                    'public.rps_admin_live()'::regprocedure)
      and (not p.prosecdef or p.proconfig is distinct from array['search_path=""'])
  ) then
    raise exception 'admin dashboard postcondition failed: a function is not SECURITY DEFINER with an empty search_path';
  end if;
end;
$post$;

commit;
