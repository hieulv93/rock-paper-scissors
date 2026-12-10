-- =====================================================================================================================
-- RPS ARENA POC — WS-01 (RPS identity mapping, PD-12 safeguards) and WS-02 (Private Room membership)
-- Target: non-production Supabase project `rps-arena-dev` ONLY. Review, then run manually in the SQL Editor.
--
-- Design
--  * auth.users / auth.identities (Supabase Auth) are the AUTHENTICATION identity. RPS User ID (public.rps_users.id) is
--    the APPLICATION identity. They are separate; the RPS User ID never derives from email or display name.
--  * Mapping key is (provider, provider_subject) — the provider's own stable subject id — unique across all users.
--  * PD-12: no automatic link/merge. Supabase may attach a second identity to an existing auth user when emails match
--    (automatic identity linking). Any auth user carrying an identity that RPS did not record — of ANY provider,
--    including email, phone or other OAuth/SSO providers — is REJECTED (session signed out by the app): no mapping,
--    no reassignment, no merge. Only google/facebook identities can ever be mapped. Explicit linking/unlinking is added
--    with Facebook Login in a later step; until then a second identity can never be accepted.
--  * Fail closed: a session resolves to an RPS user only if every mapped identity is positively found in auth.identities.
--  * All reads and writes go through SECURITY DEFINER functions that derive the actor from auth.uid(); clients have no
--    table privileges at all (RLS stays enabled with no policies as defence in depth).
--  * Membership is required for every room read; non-members get the same answer as for a missing room, and guests
--    are denied before any logic runs.
--  * No email address or provider profile data is copied into public tables.
-- =====================================================================================================================

begin;

