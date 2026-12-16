-- =================================================================================================
-- RPS ARENA — Online MVP Phase 2: Private Room Lifecycle (EXPAND step: everything is added with the switch OFF)
-- Rules: PO-ON-05 to 09, 13, 20 to 24. Design: ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md, Sections 4, 7, 8, 9, 12.
-- Requires 20261220000000_online_mvp_phase1_match_clock.sql. Forward-only. Run manually by the PO, after a backup.
--
-- Nothing changes for players until the switch is turned on, a separate and later step that is NOT part of this file:
--   select public.rps_set_online_switch('room_lifecycle', true);
-- The way back is the same call with false. match_clock and the cron job are not touched; the job already calls
-- rps_sweep_games(), which from now on also settles rooms while room_lifecycle is on.
--
-- Rules while the switch is on, for rooms created after this migration (lifecycle_managed):
--   Waiting     a room closes 3 minutes after its creation. Nothing moves that time.
--   Reconnect   with two players and no match yet, a player without contact for 15 seconds is removed. The 15 seconds
--               never start before the second player joined (or before the switch was turned on). Only the first player
--               to run out is removed; the other becomes or stays Host and keeps the room until its original expiry.
--   Start       automatic, when both players are connected.
--   Retention   a room closes 3 minutes after its match was completed, unless a rematch was accepted.
-- And for every player: one activity at a time (an open room before its match, or an active match).
--
-- "Contact" is a player's own signed-in request: creating, joining, rps_sync_room, and rps_sync_match on a result.
-- Reading never counts. A sync never adds a removed player back; only joining does.
--
-- Rooms from before this migration keep lifecycle_managed = false and no expiry: they are never expired, and nobody is
-- removed from them (PO-Q10 is open). rps_online_health() counts them.
--
-- Lock order: 0 settings, 2 room, 4 match, 5 rematch request, 6 players (rps_users, by id), 7 child rows.
-- =================================================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_sweep_games(integer)') is null
     or to_regprocedure('public.rps_create_match(text,uuid,text,uuid,uuid)') is null then
    raise exception 'Phase 2 precondition failed: 20261220000000_online_mvp_phase1_match_clock.sql is not applied';
  end if;
  if to_regprocedure('public.rps_sync_room(uuid)') is not null then
    raise exception 'Phase 2 precondition failed: this migration is already applied';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema. Existing rows get no expiry and stay unmanaged.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_online_settings
  add column room_lifecycle boolean not null default false,
  add column room_lifecycle_resumed_at timestamptz,
  add constraint rps_online_settings_room_lifecycle_check check (not room_lifecycle or room_lifecycle_resumed_at is not null);

alter table public.rps_rooms
  add column lifecycle_managed boolean not null default false,
  add column expires_at timestamptz,
  add column pair_formed_at timestamptz,
  drop constraint rps_rooms_close_reason_check,
  add constraint rps_rooms_close_reason_check check (
    close_reason is null or close_reason in ('left', 'match_cancelled', 'waiting_expired', 'retention_expired')),
  add constraint rps_rooms_lifecycle_check check (lifecycle_managed or (expires_at is null and pair_formed_at is null));

create index rps_rooms_open_expiry_idx on public.rps_rooms (expires_at)
  where lifecycle_managed and status <> 'closed' and expires_at is not null;

alter table public.rps_room_members add column last_seen_at timestamptz;

-- A match that starts stops the room's expiry; a match that is completed starts the 3 minutes, from the server's
-- completed_at. As a trigger it covers every way a match can start or end. The caller already holds the room lock.
-- Also while the switch is off, so that the stored times are right when it is turned on.
create function public.rps_matches_room_expiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    update public.rps_rooms set expires_at = null
    where id = new.source_room_id and lifecycle_managed and status <> 'closed';
  elsif new.status = 'completed' and old.status <> 'completed' then
    update public.rps_rooms set expires_at = new.completed_at + public.rps_room_interval('retention')
    where id = new.source_room_id and lifecycle_managed and status <> 'closed';
  end if;
  return null;
