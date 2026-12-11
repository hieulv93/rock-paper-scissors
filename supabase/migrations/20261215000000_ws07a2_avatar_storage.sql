-- =====================================================================================================================
-- RPS ARENA - WS-07A.2 Player Profile: Avatar Upload / Private Storage
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): 20261210000000_ws01_ws02_identity_private_room.sql and
-- 20261214000000_ws07a1_profile_foundation.sql. Forward-only; no earlier migration is edited. Do NOT apply without
-- explicit approval. Take a database backup first. Rollback notes are at the end of this file.
--
-- PO-approved decisions (WS-07A.2): D1 opaque object name 'v1/<random uuid>' per upload (never an RPS User ID or auth
-- id) - D2 the API returns only a short-lived signed URL, never the object path - D3 the server decodes and re-encodes
-- every image with sharp, so the bucket only ever receives normalized 512x512 WebP - D4 static JPEG/PNG/WebP input only
-- - D5 2 MiB input - D7 15-minute signed URLs - D8 uploads go through the same-origin server API with the player's own
-- session (no service-role key anywhere) - D9 no Profile UI and no other-player avatar access (WS-07A.3 / WS-07A.4).
--
-- Ownership model
--   * public.rps_avatar_objects records every object name the database ever handed out, with its owner (RPS User ID)
--     and state:  pending  -> current | retired      (reserved for one upload; superseded or abandoned)
--                 current  -> retired                 (replaced or removed)
--                 retired  -> deleted                 (object confirmed gone from Storage)
--     Rows are never deleted (history and orphan tracking). Clients have no access to the table.
--   * Storage RLS policies on storage.objects (bucket rps-avatars, role authenticated only) delegate to SECURITY
--     DEFINER helpers that resolve the caller through rps_current_user_id() (PD-12 fail-closed mapping):
--       INSERT only into the caller's own unexpired PENDING reservation (exact name match; no path from clients);
--       SELECT only the caller's own objects, and only in the states the Storage API needs to read them: the CURRENT
--         avatar the caller's profile references (signing), a live PENDING reservation (the RETURNING of the upload
--         INSERT), and RETIRED/DELETED objects that are deletable (the row read of Storage deletes). Expired pending
--         reservations and any object still referenced elsewhere are not readable;
--       DELETE only the caller's own RETIRED/DELETED objects that no player references as avatar_path;
--       no UPDATE policy: an object can never be overwritten.
--
-- Concurrency and consistency
--   * Serialization: every avatar RPC first locks the caller's rps_users row (SELECT ... FOR UPDATE), so begin, commit,
--     abandon, remove and cleanup of one player run one at a time, each in its own transaction.
--   * Newest intent wins: rps_begin_avatar_upload retires any earlier pending reservation and rps_remove_my_avatar
--     retires both the current avatar and any pending reservation. A superseded reservation can no longer be stored
--     (INSERT policy requires PENDING) or committed (commit requires PENDING), so an older request can never overwrite
--     a newer avatar or undo a removal.
--   * Second line of defence in the database itself:
--       - partial unique indexes: at most one PENDING and at most one CURRENT object per player;
--       - composite foreign key (rps_users.id, avatar_path) -> (rps_avatar_objects.rps_user_id, object_name): a player
--         can only reference an object they own;
--       - guard trigger: object rows are immutable except for forward state transitions, and are never deleted;
--       - deferred constraint triggers: at commit, avatar_path equals the player's single CURRENT object (or both are
--         absent).
--   * Failure handling (server side, src/features/online/server-api.ts):
--       - upload fails  -> abandon the reservation; the current avatar is untouched;
--       - commit fails  -> abandon (pending -> retired) and delete the new object; the current avatar is untouched;
--       - after commit / remove the previous object is retired and deleted best effort;
--       - any object that could not be deleted stays RETIRED (or DELETED-but-present) and is returned again by
--         rps_cleanup_my_avatars() on the player's next upload or removal. Cleanup and removal are idempotent.
--     Storage rows cannot be deleted with SQL (Supabase blocks it); only the Storage API deletes objects.
--
-- Hosted Supabase Storage assumptions (UNRESOLVED: not verifiable locally; confirm on rps-arena-dev before relying on
-- them, with ws07a2_verification.sql and an authorized integration test):
--   S1 storage.objects has RLS enabled and the role authenticated holds the standard Supabase table privileges on it,
--      so these policies alone decide access; anon holds no policy here and gets nothing.
--   S2 Storage permissive policies are OR-ed. Any other policy on storage.objects that does not filter on bucket_id, or
--      that names rps-avatars, would widen avatar access; ws07a2_verification.sql (WS07A2-0) fails if one exists.
--      Policies scoped to other buckets do not affect this bucket.
--   S3 The Storage API upload with upsert=false performs an INSERT whose row must also satisfy the SELECT policy
--      (INSERT ... RETURNING); a live PENDING reservation is therefore readable. With upsert=true it would also need an
--      UPDATE policy, which deliberately does not exist.
--   S4 Storage API deletes read the rows they delete (DELETE ... RETURNING), so deletable RETIRED/DELETED objects are
--      readable by their owner; the current avatar is neither readable through that path nor deletable.
--   S5 createSignedUrl checks the SELECT policy for the caller when signing; the signed URL itself is then honoured
--      until it expires (15 minutes) without further policy checks, even if the avatar is replaced meanwhile.
--   S6 storage.objects owner/owner_id columns are not used for authorization: ownership comes only from
--      public.rps_avatar_objects. The bucket's file_size_limit and allowed_mime_types are enforced by the Storage API
--      (a backstop; the server already normalizes every image to WebP below 2 MiB).
--   S7 The Storage schema (storage.buckets columns, storage.objects bucket_id/name) matches the current hosted
--      version; this migration inserts into storage.buckets and reads storage.objects directly.
--
-- ID and mapping preservation (read-only; run before AND after applying, results must be identical):
--   select count(*), md5(string_agg(concat_ws('|', id, created_at, display_name, avatar_path), ',' order by id))
--     from public.rps_users;
--   select count(*), md5(string_agg(concat_ws('|', id, rps_user_id, provider, provider_subject, auth_user_id,
--     link_method, linked_at), ',' order by id)) from public.rps_user_identities;
-- =====================================================================================================================

