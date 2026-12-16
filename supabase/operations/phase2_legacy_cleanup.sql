-- =================================================================================================
-- RPS ARENA — Phase 2: end the PO's own old test rooms and matches (PO-Q10). Manual, by the PO.
--
-- It ENDS the listed records, it does not delete rows: rooms are closed, matches are cancelled without winner or loser,
-- and the room of such a match is closed. That frees the players, and no foreign key or finished match is touched.
--
-- 1. Run phase2_legacy_inventory.sql and fill the three lists below: only records whose players are ALL your accounts.
-- 2. Run with v_apply = false. It checks everything, changes nothing and ends with the error "DRY RUN OK ...".
-- 3. Set v_apply = true and run again. The last result lists every changed record.
--
-- It stops and changes nothing if a listed record is unknown, already ended, not from before the lifecycle, used in the
-- last hour, or has a player who is not in v_accounts. The full rows are first copied to rps_backup.legacy_cleanup, in
-- the same transaction. An ended room or match cannot be reopened by the application; the copy is the record of it.
-- =================================================================================================
begin;

set local lock_timeout = '5s';

create schema if not exists rps_backup;
revoke all on schema rps_backup from public;
create table if not exists rps_backup.legacy_cleanup (
  id bigint generated always as identity primary key,
  cleaned_at timestamptz not null default now(),
  table_name text not null,
  record_id uuid not null,
  row_data jsonb not null
);
alter table rps_backup.legacy_cleanup enable row level security;

do $$
declare
  v_apply constant boolean := false;

  v_rooms constant uuid[] := array[          -- kind = room:  record_id
    -- '00000000-0000-0000-0000-000000000000'
  ]::uuid[];
  v_matches constant uuid[] := array[        -- kind = match: record_id
    -- '00000000-0000-0000-0000-000000000000'
  ]::uuid[];
  v_accounts constant uuid[] := array[       -- player_id of your own test accounts
    -- '00000000-0000-0000-0000-000000000000'
  ]::uuid[];

  v_all_rooms uuid[];
  v_bad text;
  v_before text;
  v_after text;
  v_id uuid;
  v_closed integer := 0;
