-- =================================================================================================
-- RPS ARENA POC — WS-03A Match Foundation
-- Target: non-production Supabase project rps-arena-dev ONLY.
-- Review and execute manually in Supabase SQL Editor after local migration review.
--
-- WS-03A adds Match / participant / move persistence and authenticated start/read RPCs.
-- Move submission and resolution are implemented in WS-03B/WS-03C.
-- Client roles receive no direct table access; all access remains RPC-only.
-- =================================================================================================

begin;

create table public.rps_matches (
  id uuid primary key default gen_random_uuid(),
  source_type text not null check (source_type in ('private_room', 'quick_match', 'direct_challenge')),
  source_room_id uuid references public.rps_rooms (id) on delete restrict,
  status text not null default 'ready' check (status in ('ready', 'in_progress', 'completed')),
  state_version integer not null default 1 check (state_version >= 1),
  winner_seat smallint check (winner_seat is null or winner_seat in (1, 2)),
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  constraint rps_matches_source_room_check check (
    (source_type = 'private_room' and source_room_id is not null)
    or (source_type <> 'private_room' and source_room_id is null)
  ),
  constraint rps_matches_completion_check check (
    (status = 'completed' and completed_at is not null and started_at is not null)
    or (status <> 'completed' and completed_at is null and winner_seat is null)
  )
);

create unique index rps_matches_one_active_room_idx
  on public.rps_matches (source_room_id)
  where source_room_id is not null and status in ('ready', 'in_progress');

create index rps_matches_source_room_idx on public.rps_matches (source_room_id);

create table public.rps_match_players (
  match_id uuid not null references public.rps_matches (id) on delete cascade,
  rps_user_id uuid not null references public.rps_users (id) on delete restrict,
  seat smallint not null check (seat in (1, 2)),
  joined_at timestamptz not null default now(),
  primary key (match_id, rps_user_id),
  constraint rps_match_players_seat_key unique (match_id, seat),
  constraint rps_match_players_match_user_seat_key unique (match_id, rps_user_id, seat)
);

create index rps_match_players_user_idx on public.rps_match_players (rps_user_id);

create table public.rps_match_moves (
  match_id uuid not null,
  rps_user_id uuid not null,
  seat smallint not null check (seat in (1, 2)),
  move text not null check (move in ('rock', 'paper', 'scissors')),
  submitted_at timestamptz not null default now(),
  primary key (match_id, rps_user_id),
  constraint rps_match_moves_seat_key unique (match_id, seat),
  constraint rps_match_moves_participant_fk
    foreign key (match_id, rps_user_id, seat)
    references public.rps_match_players (match_id, rps_user_id, seat)
    on delete cascade
);

create index rps_match_moves_match_idx on public.rps_match_moves (match_id);

-- Internal helper: viewer-specific state. Secret move values are omitted until the match is completed.
create function public.rps_match_state(p_match_id uuid, p_viewer uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_match public.rps_matches%rowtype;
  v_viewer_seat smallint;
  v_opponent_seat smallint;
  v_viewer_submitted boolean;
  v_opponent_submitted boolean;
  v_players jsonb;
  v_moves jsonb;
begin
  select * into v_match
  from public.rps_matches
  where id = p_match_id;

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  select mp.seat into v_viewer_seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id and mp.rps_user_id = p_viewer;

  if v_viewer_seat is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  v_opponent_seat := case when v_viewer_seat = 1 then 2 else 1 end;

  select exists (
    select 1 from public.rps_match_moves mm
    where mm.match_id = p_match_id and mm.rps_user_id = p_viewer
  ) into v_viewer_submitted;

  select exists (
    select 1
    from public.rps_match_players mp
    join public.rps_match_moves mm
      on mm.match_id = mp.match_id and mm.rps_user_id = mp.rps_user_id
    where mp.match_id = p_match_id and mp.seat = v_opponent_seat
  ) into v_opponent_submitted;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'seat', mp.seat,
      'isViewer', mp.rps_user_id = p_viewer
    ) order by mp.seat
  ), '[]'::jsonb)
  into v_players
  from public.rps_match_players mp
  where mp.match_id = p_match_id;

  v_moves := null;
  if v_match.status = 'completed' then
    select coalesce(jsonb_agg(
      jsonb_build_object('seat', mm.seat, 'move', mm.move)
      order by mm.seat
    ), '[]'::jsonb)
    into v_moves
    from public.rps_match_moves mm
    where mm.match_id = p_match_id;
  end if;

  return jsonb_build_object(
    'matchId', v_match.id,
    'sourceType', v_match.source_type,
    'roomId', v_match.source_room_id,
    'status', v_match.status,
    'stateVersion', v_match.state_version,
    'viewerSeat', v_viewer_seat,
    'players', v_players,
    'viewerMoveSubmitted', v_viewer_submitted,
    'opponentMoveSubmitted', v_opponent_submitted,
    'moves', v_moves,
    'winnerSeat', v_match.winner_seat,
    'createdAt', v_match.created_at,
    'startedAt', v_match.started_at,
    'completedAt', v_match.completed_at
  );
end;
$$;

create function public.rps_start_match(p_room_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_room public.rps_rooms%rowtype;
  v_match_id uuid;
  v_member_count integer;
begin
  if p_room_id is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  -- Lock the room to serialize simultaneous start requests.
  select * into v_room
  from public.rps_rooms
  where id = p_room_id
  for update;

  if not found then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.rps_room_members rm
    where rm.room_id = p_room_id and rm.rps_user_id = v_me
  ) then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  select count(*) into v_member_count
  from public.rps_room_members rm
  where rm.room_id = p_room_id;

  if v_room.status <> 'full' or v_member_count <> 2 then
    raise exception 'ROOM_NOT_FULL';
  end if;

  select m.id into v_match_id
  from public.rps_matches m
  where m.source_room_id = p_room_id
    and m.status in ('ready', 'in_progress')
  order by m.created_at desc
  limit 1;

  if v_match_id is null then
    insert into public.rps_matches (
      source_type, source_room_id, status, state_version, started_at
    )
    values ('private_room', p_room_id, 'in_progress', 1, now())
    returning id into v_match_id;

    insert into public.rps_match_players (match_id, rps_user_id, seat)
    select v_match_id, rm.rps_user_id, rm.seat
    from public.rps_room_members rm
    where rm.room_id = p_room_id
    order by rm.seat;

    if (select count(*) from public.rps_match_players mp where mp.match_id = v_match_id) <> 2 then
      raise exception 'ROOM_NOT_FULL';
    end if;
  end if;

  return public.rps_match_state(v_match_id, v_me);
end;
$$;

create function public.rps_get_match_state(p_match_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
begin
  if p_match_id is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  if not exists (
    select 1 from public.rps_match_players mp
    where mp.match_id = p_match_id and mp.rps_user_id = v_me
  ) then
    -- Same response for missing match and non-participant; do not permit ID probing.
    raise exception 'MATCH_NOT_FOUND';
  end if;

  return public.rps_match_state(p_match_id, v_me);
end;
$$;

alter table public.rps_matches enable row level security;
alter table public.rps_match_players enable row level security;
alter table public.rps_match_moves enable row level security;

revoke all on public.rps_matches, public.rps_match_players, public.rps_match_moves
  from public, anon, authenticated;

revoke execute on function
  public.rps_match_state(uuid, uuid),
  public.rps_start_match(uuid),
  public.rps_get_match_state(uuid)
  from public, anon, authenticated;

grant execute on function
  public.rps_start_match(uuid),
  public.rps_get_match_state(uuid)
  to authenticated;

commit;
