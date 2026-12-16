-- =================================================================================================
-- RPS ARENA — Waiting Room: 30 seconds instead of 3 minutes (PO decision 2026-12-16)
-- Requires 20261221000000_online_mvp_phase2_room_lifecycle.sql. Forward-only. Run manually by the PO.
--
-- Replaces three internal functions. No table, RPC contract, privilege or switch changes; stored expiries are not moved,
-- so a room that is already open keeps its time.
--   Waiting     a room with one player closes 30 seconds after its creation.
--   Joined      the second player stops that time: a room with two players is not closed by it, also when the match
--               starts a moment later. If one of them is removed (15 seconds without contact, as before), the other waits
--               alone again and gets a full waiting time, so Host Transfer and Rejoin keep working.
--   Retention   unchanged: 3 minutes after the match.
-- =================================================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_sync_room(uuid)') is null then
    raise exception 'Precondition failed: 20261221000000_online_mvp_phase2_room_lifecycle.sql is not applied';
  end if;
end;
$$;

-- The times in one place.
create or replace function public.rps_room_interval(p_name text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_name
    when 'waiting' then interval '30 seconds'
    when 'retention' then interval '3 minutes'
    when 'reconnect' then interval '15 seconds'
    when 'connected' then interval '5 seconds'
  end
$$;

-- A room with two players counts as an activity, also after its waiting time.
create or replace function public.rps_player_activity(p_user uuid, p_except_room uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select a.activity from (
    select 1 as rank, m.created_at,
           jsonb_build_object('kind', 'match', 'roomId', m.source_room_id, 'matchId', m.id) as activity
    from public.rps_match_players mp
    join public.rps_matches m on m.id = mp.match_id
    where mp.rps_user_id = p_user and m.status in ('ready', 'in_progress')
      and (p_except_room is null or m.source_room_id is distinct from p_except_room)
    union all
    select 2, r.created_at, jsonb_build_object('kind', 'room', 'roomId', r.id, 'matchId', null)
    from public.rps_room_members rm
    join public.rps_rooms r on r.id = rm.room_id
    where rm.rps_user_id = p_user and r.status <> 'closed' and r.id is distinct from p_except_room
      and (r.status = 'full' or r.expires_at is null or r.expires_at > clock_timestamp())
      and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)
  ) a
  order by a.rank, a.created_at desc
  limit 1
$$;

-- Apply what is overdue for a room whose lock the caller holds, exactly once. Returns true when something changed.
create or replace function public.rps_settle_room_locked(p_room_id uuid, p_now timestamptz, p_by_request boolean)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_room public.rps_rooms%rowtype;
  v_settings public.rps_online_settings%rowtype;
  v_has_match boolean;
  v_gone record;
begin
  select * into v_settings from public.rps_online_settings s where s.id = 1;
  select * into v_room from public.rps_rooms r where r.id = p_room_id;
  if v_room.id is null or not v_settings.room_lifecycle or not v_room.lifecycle_managed or v_room.status = 'closed'
     or v_room.expires_at is null
     or exists (select 1 from public.rps_matches m where m.source_room_id = p_room_id and m.status in ('ready', 'in_progress')) then
    return false;
  end if;
  v_has_match := exists (select 1 from public.rps_matches m where m.source_room_id = p_room_id);

  -- Two players before their match: the waiting time does not count.
  if p_now >= v_room.expires_at and (v_has_match or v_room.status <> 'full') then
    perform public.rps_close_room_locked(
      p_room_id, case when v_has_match then 'retention_expired' else 'waiting_expired' end, null::smallint);
    perform public.rps_log_event('room', p_room_id, 'room_expired', p_by_request, p_now - v_room.expires_at);
    return true;
  end if;

  if v_has_match or v_room.status <> 'full' then
    return false;
  end if;

  select x.* into v_gone from (
    select rm.rps_user_id, rm.seat,
           public.rps_reconnect_deadline(rm.last_seen_at, v_room.pair_formed_at, v_settings.room_lifecycle_resumed_at) as deadline
    from public.rps_room_members rm where rm.room_id = p_room_id
  ) x
  where x.deadline <= p_now
  order by x.deadline, x.seat desc
  limit 1;
  if not found then
    return false;
  end if;

  delete from public.rps_room_members rm where rm.room_id = p_room_id and rm.rps_user_id = v_gone.rps_user_id;
  perform public.rps_log_event('room', p_room_id, 'member_removed', p_by_request, p_now - v_gone.deadline);
  if v_gone.seat = 1 then
    update public.rps_room_members rm set seat = 1 where rm.room_id = p_room_id; -- the remaining player is Host (PO-ON-09)
    perform public.rps_log_event('room', p_room_id, 'host_transferred', p_by_request);
  end if;
  update public.rps_rooms
  set status = 'waiting', pair_formed_at = null, state_version = state_version + 1, updated_at = p_now,
      -- Waiting alone again: a full waiting time, never less than what was left.
      expires_at = greatest(expires_at, p_now + public.rps_room_interval('waiting'))
  where id = p_room_id;
  return true;
end;
$$;

commit;