-- ---------------------------------------------------------------------------------------------------------------------
-- WS-01: stable RPS identity
-- ---------------------------------------------------------------------------------------------------------------------
create table public.rps_users (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table public.rps_user_identities (
  id uuid primary key default gen_random_uuid(),
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  provider text not null check (provider in ('google', 'facebook')),
  provider_subject text not null check (char_length(provider_subject) between 1 and 255),
  auth_user_id uuid not null references auth.users (id) on delete cascade,
  link_method text not null check (link_method in ('first_login', 'explicit_link')),
  linked_at timestamptz not null default now(),
  constraint rps_user_identities_provider_subject_key unique (provider, provider_subject),
  constraint rps_user_identities_one_per_provider_key unique (rps_user_id, provider)
);

create index rps_user_identities_auth_user_idx on public.rps_user_identities (auth_user_id);

-- Read-only: RPS User ID of the current session, or NULL when the session is anonymous or unmapped, when it carries
-- any identity (of any provider) that RPS has not recorded for this auth user (implicit link → treated as not signed
-- in), when a mapped identity cannot be positively found in auth.identities, or when the mappings of this auth user
-- point to more than one RPS User ID (fail closed).
create function public.rps_current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.rps_user_id
  from public.rps_user_identities m
  where m.auth_user_id = auth.uid()
    -- M1 (fail closed): this mapped identity must actually exist on this auth user.
    and exists (
      select 1
      from auth.identities ai
      where ai.user_id = m.auth_user_id
        and ai.provider = m.provider
        and ai.provider_id = m.provider_subject
    )
    -- M1 (fail closed): no mapped identity of this auth user may be missing or unreadable in auth.identities.
    and not exists (
      select 1
      from public.rps_user_identities m3
      where m3.auth_user_id = auth.uid()
        and not exists (
          select 1
          from auth.identities ai
          where ai.user_id = m3.auth_user_id
            and ai.provider = m3.provider
            and ai.provider_id = m3.provider_subject
        )
    )
    -- H2 / PD-12: no identity of ANY provider on this auth user may be unmapped.
    and not exists (
      select 1
      from auth.identities ai
      where ai.user_id = auth.uid()
        and not exists (
          select 1
          from public.rps_user_identities m2
          where m2.provider = ai.provider
            and m2.provider_subject = ai.provider_id
            and m2.auth_user_id = auth.uid()
        )
    )
    -- Integrity (fail closed): every mapping of this auth user must belong to this same single RPS User ID.
    and not exists (
      select 1
      from public.rps_user_identities m4
      where m4.auth_user_id = auth.uid()
        and m4.rps_user_id <> m.rps_user_id
    )
  limit 1
$$;

-- Called by /auth/callback after every successful OAuth exchange. Creates the RPS user on first login only.
create function public.rps_resolve_identity()
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rps uuid;
  v_identities integer;
  v_supported integer;
  v_mapped integer;
  v_distinct_rps integer;
begin
  if v_uid is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;

  -- Serialize concurrent first logins of the same auth user.
  perform pg_advisory_xact_lock(hashtextextended('rps_identity:' || v_uid::text, 0));

  -- H2: count identities of EVERY provider; only google/facebook can ever be mapped. Zero rows (anonymous user, or
  -- auth.identities unreadable) fails closed.
  select count(*), count(*) filter (where ai.provider in ('google', 'facebook'))
  into v_identities, v_supported
  from auth.identities ai
  where ai.user_id = v_uid;

  if v_identities = 0 then
    raise exception 'UNSUPPORTED_PROVIDER';
  end if;

  -- Collision: a provider subject of this auth user is already mapped through a different auth user.
  if exists (
    select 1
    from auth.identities ai
    join public.rps_user_identities m on m.provider = ai.provider and m.provider_subject = ai.provider_id
    where ai.user_id = v_uid and m.auth_user_id <> v_uid
  ) then
    raise exception 'IDENTITY_COLLISION';
  end if;

  select count(*), count(distinct m.rps_user_id) into v_mapped, v_distinct_rps
  from public.rps_user_identities m
  where m.auth_user_id = v_uid;

  if v_mapped = 0 then
    -- First login must carry exactly one identity of any provider; several unmapped identities (e.g. email + google)
    -- mean an implicit link already happened. Nothing is created.
    if v_identities <> 1 then
      raise exception 'IDENTITY_COLLISION';
    end if;
    -- The single identity must be a supported provider (an email/phone/SSO-only user is never mapped).
    if v_supported <> 1 then
      raise exception 'UNSUPPORTED_PROVIDER';
    end if;

    insert into public.rps_users default values returning id into v_rps;

    insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method)
    select v_rps, ai.provider, ai.provider_id, v_uid, 'first_login'
    from auth.identities ai
    where ai.user_id = v_uid and ai.provider in ('google', 'facebook');

    return v_rps;
  end if;

  if v_distinct_rps <> 1 then
    raise exception 'IDENTITY_COLLISION';
  end if;

  -- PD-12 / H2: an identity of ANY provider attached to this auth user without an explicit RPS link is rejected,
  -- never adopted.
  if exists (
    select 1
    from auth.identities ai
    where ai.user_id = v_uid
      and not exists (
        select 1
        from public.rps_user_identities m
        where m.provider = ai.provider and m.provider_subject = ai.provider_id and m.auth_user_id = v_uid
      )
  ) then
    raise exception 'UNLINKED_IDENTITY';
  end if;

  -- M1 (fail closed): every mapping of this auth user must be positively found in auth.identities (same provider and
  -- subject). A missing, removed or unreadable identity rejects the resolution; no mapping is changed.
  if exists (
    select 1
    from public.rps_user_identities m
    where m.auth_user_id = v_uid
      and not exists (
        select 1
        from auth.identities ai
        where ai.user_id = v_uid and ai.provider = m.provider and ai.provider_id = m.provider_subject
      )
  ) then
    raise exception 'IDENTITY_NOT_MAPPED';
  end if;

  select m.rps_user_id into v_rps
  from public.rps_user_identities m
  where m.auth_user_id = v_uid
  limit 1;

  return v_rps;
end;
$$;

-- Actor helper for room functions: distinguishes anonymous from signed-in-but-unmapped.
create function public.rps_require_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rps uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  v_rps := public.rps_current_user_id();
  if v_rps is null then
    raise exception 'IDENTITY_NOT_MAPPED';
  end if;
  return v_rps;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- WS-02: private room with exactly two seats
