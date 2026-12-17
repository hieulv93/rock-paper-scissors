-- =================================================================================================
-- RPS ARENA — Rollback of 20261224000000_quick_match.sql. Run manually by the PO only.
--
-- Normally NOT needed. The quick way back, without any schema change, is the switch:
--   select public.rps_set_online_switch('quick_match', false);
--
-- This script removes the queue and restores the previous functions. It refuses to run while Quick Match is switched on or
-- a Quick Match is being played. Finished Quick Matches stay: they are normal Online matches and count in the ranking. The
-- history of searches is deleted (it holds no results). An application with Quick Match keeps working: its button answers
-- "not available".
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.rps_matchmaking_requests') is null then
    raise exception 'Nothing to do: the Quick Match migration is not applied';
  end if;
  if (select s.quick_match from public.rps_online_settings s where s.id = 1) then
    raise exception 'Switch quick_match off first';
  end if;
  if exists (select 1 from public.rps_matches m where m.source_type = 'quick_match' and m.status in ('ready', 'in_progress')) then
    raise exception 'A Quick Match is being played. Try again when it is over';
  end if;
end;
$$;

drop function public.rps_leave_match(uuid);
drop function public.rps_search_cancel(uuid);
drop function public.rps_search_confirm(uuid, uuid);
drop function public.rps_search_sync(uuid);
drop function public.rps_search_start();
drop function public.rps_search_advance(uuid, uuid);
drop function if exists public.rps_check_search_rate(uuid); -- from 20261225000000_quick_match_rate_limit.sql
drop function public.rps_require_search(uuid, uuid);
drop function public.rps_search_state(uuid);
drop function public.rps_start_pair_locked(uuid, timestamptz);
drop function public.rps_pair_searches_locked(timestamptz);
drop function public.rps_settle_searches_locked(timestamptz);
drop function public.rps_requeue_unpaired();
drop function public.rps_lock_matchmaking();
drop function public.rps_quick_match_on();
drop function public.rps_search_interval(text);

drop function public.rps_sweep_games(integer);
alter function public.rps_sweep_rooms_and_matches(integer) rename to rps_sweep_games;
drop function public.rps_player_activity(uuid, uuid);
alter function public.rps_player_game_activity(uuid, uuid) rename to rps_player_activity;

-- The Phase 2 version.
create or replace function public.rps_set_online_switch(p_switch text, p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '10s'
as $$
begin
  if p_switch is null or p_switch not in ('match_clock', 'room_lifecycle') or p_on is null then
    raise exception 'UNKNOWN_SWITCH';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rps_online_settings', 0));
  if p_switch = 'match_clock' then
    update public.rps_online_settings
    set match_clock = p_on,
        match_clock_resumed_at = case when p_on then clock_timestamp() else match_clock_resumed_at end,
        match_clock_activated_at = case when p_on then coalesce(match_clock_activated_at, clock_timestamp())
                                        else match_clock_activated_at end,
        updated_at = clock_timestamp()
    where id = 1 and match_clock is distinct from p_on;
  else
    update public.rps_online_settings
    set room_lifecycle = p_on,
        room_lifecycle_resumed_at = case when p_on then clock_timestamp() else room_lifecycle_resumed_at end,
        updated_at = clock_timestamp()
    where id = 1 and room_lifecycle is distinct from p_on;
  end if;
  return (select to_jsonb(s) from public.rps_online_settings s where s.id = 1);
end;
$$;

drop table public.rps_matchmaking_requests;
alter table public.rps_online_settings drop constraint rps_online_settings_quick_match_check, drop column quick_match;

notify pgrst, 'reload schema';
commit;
