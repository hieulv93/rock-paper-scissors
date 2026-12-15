-- =====================================================================================================================
-- RPS ARENA - WS-09 Online Player Presence: private Realtime channel authorization and authoritative player status
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02 ... 20261216010000_ws08_online_leaderboard.sql. Independent of
-- 20261218000000_public_leaderboard.sql. Forward-only. It adds two indexes to rps_users and replaces one existing
-- function, rps_get_online_leaderboard (one output field, see "Avatar object names"); no table, existing policy or
-- existing grant is changed. Do NOT apply without explicit approval. Rollback notes are at the end of this file.
--
-- Before applying: deploy the application version that contains this file, with SUPABASE_SERVICE_ROLE_KEY set in its
-- server environment. Without the key everything works, but other players show the default avatar.
--
-- Authority: docs/implementation/active/WS-09-Online-Player-Presence-Specification.md (PO approved).
--
-- Who is connected  -> Supabase Realtime Presence on the PRIVATE channel 'rps-online-players' (ephemeral, no table).
-- What they are doing -> rps_get_online_players, from rooms, matches and rematch requests. Nothing a client puts into
--                       Presence is ever used as a status, name or avatar.
--
-- Adds
--   * rps_presence_key(uuid): the player's opaque, stable presence key, derived one-way from the RPS User ID (a random
--     UUID), so the internal ID never reaches clients (H1) and no column is needed. Unique index for the lookup.
--   * rps_presence_can_connect(): TRUE for a signed-in, correctly mapped RPS player only.
--   * rps_get_my_presence_key(): the caller's own key.
--   * rps_get_online_players(keys): display name, avatar key and status for at most 200 keys. No Storage object name,
--     room, match, opponent, e-mail or user ID is returned.
--   * rps_avatar_key(uuid) and rps_get_avatar_object_names(keys): see "Avatar object names".
--   * Two policies on realtime.messages, for role authenticated and this one topic:
--       SELECT (receive)  extensions presence and broadcast. Realtime decides whether a private channel may be joined
--                         from its read policies, broadcast included; nobody can send a broadcast, so none is received.
--       INSERT (send)     extension presence only.
--     Guests (anon) and unmapped accounts match no policy, so their join is refused.
--
-- Status (first match wins)
--   in_match   the player takes part in a match that is 'ready' or 'in_progress'.
--   online     connected, but a match can start without any further action of theirs: they wait in a private room, sit
--              in a full room whose match has not been created yet, or wait for the answer to their own rematch request.
--   available  none of the above. An open room whose last match is completed does not occupy the player.
--   Existing semantics only: rooms and matches have no timeout (PD-03 / PD-04 are open decisions), so an abandoned match
--   or waiting room keeps its status until it is finished or left.
--
-- Avatar object names (security)
--   A signed-in browser can call every function granted to authenticated directly, so none of them may return another
--   player's Storage object name. They return an avatar KEY instead: opaque, derived one-way from the RPS User ID (not
--   from the object name), NULL without a custom avatar, and useless to clients. Only rps_get_avatar_object_names turns
--   keys into object names, and only service_role (the application server) may execute it. The server calls it with keys
--   it has just received from an RPC that validated the caller, then signs the URLs with the caller's own session.
--   rps_get_online_leaderboard (WS-08) returned avatarObjectName to authenticated, the same exposure by another route:
--   it now returns avatarKey. Ranking, paging, currentPlayer and all other fields are copied unchanged. This replaces
--   WS-08 Technical Design 9.4 / 9.5 (object names visible to clients, no service-role key) for signed-in players; see
--   the amendment of 2026-12-15 in that document.
--   After this migration ws08_verification.sql no longer matches that field; ws09_verification.sql checks it instead.
--   rps_get_my_profile and the avatar upload functions still return the caller's OWN object names only.
--
-- Known limit: Realtime cannot verify the presence KEY a client chooses. A modified client of a signed-in player could
-- make another player whose key it has seen appear connected. It can never change a status, a name or an avatar.
-- =====================================================================================================================

begin;

