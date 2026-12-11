-- =================================================================================================
-- RPS ARENA — WS-05 Online Rematch
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02, WS-03A/B/C, 20261211000000_ws04_best_of_matches.sql and
-- 20261211010000_ws04_tiebreak.sql. Forward-only; no earlier migration is edited.
-- Do NOT apply without explicit approval. Before applying: take a database backup (Supabase dashboard → Database →
-- Backups, or pg_dump of the public schema). Rollback statements are at the end of this file (commented out).
--
-- Rules (WS-05 specification):
--   * Rematch is available only for a completed match that is the latest match of its room. Either participant may
--     request it; the other participant must explicitly accept. Decline (other participant) and cancel (requester)
--     create no match. Request, accept, decline and cancel are idempotent for retries.
--   * Accepting creates exactly one NEW match in the same room with the same two participants, seats and format
--     (single / best_of_3 / best_of_5), starting clean: in_progress, round 1, 0–0, phase main, no moves or rounds.
--     The completed source match is never changed. WS-04 Main Round / Tie-break rules are unchanged.
--
-- Changes:
--   * rps_match_rematches: one row per rematch request (pending → accepted | declined | cancelled), kept as history.
--     Partial unique indexes allow at most one pending and at most one accepted request per source match;
--     new_match_id is unique; the requester must be a participant of the source match (composite foreign key).
--     Rows leave 'pending' once and never change afterwards (trigger). RLS on, no client table privileges.
--   * RPCs (authenticated only): rps_get_rematch_state, rps_request_rematch, rps_accept_rematch,
--     rps_decline_rematch, rps_cancel_rematch. Each serializes on the room row and the source match row (FOR UPDATE),
--     the same lock order as rps_start_match, so concurrent requests converge on one pending request and concurrent
--     accepts create exactly one match; the unique indexes are the backstop.
--   * rps_start_match (same signature): returns the room's latest match (active OR completed) and creates a match only
--     when the room has none. Previously it created a new match whenever no match was active, which let a client start
--     another match after a completed one without the opponent's consent; a following match is now created only by an
--     accepted rematch. The Online UI already recovers the existing match before calling start, so its flow is unchanged.
-- =================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------------------------------------------------
create table public.rps_match_rematches (
  id uuid primary key default gen_random_uuid(),
  source_match_id uuid not null references public.rps_matches (id) on delete cascade,
  requested_by uuid not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  new_match_id uuid unique references public.rps_matches (id) on delete restrict,
  -- clock_timestamp(): requests made within one transaction still order correctly (latest request = current state).
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  -- The requester is a participant of the source match.
  constraint rps_match_rematches_requester_fk
    foreign key (source_match_id, requested_by) references public.rps_match_players (match_id, rps_user_id) on delete cascade,
  -- A new match exists exactly for an accepted request, and is never the source itself.
  constraint rps_match_rematches_new_match_check check ((status = 'accepted') = (new_match_id is not null)),
  constraint rps_match_rematches_not_self_check check (new_match_id is distinct from source_match_id)
);

-- At most one pending request and at most one resulting match per source match.
create unique index rps_match_rematches_one_pending_idx
  on public.rps_match_rematches (source_match_id) where status = 'pending';
create unique index rps_match_rematches_one_accepted_idx
  on public.rps_match_rematches (source_match_id) where status = 'accepted';
create index rps_match_rematches_source_idx on public.rps_match_rematches (source_match_id, created_at desc);

-- A request leaves 'pending' once; afterwards nothing changes, and its source and requester never change.
create function public.rps_match_rematches_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.source_match_id is distinct from old.source_match_id or new.requested_by is distinct from old.requested_by
     or new.created_at is distinct from old.created_at then
    raise exception 'REMATCH_IMMUTABLE';
  end if;
  if old.status <> 'pending' then
    raise exception 'REMATCH_IMMUTABLE';
  end if;
  return new;
end;
$$;

create trigger rps_match_rematches_guard
  before update on public.rps_match_rematches
  for each row execute function public.rps_match_rematches_guard();

alter table public.rps_match_rematches enable row level security;
revoke all on public.rps_match_rematches from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal: viewer-relative rematch state of a source match (the latest request, or none). No user IDs and no moves.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_rematch_state(p_match_id uuid, p_viewer uuid)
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
    'updatedAt', r.updated_at
  )
  from (select 1) as one
  left join lateral (
    select rr.*
    from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id
    order by rr.created_at desc, rr.id desc
    limit 1
  ) r on true
$$;

