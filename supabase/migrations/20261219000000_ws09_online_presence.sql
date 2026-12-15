-- =====================================================================================================================
-- RPS ARENA - WS-09 Online Player Presence: private Realtime channel authorization and authoritative player status
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02 ... 20261216010000_ws08_online_leaderboard.sql. Independent of
-- 20261218000000_public_leaderboard.sql. Forward-only; no existing table, function, policy or grant is changed (one
-- index is added to rps_users). Do NOT apply without explicit approval. Rollback notes are at the end of this file.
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
--   * rps_get_online_players(keys): display name, current avatar object name (signed by the server, never returned by
--     the HTTP API) and status for at most 200 keys. No room, match, opponent, e-mail or user ID is returned.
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
             'avatarObjectName', u.avatar_path,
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
-- Privileges. New functions receive default EXECUTE grants: revoke them all, then grant authenticated what it calls
-- itself (the two RPCs, and the predicate that runs inside the policies under the caller's role).
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_presence_key(uuid),
  public.rps_get_my_presence_key(),
  public.rps_presence_can_connect(),
  public.rps_get_online_players(uuid[])
  from public, anon, authenticated;

grant execute on function
  public.rps_get_my_presence_key(),
  public.rps_presence_can_connect(),
  public.rps_get_online_players(uuid[])
  to authenticated;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed). This migration stores no data; the Lobby then shows "unavailable" for the list.
--   begin;
--   drop policy rps_online_players_track on realtime.messages;
--   drop policy rps_online_players_receive on realtime.messages;
--   drop function public.rps_get_online_players(uuid[]);
--   drop function public.rps_get_my_presence_key();
--   drop function public.rps_presence_can_connect();
--   drop index public.rps_users_presence_key_idx;
--   drop function public.rps_presence_key(uuid);
--   commit;
-- =====================================================================================================================