-- Preconditions: fail before changing anything.
do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'rps_rooms' and column_name = 'closed_at')
     or to_regclass('public.rps_match_rematches') is null then
    raise exception 'WS-09 precondition failed: WS-05 / WS-06 are not applied';
  end if;
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'rps_users' and column_name = 'avatar_path') then
    raise exception 'WS-09 precondition failed: WS-07A (profile and avatar) is not applied';
  end if;
  if to_regclass('realtime.messages') is null or to_regprocedure('realtime.topic()') is null then
    raise exception 'WS-09 precondition failed: Realtime Authorization (realtime.messages, realtime.topic()) is missing';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'realtime.messages'::regclass) then
    raise exception 'WS-09 precondition failed: row level security is not enabled on realtime.messages';
  end if;
  if to_regprocedure('public.rps_get_online_players(uuid[])') is not null then
    raise exception 'WS-09 precondition failed: public.rps_get_online_players already exists';
  end if;
  if to_regprocedure('public.rps_get_online_leaderboard(integer,integer)') is null then
    raise exception 'WS-09 precondition failed: WS-08 (20261216010000_ws08_online_leaderboard.sql) is not applied';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Presence key
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_presence_key(p_rps_user_id uuid)
returns uuid
language sql
immutable
strict
set search_path = ''
as $$
  select md5('rps-presence:v1:' || p_rps_user_id::text)::uuid
$$;

create unique index rps_users_presence_key_idx on public.rps_users (public.rps_presence_key(id));

create function public.rps_get_my_presence_key()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Fail closed: NOT_AUTHENTICATED / IDENTITY_NOT_MAPPED.
  return public.rps_presence_key(public.rps_require_user());
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Avatar key, and the server-only way from a key to the Storage object name
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_avatar_key(p_rps_user_id uuid)
returns uuid
language sql
immutable
strict
set search_path = ''
as $$
  select md5('rps-avatar:v1:' || p_rps_user_id::text)::uuid
$$;

create unique index rps_users_avatar_key_idx on public.rps_users (public.rps_avatar_key(id));

-- service_role only (see Privileges): never grant this to anon or authenticated.
create function public.rps_get_avatar_object_names(p_avatar_keys uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_avatar_keys is null or cardinality(p_avatar_keys) > 200 then
    raise exception 'INVALID_AVATAR_KEYS';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'avatarKey', public.rps_avatar_key(u.id),
             'objectName', u.avatar_path)), '[]'::jsonb)
    from public.rps_users u
    where public.rps_avatar_key(u.id) = any (p_avatar_keys) and u.avatar_path is not null
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Channel authorization
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_presence_can_connect()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- NULL for anon, unmapped and PD-12-rejected callers.
  select public.rps_current_user_id() is not null
$$;

create policy rps_online_players_receive on realtime.messages
for select to authenticated
using (
  (select realtime.topic()) = 'rps-online-players'
  and realtime.messages.extension in ('presence', 'broadcast')
  and (select public.rps_presence_can_connect())
);

create policy rps_online_players_track on realtime.messages
for insert to authenticated
with check (
  (select realtime.topic()) = 'rps-online-players'
  and realtime.messages.extension = 'presence'
  and (select public.rps_presence_can_connect())
);

-- ---------------------------------------------------------------------------------------------------------------------
-- Public profile and authoritative status of the connected players
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_get_online_players(p_keys uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.rps_require_user();
  if p_keys is null or cardinality(p_keys) > 200 then
    raise exception 'INVALID_PRESENCE_KEYS';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'key', public.rps_presence_key(u.id),
             'displayName', u.display_name,
             'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end,
             'status', case
               when exists (
                 select 1
                 from public.rps_match_players mp
                 join public.rps_matches m on m.id = mp.match_id
                 where mp.rps_user_id = u.id and m.status in ('ready', 'in_progress')
               ) then 'in_match'
               when exists (
                 select 1
                 from public.rps_room_members rm
                 join public.rps_rooms r on r.id = rm.room_id
                 where rm.rps_user_id = u.id
                   and (r.status = 'waiting'
                        or (r.status = 'full'
                            and not exists (select 1 from public.rps_matches m where m.source_room_id = r.id)))
               ) or exists (
                 select 1
                 from public.rps_match_players mp
                 join public.rps_match_rematches rr on rr.source_match_id = mp.match_id
                 where mp.rps_user_id = u.id and rr.requested_by = u.id and rr.status = 'pending'
               ) then 'online'
               else 'available'
             end)), '[]'::jsonb)
    from public.rps_users u
    where public.rps_presence_key(u.id) = any (p_keys)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- WS-08 leaderboard: copied from 20261216010000_ws08_online_leaderboard.sql; only avatarObjectName became avatarKey
