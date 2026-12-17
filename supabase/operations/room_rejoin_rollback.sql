-- =================================================================================================
-- RPS ARENA — Rollback of 20261226000000_room_rejoin_identity.sql. Run manually by the PO only.
--
-- Removes the function, the trigger and the list of former seats. Rooms, members and matches are not changed. The current
-- application then refuses Rejoin; a player can still enter the Room Code in the Lobby. Do NOT go back to an application from
-- before the fix: its Rejoin can enter another player's room (PR-07).
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.rps_room_former_members') is null then
    raise exception 'Nothing to do: the migration is not applied';
  end if;
end;
$$;

drop function public.rps_rejoin_private_room(uuid, text);
drop trigger rps_room_members_remember_former on public.rps_room_members;
drop function public.rps_remember_former_member();
drop table public.rps_room_former_members;

notify pgrst, 'reload schema';
commit;