-- Internal: the caller's seat in a match, or MATCH_NOT_FOUND (non-participants get the same answer as a missing match).
create function public.rps_require_match_participant(p_match_id uuid, p_me uuid)
returns smallint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_seat smallint;
begin
  if p_match_id is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  select mp.seat into v_seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id and mp.rps_user_id = p_me;
  if v_seat is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  return v_seat;
end;
$$;

-- Internal: lock the source match's room row, then the source match row (same order as rps_start_match), and return
-- the source match. Serializes every rematch operation, rps_start_match and new-match creation for the room.
create function public.rps_lock_rematch_source(p_match_id uuid)
returns public.rps_matches
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_room uuid;
  v_match public.rps_matches;
begin
  select m.source_room_id into v_room from public.rps_matches m where m.id = p_match_id;
  if v_room is not null then
    perform 1 from public.rps_rooms r where r.id = v_room for update;
  end if;
  select * into v_match from public.rps_matches m where m.id = p_match_id for update;
  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  return v_match;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Client RPCs
-- ---------------------------------------------------------------------------------------------------------------------

-- Read the rematch state of a match the caller played in. Read-only: never creates a request or a match.
create function public.rps_get_rematch_state(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- Request a rematch of a completed match. Idempotent: an existing pending request (from either player) or an already
-- accepted one is returned instead of creating another.
create function public.rps_request_rematch(p_match_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  v_match := public.rps_lock_rematch_source(p_match_id);

  if v_match.status <> 'completed' then
    raise exception 'MATCH_NOT_COMPLETED';
  end if;

  -- Already decided or already asked: converge on the existing request.
  if exists (
    select 1 from public.rps_match_rematches rr
    where rr.source_match_id = p_match_id and rr.status in ('pending', 'accepted')
  ) then
    return public.rps_rematch_state(p_match_id, v_me);
  end if;

  -- Only the room's latest match can be rematched: no other match of the room may be active or newer.
  if v_match.source_room_id is null or exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.id <> v_match.id
      and (m.status in ('ready', 'in_progress') or m.created_at > v_match.created_at)
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  insert into public.rps_match_rematches (source_match_id, requested_by) values (p_match_id, v_me);

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- Accept a pending request (the other participant only). Creates the new match and marks the request accepted in the
-- same transaction. Idempotent: a retry after acceptance returns the already created match.
create function public.rps_accept_rematch(p_match_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_match public.rps_matches;
  v_request public.rps_match_rematches;
  v_new uuid;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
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
  if exists (
    select 1 from public.rps_matches m
    where m.source_room_id = v_match.source_room_id and m.status in ('ready', 'in_progress')
  ) then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  -- New match: same room, participants, seats and format; clean state from the column defaults (round 1, 0–0,
  -- phase main, Tie-break counter 0, no winner, no completion time).
  -- created_at uses clock_timestamp() so the new match is always the room's latest (rps_get_room_match order), even
  -- when the source match was created in the same transaction.
  insert into public.rps_matches (
    source_type, source_room_id, status, state_version, created_at, started_at, match_format
  )
  values (
    v_match.source_type, v_match.source_room_id, 'in_progress', 1, clock_timestamp(), clock_timestamp(), v_match.match_format
  )
  returning id into v_new;

  insert into public.rps_match_players (match_id, rps_user_id, seat)
  select v_new, mp.rps_user_id, mp.seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id
  order by mp.seat;

  if (select count(*) from public.rps_match_players mp where mp.match_id = v_new) <> 2 then
    raise exception 'REMATCH_NOT_AVAILABLE';
  end if;

  update public.rps_match_rematches
  set status = 'accepted', new_match_id = v_new, updated_at = clock_timestamp()
  where id = v_request.id;

  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- Decline a pending request (the other participant only). Idempotent for an already declined request.
create function public.rps_decline_rematch(p_match_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_request public.rps_match_rematches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  perform public.rps_lock_rematch_source(p_match_id);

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
    when 'declined' then
      return public.rps_rematch_state(p_match_id, v_me);
    when 'accepted' then
      raise exception 'REMATCH_ALREADY_CREATED';
    when 'cancelled' then
      raise exception 'REMATCH_CANCELLED';
    else
      null;
  end case;

  update public.rps_match_rematches set status = 'declined', updated_at = clock_timestamp() where id = v_request.id;
  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- Cancel a pending request (the requester only). Idempotent for an already cancelled request.
create function public.rps_cancel_rematch(p_match_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_request public.rps_match_rematches;
begin
  perform public.rps_require_match_participant(p_match_id, v_me);
  perform public.rps_lock_rematch_source(p_match_id);

  select * into v_request from public.rps_match_rematches rr
  where rr.id = p_request_id and rr.source_match_id = p_match_id
  for update;
  if not found then
    raise exception 'REMATCH_NOT_FOUND';
  end if;
  if v_request.requested_by <> v_me then
    raise exception 'REMATCH_NOT_ALLOWED';
  end if;

  case v_request.status
    when 'cancelled' then
      return public.rps_rematch_state(p_match_id, v_me);
    when 'accepted' then
      raise exception 'REMATCH_ALREADY_CREATED';
    when 'declined' then
      raise exception 'REMATCH_DECLINED';
    else
      null;
  end case;

  update public.rps_match_rematches set status = 'cancelled', updated_at = clock_timestamp() where id = v_request.id;
  return public.rps_rematch_state(p_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- rps_start_match (replaces the WS-04 version; same signature and privileges): the room's latest match is returned,
-- active or completed. A match is created only when the room has none; following matches come from accepted rematches.
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_start_match(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_match_id uuid;
  v_member_count integer;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Lock the room to serialize simultaneous start requests (and rematch acceptance).
  select * into v_room
  from public.rps_rooms
  where id = p_room_id
  for update;

  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select count(*) into v_member_count
  from public.rps_room_members rm
  where rm.room_id = p_room_id;

  if v_room.status <> 'full' or v_member_count <> 2 then
    raise exception 'ROOM_NOT_FULL';
  end if;

  -- WS-05: the room's latest match, whatever its status (never a second match without an accepted rematch).
  select m.id into v_match_id
  from public.rps_matches m
  join public.rps_match_players mp on mp.match_id = m.id and mp.rps_user_id = v_me
  where m.source_room_id = p_room_id
  order by m.created_at desc, m.id desc
  limit 1;

  if v_match_id is null then
    -- The match inherits the room's format, chosen by the creator; it never changes afterwards.
    insert into public.rps_matches (
      source_type, source_room_id, status, state_version, started_at, match_format
    )
    values ('private_room', p_room_id, 'in_progress', 1, now(), v_room.match_format)
    returning id into v_match_id;

    insert into public.rps_match_players (match_id, rps_user_id, seat)
    select v_match_id, rm.rps_user_id, rm.seat
    from public.rps_room_members rm
    where rm.room_id = p_room_id
    order by rm.seat;

    if (select count(*) from public.rps_match_players mp where mp.match_id = v_match_id) <> 2 then
      raise exception 'ROOM_NOT_FULL';
    end if;
  end if;

  return public.rps_match_state(v_match_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges: helpers callable by no client role; client RPCs by authenticated only. New functions receive Supabase's
-- default grants, so each is revoked explicitly before the client grants. rps_start_match keeps its existing grants.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_match_rematches_guard(),
  public.rps_rematch_state(uuid, uuid),
  public.rps_require_match_participant(uuid, uuid),
  public.rps_lock_rematch_source(uuid),
  public.rps_get_rematch_state(uuid),
  public.rps_request_rematch(uuid),
  public.rps_accept_rematch(uuid, uuid),
  public.rps_decline_rematch(uuid, uuid),
  public.rps_cancel_rematch(uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_get_rematch_state(uuid),
  public.rps_request_rematch(uuid),
  public.rps_accept_rematch(uuid, uuid),
  public.rps_decline_rematch(uuid, uuid),
  public.rps_cancel_rematch(uuid, uuid)
  to authenticated;

commit;

-- =================================================================================================
-- ROLLBACK (manual, only if needed; review first). Matches already created by accepted rematches are ordinary matches
-- and are kept. Restore rps_start_match by re-running its definition from 20261211000000_ws04_best_of_matches.sql.
--
-- begin;
-- drop function public.rps_get_rematch_state(uuid);
-- drop function public.rps_request_rematch(uuid);
-- drop function public.rps_accept_rematch(uuid, uuid);
-- drop function public.rps_decline_rematch(uuid, uuid);
-- drop function public.rps_cancel_rematch(uuid, uuid);
-- drop function public.rps_lock_rematch_source(uuid);
-- drop function public.rps_require_match_participant(uuid, uuid);
-- drop function public.rps_rematch_state(uuid, uuid);
-- drop table public.rps_match_rematches;          -- drops its trigger
-- drop function public.rps_match_rematches_guard();
-- -- then: create or replace function public.rps_start_match(...)  -- WS-04 version
-- commit;
-- =================================================================================================