begin;

-- Precondition: WS-07A.1 wrote no avatar, so every avatar_path is still NULL (the new foreign key relies on it).
do $$
begin
  if exists (select 1 from public.rps_users where avatar_path is not null) then
    raise exception 'WS-07A.2 precondition failed: public.rps_users.avatar_path must be NULL for every player';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Ownership table
-- ---------------------------------------------------------------------------------------------------------------------
create table public.rps_avatar_objects (
  object_name text primary key
    check (object_name ~ '^v1/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  state text not null check (state in ('pending', 'current', 'retired', 'deleted')),
  created_at timestamptz not null default now(),
  -- The reservation deadline: an upload must be stored and committed before it (pending state only).
  expires_at timestamptz not null,
  state_changed_at timestamptz not null default now(),
  constraint rps_avatar_objects_expiry_check check (expires_at > created_at),
  constraint rps_avatar_objects_owner_key unique (rps_user_id, object_name)
);

create unique index rps_avatar_objects_one_pending_idx on public.rps_avatar_objects (rps_user_id) where state = 'pending';
create unique index rps_avatar_objects_one_current_idx on public.rps_avatar_objects (rps_user_id) where state = 'current';
create index rps_avatar_objects_user_state_idx on public.rps_avatar_objects (rps_user_id, state);

-- A player can only reference an object they own. NULL avatar_path (the default avatar) is not checked (MATCH SIMPLE).
alter table public.rps_users
  add constraint rps_users_avatar_object_fkey
  foreign key (id, avatar_path) references public.rps_avatar_objects (rps_user_id, object_name);

-- Rows are created PENDING, change state only forward, keep their identity fields, and are never deleted.
create function public.rps_avatar_objects_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'AVATAR_OBJECT_IMMUTABLE';
  end if;
  if tg_op = 'INSERT' then
    if new.state <> 'pending' then
      raise exception 'AVATAR_STATE_TRANSITION';
    end if;
    return new;
  end if;
  if new.object_name <> old.object_name or new.rps_user_id <> old.rps_user_id
     or new.created_at <> old.created_at or new.expires_at <> old.expires_at then
    raise exception 'AVATAR_OBJECT_IMMUTABLE';
  end if;
  if new.state <> old.state then
    if not ((old.state = 'pending' and new.state in ('current', 'retired'))
         or (old.state = 'current' and new.state = 'retired')
         or (old.state = 'retired' and new.state = 'deleted')) then
      raise exception 'AVATAR_STATE_TRANSITION';
    end if;
    new.state_changed_at := now();
  end if;
  return new;
end;
$$;

create trigger rps_avatar_objects_guard
before insert or update or delete on public.rps_avatar_objects
for each row execute function public.rps_avatar_objects_guard();

-- At commit time a player's avatar_path equals their single CURRENT object, or both are absent.
create function public.rps_avatar_consistency_check()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_user uuid;
begin
  -- Separate statements: each table's NEW only has its own columns (one CASE would reference both and fail).
  if tg_table_name = 'rps_users' then
    v_user := new.id;
  else
    v_user := new.rps_user_id;
  end if;
  if (select u.avatar_path from public.rps_users u where u.id = v_user)
     is distinct from
     (select o.object_name from public.rps_avatar_objects o where o.rps_user_id = v_user and o.state = 'current') then
    raise exception 'AVATAR_STATE_INCONSISTENT';
  end if;
  return null;
end;
$$;

create constraint trigger rps_avatar_objects_consistency
after insert or update on public.rps_avatar_objects
deferrable initially deferred
for each row execute function public.rps_avatar_consistency_check();

create constraint trigger rps_users_avatar_consistency
after update of avatar_path on public.rps_users
deferrable initially deferred
for each row execute function public.rps_avatar_consistency_check();

-- ---------------------------------------------------------------------------------------------------------------------
-- Internal helpers (no client role may execute them)
-- ---------------------------------------------------------------------------------------------------------------------

-- Resolves the caller (NOT_AUTHENTICATED / IDENTITY_NOT_MAPPED, PD-12 fail-closed) and locks their rps_users row: every
-- avatar operation of one player is serialized behind this lock until its transaction ends.
create function public.rps_lock_my_avatar_owner()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
begin
  perform 1 from public.rps_users u where u.id = v_me for update;
  if not found then
    raise exception 'IDENTITY_NOT_MAPPED';
  end if;
  return v_me;
end;
$$;

-- The caller's own profile record, same shape as rps_get_my_profile(). avatarPath is internal: the server turns it into
-- a signed URL and never returns it to the client.
create function public.rps_profile_record(p_rps_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('displayName', u.display_name, 'avatarPath', u.avatar_path, 'updatedAt', u.updated_at)
  from public.rps_users u
  where u.id = p_rps_user_id
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Storage policy helpers. Called by the storage.objects policies under the authenticated role, so they are executable
-- by authenticated; they only ever answer for the caller's own objects.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_avatar_can_insert(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rps_avatar_objects o
    where o.object_name = p_name
      and o.rps_user_id = public.rps_current_user_id()
      and o.state = 'pending'
      and o.expires_at > now()
  )
$$;

create function public.rps_avatar_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Own objects only, and only in the states the Storage API must read (see assumptions S3-S5 above):
  --   CURRENT that the caller's own profile references (signing the avatar URL);
  --   live PENDING (the upload INSERT ... RETURNING);
  --   RETIRED/DELETED that nobody references (exactly the rows rps_avatar_can_delete allows deleting).
  select exists (
    select 1
    from public.rps_avatar_objects o
    where o.object_name = p_name
      and o.rps_user_id = public.rps_current_user_id()
      and (
        (o.state = 'current'
          and exists (select 1 from public.rps_users u where u.id = o.rps_user_id and u.avatar_path = o.object_name))
        or (o.state = 'pending' and o.expires_at > now())
        or (o.state in ('retired', 'deleted')
          and not exists (select 1 from public.rps_users u where u.avatar_path = o.object_name))
      )
  )
$$;

create function public.rps_avatar_can_delete(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rps_avatar_objects o
    where o.object_name = p_name
      and o.rps_user_id = public.rps_current_user_id()
      and o.state in ('retired', 'deleted')
  )
  and not exists (select 1 from public.rps_users u where u.avatar_path = p_name)
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- RPCs (authenticated only). None accepts a user identifier; object names are generated here and every name argument
-- is checked against the caller's own rows.
-- ---------------------------------------------------------------------------------------------------------------------

-- Reserves a fresh object name for one upload (10 minutes). Supersedes any earlier pending reservation.
create function public.rps_begin_avatar_upload()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_lock_my_avatar_owner();
  v_name text := 'v1/' || gen_random_uuid()::text;
  v_expires timestamptz := now() + interval '10 minutes';
begin
  update public.rps_avatar_objects
  set state = 'retired'
  where rps_user_id = v_me and state = 'pending';

  insert into public.rps_avatar_objects (object_name, rps_user_id, state, expires_at)
  values (v_name, v_me, 'pending', v_expires);

  return jsonb_build_object('objectName', v_name, 'expiresAt', v_expires);
end;
$$;

-- Makes the stored reservation the current avatar; the previous avatar becomes RETIRED (deleted by cleanup).
create function public.rps_commit_avatar_upload(p_object_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_lock_my_avatar_owner();
  v_object public.rps_avatar_objects%rowtype;
begin
  select * into v_object
  from public.rps_avatar_objects o
  where o.object_name = p_object_name and o.rps_user_id = v_me;

  if not found then
    raise exception 'AVATAR_UPLOAD_NOT_FOUND';
  end if;
  if v_object.state <> 'pending' then
    raise exception 'AVATAR_UPLOAD_SUPERSEDED';
  end if;
  if v_object.expires_at <= now() then
    raise exception 'AVATAR_UPLOAD_EXPIRED';
  end if;
  if not exists (select 1 from storage.objects s where s.bucket_id = 'rps-avatars' and s.name = p_object_name) then
    raise exception 'AVATAR_UPLOAD_FAILED';
  end if;

  update public.rps_avatar_objects set state = 'retired' where rps_user_id = v_me and state = 'current';
  update public.rps_avatar_objects set state = 'current' where object_name = p_object_name;
  update public.rps_users set avatar_path = p_object_name, updated_at = now() where id = v_me;

  return public.rps_profile_record(v_me);
end;
$$;

-- Gives up the caller's reservation (pending -> retired) so its object, if stored, can be deleted. Idempotent: any
-- other state, another player's name or an unknown name changes nothing.
create function public.rps_abandon_avatar_upload(p_object_name text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_lock_my_avatar_owner();
begin
  update public.rps_avatar_objects
  set state = 'retired'
  where object_name = p_object_name and rps_user_id = v_me and state = 'pending';
end;
$$;

-- Restores the default avatar. Also supersedes a pending upload (removal is the newer intent). Idempotent.
create function public.rps_remove_my_avatar()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_lock_my_avatar_owner();
begin
  update public.rps_users set avatar_path = null, updated_at = now() where id = v_me and avatar_path is not null;
  update public.rps_avatar_objects set state = 'retired' where rps_user_id = v_me and state in ('current', 'pending');
  return public.rps_profile_record(v_me);
end;
$$;

-- Reconciles the caller's objects and returns the names the server must delete through the Storage API:
--   expired PENDING -> RETIRED; RETIRED whose object is gone -> DELETED;
--   returns every RETIRED or DELETED object that still exists (a DELETED row can only have an object again if an upload
--   that passed the INSERT policy before its reservation was superseded finished afterwards).
-- Idempotent: calling it again after the deletes marks them DELETED and returns an empty list.
create function public.rps_cleanup_my_avatars()
returns text[]
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_lock_my_avatar_owner();
  v_names text[];
begin
  update public.rps_avatar_objects
  set state = 'retired'
  where rps_user_id = v_me and state = 'pending' and expires_at <= now();

  update public.rps_avatar_objects o
  set state = 'deleted'
  where o.rps_user_id = v_me and o.state = 'retired'
    and not exists (select 1 from storage.objects s where s.bucket_id = 'rps-avatars' and s.name = o.object_name);

  select coalesce(array_agg(o.object_name order by o.object_name), '{}')
  into v_names
  from public.rps_avatar_objects o
  where o.rps_user_id = v_me and o.state in ('retired', 'deleted')
    and exists (select 1 from storage.objects s where s.bucket_id = 'rps-avatars' and s.name = o.object_name);

  return v_names;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Private bucket: never public; only the normalized WebP output of the server is accepted; 2 MiB backstop.
-- ---------------------------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('rps-avatars', 'rps-avatars', false, 2097152, array['image/webp']);

-- Storage RLS policies (authenticated only; anon has none). No UPDATE policy: objects are never overwritten.
create policy rps_avatars_insert_own_reservation on storage.objects
for insert to authenticated
with check (bucket_id = 'rps-avatars' and public.rps_avatar_can_insert(name));

create policy rps_avatars_select_own on storage.objects
for select to authenticated
using (bucket_id = 'rps-avatars' and public.rps_avatar_can_read(name));

create policy rps_avatars_delete_own_retired on storage.objects
for delete to authenticated
using (bucket_id = 'rps-avatars' and public.rps_avatar_can_delete(name));

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. RLS on the new table with no policies and no client grants (deny by default). New functions receive
-- default EXECUTE grants: revoke them all, then grant the RPCs and the three policy helpers to authenticated only.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_avatar_objects enable row level security;
revoke all on public.rps_avatar_objects from public, anon, authenticated;

revoke execute on function
  public.rps_avatar_objects_guard(),
  public.rps_avatar_consistency_check(),
  public.rps_lock_my_avatar_owner(),
  public.rps_profile_record(uuid),
  public.rps_avatar_can_insert(text),
  public.rps_avatar_can_read(text),
  public.rps_avatar_can_delete(text),
  public.rps_begin_avatar_upload(),
  public.rps_commit_avatar_upload(text),
  public.rps_abandon_avatar_upload(text),
  public.rps_remove_my_avatar(),
  public.rps_cleanup_my_avatars()
  from public, anon, authenticated;

grant execute on function
  public.rps_avatar_can_insert(text),
  public.rps_avatar_can_read(text),
  public.rps_avatar_can_delete(text),
  public.rps_begin_avatar_upload(),
  public.rps_commit_avatar_upload(text),
  public.rps_abandon_avatar_upload(text),
  public.rps_remove_my_avatar(),
  public.rps_cleanup_my_avatars()
  to authenticated;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed; review first). Players lose their uploaded avatars (the default avatar returns).
--   1. Through the Storage API (dashboard or an authorized admin client): delete every object of bucket rps-avatars,
--      then delete the bucket. SQL cannot delete Storage objects.
--   2. begin;
--      drop policy rps_avatars_insert_own_reservation on storage.objects;
--      drop policy rps_avatars_select_own on storage.objects;
--      drop policy rps_avatars_delete_own_retired on storage.objects;
--      drop trigger rps_users_avatar_consistency on public.rps_users;
--      update public.rps_users set avatar_path = null where avatar_path is not null;
--      alter table public.rps_users drop constraint rps_users_avatar_object_fkey;
--      drop function public.rps_cleanup_my_avatars(); drop function public.rps_remove_my_avatar();
--      drop function public.rps_abandon_avatar_upload(text); drop function public.rps_commit_avatar_upload(text);
--      drop function public.rps_begin_avatar_upload();
--      drop function public.rps_avatar_can_delete(text); drop function public.rps_avatar_can_read(text);
--      drop function public.rps_avatar_can_insert(text);
--      drop function public.rps_profile_record(uuid); drop function public.rps_lock_my_avatar_owner();
--      drop table public.rps_avatar_objects;   -- also drops its triggers
--      drop function public.rps_avatar_consistency_check(); drop function public.rps_avatar_objects_guard();
--      commit;
-- =====================================================================================================================