-- (tests/unit/online-avatar-path-security.test.ts compares them).
-- ---------------------------------------------------------------------------------------------------------------------
create or replace function public.rps_get_online_leaderboard(p_page integer default 1, p_page_size integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- Fail closed: NOT_AUTHENTICATED without a session, IDENTITY_NOT_MAPPED without a valid RPS identity mapping. The
  -- caller is always derived from the session; no user identifier is accepted.
  v_me uuid := public.rps_require_user();
  v_offset bigint;
  v_total bigint;
  v_entries jsonb;
  v_player jsonb;
begin
  -- The RPC is directly callable by authenticated browsers: validate bounds here too (the API also returns HTTP 400).
  if p_page is null or p_page < 1 then
    raise exception 'INVALID_LEADERBOARD_PAGE';
  end if;
  if p_page_size is null or p_page_size < 1 or p_page_size > 50 then
    raise exception 'INVALID_LEADERBOARD_PAGE_SIZE';
  end if;
  v_offset := (p_page::bigint - 1) * p_page_size;          -- bigint: a huge page number cannot overflow

  with valid_matches as (
    select m.id, m.winner_seat
    from public.rps_matches m
    join public.rps_match_players mp on mp.match_id = m.id
    where m.status = 'completed'
      and m.completed_at is not null
      and (m.winner_seat is null or m.winner_seat in (1, 2))
    group by m.id, m.winner_seat
    having count(*) = 2
       and count(distinct mp.rps_user_id) = 2
       and count(distinct mp.seat) = 2
       and bool_and(mp.seat in (1, 2))
  ),
  stats as (
    select mp.rps_user_id,
           count(*) filter (where v.winner_seat = mp.seat)                                as wins,
           count(*) filter (where v.winner_seat is null)                                  as draws,
           count(*) filter (where v.winner_seat is not null and v.winner_seat <> mp.seat) as losses
    from valid_matches v
    join public.rps_match_players mp on mp.match_id = v.id
    group by mp.rps_user_id
  ),
  ranked as (
    select s.rps_user_id, s.wins, s.draws, s.losses,
           rank() over (order by s.wins desc, s.draws desc, s.losses asc) as player_rank
    from stats s
    where s.wins + s.draws + s.losses >= 10
  ),
  page_rows as (
    select r.rps_user_id, r.wins, r.draws, r.losses, r.player_rank
    from ranked r
    order by r.wins desc, r.draws desc, r.losses asc, r.rps_user_id    -- private tie order for stable pages only
    offset v_offset
    limit p_page_size
  )
  select
    (select count(*) from ranked),
    coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'rank', p.player_rank,
                 'displayName', u.display_name,
                 'avatarKey', case when u.avatar_path is not null then public.rps_avatar_key(u.id) end,
                 'wins', p.wins,
                 'draws', p.draws,
                 'losses', p.losses,
                 'eligibleMatches', p.wins + p.draws + p.losses,
                 'winRate', case when p.wins + p.losses = 0 then null
                                 else round(100.0 * p.wins / (p.wins + p.losses), 1) end)
               order by p.wins desc, p.draws desc, p.losses asc, p.rps_user_id)
      from page_rows p
      join public.rps_users u on u.id = p.rps_user_id
    ), '[]'::jsonb),
    (
      -- The caller's own statistics and rank, independent of the requested page (rank NULL below 10 matches).
      select jsonb_build_object(
               'rank', (select r.player_rank from ranked r where r.rps_user_id = v_me),
               'wins', coalesce(s.wins, 0),
               'draws', coalesce(s.draws, 0),
               'losses', coalesce(s.losses, 0),
               'eligibleMatches', coalesce(s.wins + s.draws + s.losses, 0),
               'winRate', case when coalesce(s.wins + s.losses, 0) = 0 then null
                               else round(100.0 * s.wins / (s.wins + s.losses), 1) end)
      from (select 1) as one_row
      left join stats s on s.rps_user_id = v_me
    )
  into v_total, v_entries, v_player;

  return jsonb_build_object(
    'page', p_page,
    'pageSize', p_page_size,
    'totalRankedPlayers', v_total,
    'totalPages', ceil(v_total::numeric / p_page_size)::bigint,
    'entries', v_entries,
    'currentPlayer', v_player
  );
