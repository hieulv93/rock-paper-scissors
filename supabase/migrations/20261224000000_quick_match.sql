-- =================================================================================================
-- RPS ARENA — Online MVP Phase 3: Quick Match (EXPAND step: everything is added with the switch OFF)
-- Rules: PO-ON-01, 10, 11, 12, 22 and the PO task "Quick Match" (2026-12-17). Design: ONLINE-MVP-TECHNICAL-DESIGN-V1.0.md,
-- Sections 4.2, 8 and 12. Requires 20261223000000_room_expiry_30s_numeric_codes.sql. Forward-only. Run manually by the PO.
--
-- Nothing changes for players until the switch is turned on, a separate and later step that is NOT part of this file:
--   select public.rps_set_online_switch('quick_match', true);      -- needs match_clock and room_lifecycle on
-- The way back is the same call with false: open searches end, running matches continue, Private Rooms are not affected.
--
--   Search      one live request per player, at most 3 minutes from its creation. Nothing moves that time.
--   Pair        the oldest two searching players who are connected. One pairing at a time (advisory lock), so a player is
--               never in two pairs. The players see each other and each has to press START MATCH.
--   Start       the match (Best of 3, no room) is created in the request in which both have pressed and both are
--               connected and free: by rps_create_match, the function every other match comes from. From there on it IS a
--               normal Online match: clock, moves, resolution, sweep and leaderboard are not changed.
--   15 seconds  after the pairing, whoever has not pressed, or is not connected, is dropped. The other keeps searching,
--               with the same place in the queue and the same end. The end of a search comes first, also in a pair.
--   End         matched, cancelled, expired, dropped: final. Searching again is always a new request.
--
-- "Connected" is the player's own signed-in request in the last 5 seconds, as in a Private Room. A searching player who is
-- not connected (closed tab, reload) is skipped, not removed, and is in the queue again as soon as the page is back.
--
-- Lock order: 0 settings, 1 matchmaking (new, advisory, exclusive), 6 players, 7 rows. No function takes the matchmaking
-- lock while it holds a room or a match.
-- =================================================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_sync_room(uuid)') is null or public.rps_room_interval('retention') <> interval '30 seconds' then
    raise exception 'Quick Match precondition failed: 20261223000000_room_expiry_30s_numeric_codes.sql is not applied';
  end if;
  if to_regclass('public.rps_matchmaking_requests') is not null then
    raise exception 'Quick Match precondition failed: this migration is already applied';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema: one switch and one table. No existing table gets a new rule.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_online_settings
  add column quick_match boolean not null default false,
  add constraint rps_online_settings_quick_match_check check (not quick_match or (match_clock and room_lifecycle));

create table public.rps_matchmaking_requests (
  id uuid primary key default gen_random_uuid(),
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  status text not null default 'searching'
    check (status in ('searching', 'paired', 'matched', 'cancelled', 'expired', 'dropped')),
  state_version bigint not null default 1,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null,
  -- The current pair; kept when the pair became a match.
  pair_id uuid,
  pair_seat smallint check (pair_seat in (1, 2)),
  paired_at timestamptz,
  start_pressed_at timestamptz,
  -- Pairs that ended without a match while this player stayed; the page then explains why it searches again.
  failed_pairs integer not null default 0,
  match_id uuid references public.rps_matches (id) on delete restrict,
  ended_at timestamptz,
  constraint rps_matchmaking_pair_check check (
    case when status in ('paired', 'matched') then pair_id is not null and pair_seat is not null and paired_at is not null
         else pair_id is null and pair_seat is null and paired_at is null and start_pressed_at is null end),
  constraint rps_matchmaking_match_check check ((status = 'matched') = (match_id is not null)),
  constraint rps_matchmaking_ended_check check ((status in ('searching', 'paired')) = (ended_at is null))
);

-- The database itself refuses a second live request of a player, a third player in a pair, and a match made from more than
-- one pair.
create unique index rps_matchmaking_one_live_idx on public.rps_matchmaking_requests (rps_user_id)
  where status in ('searching', 'paired');
create unique index rps_matchmaking_pair_idx on public.rps_matchmaking_requests (pair_id, pair_seat) where pair_id is not null;
create unique index rps_matchmaking_match_idx on public.rps_matchmaking_requests (match_id, pair_seat) where match_id is not null;
create index rps_matchmaking_queue_idx on public.rps_matchmaking_requests (created_at, id) where status in ('searching', 'paired');
create index rps_matchmaking_ended_idx on public.rps_matchmaking_requests (ended_at) where ended_at is not null;

