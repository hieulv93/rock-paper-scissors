-- =================================================================================================
-- RPS ARENA POC — WS-03B Hidden Move Submission
-- Target: non-production Supabase project rps-arena-dev ONLY.
-- Requires: 20261210000000_ws01_ws02_identity_private_room.sql and 20261210010000_ws03a_match_foundation.sql.
-- Review and execute manually in Supabase SQL Editor after local migration review.
--
-- WS-03B adds rps_submit_move: one immutable, hidden move per participant, serialized by the match-row lock.
-- WS-03B does NOT resolve the match: it stays 'in_progress' with both moves persisted and hidden. Result calculation
-- and completion are added in WS-03C. Moves are revealed by rps_match_state() only when the match is 'completed'.
-- No table grants are added; all access remains RPC-only.
-- =================================================================================================

begin;

-- Defence in depth: any UPDATE of a persisted move row is rejected, including UPDATEs issued by SECURITY DEFINER
-- functions, the table owner and service_role through normal SQL.
-- Limitations (by design; these roles are trusted, server-side only):
--   * DELETE (and therefore delete + re-insert) and TRUNCATE are not blocked; DELETE is needed for ON DELETE CASCADE.
--   * The table owner / superuser can DROP or ALTER TABLE ... DISABLE TRIGGER, and a superuser can bypass it with
--     session_replication_role = replica.
--   * service_role keeps Supabase's default table privileges and BYPASSRLS; its key must never reach the browser.
-- Client roles (anon, authenticated) hold no table privileges, so none of these paths is reachable from clients.
create function public.rps_match_moves_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Not a client error code: reaching this is a server defect and is reported to clients as SERVER_ERROR.
  raise exception 'MOVE_IMMUTABLE';
end;
$$;

create trigger rps_match_moves_no_update
  before update on public.rps_match_moves
  for each row execute function public.rps_match_moves_immutable();

create function public.rps_submit_move(p_match_id uuid, p_move text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_me uuid := public.rps_require_user();
  v_status text;
  v_seat smallint;
  v_existing text;
begin
  if p_match_id is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  -- Participant check first (participants are immutable once registered): a non-participant gets the same answer as a
  -- missing match, cannot probe match status, and never takes the match-row lock.
  select mp.seat into v_seat
  from public.rps_match_players mp
  where mp.match_id = p_match_id and mp.rps_user_id = v_me;

  if v_seat is null then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  -- Serialize every submission for this match (both participants, and retries of the same participant).
  select m.status into v_status
  from public.rps_matches m
  where m.id = p_match_id
  for update;

  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;

  if v_status <> 'in_progress' then
    raise exception 'MATCH_NOT_ACTIVE';
  end if;

  -- Exact values only (no trimming or case folding); the table CHECK is the second line of defence.
  if p_move is null or p_move not in ('rock', 'paper', 'scissors') then
    raise exception 'INVALID_MOVE';
  end if;

  -- Read after the lock: sees any submission committed by a concurrent request from the same caller.
  select mm.move into v_existing
  from public.rps_match_moves mm
  where mm.match_id = p_match_id and mm.rps_user_id = v_me;

  if v_existing is not null then
    if v_existing = p_move then
      -- Idempotent retry: no new row, no version change; same hidden viewer state.
      return public.rps_match_state(p_match_id, v_me);
    end if;
    raise exception 'MOVE_ALREADY_SUBMITTED';
  end if;

  -- Identity and seat are derived above, never taken from the client. Primary key (match_id, rps_user_id), unique
  -- (match_id, seat) and the participant foreign key are the backstop.
  insert into public.rps_match_moves (match_id, rps_user_id, seat, move)
  values (p_match_id, v_me, v_seat, p_move);

  update public.rps_matches
  set state_version = state_version + 1
  where id = p_match_id;

  -- Status stays 'in_progress' (resolution is WS-03C), so the returned state contains submission flags only.
  return public.rps_match_state(p_match_id, v_me);
end;
$$;

revoke execute on function
  public.rps_match_moves_immutable(),
  public.rps_submit_move(uuid, text)
  from public, anon, authenticated;

grant execute on function public.rps_submit_move(uuid, text) to authenticated;

commit;
