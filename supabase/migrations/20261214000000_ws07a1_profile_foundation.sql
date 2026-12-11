-- =====================================================================================================================
-- RPS ARENA - WS-07A.1 Player Profile: Database Profile Foundation
-- Target: Supabase project rps-arena-dev (the official database: treat as production-impacting).
-- Requires (already applied, do not re-run): 20261210000000_ws01_ws02_identity_private_room.sql. Only public.rps_users
-- is changed, so no WS-03 to WS-06 object is needed, but apply migrations in filename order. Forward-only; no earlier
-- migration is edited. Do NOT apply without explicit approval. Take a database backup first. Rollback notes are at the
-- end of this file.
--
-- PO-confirmed rules (docs/implementation/active/WS-07A-Player-Profile-Technical-Design.md, WS-07A.1 final plan):
--   * Profile fields live on public.rps_users (no new Profile table): display_name, avatar_path, updated_at.
--   * Default Display Name: 'Player-' + the first 8 hexadecimal characters of rps_users.id, uppercase
--     (e.g. Player-A1B2C3D4). Existing users are backfilled with it; new users receive it from a BEFORE INSERT trigger
--     in the same transaction as rps_resolve_identity(), which is NOT modified. RPS User IDs and identity mappings are
--     never changed. Duplicate Display Names are allowed: a Display Name is never an identifier or an access key.
--   * Display Name rule, identical to src/features/online/display-name.ts (change both together):
--       reject, in the RAW input: control characters U+0001-U+001F and U+007F-U+009F (tab, LF, CR, VT, FF, NEL, ...),
--       line/paragraph separators U+2028/U+2029, bidi controls U+202A-U+202E, bidi isolates U+2066-U+2069 and
--       zero-width space U+200B (Zero Width Joiner U+200D stays allowed for emoji sequences); then NFC; then collapse
--       every run of U+0020 U+00A0 U+1680 U+2000-U+200A U+202F U+205F U+3000 U+FEFF into one U+0020 and trim; then
--       accept 3-20 Unicode code points (char_length in this UTF8 database).
--     Lone UTF-16 surrogates (R1) and U+0000 cannot exist in PostgreSQL text at all; the API rejects them before any
--     database call, so they have no SQL counterpart here.
--   * Avatar Storage is WS-07A.2: avatar_path is added (NULL = shared default image) but nothing here writes it.
--   * Q1: there is no profile lookup by RPS User ID. Both RPCs act only on the caller's own row, derived from
--     auth.uid() through rps_require_user() (PD-12 fail-closed mapping), and never return an RPS User ID (H1).
--
-- Prerequisites verified by the PO on rps-arena-dev (G0): PostgreSQL 17.12, UTF8, normalize(..., NFC) works and is
-- IMMUTABLE (required by the CHECK constraint).
--
-- ID and mapping preservation (read-only; run before AND after applying, results must be identical):
--   select count(*), md5(string_agg(id::text, ',' order by id)) from public.rps_users;
--   select count(*), md5(string_agg(concat_ws('|', id, rps_user_id, provider, provider_subject, auth_user_id,
--     link_method, linked_at), ',' order by id)) from public.rps_user_identities;
--
-- Changes:
--   * rps_users: display_name text not null (CHECK: canonical and 3-20 code points), avatar_path text null,
--     updated_at timestamptz not null default now(). BEFORE INSERT trigger rps_users_profile_defaults.
--   * Internal helpers (no client role may execute them): rps_normalize_display_name(text),
--     rps_is_valid_display_name(text), rps_default_display_name(uuid), trigger function rps_users_profile_defaults().
--   * RPCs (authenticated only): rps_get_my_profile(), rps_update_my_profile(text).
-- =====================================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- Display Name helpers. Pure functions that read no table: SECURITY INVOKER, IMMUTABLE (usable in the CHECK).
-- Non-ASCII characters are written as U&'...' escapes so the character lists are visible and exact.
-- ---------------------------------------------------------------------------------------------------------------------

-- The canonical form of a Display Name, or NULL when the input is NULL or contains a rejected character. The length
-- is not checked here (see rps_is_valid_display_name).
create function public.rps_normalize_display_name(p text)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select case
    when p ~ U&'[\0001-\001F\007F-\009F\2028\2029\202A-\202E\2066-\2069\200B]' then null
    else regexp_replace(
      regexp_replace(normalize(p, NFC), U&'[\0020\00A0\1680\2000-\200A\202F\205F\3000\FEFF]+', ' ', 'g'),
      '^ | $', '', 'g'
    )
  end
$$;