alter table public.rps_matchmaking_requests enable row level security;
revoke all on public.rps_matchmaking_requests from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal helpers
-- ---------------------------------------------------------------------------------------------------------------------

-- The times in one place. 'margin': a search that is about to end is not paired any more.
create function public.rps_search_interval(p_name text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case p_name
    when 'search' then interval '3 minutes'
    when 'start' then interval '15 seconds'
    when 'connected' then interval '5 seconds'
    when 'margin' then interval '5 seconds'
  end
$$;

create function public.rps_quick_match_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select s.quick_match from public.rps_online_settings s where s.id = 1
$$;

-- Lock level 1. Every change of the queue holds it to the end of its short transaction.
create function public.rps_lock_matchmaking()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('rps_matchmaking', 0));
end;
$$;

-- One activity per player (PO-ON-22): rooms and matches as before (the existing function, renamed), now also a live
-- search. Everything that starts an activity calls rps_player_activity and thereby refuses a searching player.
alter function public.rps_player_activity(uuid, uuid) rename to rps_player_game_activity;

create function public.rps_player_activity(p_user uuid, p_except_room uuid default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.rps_player_game_activity(p_user, p_except_room), (
    select jsonb_build_object('kind', 'search', 'roomId', null, 'matchId', null, 'requestId', q.id)
    from public.rps_matchmaking_requests q
    where q.rps_user_id = p_user and q.status in ('searching', 'paired') and q.expires_at > clock_timestamp()
  ))
$$;

-- Apply every overdue end in the queue, exactly once. The caller holds the matchmaking lock.
create function public.rps_settle_searches_locked(p_now timestamptz)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ended integer;
begin
  -- The 3 minutes come first. Then the pairs whose 15 seconds are over: out goes who has not pressed or is not connected.
  update public.rps_matchmaking_requests q
  set status = case when q.expires_at <= p_now then 'expired' else 'dropped' end,
      pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null,
      ended_at = p_now, state_version = q.state_version + 1
  where q.status in ('searching', 'paired')
    and (q.expires_at <= p_now
         or (q.status = 'paired' and q.paired_at + public.rps_search_interval('start') <= p_now
             and (q.start_pressed_at is null or q.last_seen_at <= p_now - public.rps_search_interval('connected'))));
  get diagnostics v_ended = row_count;
  if v_ended > 0 then
    perform public.rps_requeue_unpaired();
  end if;
  return v_ended;
end;
$$;

-- A player whose partner is gone searches again: same request, same place in the queue, same end.
create function public.rps_requeue_unpaired()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.rps_matchmaking_requests q
  set status = 'searching', pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null,
      failed_pairs = q.failed_pairs + 1, state_version = q.state_version + 1
  where q.status = 'paired'
    and not exists (select 1 from public.rps_matchmaking_requests o
                    where o.pair_id = q.pair_id and o.id <> q.id and o.status = 'paired')
$$;

