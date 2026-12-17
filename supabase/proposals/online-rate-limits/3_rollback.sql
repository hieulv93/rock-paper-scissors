-- =================================================================================================
-- Rollback of 1_migration.sql. NOT EXECUTED: the limits are in use. Run by the PO only, if they must be removed.
--
-- Gives the original functions their names and privileges back and removes the new table, which holds nothing but the
-- times of recent attempts. Rooms, matches and avatars are not changed. The deployed application works with both states.
-- =================================================================================================
begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.rps_rate_limit_hits') is null then
    raise exception 'Nothing to do: the limits are not applied';
  end if;
end;
$$;

drop function public.rps_join_private_room(text);
drop function public.rps_create_private_room(text);
drop function public.rps_begin_avatar_upload();
drop function public.rps_count_attempt(uuid, text, integer, interval);
drop table public.rps_rate_limit_hits;

alter function public.rps_join_private_room_unlimited(text) rename to rps_join_private_room;
alter function public.rps_create_private_room_unlimited(text) rename to rps_create_private_room;
alter function public.rps_begin_avatar_upload_unlimited() rename to rps_begin_avatar_upload;
grant execute on function public.rps_join_private_room(text), public.rps_create_private_room(text),
  public.rps_begin_avatar_upload() to authenticated;

notify pgrst, 'reload schema';
commit;
