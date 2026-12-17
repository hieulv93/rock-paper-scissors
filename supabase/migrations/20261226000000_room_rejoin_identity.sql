-- =================================================================================================
-- RPS ARENA — Rejoin only into the room that the player lost the seat in (PR-07, PO-ON-28)
-- Requires 20261223000000_room_expiry_30s_numeric_codes.sql. Forward-only. Run manually by the PO, BEFORE the application
-- that uses it is deployed. Way back: supabase/operations/room_rejoin_rollback.sql
--
-- Problem: a page that had lost its seat sent only the Room Code. Codes are given out again an hour after their room closed,
-- so the request could enter another player's new room.
--
--   Why SQL     removing a player deletes the membership. Nothing else says who had a seat, and no client and no server route
--               can read a room without one. So only the database can check the request, in the transaction that joins.
--   Seats       rps_room_former_members remembers who lost a seat in which room. A trigger fills it, whoever removes the
--               player. Players who lost a seat before this migration are not in it: they can still enter the code themselves.
--   Rejoin      rps_rejoin_private_room(room, code): for players who have or had a seat in exactly this room. Everybody
--               else gets ROOM_NOT_FOUND, as for a room that does not exist. The room must be open and still have this code,
--               otherwise ROOM_CLOSED. The join itself is rps_join_private_room with all its rules and, where applied, its
--               limit. If that answered with any other room, everything is undone.
--
-- One table, one trigger, two functions. No existing function, table, row or privilege changes: joining with a code, the
-- room lifecycle, Host transfer and Quick Match stay as they are, and the older application keeps working.
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.rps_room_interval(text)') is null or to_regprocedure('public.rps_join_private_room(text)') is null then
    raise exception 'Precondition failed: 20261223000000_room_expiry_30s_numeric_codes.sql is not applied';
  end if;
  if to_regclass('public.rps_room_former_members') is not null then
    raise exception 'Nothing to do: the migration is already applied';
  end if;
end;
$$;

create table public.rps_room_former_members (
  room_id uuid not null references public.rps_rooms (id) on delete cascade,
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  primary key (room_id, rps_user_id)
);
alter table public.rps_room_former_members enable row level security;
revoke all on public.rps_room_former_members from public, anon, authenticated;

create function public.rps_remember_former_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Not when the room itself is being deleted.
  insert into public.rps_room_former_members (room_id, rps_user_id)
  select r.id, old.rps_user_id from public.rps_rooms r where r.id = old.room_id
  on conflict do nothing;
  return null;
end;
$$;
revoke all on function public.rps_remember_former_member() from public, anon, authenticated, service_role;

create trigger rps_room_members_remember_former
  after delete on public.rps_room_members
  for each row execute function public.rps_remember_former_member();

create function public.rps_rejoin_private_room(p_room_id uuid, p_code text)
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
  v_state jsonb;
begin
  -- The room ID comes from the client and proves nothing: only a seat in this room, now or before, does.
  if not exists (select 1 from public.rps_room_members rm where rm.room_id = p_room_id and rm.rps_user_id = v_me)
     and not exists (select 1 from public.rps_room_former_members f where f.room_id = p_room_id and f.rps_user_id = v_me) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if not exists (select 1 from public.rps_rooms r where r.id = p_room_id and r.join_code = v_code and r.status <> 'closed') then
    raise exception 'ROOM_CLOSED';
  end if;

  v_state := public.rps_join_private_room(v_code);
  -- The join finds its room by the code. Raising here undoes it, so nobody ever sees a seat taken in another room.
  if not v_state ? 'error' and v_state->>'roomId' is distinct from p_room_id::text then
    raise exception 'ROOM_CLOSED';
  end if;
  return v_state;
end;
$$;
revoke all on function public.rps_rejoin_private_room(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.rps_rejoin_private_room(uuid, text) to authenticated;

notify pgrst, 'reload schema';
commit;