begin
  if cardinality(v_rooms) + cardinality(v_matches) = 0 or cardinality(v_accounts) = 0 then
    raise exception 'Nothing to do: fill v_rooms / v_matches and v_accounts first';
  end if;

  -- The order of locks of the application: settings, rooms, matches.
  perform public.rps_lock_online_settings();
  select coalesce(array_agg(distinct x.id), '{}') into v_all_rooms from (
    select unnest(v_rooms) as id
    union select m.source_room_id from public.rps_matches m where m.id = any (v_matches) and m.source_room_id is not null
  ) x;
  perform 1 from public.rps_rooms r where r.id = any (v_all_rooms) order by r.id for update;
  perform 1 from public.rps_matches m where m.source_room_id = any (v_all_rooms) or m.id = any (v_matches) order by m.id for update;

  select string_agg(x.id::text, ', ') into v_bad from unnest(v_rooms) as x(id)
  where not exists (
    select 1 from public.rps_rooms r
    where r.id = x.id and not r.lifecycle_managed and r.status <> 'closed' and r.updated_at < now() - interval '1 hour'
      and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id));
  if v_bad is not null then
    raise exception 'Not an old open room without a match, or used in the last hour: %', v_bad;
  end if;

  select string_agg(x.id::text, ', ') into v_bad from unnest(v_matches) as x(id)
  where not exists (
    select 1 from public.rps_matches m
    where m.id = x.id and not m.clock_managed and m.status in ('ready', 'in_progress')
      and m.created_at < now() - interval '1 hour'
      and not exists (select 1 from public.rps_match_moves mm
                      where mm.match_id = m.id and mm.submitted_at >= now() - interval '1 hour'));
  if v_bad is not null then
    raise exception 'Not an old active match, or used in the last hour: %', v_bad;
  end if;

  select string_agg(distinct p.rps_user_id::text, ', ') into v_bad from (
    select rm.rps_user_id from public.rps_room_members rm where rm.room_id = any (v_all_rooms)
    union select r.created_by from public.rps_rooms r where r.id = any (v_all_rooms)
    union select mp.rps_user_id from public.rps_match_players mp where mp.match_id = any (v_matches)
  ) p
  where p.rps_user_id <> all (v_accounts);
  if v_bad is not null then
    raise exception 'These records also belong to players who are not in v_accounts: %', v_bad;
  end if;

  -- Copy of everything that belongs to the records.
  insert into rps_backup.legacy_cleanup (table_name, record_id, row_data)
  select 'rps_rooms', r.id, to_jsonb(r) from public.rps_rooms r where r.id = any (v_all_rooms)
  union all select 'rps_room_members', rm.room_id, to_jsonb(rm) from public.rps_room_members rm where rm.room_id = any (v_all_rooms)
  union all select 'rps_matches', m.id, to_jsonb(m) from public.rps_matches m where m.id = any (v_matches)
  union all select 'rps_match_players', mp.match_id, to_jsonb(mp) from public.rps_match_players mp where mp.match_id = any (v_matches)
  union all select 'rps_match_moves', mm.match_id, to_jsonb(mm) from public.rps_match_moves mm where mm.match_id = any (v_matches)
  union all select 'rps_match_rounds', mr.match_id, to_jsonb(mr) from public.rps_match_rounds mr where mr.match_id = any (v_matches)
  union all select 'rps_match_rematches', rr.source_match_id, to_jsonb(rr) from public.rps_match_rematches rr
    join public.rps_matches m on m.id = rr.source_match_id where m.source_room_id = any (v_all_rooms);

  -- Finished matches decide W/D/L and the ranking; they must be the same afterwards.
  select count(*) || ':' || coalesce(md5(string_agg(m::text, '|' order by m.id)), '') into v_before
  from public.rps_matches m where m.status = 'completed';

  -- 'mutual_timeout' is the only cancel reason the schema knows: nobody finished the match, nobody wins or loses.
  update public.rps_matches m
  set status = 'cancelled', cancelled_at = clock_timestamp(), cancel_reason = 'mutual_timeout', state_version = state_version + 1
  where m.id = any (v_matches);

  foreach v_id in array v_all_rooms loop
    -- A room that holds another running match stays open.
    if exists (select 1 from public.rps_matches m where m.source_room_id = v_id and m.status in ('ready', 'in_progress')) then
      raise exception 'Room % has another active match that is not in v_matches', v_id;
    end if;
    if exists (select 1 from public.rps_rooms r where r.id = v_id and r.status <> 'closed') then
      perform public.rps_close_room_locked(
        v_id, case when v_id = any (v_rooms) then 'waiting_expired' else 'match_cancelled' end, null::smallint);
      v_closed := v_closed + 1;
    end if;
  end loop;

  select count(*) || ':' || coalesce(md5(string_agg(m::text, '|' order by m.id)), '') into v_after
  from public.rps_matches m where m.status = 'completed';
  if v_after is distinct from v_before then
    raise exception 'Finished matches changed; everything is undone';
  end if;

  if not v_apply then
    raise exception 'DRY RUN OK, nothing was changed. It would cancel % matches and close % rooms', cardinality(v_matches), v_closed;
  end if;
end;
$$;

commit;

select b.cleaned_at, b.table_name, b.record_id, b.row_data ->> 'status' as status_before,
       coalesce((select r.status || ' / ' || r.close_reason from public.rps_rooms r where b.table_name = 'rps_rooms' and r.id = b.record_id),
                (select m.status from public.rps_matches m where m.id = b.record_id)) as status_now,
       public.rps_online_health() as health_now
from rps_backup.legacy_cleanup b
where b.table_name in ('rps_rooms', 'rps_matches')
order by b.id;