-- ---------------------------------------------------------------------------------------------------------------------
create table public.rps_rooms (
  id uuid primary key default gen_random_uuid(),
  join_code text not null unique check (join_code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  created_by uuid not null references public.rps_users (id) on delete restrict,
  status text not null default 'waiting' check (status in ('waiting', 'full')),
  state_version integer not null default 1 check (state_version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rps_room_members (
  room_id uuid not null references public.rps_rooms (id) on delete cascade,
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  seat smallint not null check (seat in (1, 2)),
  joined_at timestamptz not null default now(),
  primary key (room_id, rps_user_id),
  constraint rps_room_members_seat_key unique (room_id, seat)
);

create index rps_room_members_user_idx on public.rps_room_members (rps_user_id);

create function public.rps_is_room_member(p_room_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = public.rps_current_user_id()
  )
$$;

-- Member-facing room state. Never exposes other users' RPS User IDs, provider data or emails.
create function public.rps_room_state(p_room_id uuid, p_viewer uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'roomId', r.id,
    'joinCode', r.join_code,
    'status', r.status,
    'stateVersion', r.state_version,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'viewerSeat', (select rm.seat from public.rps_room_members rm where rm.room_id = r.id and rm.rps_user_id = p_viewer),
    'members', coalesce((
      select jsonb_agg(
        jsonb_build_object('seat', rm.seat, 'isViewer', rm.rps_user_id = p_viewer, 'joinedAt', rm.joined_at)
        order by rm.seat
      )
      from public.rps_room_members rm
      where rm.room_id = r.id
    ), '[]'::jsonb)
  )
  from public.rps_rooms r
  where r.id = p_room_id
$$;

-- 8 characters from a 32-symbol alphabet (no I, O, 0, 1): 40 bits from gen_random_uuid()'s random bytes.
create function public.rps_new_join_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := uuid_send(gen_random_uuid());
  v_code text := '';
  v_index integer;
begin
  -- Bytes 6 and 8 of a v4 UUID contain fixed version/variant bits; use only fully random bytes.
  foreach v_index in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_index) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

create function public.rps_create_private_room()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room uuid;
  v_attempt integer := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      insert into public.rps_rooms (join_code, created_by)
      values (public.rps_new_join_code(), v_me)
      returning id into v_room;
      exit;
    exception when unique_violation then
      if v_attempt >= 5 then
        raise exception 'SERVER_ERROR';
      end if;
    end;
  end loop;

  insert into public.rps_room_members (room_id, rps_user_id, seat) values (v_room, v_me, 1);

  return public.rps_room_state(v_room, v_me);
end;
$$;

create function public.rps_join_private_room(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'));
  v_room public.rps_rooms%rowtype;
  v_members integer;
begin
  if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'INVALID_CODE';
  end if;

  -- Row lock serializes concurrent joins of the same room; unique (room_id, seat) is the backstop.
  select * into v_room from public.rps_rooms where join_code = v_code for update;
  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Idempotent: a member re-joining gets the current state; nothing changes.
  if exists (select 1 from public.rps_room_members where room_id = v_room.id and rps_user_id = v_me) then
    return public.rps_room_state(v_room.id, v_me);
  end if;

  select count(*) into v_members from public.rps_room_members where room_id = v_room.id;
  if v_members >= 2 then
    raise exception 'ROOM_FULL';
  end if;

  insert into public.rps_room_members (room_id, rps_user_id, seat) values (v_room.id, v_me, 2);

  update public.rps_rooms
  set status = 'full', state_version = state_version + 1, updated_at = now()
  where id = v_room.id;

  return public.rps_room_state(v_room.id, v_me);
end;
$$;

create function public.rps_get_room_state(p_room_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
begin
  if not exists (select 1 from public.rps_room_members where room_id = p_room_id and rps_user_id = v_me) then
    raise exception 'ROOM_NOT_FOUND';
  end if;
  return public.rps_room_state(p_room_id, v_me);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Row Level Security and privileges: no direct client reads or writes on any table.
-- H1: clients get no table privileges and there are no policies, so RPS User IDs (own, opponent's, room creator's)
-- and provider subjects can never be read through the Data API or GraphQL. Room data is available only through the
-- member-checked SECURITY DEFINER functions, whose output never contains RPS User IDs of other users.
-- RLS stays enabled with no policies as defence in depth (deny-all even if a grant is added by mistake).
-- ---------------------------------------------------------------------------------------------------------------------
alter table public.rps_users enable row level security;
alter table public.rps_user_identities enable row level security;
alter table public.rps_rooms enable row level security;
alter table public.rps_room_members enable row level security;

revoke all on public.rps_users, public.rps_user_identities, public.rps_rooms, public.rps_room_members
  from anon, authenticated;

-- Functions: callable by signed-in users only (anon gets permission denied before any logic runs).
-- Internal helpers (rps_require_user, rps_is_room_member, rps_room_state, rps_new_join_code) are callable by no client
-- role: they run only inside the SECURITY DEFINER functions, as the owner.
revoke execute on function
  public.rps_current_user_id(),
  public.rps_resolve_identity(),
  public.rps_require_user(),
  public.rps_is_room_member(uuid),
  public.rps_room_state(uuid, uuid),
  public.rps_new_join_code(),
  public.rps_create_private_room(),
  public.rps_join_private_room(text),
  public.rps_get_room_state(uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_current_user_id(),
  public.rps_resolve_identity(),
  public.rps_create_private_room(),
  public.rps_join_private_room(text),
  public.rps_get_room_state(uuid)
  to authenticated;

commit;
