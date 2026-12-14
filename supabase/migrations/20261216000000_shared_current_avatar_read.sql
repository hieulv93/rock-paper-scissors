-- =====================================================================================================================
-- RPS ARENA - Shared authenticated current-avatar read (WS-08 WP-01; shared with WS-07A.4 Online integration)
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): WS-01/WS-02 ... 20261215000000_ws07a2_avatar_storage.sql. Forward-only;
-- no earlier migration, policy or helper is edited. Do NOT apply without explicit Gate B approval. Take a database
-- backup first. Rollback notes are at the end of this file.
--
-- PO-approved (WS-08 Gate A, WP-01): R1 - other players' avatars are readable only through the Storage signing
-- operations storage.object.sign and storage.object.sign_many; a separate helper rps_avatar_can_read_shared(text);
-- owner-only upload, replacement and deletion stay exactly as in WS-07A.2.
--
-- Adds
--   * public.rps_avatar_can_read_shared(text): TRUE only when the caller is an authenticated, mapped RPS player AND the
--     object is some player's CURRENT avatar that the same player's profile references (rps_users.avatar_path) at
--     authorization time. PENDING, RETIRED, DELETED, superseded, unreferenced and unknown names never match.
--   * Storage SELECT policy rps_avatars_select_current_shared on storage.objects: role authenticated, bucket
--     rps-avatars, Storage operations storage.object.sign / storage.object.sign_many only, plus the helper.
--
-- Why operation-scoped
--   One SELECT policy governs Storage list, list_v2, download, info and signing alike. A policy based only on "object
--   is current" would let any signed-in player LIST every current avatar name (and its metadata) in the bucket; opaque
--   v1/<uuid> names only reduce guessability, they do not prevent listing. The Storage API sets the transaction-local
--   setting storage.operation for each request; storage.allow_any_operation() compares it (a 'storage.' prefix is
--   optional on both sides). An unset or empty operation never matches, so direct SQL, list, list_v2,
--   get_authenticated, info, upload, update and delete requests never match this policy (fail closed).
--
-- Unchanged (WS-07A.2)
--   rps_avatars_insert_own_reservation (INSERT), rps_avatars_select_own (SELECT, owner), rps_avatars_delete_own_retired
--   (DELETE), rps_avatar_can_insert / _read / _delete. Permissive policies are OR-ed: this FOR SELECT policy can only
--   add signing of other players' current avatars. It grants no INSERT, UPDATE or DELETE; a Storage remove() needs
--   SELECT and DELETE, and DELETE stays owner-only on retired/deleted objects (the current avatar is never deletable).
--
-- Hosted Supabase Storage assumptions (UNRESOLVED until Gate B; the preconditions below and
-- supabase/tests/shared_avatar_read_verification.sql check them on rps-arena-dev):
--   O1 storage.allow_any_operation(text[]) exists and authenticated may execute it.
--   O2 createSignedUrl / createSignedUrls look objects up as the caller (RLS applies) with storage.operation set to
--      storage.object.sign / storage.object.sign_many; batch signing reports refused paths individually.
--   O3 List, download and info requests set their own operation names, which are not in this policy.
-- =====================================================================================================================

begin;

-- Preconditions: fail before changing anything.
do $$
begin
  if to_regclass('public.rps_avatar_objects') is null
     or to_regprocedure('public.rps_avatar_can_read(text)') is null
     or not exists (select 1 from storage.buckets where id = 'rps-avatars' and public = false) then
    raise exception 'WP-01 precondition failed: WS-07A.2 (20261215000000_ws07a2_avatar_storage.sql) is not applied';
  end if;
  -- Nested so the privilege check never runs against a missing function.
  if to_regprocedure('storage.allow_any_operation(text[])') is null then
    raise exception 'WP-01 precondition failed: storage.allow_any_operation(text[]) does not exist on this project';
  end if;
  if not has_function_privilege('authenticated', 'storage.allow_any_operation(text[])', 'execute') then
    raise exception 'WP-01 precondition failed: authenticated cannot execute storage.allow_any_operation(text[])';
  end if;
  if to_regprocedure('public.rps_avatar_can_read_shared(text)') is not null
     or exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                and policyname = 'rps_avatars_select_current_shared') then
    raise exception 'WP-01 precondition failed: the shared avatar read helper or policy already exists';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Shared read helper. Separate from rps_avatar_can_read, which stays owner-only (it must also admit the owner's own
-- PENDING / RETIRED / DELETED objects for the upload and delete flows; widening it would leak those states).
-- Called by the policy below under the caller's role, so authenticated holds EXECUTE.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_avatar_can_read_shared(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  -- Requester: rps_current_user_id() is NULL for anon, unmapped and PD-12-rejected callers.
  -- Object: CURRENT, and its owner's profile references exactly this object right now.
  select public.rps_current_user_id() is not null
    and exists (
      select 1
      from public.rps_avatar_objects o
      join public.rps_users u on u.id = o.rps_user_id and u.avatar_path = o.object_name
      where o.object_name = p_name
        and o.state = 'current'
    )
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Storage policy: signing only. No anon policy; the bucket stays private.
-- ---------------------------------------------------------------------------------------------------------------------
create policy rps_avatars_select_current_shared on storage.objects
for select to authenticated
using (
  bucket_id = 'rps-avatars'
  and storage.allow_any_operation(array['storage.object.sign', 'storage.object.sign_many'])
  and public.rps_avatar_can_read_shared(name)
);

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. New functions receive default EXECUTE grants: revoke them all, then grant authenticated only.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function public.rps_avatar_can_read_shared(text) from public, anon, authenticated;
grant execute on function public.rps_avatar_can_read_shared(text) to authenticated;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed; review first). This migration creates no data; nothing needs restoring.
--   begin;
--   drop policy rps_avatars_select_current_shared on storage.objects;
--   drop function public.rps_avatar_can_read_shared(text);
--   commit;
-- Effect: back to WS-07A.2 owner-only reads (other players see the Display Name initial, D6). Signed URLs already
-- issued stay valid until they expire (at most 15 minutes).
-- =====================================================================================================================