end;
$$;
create trigger rps_matches_room_expiry
  after insert or update of status on public.rps_matches
  for each row when (new.source_room_id is not null) execute function public.rps_matches_room_expiry();

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------------------------------

-- The times in one place. Only 'reconnect' removes a player. 'connected': without contact for longer, a player is shown
-- as reconnecting, no match starts and their rematch request cannot be accepted.
create function public.rps_room_interval(p_name text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_name
    when 'waiting' then interval '3 minutes'
    when 'retention' then interval '3 minutes'
    when 'reconnect' then interval '15 seconds'
    when 'connected' then interval '5 seconds'
  end
$$;

create function public.rps_room_lifecycle_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.room_lifecycle from public.rps_online_settings s where s.id = 1
$$;

-- PO-ON-20. greatest() ignores nulls.
create function public.rps_reconnect_deadline(p_last_seen timestamptz, p_pair_formed timestamptz, p_resumed timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select greatest(p_last_seen, p_pair_formed, p_resumed) + public.rps_room_interval('reconnect')
$$;

-- Before a match the contact must also be newer than the pair: the Host must have been seen since the Guest joined.
create function public.rps_member_connected(p_room_id uuid, p_user uuid, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rps_room_members rm
    join public.rps_rooms r on r.id = rm.room_id
    where rm.room_id = p_room_id and rm.rps_user_id = p_user
      and rm.last_seen_at > p_now - public.rps_room_interval('connected')
      and (r.pair_formed_at is null or rm.last_seen_at >= r.pair_formed_at)
  )
$$;

-- Record contact, for a current member only. Never adds a member. The caller has settled the room first.
create function public.rps_touch_member(p_room_id uuid, p_user uuid)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.rps_room_members rm
  set last_seen_at = clock_timestamp()
  from public.rps_rooms r
  where rm.room_id = p_room_id and rm.rps_user_id = p_user
    and r.id = rm.room_id and r.lifecycle_managed and r.status <> 'closed'
$$;

-- Lock level 6: whoever starts an activity for a player holds that player's row, so two starts cannot miss each other.
create function public.rps_lock_players(p_user1 uuid, p_user2 uuid default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform 1 from public.rps_users u where u.id in (p_user1, p_user2) order by u.id for no key update;
end;
$$;

-- What the player is in now, apart from p_except_room: an active match, or an open room before its match. A room whose
-- time is over does not count, also before it has been closed. A room with a finished match does not count.
create function public.rps_player_activity(p_user uuid, p_except_room uuid default null)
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
      and (r.expires_at is null or r.expires_at > clock_timestamp())
      and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)
  ) a
  order by a.rank, a.created_at desc
  limit 1
$$;

-- Apply what is overdue for a room whose lock the caller holds, exactly once. Returns true when something changed.
-- Expiry comes first and wins ties (PO-ON-08). Only ONE player can be removed: whoever is left is alone, and somebody
-- alone has no reconnect window (PO-ON-21). With equal deadlines the Host stays.
create function public.rps_settle_room_locked(p_room_id uuid, p_now timestamptz, p_by_request boolean)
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

  if p_now >= v_room.expires_at then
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
  set status = 'waiting', pair_formed_at = null, state_version = state_version + 1, updated_at = p_now
  where id = p_room_id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Create and join: the previous versions, plus the expiry and, while the switch is on, the one-activity rule.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_create_private_room(p_match_format text default 'single')
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room uuid;
  v_attempt integer := 0;
  v_format text := coalesce(p_match_format, 'single');
  v_now timestamptz;
begin
  if v_format not in ('single', 'best_of_3', 'best_of_5') then
    raise exception 'INVALID_MATCH_FORMAT';
  end if;

  perform public.rps_lock_online_settings();
  if public.rps_room_lifecycle_on() then
    perform public.rps_lock_players(v_me);
    if public.rps_player_activity(v_me) is not null then
      raise exception 'ALREADY_ACTIVE';
    end if;
  end if;
  v_now := clock_timestamp();

  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.rps_rooms (join_code, created_by, match_format, created_at, updated_at, lifecycle_managed, expires_at)
      values (public.rps_new_join_code(), v_me, v_format, v_now, v_now, true, v_now + public.rps_room_interval('waiting'))
      returning id into v_room;
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise exception 'SERVER_ERROR';
      end if;
    end;
  end loop;

  insert into public.rps_room_members (room_id, rps_user_id, seat, joined_at, last_seen_at)
  values (v_room, v_me, 1, v_now, v_now);

  return public.rps_room_state(v_room, v_me);
end;
$$;

-- Also the way back for a removed player (PO-ON-23): the same checks as for anybody else, always seat 2, same expiry.
create or replace function public.rps_join_private_room(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_room public.rps_rooms%rowtype;
  v_members integer;
  v_now timestamptz;
begin
  if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'INVALID_CODE';
  end if;

  -- Row lock serializes concurrent joins of the same room; unique (room_id, seat) is the backstop.
  perform public.rps_lock_online_settings();
  select * into v_room from public.rps_rooms where join_code = v_code for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Phase 2: first what is overdue. An error below undoes it again; the next sync or the sweep then repeats it.
  v_now := clock_timestamp();
  if public.rps_settle_room_locked(v_room.id, v_now, true) then
    select * into v_room from public.rps_rooms where id = v_room.id;
  end if;

  -- Idempotent: a member re-joining gets the current state; nothing changes.
  if exists (select 1 from public.rps_room_members where room_id = v_room.id and rps_user_id = v_me) then
    perform public.rps_touch_member(v_room.id, v_me);
    return public.rps_room_state(v_room.id, v_me);
  end if;

  if v_room.status = 'closed' then
    raise exception 'ROOM_CLOSED';
  end if;

  select count(*) into v_members from public.rps_room_members where room_id = v_room.id;
  if v_members >= 2 then
    raise exception 'ROOM_FULL';
  end if;

  if public.rps_room_lifecycle_on() then
    perform public.rps_lock_players(v_me);
    if public.rps_player_activity(v_me, v_room.id) is not null then
      raise exception 'ALREADY_ACTIVE';
    end if;
  end if;

  insert into public.rps_room_members (room_id, rps_user_id, seat, joined_at, last_seen_at)
  values (v_room.id, v_me, 2, v_now, v_now);

  update public.rps_rooms
  set status = 'full', state_version = state_version + 1, updated_at = v_now,
      pair_formed_at = case when lifecycle_managed then v_now end
  where id = v_room.id;

  return public.rps_room_state(v_room.id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Sync: what the open room page sends at short intervals (POST). In this order under the room lock: apply what is
-- overdue, record the contact of a player who is still a member, start the match when both are connected and free.
-- Returns { room, match, removed }. removed: this request came too late and the player has lost the seat (an error would
-- undo that). With the switch off, or for an older room, it only reads.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_sync_room(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_now timestamptz;
  v_seat1 uuid;
  v_seat2 uuid;
begin
  if p_room_id is null or not exists (
    select 1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  perform public.rps_lock_online_settings();
  if public.rps_room_lifecycle_on() then
    select * into v_room from public.rps_rooms r where r.id = p_room_id for update;
    if v_room.lifecycle_managed and v_room.status <> 'closed' then
      v_now := clock_timestamp();
      if public.rps_settle_room_locked(p_room_id, v_now, true) then
        select * into v_room from public.rps_rooms r where r.id = p_room_id;
      end if;
      select rm.rps_user_id into v_seat1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 1;
      select rm.rps_user_id into v_seat2 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 2;
      -- Again under the lock: this settlement, another request or the sweep may have removed the player.
      if v_me is distinct from v_seat1 and v_me is distinct from v_seat2 then
        return jsonb_build_object('room', null, 'match', null, 'removed', true);
      end if;
      perform public.rps_touch_member(p_room_id, v_me);

      if v_room.status = 'full'
         and not exists (select 1 from public.rps_matches m where m.source_room_id = p_room_id)
         and public.rps_member_connected(p_room_id, v_seat1, v_now)
         and public.rps_member_connected(p_room_id, v_seat2, v_now) then
        perform public.rps_lock_players(v_seat1, v_seat2);
        if public.rps_player_activity(v_seat1, p_room_id) is null and public.rps_player_activity(v_seat2, p_room_id) is null then
          perform public.rps_create_match('private_room', p_room_id, v_room.match_format, v_seat1, v_seat2);
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'room', public.rps_room_state(p_room_id, v_me),
    'match', public.rps_get_room_match(p_room_id),
    'removed', false);
end;
$$;

-- For the Lobby ("Return" or "Leave"). activity is null while the switch is off. Read-only.
create function public.rps_get_my_activity()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_on boolean := public.rps_room_lifecycle_on();
begin
  return jsonb_build_object('roomLifecycle', v_on, 'activity', case when v_on then public.rps_player_activity(v_me) end);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Room state: while the lifecycle is on, a room created with it also returns syncRequired, serverNow, expiresAt and,
-- before the match, opponentConnection and opponentReconnectBy. Otherwise the same fields as before. Read-only.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_room_state(p_room_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'roomId', r.id,
    'joinCode', r.join_code,
    'status', r.status,
    'stateVersion', r.state_version,
    'matchFormat', r.match_format,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'closedAt', r.closed_at,
    'closedBySeat', r.closed_by_seat,
    'closeReason', r.close_reason,
    'viewerSeat', (select rm.seat from public.rps_room_members rm where rm.room_id = r.id and rm.rps_user_id = p_viewer),
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object('seat', rm.seat, 'isViewer', rm.rps_user_id = p_viewer, 'joinedAt', rm.joined_at)
        order by rm.seat
      )
      from public.rps_room_members rm
      where rm.room_id = r.id
    ), '[]'::jsonb)
  ) || case when r.lifecycle_managed and r.status <> 'closed' and public.rps_room_lifecycle_on() then
    jsonb_build_object('syncRequired', true, 'serverNow', clock_timestamp(), 'expiresAt', r.expires_at)
    || coalesce((
      -- The opponent before the match: connected, or until when they can come back.
      select jsonb_build_object(
        'opponentConnection', case when public.rps_member_connected(r.id, rm.rps_user_id, clock_timestamp())
                                   then 'connected' else 'reconnecting' end,
        'opponentReconnectBy', public.rps_reconnect_deadline(rm.last_seen_at, r.pair_formed_at, s.room_lifecycle_resumed_at))
      from public.rps_room_members rm
      cross join public.rps_online_settings s
      where rm.room_id = r.id and rm.rps_user_id <> p_viewer and s.id = 1
        and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)
    ), '{}'::jsonb)
  else '{}'::jsonb end
  from public.rps_rooms r
  where r.id = p_room_id
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Rematch state: an expired room counts as closed (roomExpired). While the room waits: syncRequired, serverNow,
-- roomExpiresAt, and requesterAway for a pending request. Read-only.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_rematch_state(p_match_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'sourceMatchId', p_match_id,
    'requestId', r.id,
    'status', coalesce(r.status, 'none'),
    'requestedByViewer', case when r.id is null then null else r.requested_by = p_viewer end,
    'newMatchId', r.new_match_id,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'roomClosed', coalesce(room.status = 'closed' or room.overdue, false),
    'closedByViewer', case
      when room.status = 'closed' then room.closed_by_seat = (
        select mp.seat from public.rps_match_players mp where mp.match_id = p_match_id and mp.rps_user_id = p_viewer
      )
      else null
    end
  ) || case
    when room.close_reason = 'retention_expired' or room.overdue then jsonb_build_object('roomExpired', true)
    when room.timed then jsonb_build_object(
      'syncRequired', true,
      'serverNow', clock_timestamp(),
      'roomExpiresAt', room.expires_at,
      'requesterAway', coalesce(r.status = 'pending'
        and not public.rps_member_connected(room.id, r.requested_by, clock_timestamp()), false))
    else '{}'::jsonb end
  from (select 1) as one
  left join lateral (
    select rr.*
    from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id
    order by rr.created_at desc, rr.id desc
    limit 1
  ) r on true
  left join lateral (
    select ro.id, ro.status, ro.closed_by_seat, ro.close_reason, ro.expires_at, on_now.timed,
           on_now.timed and ro.expires_at <= clock_timestamp() as overdue
    from public.rps_matches m
    join public.rps_rooms ro on ro.id = m.source_room_id
    cross join lateral (
      select ro.lifecycle_managed and ro.status <> 'closed' and public.rps_room_lifecycle_on() as timed
    ) on_now
    where m.id = p_match_id
  ) room on true
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Start (pages loaded before the release), match sync, rematch: the Phase 1 / WS-06 versions plus the marked parts.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_start_match(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_match_id uuid;
  v_seat1 uuid;
  v_seat2 uuid;
  v_now timestamptz;
  v_lifecycle boolean;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Serialize simultaneous start requests (and rematch acceptance and departure).
  perform public.rps_lock_online_settings();
  select * into v_room from public.rps_rooms where id = p_room_id for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- The room's latest match, whatever its status (never a second match without an accepted rematch).
  select m.id into v_match_id
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_match_id is null then
    v_now := clock_timestamp();
    v_lifecycle := public.rps_room_lifecycle_on();
    -- Phase 2: normally rps_sync_room starts the match. This is the way of a page loaded before the release, with the
    -- same rules. An error undoes what was settled here; the next sync or the sweep then repeats it.
    if v_lifecycle and v_room.lifecycle_managed then
      if public.rps_settle_room_locked(p_room_id, v_now, true) then
        select * into v_room from public.rps_rooms where id = p_room_id;
        if not exists (select 1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.rps_user_id = v_me) then
          raise exception 'ROOM_NOT_FOUND';
        end if;
      end if;
      perform public.rps_touch_member(p_room_id, v_me);
    end if;
    if v_room.status = 'closed' then
      raise exception 'ROOM_CLOSED';
    end if;

    select rm.rps_user_id into v_seat1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 1;
    select rm.rps_user_id into v_seat2 from public.rps_room_members rm where rm.room_id = p_room_id and rm.seat = 2;
    if v_room.status <> 'full' or v_seat1 is null or v_seat2 is null then
      raise exception 'ROOM_NOT_FULL';
    end if;

    if v_lifecycle then
      if v_room.lifecycle_managed and not (public.rps_member_connected(p_room_id, v_seat1, v_now)
                                           and public.rps_member_connected(p_room_id, v_seat2, v_now)) then
        raise exception 'OPPONENT_AWAY';
      end if;
      perform public.rps_lock_players(v_seat1, v_seat2);
      if public.rps_player_activity(v_me, p_room_id) is not null then
        raise exception 'ALREADY_ACTIVE';
      end if;
      if public.rps_player_activity(case when v_me = v_seat1 then v_seat2 else v_seat1 end, p_room_id) is not null then
        raise exception 'OPPONENT_BUSY';
      end if;
    end if;

    -- The match inherits the room's format, chosen by the creator; it never changes afterwards.
    v_match_id := public.rps_create_match('private_room', p_room_id, v_room.match_format, v_seat1, v_seat2);
  end if;

  return public.rps_match_state(v_match_id, v_me);
end;
$$;

create or replace function public.rps_sync_match(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  select * into v_match from public.rps_matches m where m.id = p_match_id;
  if public.rps_match_is_due(v_match, clock_timestamp(), true) then
    perform public.rps_lock_online_settings();
    perform public.rps_lock_rematch_source(p_match_id); -- room, then match
    perform public.rps_settle_match_locked(p_match_id, clock_timestamp(), true);
  elsif v_match.status = 'completed' and public.rps_room_lifecycle_on()
        and exists (select 1 from public.rps_rooms r
                    where r.id = v_match.source_room_id and r.lifecycle_managed and r.status <> 'closed') then
    -- Phase 2, result page of a Private Room: close the room when its 3 minutes are over, otherwise note that this
    -- player is here (needed to accept their rematch request, PO-ON-24).
    perform public.rps_lock_online_settings();
    perform public.rps_lock_rematch_source(p_match_id);
    perform public.rps_settle_room_locked(v_match.source_room_id, clock_timestamp(), true);
    perform public.rps_touch_member(v_match.source_room_id, v_me);
  end if;
  return public.rps_match_state(p_match_id, v_me);
end;
$$;

create or replace function public.rps_request_rematch(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  perform public.rps_lock_online_settings();
  v_match := public.rps_lock_rematch_source(p_match_id);

  if v_match.status <> 'completed' then
    raise exception 'MATCH_NOT_COMPLETED';
  end if;

  -- Phase 2: the 3 minutes may be over; otherwise this request shows that the player is here.
  perform public.rps_settle_room_locked(v_match.source_room_id, clock_timestamp(), true);
  perform public.rps_touch_member(v_match.source_room_id, v_me);

  -- Already decided or already asked: converge on the existing request.
  if exists (
    select 1 from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id and rr.status in ('pending', 'accepted')
  ) then
    return public.rps_rematch_state(p_match_id, v_me);
  end if;

  -- WS-06: a player left; the room is closed.
  if exists (select 1 from public.rps_rooms ro where ro.id = v_match.source_room_id and ro.status = 'closed') then
    raise exception 'ROOM_CLOSED';
  end if;

  -- Only the room's latest match can be rematched: no other match of the room may be active or newer.
  if v_match.source_room_id is null or exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.id <> v_match.id
      and (m.status in ('ready', 'in_progress') or m.created_at > v_match.created_at)
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  if public.rps_room_lifecycle_on() and public.rps_player_activity(v_me, v_match.source_room_id) is not null then
    raise exception 'ALREADY_ACTIVE';
  end if;

  insert into public.rps_match_rematches (source_match_id, requested_by) values (p_match_id, v_me);

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

create or replace function public.rps_accept_rematch(p_match_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
  v_request public.rps_match_rematches;
  v_seat1 uuid;
  v_seat2 uuid;
  v_new uuid;
  v_room public.rps_rooms;
  v_now timestamptz;
  v_requester uuid;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  perform public.rps_lock_online_settings();
  v_match := public.rps_lock_rematch_source(p_match_id);

  select * into v_request from public.rps_match_rematches rr
  where rr.id = p_request_id and rr.source_match_id = p_match_id
  for update;
  if not found then
    raise exception 'REMATCH_NOT_FOUND';
  end if;
  if v_request.requested_by = v_me then
    raise exception 'REMATCH_NOT_ALLOWED';
  end if;

  case v_request.status
    when 'accepted' then
      return public.rps_rematch_state(p_match_id, v_me);
    when 'cancelled' then
      raise exception 'REMATCH_CANCELLED';
    when 'declined' then
      raise exception 'REMATCH_DECLINED';
    else
      null;
  end case;

  if v_match.status <> 'completed' then
    raise exception 'MATCH_NOT_COMPLETED';
  end if;
  -- WS-06: a player left; the room is closed (its pending requests were cancelled on closing; this is the backstop).
  v_now := clock_timestamp();
  perform public.rps_settle_room_locked(v_match.source_room_id, v_now, true); -- Phase 2: the 3 minutes may be over
  select * into v_room from public.rps_rooms ro where ro.id = v_match.source_room_id;
  if v_room.status = 'closed' then
    raise exception 'ROOM_CLOSED';
  end if;
  if exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.status in ('ready', 'in_progress')
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  -- New match: same room, participants, seats and format; clean state from the column defaults.
  select mp.rps_user_id into v_seat1 from public.rps_match_players mp where mp.match_id = p_match_id and mp.seat = 1;
  select mp.rps_user_id into v_seat2 from public.rps_match_players mp where mp.match_id = p_match_id and mp.seat = 2;
  if v_seat1 is null or v_seat2 is null then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;
  -- Phase 2 (PO-ON-24, PO-ON-22): the inviter must be connected now, and both players must be free.
  if public.rps_room_lifecycle_on() then
    v_requester := case when v_me = v_seat1 then v_seat2 else v_seat1 end;
    if v_room.lifecycle_managed and not public.rps_member_connected(v_room.id, v_requester, v_now) then
      raise exception 'OPPONENT_AWAY';
    end if;
    perform public.rps_lock_players(v_seat1, v_seat2);
    if public.rps_player_activity(v_me, v_room.id) is not null then
      raise exception 'ALREADY_ACTIVE';
    end if;
    if public.rps_player_activity(v_requester, v_room.id) is not null then
      raise exception 'OPPONENT_BUSY';
    end if;
  end if;
  v_new := public.rps_create_match(v_match.source_type, v_match.source_room_id, v_match.match_format, v_seat1, v_seat2);

  update public.rps_match_rematches
  set status = 'accepted', new_match_id = v_new, updated_at = clock_timestamp()
  where id = v_request.id;

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Sweep and health: the Phase 1 versions plus rooms.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_sweep_games(p_limit integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_item record;
  v_settled integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_rooms integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('rps_sweep_games', 0)) then
    return jsonb_build_object('running', true);
  end if;
  perform public.rps_lock_online_settings();

  for v_item in
    select m.id, m.source_room_id
    from public.rps_matches m
    cross join public.rps_online_settings s
    where s.match_clock and m.clock_managed and m.status = 'in_progress'
      and (m.round_deadline_at <= clock_timestamp() or m.round_opens_at < s.match_clock_resumed_at)
    order by m.round_deadline_at
    limit least(greatest(coalesce(p_limit, 100), 0), 100)
  loop
    begin
      if v_item.source_room_id is not null then
        perform 1 from public.rps_rooms r where r.id = v_item.source_room_id for update skip locked;
        if not found then
          raise exception 'SWEEP_SKIP';
        end if;
      end if;
      perform 1 from public.rps_matches m where m.id = v_item.id for update skip locked;
      if not found then
        raise exception 'SWEEP_SKIP'; -- also releases the room lock of this item
      end if;
      if public.rps_settle_match_locked(v_item.id, clock_timestamp(), false) then
        v_settled := v_settled + 1;
      end if;
    exception when others then
      if sqlerrm = 'SWEEP_SKIP' then
        v_skipped := v_skipped + 1;
      else
        v_failed := v_failed + 1;
        raise warning 'rps_sweep_games: one match failed (sqlstate %)', sqlstate;
        perform public.rps_log_event('match', v_item.id, 'settlement_failed', false);
      end if;
    end;
  end loop;

  -- Phase 2: rooms whose 3 minutes or whose player's 15 seconds are over. Only rooms created with the lifecycle
  -- (lifecycle_managed); older rooms are never selected. Never creates a match.
  for v_item in
    select r.id
    from public.rps_rooms r
    cross join public.rps_online_settings s
    where s.room_lifecycle and r.lifecycle_managed and r.status <> 'closed' and r.expires_at is not null
      and (r.expires_at <= clock_timestamp()
           or (r.status = 'full'
               and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)
               and exists (select 1 from public.rps_room_members rm
                           where rm.room_id = r.id
                             and public.rps_reconnect_deadline(rm.last_seen_at, r.pair_formed_at, s.room_lifecycle_resumed_at)
                                 <= clock_timestamp())))
    order by r.expires_at
    limit least(greatest(coalesce(p_limit, 100), 0), 100)
  loop
    begin
      perform 1 from public.rps_rooms r where r.id = v_item.id for update skip locked;
      if not found then
        v_skipped := v_skipped + 1;
      elsif public.rps_settle_room_locked(v_item.id, clock_timestamp(), false) then
        v_rooms := v_rooms + 1;
      end if;
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'rps_sweep_games: one room failed (sqlstate %)', sqlstate;
      perform public.rps_log_event('room', v_item.id, 'settlement_failed', false);
    end;
  end loop;

  delete from public.rps_lifecycle_events e where e.created_at < clock_timestamp() - interval '30 days';
  return jsonb_build_object('settled', v_settled, 'skipped', v_skipped, 'failed', v_failed, 'rooms', v_rooms);
end;
$$;

create or replace function public.rps_online_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'matchClock', s.match_clock,
    'activeTimedMatches', (select count(*) from public.rps_matches m where m.clock_managed and m.status = 'in_progress'),
    'overdueMatches', (select count(*) from public.rps_matches m
                       where s.match_clock and m.clock_managed and m.status = 'in_progress'
                         and m.round_opens_at >= s.match_clock_resumed_at
                         and m.round_deadline_at < clock_timestamp() - interval '60 seconds'),
    'playersInTwoActiveMatches', (select count(*) from (
                       select mp.rps_user_id
                       from public.rps_match_players mp join public.rps_matches m on m.id = mp.match_id
                       where m.status in ('ready', 'in_progress')
                       group by mp.rps_user_id having count(*) > 1) x),
    'settlementFailures24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'settlement_failed' and e.created_at > clock_timestamp() - interval '24 hours'),
    'roomLifecycle', s.room_lifecycle,
    -- Should be 0: two sweeps have passed.
    'overdueRooms', (select count(*) from public.rps_rooms r
                     where s.room_lifecycle and r.lifecycle_managed and r.status <> 'closed'
                       and greatest(r.expires_at, s.room_lifecycle_resumed_at) < clock_timestamp() - interval '120 seconds'
                       and r.expires_at is not null),
    'expiredRooms24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'room_expired' and e.created_at > clock_timestamp() - interval '24 hours'),
    'removedPlayers24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'member_removed' and e.created_at > clock_timestamp() - interval '24 hours'),
    -- Records from before Phase 1 / Phase 2 (PO-Q10). Nothing ends them automatically, but each one keeps its players
    -- from starting something new while room_lifecycle is on, until they leave it.
    'legacyActiveMatches', (select count(*) from public.rps_matches m
                       where not m.clock_managed and m.status in ('ready', 'in_progress')),
    'legacyOpenRooms', (select count(*) from public.rps_rooms r
                       where not r.lifecycle_managed and r.status <> 'closed'
                         and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)),
    'timedOutRounds24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'round_timed_out' and e.created_at > clock_timestamp() - interval '24 hours'),
    'cancelledMatches24h', (select count(*) from public.rps_lifecycle_events e
                       where e.event = 'match_cancelled' and e.created_at > clock_timestamp() - interval '24 hours')
  )
  from public.rps_online_settings s
  where s.id = 1
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Switches (database owner only). Same rules as in Phase 1. Turning room_lifecycle on again gives every player before a
-- match a full 15 seconds, but never moves a room's expiry.
-- ---------------------------------------------------------------------------------------------------------------------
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

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. Supabase grants new functions to the client roles by default. Replaced functions keep their rights.
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function
  public.rps_matches_room_expiry(),
  public.rps_room_interval(text),
  public.rps_room_lifecycle_on(),
  public.rps_reconnect_deadline(timestamptz, timestamptz, timestamptz),
  public.rps_member_connected(uuid, uuid, timestamptz),
  public.rps_touch_member(uuid, uuid),
  public.rps_lock_players(uuid, uuid),
  public.rps_player_activity(uuid, uuid),
  public.rps_settle_room_locked(uuid, timestamptz, boolean)
  from public, anon, authenticated, service_role;

revoke all on function public.rps_sync_room(uuid), public.rps_get_my_activity() from public, anon, authenticated;
grant execute on function public.rps_sync_room(uuid), public.rps_get_my_activity() to authenticated;

notify pgrst, 'reload schema';

commit;

-- Going back: select public.rps_set_online_switch('room_lifecycle', false); Rooms and matches then behave as in Phase 1.