-- True only for a canonical Display Name of 3-20 code points. Never NULL (a CHECK would accept NULL as a pass).
create function public.rps_is_valid_display_name(p text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(p = public.rps_normalize_display_name(p) and char_length(p) between 3 and 20, false)
$$;

-- 'Player-' + the first 8 hexadecimal characters of the RPS User ID, uppercase. Deterministic and always valid.
create function public.rps_default_display_name(p_id uuid)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select 'Player-' || upper(left(p_id::text, 8))
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Schema and backfill. Only display_name is written on existing rows; id and created_at are untouched, and
-- rps_user_identities is not touched at all. updated_at of existing rows is the migration transaction time.
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_users
  add column display_name text,
  add column avatar_path text,
  add column updated_at timestamptz not null default now();

update public.rps_users
set display_name = public.rps_default_display_name(id)
where display_name is null;

alter table public.rps_users
  alter column display_name set not null,
  add constraint rps_users_display_name_check check (public.rps_is_valid_display_name(display_name));

-- New users: rps_resolve_identity() inserts with DEFAULT VALUES. Column defaults (the id) are applied before BEFORE
-- triggers fire, so the default name is derived from the final id, in the same transaction.
create function public.rps_users_profile_defaults()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.display_name is null then
    new.display_name := public.rps_default_display_name(new.id);
  end if;
  return new;
end;
$$;

create trigger rps_users_profile_defaults
before insert on public.rps_users
for each row execute function public.rps_users_profile_defaults();

-- ---------------------------------------------------------------------------------------------------------------------
-- RPCs: SECURITY DEFINER (clients hold no table privileges). The caller is always rps_require_user(): anonymous ->
-- NOT_AUTHENTICATED (in practice anon has no EXECUTE grant), unmapped or PD-12-rejected -> IDENTITY_NOT_MAPPED.
-- Neither function accepts a user identifier, and neither returns one.
-- ---------------------------------------------------------------------------------------------------------------------
create function public.rps_get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_profile jsonb;
begin
  select jsonb_build_object('displayName', u.display_name, 'avatarPath', u.avatar_path, 'updatedAt', u.updated_at)
  into v_profile
  from public.rps_users u
  where u.id = v_me;

  if v_profile is null then
    raise exception 'IDENTITY_NOT_MAPPED';
  end if;
  return v_profile;
end;
$$;

create function public.rps_update_my_profile(p_display_name text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_name text := public.rps_normalize_display_name(p_display_name);
  v_profile jsonb;
begin
  if not public.rps_is_valid_display_name(v_name) then
    raise exception 'INVALID_DISPLAY_NAME';
  end if;

  update public.rps_users u
  set display_name = v_name, updated_at = now()
  where u.id = v_me
  returning jsonb_build_object('displayName', u.display_name, 'avatarPath', u.avatar_path, 'updatedAt', u.updated_at)
  into v_profile;

  if v_profile is null then
    raise exception 'IDENTITY_NOT_MAPPED';
  end if;
  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Privileges. RLS on rps_users stays enabled with no policies and anon/authenticated keep no table or column
-- privileges (WS-01). New functions receive default EXECUTE grants (PUBLIC, and Supabase's anon/authenticated
-- defaults): revoke them all, then grant only the two RPCs to authenticated. Helpers and the trigger function run only
-- inside SECURITY DEFINER functions, as the owner.
-- ---------------------------------------------------------------------------------------------------------------------
revoke execute on function
  public.rps_normalize_display_name(text),
  public.rps_is_valid_display_name(text),
  public.rps_default_display_name(uuid),
  public.rps_users_profile_defaults(),
  public.rps_get_my_profile(),
  public.rps_update_my_profile(text)
  from public, anon, authenticated;

grant execute on function
  public.rps_get_my_profile(),
  public.rps_update_my_profile(text)
  to authenticated;

commit;

-- =====================================================================================================================
-- ROLLBACK (manual, only if needed; review first). Dropping the columns discards every Display Name players chose:
-- roll back only before the Profile UI is in use. RPS User IDs and identity mappings are never affected.
--   begin;
--   drop function public.rps_update_my_profile(text);
--   drop function public.rps_get_my_profile();
--   drop trigger rps_users_profile_defaults on public.rps_users;
--   drop function public.rps_users_profile_defaults();
--   alter table public.rps_users drop constraint rps_users_display_name_check;
--   alter table public.rps_users drop column display_name, drop column avatar_path, drop column updated_at;
--   drop function public.rps_is_valid_display_name(text);
--   drop function public.rps_normalize_display_name(text);
--   drop function public.rps_default_display_name(uuid);
--   commit;
-- =====================================================================================================================
