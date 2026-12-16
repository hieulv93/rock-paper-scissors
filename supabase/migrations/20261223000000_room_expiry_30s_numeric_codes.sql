-- =================================================================================================
-- RPS ARENA — Post-match room expiry 30 seconds, and numeric 5-digit room codes (PO decision 2026-12-16)
-- Requires 20261222000000_waiting_room_30_seconds.sql. Forward-only. Run manually by the PO.
--
-- Retention   a room closes 30 seconds (was 3 minutes) after its match was completed, unless a rematch was accepted. The
--             rules around it are unchanged: the accepted rematch clears the expiry (trigger rps_matches_room_expiry), and
--             every request settles an expired room before it does anything else. Stored expiries are not moved.
-- Room code   new rooms get exactly 5 digits, leading zeroes included. With 100,000 codes, uniqueness is now among OPEN
--             rooms (partial unique index) instead of all rooms ever created. A code is also not given out again for an hour
--             after its room closed, so an old code or a late Rejoin does not lead into somebody else's room.
--             Existing rooms keep their 8-character code and can still be joined with it.
-- =================================================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_room_interval(text)') is null then
    raise exception 'Precondition failed: 20261221000000_online_mvp_phase2_room_lifecycle.sql is not applied';
  end if;
  if public.rps_room_interval('waiting') <> interval '30 seconds' then
    raise exception 'Precondition failed: 20261222000000_waiting_room_30_seconds.sql is not applied';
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
    when 'retention' then interval '30 seconds'
    when 'reconnect' then interval '15 seconds'
    when 'connected' then interval '5 seconds'
  end
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Room codes
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_rooms
  drop constraint rps_rooms_join_code_key,
  drop constraint rps_rooms_join_code_check,
  add constraint rps_rooms_join_code_check check (join_code ~ '^([0-9]{5}|[A-HJ-NP-Z2-9]{8})$');

create unique index rps_rooms_open_join_code_key on public.rps_rooms (join_code) where status <> 'closed';
create index rps_rooms_join_code_idx on public.rps_rooms (join_code, created_at desc);

-- A random code that no open or recently closed room has. Two simultaneous creations can still pick the same one: the
-- unique index then refuses the second, and rps_create_private_room tries again with a new code.
create or replace function public.rps_new_join_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_bytes bytea;
  v_code text;
begin
  for v_try in 1..50 loop
    -- The first 4 bytes of a v4 UUID are fully random.
    v_bytes := uuid_send(gen_random_uuid());
    v_code := lpad(((get_byte(v_bytes, 0)::bigint * 16777216 + get_byte(v_bytes, 1) * 65536
                     + get_byte(v_bytes, 2) * 256 + get_byte(v_bytes, 3)) % 100000)::text, 5, '0');
    exit when not exists (
      select 1 from public.rps_rooms r
      where r.join_code = v_code and (r.status <> 'closed' or r.closed_at > clock_timestamp() - interval '1 hour')
    );
  end loop;
  return v_code;
end;
$$;

-- The Phase 2 version, for both code formats and for codes that closed rooms had before.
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
  if v_code !~ '^([0-9]{5}|[A-HJ-NP-Z2-9]{8})$' then
    raise exception 'INVALID_CODE';
  end if;

  -- Row lock serializes concurrent joins of the same room; unique (room_id, seat) is the backstop. At most one open room
  -- has the code. Without one, the latest closed room answers as before (closed, or its state for a member).
  perform public.rps_lock_online_settings();
  select * into v_room from public.rps_rooms where join_code = v_code and status <> 'closed' for update;
  if not found then
    select * into v_room from public.rps_rooms where join_code = v_code
    order by created_at desc, id desc limit 1 for update;
  end if;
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

commit;
