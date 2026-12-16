-- =================================================================================================
-- RPS ARENA — Phase 2: the rooms and matches from before the lifecycle that still count as an activity (PO-Q10).
-- READ-ONLY. Manual, by the PO, in the Supabase SQL Editor. Same definitions as legacyOpenRooms and
-- legacyActiveMatches in rps_online_health().
--
-- One row per record and player. "login" is shortened; it is there to recognise your own test accounts.
-- A record is confirmed test data only if you recognise EVERY player of it. Then copy its record_id and the player_ids
-- into phase2_legacy_cleanup.sql.
-- =================================================================================================
with records as (
  select 'room' as kind, r.id as record_id, r.id as room_id, r.status, r.created_at, r.updated_at as last_activity,
         0::bigint as earlier_results
  from public.rps_rooms r
  where not r.lifecycle_managed and r.status <> 'closed'
    and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)
  union all
  select 'match', m.id, m.source_room_id, m.status, m.created_at,
         greatest(m.created_at, (select max(mm.submitted_at) from public.rps_match_moves mm where mm.match_id = m.id)),
         (select count(*) from public.rps_matches o where o.source_room_id = m.source_room_id and o.status = 'completed')
  from public.rps_matches m
  where not m.clock_managed and m.status in ('ready', 'in_progress')
),
players as (
  select x.kind, x.record_id, rm.rps_user_id as player_id
  from records x join public.rps_room_members rm on rm.room_id = x.room_id
  union
  select x.kind, x.record_id, mp.rps_user_id
  from records x join public.rps_match_players mp on x.kind = 'match' and mp.match_id = x.record_id
)
select x.kind, x.record_id, x.room_id, x.status, x.created_at, x.last_activity,
       x.earlier_results,                                  -- finished matches in the same room; the cleanup keeps them
       p.player_id, u.display_name,
       (select string_agg(left(a.email, 3) || '***@' || split_part(a.email, '@', 2), ', ')
        from public.rps_user_identities i join auth.users a on a.id = i.auth_user_id
        where i.rps_user_id = p.player_id) as login,
       (select count(*) from players o where o.player_id = p.player_id) as records_of_this_player
from records x
left join players p on p.kind = x.kind and p.record_id = x.record_id
left join public.rps_users u on u.id = p.player_id
order by x.kind, x.created_at, x.record_id, p.player_id;
