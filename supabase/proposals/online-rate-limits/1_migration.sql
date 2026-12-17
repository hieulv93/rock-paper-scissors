-- =================================================================================================
-- APPROVED AND APPLIED. The PO ran this file by hand on the shared Supabase project (Preview and Production use the same
-- one). Its verification passed: docs/TEST_RECORD.md, DB-04. Do not run it there again.
-- NOT in supabase/migrations: a new database built from that directory does not get these limits.
-- RPS ARENA — Limits for room codes, new rooms and avatar uploads
--
-- Requires 20261225000000_quick_match_rate_limit.sql, and the application of feat/web-security-baseline deployed FIRST:
-- an older application does not understand a refused room code in the new form. Way back: 3_rollback.sql.
--
--   Room code   at most 10 attempts per player in 60 seconds, right or wrong. Asking again for the open room that the
--               player is in is not an attempt. A raised error would also undo the count, so a refused code is now an
--               answer: {"error": "ROOM_NOT_FOUND"}. Too many attempts raise RATE_LIMITED.
--   New room    at most 10 rooms per player in 60 seconds.
--   Avatar      at most 10 uploads per player in 60 minutes. A player can upload to Storage without the application.
--
-- The existing functions are not changed: they get the suffix _unlimited, no client may execute them any more, and
-- functions with the old names and privileges check the limit and then call them. One new table, at most 10 short rows per
-- player and action; every attempt removes the player's outdated ones. Quick Match, matches and ranking are not touched.
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_check_search_rate(uuid)') is null then
    raise exception 'Precondition failed: 20261225000000_quick_match_rate_limit.sql is not applied';
  end if;
  if to_regclass('public.rps_rate_limit_hits') is not null then
    raise exception 'Nothing to do: the limits are already applied';
  end if;
end;
$$;

create table public.rps_rate_limit_hits (
  id bigint generated always as identity primary key,
  rps_user_id uuid not null references public.rps_users (id) on delete cascade,
  action text not null check (action in ('join_room', 'create_room', 'avatar_upload')),
  created_at timestamptz not null default clock_timestamp()
);
create index rps_rate_limit_hits_player_idx on public.rps_rate_limit_hits (rps_user_id, action, created_at);
alter table public.rps_rate_limit_hits enable row level security;
revoke all on public.rps_rate_limit_hits from public, anon, authenticated;

-- Counts one attempt or raises RATE_LIMITED. Parallel attempts of one player wait for each other; this lock is taken
-- before every other one.
create function public.rps_count_attempt(p_me uuid, p_action text, p_max integer, p_window interval)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('rps_rate_limit:' || p_action || ':' || p_me::text, 0));
  delete from public.rps_rate_limit_hits h
  where h.rps_user_id = p_me and h.action = p_action and h.created_at <= clock_timestamp() - p_window;
  if (select count(*) from public.rps_rate_limit_hits h where h.rps_user_id = p_me and h.action = p_action) >= p_max then
    raise exception 'RATE_LIMITED';
  end if;
  insert into public.rps_rate_limit_hits (rps_user_id, action) values (p_me, p_action);
end;
$$;
revoke all on function public.rps_count_attempt(uuid, text, integer, interval) from public, anon, authenticated, service_role;

alter function public.rps_join_private_room(text) rename to rps_join_private_room_unlimited;
alter function public.rps_create_private_room(text) rename to rps_create_private_room_unlimited;
alter function public.rps_begin_avatar_upload() rename to rps_begin_avatar_upload_unlimited;
revoke all on function public.rps_join_private_room_unlimited(text), public.rps_create_private_room_unlimited(text),
  public.rps_begin_avatar_upload_unlimited() from public, anon, authenticated;

create function public.rps_join_private_room(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_error text;
begin
  if not exists (
    select 1 from public.rps_rooms r
    join public.rps_room_members rm on rm.room_id = r.id and rm.rps_user_id = v_me
    where r.join_code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) and r.status <> 'closed'
  ) then
    perform public.rps_count_attempt(v_me, 'join_room', 10, interval '60 seconds');
  end if;
  begin
    return public.rps_join_private_room_unlimited(p_code);
  exception when raise_exception then
    -- Undoes what the function did, as before, but keeps the attempt.
    get stacked diagnostics v_error = message_text;
    return jsonb_build_object('error', v_error);
  end;
end;
$$;

create function public.rps_create_private_room(p_match_format text default 'single')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
begin
  perform public.rps_count_attempt(public.rps_require_user(), 'create_room', 10, interval '60 seconds');
  return public.rps_create_private_room_unlimited(p_match_format);
end;
$$;

create function public.rps_begin_avatar_upload()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
begin
  perform public.rps_count_attempt(public.rps_require_user(), 'avatar_upload', 10, interval '60 minutes');
  return public.rps_begin_avatar_upload_unlimited();
end;
$$;

revoke all on function public.rps_join_private_room(text), public.rps_create_private_room(text),
  public.rps_begin_avatar_upload() from public, anon, authenticated;
grant execute on function public.rps_join_private_room(text), public.rps_create_private_room(text),
  public.rps_begin_avatar_upload() to authenticated;

notify pgrst, 'reload schema';
commit;