end;
$$;


-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. New functions receive default EXECUTE grants: revoke them all, then grant authenticated what it calls
-- itself (the two RPCs, and the predicate that runs inside the policies under the caller's role), and service_role the
-- object name lookup. The replaced leaderboard function keeps its grants.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_presence_key(uuid),
  public.rps_get_my_presence_key(),
  public.rps_presence_can_connect(),
  public.rps_get_online_players(uuid[]),
  public.rps_avatar_key(uuid),
  public.rps_get_avatar_object_names(uuid[])
  from public, anon, authenticated;

grant execute on function
  public.rps_get_my_presence_key(),
  public.rps_presence_can_connect(),
  public.rps_get_online_players(uuid[])
  to authenticated;

grant execute on function public.rps_get_avatar_object_names(uuid[]) to service_role;

-- Postconditions: nothing is committed if a client role could still reach an object name.
do $$
begin
  if has_function_privilege('anon', 'public.rps_get_avatar_object_names(uuid[])', 'execute')
     or has_function_privilege('authenticated', 'public.rps_get_avatar_object_names(uuid[])', 'execute')
     or not has_function_privilege('service_role', 'public.rps_get_avatar_object_names(uuid[])', 'execute') then
    raise exception 'WS-09 postcondition failed: rps_get_avatar_object_names must be executable by service_role only';
  end if;
  if not has_function_privilege('authenticated', 'public.rps_get_online_leaderboard(integer,integer)', 'execute')
     or has_function_privilege('anon', 'public.rps_get_online_leaderboard(integer,integer)', 'execute') then
    raise exception 'WS-09 postcondition failed: rps_get_online_leaderboard grants changed';
  end if;
end;
$$;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed). Two separate things; only A is a safe rollback. This migration stores no data.
--
-- A. Presence only (safe). The Lobby then shows "unavailable" for the list. The patched rps_get_online_leaderboard,
--    rps_avatar_key, rps_users_avatar_key_idx and rps_get_avatar_object_names STAY: the leaderboard and the server need
--    them. To bring Presence back later, write a new migration with only the Presence parts (this file would stop,
--    without changing anything, because the avatar functions already exist).
--   begin;
--   drop policy rps_online_players_track on realtime.messages;
--   drop policy rps_online_players_receive on realtime.messages;
--   drop function public.rps_get_online_players(uuid[]);
--   drop function public.rps_get_my_presence_key();
--   drop function public.rps_presence_can_connect();
--   drop index public.rps_users_presence_key_idx;
--   drop function public.rps_presence_key(uuid);
--   commit;
--
-- B. Avatar security: NOT a safe rollback, so no statements are given. Never restore rps_get_online_leaderboard from
--    20261216010000_ws08_online_leaderboard.sql: that version returns avatarObjectName and lets every signed-in player
--    read other players' Storage object names again. Do not drop the avatar functions either: the leaderboard would fail
--    or lose its avatars. Change this part only with a new, reviewed, PO-approved forward migration that already contains
--    a replacement keeping other players' object names away from clients. If avatars must be switched off quickly, unset
--    SUPABASE_SERVICE_ROLE_KEY on the server: everybody else then shows the default avatar and nothing is exposed.
-- =====================================================================================================================
