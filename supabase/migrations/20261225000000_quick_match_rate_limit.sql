-- =================================================================================================
-- RPS ARENA — Quick Match rate limit. Approved by the PO (2026-12-17). Run manually by the PO.
-- Requires 20261224000000_quick_match.sql. Forward-only. Way back: supabase/operations/quick_match_rate_limit_rollback.sql
--
--   Start   at most 10 new searches per player in any 60 seconds (QUICK MATCH, Try again, Find new match together).
--           Counted from the requests that the database stores anyway. The next one is refused with RATE_LIMITED.
--   Sync    a repeated request of the same search within 500 ms only reads its state. It is answered as usual, never refused,
--           and does not wait for the queue or hold it. The page asks every 1 to 2 seconds.
--   Refusals (too many, already active, already ended) are decided before the queue is locked.
--
-- One index, one helper function, three replaced functions. No table, no data, no switch, no contract or privilege changes.
-- Private Rooms, matches and the ranking are not touched.
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.rps_matchmaking_requests') is null then
    raise exception 'Precondition failed: 20261224000000_quick_match.sql is not applied';
  end if;
  if to_regprocedure('public.rps_check_search_rate(uuid)') is not null then
    raise exception 'Nothing to do: the rate limit is already applied';
  end if;
end;
$$;

create index rps_matchmaking_player_idx on public.rps_matchmaking_requests (rps_user_id, created_at desc);

create function public.rps_check_search_rate(p_me uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if (select count(*) from (
        select 1 from public.rps_matchmaking_requests q
        where q.rps_user_id = p_me and q.created_at > clock_timestamp() - interval '60 seconds'
        limit 10) x) >= 10 then
    raise exception 'RATE_LIMITED';
  end if;
end;
$$;
revoke all on function public.rps_check_search_rate(uuid) from public, anon, authenticated, service_role;

create or replace function public.rps_search_start()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_now timestamptz;
  v_id uuid;
begin
  perform public.rps_lock_online_settings();
  if not public.rps_quick_match_on() then
    raise exception 'FEATURE_OFF';
  end if;
  -- Without the queue: a search that is certainly still live, a room or a match. A pair may be overdue; that is decided below.
  if public.rps_player_game_activity(v_me) is not null
     or exists (select 1 from public.rps_matchmaking_requests q
                where q.rps_user_id = v_me and q.expires_at > clock_timestamp()
                  and (q.status = 'searching'
                       or (q.status = 'paired' and q.paired_at + public.rps_search_interval('start') > clock_timestamp()))) then
    raise exception 'ALREADY_ACTIVE';
  end if;
  perform public.rps_check_search_rate(v_me);

  perform public.rps_lock_matchmaking();
  perform public.rps_lock_players(v_me);
  v_now := clock_timestamp();
  perform public.rps_settle_searches_locked(v_now);
  if public.rps_player_activity(v_me) is not null then
    raise exception 'ALREADY_ACTIVE';
  end if;
  perform public.rps_check_search_rate(v_me); -- again: requests of several tabs are in line only now
  insert into public.rps_matchmaking_requests (rps_user_id, created_at, expires_at, last_seen_at)
  values (v_me, v_now, v_now + public.rps_search_interval('search'), v_now)
  returning id into v_id;
  perform public.rps_pair_searches_locked(v_now);
  return public.rps_search_state(v_id);
end;
$$;

create or replace function public.rps_search_advance(p_request_id uuid, p_start_pair uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_now timestamptz;
  v_request public.rps_matchmaking_requests;
begin
  perform public.rps_require_search(p_request_id, v_me);
  -- Only a request that can change something: not an ended one, and not a repetition within 500 ms, except for the first
  -- START MATCH of the current pair.
  if exists (select 1 from public.rps_matchmaking_requests q
             where q.id = p_request_id and q.ended_at is null
               and (q.last_seen_at <= clock_timestamp() - interval '500 milliseconds'
                    or (q.status = 'paired' and q.pair_id = p_start_pair and q.start_pressed_at is null))) then
    perform public.rps_lock_online_settings();
    perform public.rps_lock_matchmaking();
    v_now := clock_timestamp();
    perform public.rps_settle_searches_locked(v_now);
    update public.rps_matchmaking_requests q
    set last_seen_at = v_now,
        start_pressed_at = case when q.status = 'paired' and q.pair_id = p_start_pair then coalesce(q.start_pressed_at, v_now)
                                else q.start_pressed_at end,
        state_version = q.state_version
          + case when q.status = 'paired' and q.pair_id = p_start_pair and q.start_pressed_at is null then 1 else 0 end
    where q.id = p_request_id and q.ended_at is null;
    perform public.rps_pair_searches_locked(v_now);
    select * into v_request from public.rps_matchmaking_requests q where q.id = p_request_id;
    if v_request.status = 'paired' then
      perform public.rps_start_pair_locked(v_request.pair_id, v_now);
    end if;
  end if;
  return public.rps_search_state(p_request_id);
end;
$$;

create or replace function public.rps_search_cancel(p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_now timestamptz;
begin
  perform public.rps_require_search(p_request_id, v_me);
  if exists (select 1 from public.rps_matchmaking_requests q where q.id = p_request_id and q.ended_at is null) then
    perform public.rps_lock_online_settings();
    perform public.rps_lock_matchmaking();
    v_now := clock_timestamp();
    perform public.rps_settle_searches_locked(v_now);
    update public.rps_matchmaking_requests q
    set status = 'cancelled', pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null,
        ended_at = v_now, state_version = q.state_version + 1
    where q.id = p_request_id and q.ended_at is null;
    if found then
      perform public.rps_requeue_unpaired();
      perform public.rps_pair_searches_locked(v_now);
    end if;
  end if;
  return public.rps_search_state(p_request_id);
end;
$$;

notify pgrst, 'reload schema';
commit;