-- Pair the longest waiting connected players, two at a time. Not only the caller: a place in the queue does not depend on
-- whose request comes first. The caller holds the matchmaking lock and has settled the queue.
create function public.rps_pair_searches_locked(p_now timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_pair uuid;
begin
  loop
    select array_agg(x.id order by x.created_at, x.id) into v_ids from (
      select q.id, q.created_at
      from public.rps_matchmaking_requests q
      where q.status = 'searching'
        and q.last_seen_at > p_now - public.rps_search_interval('connected')
        and q.expires_at > p_now + public.rps_search_interval('margin')
      order by q.created_at, q.id
      limit 2
    ) x;
    exit when coalesce(cardinality(v_ids), 0) < 2;
    v_pair := gen_random_uuid();
    update public.rps_matchmaking_requests q
    set status = 'paired', pair_id = v_pair, pair_seat = array_position(v_ids, q.id)::smallint, paired_at = p_now,
        start_pressed_at = null, state_version = q.state_version + 1
    where q.id = any (v_ids);
  end loop;
end;
$$;

-- Create the match of a pair when both have pressed START MATCH, are connected and free. A player who is busy after all is
-- taken out (the one-activity rule makes that impossible today; this is the backstop), the other searches again.
create function public.rps_start_pair_locked(p_pair_id uuid, p_now timestamptz)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_seat1 uuid;
  v_seat2 uuid;
  v_match uuid;
  v_busy integer;
begin
  select max(case when q.pair_seat = 1 then q.rps_user_id::text end)::uuid, max(case when q.pair_seat = 2 then q.rps_user_id::text end)::uuid
  into v_seat1, v_seat2
  from public.rps_matchmaking_requests q
  where q.pair_id = p_pair_id and q.status = 'paired' and q.start_pressed_at is not null
    and q.last_seen_at > p_now - public.rps_search_interval('connected');
  if v_seat1 is null or v_seat2 is null then
    return;
  end if;

  perform public.rps_lock_players(v_seat1, v_seat2);
  update public.rps_matchmaking_requests q
  set status = 'cancelled', pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null,
      ended_at = p_now, state_version = q.state_version + 1
  where q.pair_id = p_pair_id and q.status = 'paired' and public.rps_player_game_activity(q.rps_user_id) is not null;
  get diagnostics v_busy = row_count;
  if v_busy > 0 then
    perform public.rps_requeue_unpaired();
    return;
  end if;

  v_match := public.rps_create_match('quick_match', null, 'best_of_3', v_seat1, v_seat2);
  update public.rps_matchmaking_requests q
  set status = 'matched', match_id = v_match, ended_at = p_now, state_version = q.state_version + 1
  where q.pair_id = p_pair_id and q.status = 'paired';
end;
$$;

-- What the owner of a request sees. The opponent's public name and opaque avatar key (as in rps_get_online_players) only
-- while the two are paired. No user id, and nothing about the rest of the queue.
create function public.rps_search_state(p_request_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'requestId', q.id,
    'status', q.status,
    'stateVersion', q.state_version,
    'createdAt', q.created_at,
    'expiresAt', q.expires_at,
    'serverNow', clock_timestamp(),
    'failedPairs', q.failed_pairs,
    'matchId', q.match_id,
    'pair', case when q.status = 'paired' then (
      select jsonb_build_object(
        'pairId', q.pair_id,
        'startBy', least(q.paired_at + public.rps_search_interval('start'), q.expires_at, o.expires_at),
        'viewerStarted', q.start_pressed_at is not null,
        'opponentStarted', o.start_pressed_at is not null,
        'opponent', jsonb_build_object(
          'displayName', u.display_name,
          'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end))
      from public.rps_matchmaking_requests o
      join public.rps_users u on u.id = o.rps_user_id
      where o.pair_id = q.pair_id and o.id <> q.id
    ) end)
  from public.rps_matchmaking_requests q
  where q.id = p_request_id
$$;

-- The caller's own request, or SEARCH_NOT_FOUND: the same answer for a missing one and for another player's.
create function public.rps_require_search(p_request_id uuid, p_me uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.rps_matchmaking_requests q where q.id = p_request_id and q.rps_user_id = p_me) then
    raise exception 'SEARCH_NOT_FOUND';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Player requests
-- ---------------------------------------------------------------------------------------------------------------------

-- QUICK MATCH: a new request. Refused with ALREADY_ACTIVE for a player who is searching (also in another tab), in a room
-- before its match, or in a match.
create function public.rps_search_start()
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

-- What the open page sends at short intervals, and START MATCH when p_start_pair names the pair on the screen (a press for
-- an earlier pair changes nothing; repeating it is safe). In this order: apply what is overdue, record the contact, pair,
-- create the match. A finished request is only read.
create function public.rps_search_advance(p_request_id uuid, p_start_pair uuid)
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

create function public.rps_search_sync(p_request_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.rps_search_advance(p_request_id, null)
$$;

create function public.rps_search_confirm(p_request_id uuid, p_pair_id uuid)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select public.rps_search_advance(p_request_id, p_pair_id)
$$;

-- CANCEL, also of a pair. Either this or the match comes first, never both: a request that is already matched stays so and
-- the answer names the match. Repeating it is safe.
create function public.rps_search_cancel(p_request_id uuid)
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

-- Leave a Quick Match: the same forfeit as leaving a room during its match. There is no room to close. A match that is
-- over keeps its result; repeating it is safe. A Private Room match is left through its room only.
create function public.rps_leave_match(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_me uuid := public.rps_require_user();
  v_seat smallint := public.rps_require_match_participant(p_match_id, v_me);
  v_match public.rps_matches;
  v_now timestamptz;
begin
  perform public.rps_lock_online_settings();
  select * into v_match from public.rps_matches m where m.id = p_match_id for update;
  if v_match.source_type <> 'quick_match' then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  v_now := clock_timestamp();
  perform public.rps_settle_match_locked(p_match_id, v_now, true); -- a timeout that is already due comes first
  update public.rps_matches m
  set status = 'completed', winner_seat = 3 - v_seat, end_reason = 'forfeit', forfeited_seat = v_seat,
      completed_at = v_now, state_version = m.state_version + 1
  where m.id = p_match_id and m.status in ('ready', 'in_progress');
  return public.rps_match_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Sweep. The existing job ("select public.rps_sweep_games()") needs no change: it first ends overdue searches and deletes
-- requests that ended a week ago, then does what it did before. It never waits for the queue: a player's request that
-- holds it settles the same things itself. Nothing depends on the sweep for correctness; overdue requests never count.
-- ---------------------------------------------------------------------------------------------------------------------
alter function public.rps_sweep_games(integer) rename to rps_sweep_rooms_and_matches;

create function public.rps_sweep_games(p_limit integer default 100)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
set lock_timeout = '4s'
as $$
declare
  v_searches integer := 0;
begin
  perform public.rps_lock_online_settings();
  if pg_try_advisory_xact_lock(hashtextextended('rps_matchmaking', 0)) then
    begin
      v_searches := public.rps_settle_searches_locked(clock_timestamp());
      delete from public.rps_matchmaking_requests q where q.ended_at < clock_timestamp() - interval '7 days';
    exception when others then -- rooms and matches must be settled whatever happens here
      raise warning 'rps_sweep_games: searches failed (sqlstate %)', sqlstate;
    end;
  end if;
  return public.rps_sweep_rooms_and_matches(p_limit) || jsonb_build_object('searches', v_searches);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Switches (database owner only): the Phase 2 version plus quick_match, which depends on the other two. Turning it off,
-- itself or with one of them, ends the open searches in the same transaction. Running matches continue.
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
  if p_switch is null or p_switch not in ('match_clock', 'room_lifecycle', 'quick_match') or p_on is null then
    raise exception 'UNKNOWN_SWITCH';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('rps_online_settings', 0));
  if not p_on then
    perform public.rps_lock_matchmaking();
    update public.rps_online_settings set quick_match = false, updated_at = clock_timestamp() where id = 1 and quick_match;
    update public.rps_matchmaking_requests q
    set status = 'cancelled', pair_id = null, pair_seat = null, paired_at = null, start_pressed_at = null,
        ended_at = clock_timestamp(), state_version = q.state_version + 1
    where q.ended_at is null;
  end if;
  if p_switch = 'match_clock' then
    update public.rps_online_settings
    set match_clock = p_on,
        match_clock_resumed_at = case when p_on then clock_timestamp() else match_clock_resumed_at end,
        match_clock_activated_at = case when p_on then coalesce(match_clock_activated_at, clock_timestamp())
                                        else match_clock_activated_at end,
        updated_at = clock_timestamp()
    where id = 1 and match_clock is distinct from p_on;
  elsif p_switch = 'room_lifecycle' then
    update public.rps_online_settings
    set room_lifecycle = p_on,
        room_lifecycle_resumed_at = case when p_on then clock_timestamp() else room_lifecycle_resumed_at end,
        updated_at = clock_timestamp()
    where id = 1 and room_lifecycle is distinct from p_on;
  elsif p_on then
    if not exists (select 1 from public.rps_online_settings s where s.id = 1 and s.match_clock and s.room_lifecycle) then
      raise exception 'QUICK_MATCH_NEEDS_CLOCK_AND_LIFECYCLE';
    end if;
    update public.rps_online_settings set quick_match = true, updated_at = clock_timestamp() where id = 1 and not quick_match;
  end if;
  return (select to_jsonb(s) from public.rps_online_settings s where s.id = 1);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. Supabase grants new functions to the client roles by default. Renamed and replaced functions keep theirs.
-- ---------------------------------------------------------------------------------------------------------------------
revoke all on function
  public.rps_search_interval(text),
  public.rps_quick_match_on(),
  public.rps_lock_matchmaking(),
  public.rps_player_activity(uuid, uuid),
  public.rps_settle_searches_locked(timestamptz),
  public.rps_requeue_unpaired(),
  public.rps_pair_searches_locked(timestamptz),
  public.rps_start_pair_locked(uuid, timestamptz),
  public.rps_search_state(uuid),
  public.rps_require_search(uuid, uuid),
  public.rps_search_advance(uuid, uuid),
  public.rps_sweep_games(integer)
  from public, anon, authenticated, service_role;

revoke all on function
  public.rps_search_start(),
  public.rps_search_sync(uuid),
  public.rps_search_confirm(uuid, uuid),
  public.rps_search_cancel(uuid),
  public.rps_leave_match(uuid)
  from public, anon, authenticated, service_role;
grant execute on function
  public.rps_search_start(),
  public.rps_search_sync(uuid),
  public.rps_search_confirm(uuid, uuid),
  public.rps_search_cancel(uuid),
  public.rps_leave_match(uuid)
  to authenticated;

notify pgrst, 'reload schema';

commit;
