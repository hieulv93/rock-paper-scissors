-- =================================================================================================
-- RPS ARENA — Rollback of 20261225000000_quick_match_rate_limit.sql. Run manually by the PO only.
--
-- Restores the three functions exactly as in 20261224000000_quick_match.sql and removes the helper and the index. No data is
-- changed. Quick Match can stay switched on: running searches and matches continue. Without the limit the application works
-- as before.
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_check_search_rate(uuid)') is null then
    raise exception 'Nothing to do: the rate limit is not applied';
  end if;
end;
$$;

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
  perform public.rps_lock_matchmaking();
  perform public.rps_lock_players(v_me);
  v_now := clock_timestamp();
  perform public.rps_settle_searches_locked(v_now);
  if public.rps_player_activity(v_me) is not null then
    raise exception 'ALREADY_ACTIVE';
  end if;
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
  if exists (select 1 from public.rps_matchmaking_requests q where q.id = p_request_id and q.ended_at is null) then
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
  return public.rps_search_state(p_request_id);
end;
$$;

drop function public.rps_check_search_rate(uuid);
drop index public.rps_matchmaking_player_idx;

notify pgrst, 'reload schema';
commit;
