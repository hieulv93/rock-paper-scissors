-- =====================================================================================================================
-- RPS ARENA — WS-06 Room Lifecycle and Player Departure database verification
--
-- Run AFTER all migrations up to and including 20261213000000_ws06_room_lifecycle.sql, in the Supabase SQL Editor, as
-- one statement, only once the migration is approved and applied. Like the earlier scripts it creates SYNTHETIC auth
-- users/identities, impersonates them with `role` + `request.jwt.claims` (what PostgREST does per request) and ALWAYS
-- ends by raising an exception, so the whole block rolls back: no player, room, match or rematch data persists and
-- existing data is untouched. Assertions are NULL-safe: a missing field or value always fails.
--
--   Success →  ERROR: ALL WS-06 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                     — also rolled back
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws06-google-a   creates rooms: Host, seat 1
--   B  google  poc-ws06-google-b   joins A's rooms: Guest, seat 2
--   C  google  poc-ws06-google-c   third user / non-member
--
-- Concurrency note: one SQL Editor statement is one session, so truly parallel requests cannot be raised here. Every
-- departure locks the room row and then the active match row (FOR UPDATE), the same order as start and rematch, and
-- move resolution locks the match row; WS06-1/2 show that a later departure (either player) and a later move find the
-- recorded result and change nothing, and WS06-4 that the triggers reject any change to a closed room or completed match.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a8000000-0000-4000-8000-00000000008a';
  b constant uuid := 'b8000000-0000-4000-8000-00000000008b';
  c constant uuid := 'c8000000-0000-4000-8000-00000000008c';
  n integer := 0;
  rps_a uuid; rps_b uuid;
  room jsonb; st jsonb; sa jsonb; sb jsonb; rq jsonb; lv jsonb;
  v_room uuid; v_match uuid; v_other uuid;
  v_before jsonb; v_after jsonb;
  v_text text; v_count integer; v_sc record; v_i integer; v_version integer;
  v_leaver uuid; v_stayer uuid; v_leaver_seat int; v_wins int; v_losses int;
begin
  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws06-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws06-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws06-c@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws06-google-a', a, '{"sub":"poc-ws06-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws06-google-b', b, '{"sub":"poc-ws06-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws06-google-c', c, '{"sub":"poc-ws06-google-c"}', 'google', now(), now(), now());

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_a := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_b := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_resolve_identity(); execute 'reset role';

  -- ----- WS06-1: voluntary departure during an active match → forfeit, for Host and Guest, in every format -----
  for v_sc in
    select * from (values
      -- format, A moves, B moves (resolved rounds before leaving), who leaves, an extra hidden move by ('a'|'b'|''),
      -- expected seat1Wins, seat2Wins, phase
      ('single'::text, array[]::text[], array[]::text[], 'a'::text, ''::text, 0, 0, 'main'::text),
      ('single', array[]::text[], array[]::text[], 'b', 'a', 0, 0, 'main'),
      ('best_of_3', array['rock'], array['scissors'], 'a', 'b', 1, 0, 'main'),
      ('best_of_5', array['rock', 'paper'], array['paper', 'rock'], 'b', '', 1, 1, 'main'),
      -- Best of 3 → Tie-break (A win, B win, Draw), then a Tie-break Draw; the Guest leaves during Tie-break round 2.
      ('best_of_3', array['rock', 'scissors', 'rock', 'paper'], array['scissors', 'rock', 'rock', 'paper'], 'b', 'b', 1, 1, 'tiebreak')
    ) as t(fmt, a_moves, b_moves, who, hidden, s1, s2, phase)
  loop
    v_leaver := case v_sc.who when 'a' then a else b end;
    v_stayer := case v_sc.who when 'a' then b else a end;
    v_leaver_seat := case v_sc.who when 'a' then 1 else 2 end;

    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room(v_sc.fmt); execute 'reset role';
    v_room := (room->>'roomId')::uuid;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    perform public.rps_join_private_room(room->>'joinCode');
    v_match := (public.rps_start_match(v_room)->>'matchId')::uuid;
    execute 'reset role';
    for v_i in 1 .. coalesce(array_length(v_sc.a_moves, 1), 0) loop
      perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, v_sc.a_moves[v_i], v_i::bigint); execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, v_sc.b_moves[v_i], v_i::bigint); execute 'reset role';
    end loop;
    v_i := coalesce(array_length(v_sc.a_moves, 1), 0) + 1;
    if v_sc.hidden = 'a' then perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, 'scissors', v_i::bigint); execute 'reset role'; end if;
    if v_sc.hidden = 'b' then perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, 'scissors', v_i::bigint); execute 'reset role'; end if;
    select count(*) into v_count from public.rps_match_rounds where match_id = v_match;

    perform set_config('request.jwt.claims', json_build_object('sub', v_leaver, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); lv := public.rps_leave_room(v_room); execute 'reset role';
    sa := lv->'match';
    if lv->'room'->>'status' is distinct from 'closed' or (lv->'room'->>'closedBySeat')::int is distinct from v_leaver_seat
       or lv->'room'->>'closedAt' is null
       or (sa->>'matchId')::uuid is distinct from v_match or sa->>'status' is distinct from 'completed'
       or sa->>'endReason' is distinct from 'forfeit' or (sa->>'forfeitedSeat')::int is distinct from v_leaver_seat
       or (sa->>'winnerSeat')::int is distinct from 3 - v_leaver_seat
       or (sa->>'seat1Wins')::int is distinct from v_sc.s1 or (sa->>'seat2Wins')::int is distinct from v_sc.s2
       or sa->>'phase' is distinct from v_sc.phase or sa->'moves' is distinct from 'null'::jsonb or sa->>'completedAt' is null then
      raise exception 'FAIL WS06-1: % leave by % (%)', v_sc.fmt, v_sc.who, lv;
    end if;
    if (select count(*) from public.rps_match_rounds where match_id = v_match) is distinct from v_count then
      raise exception 'FAIL WS06-1: % forfeit added or removed rounds', v_sc.fmt;
    end if;

    -- The remaining player sees the same final result (state and room recovery), and no hidden move.
    perform set_config('request.jwt.claims', json_build_object('sub', v_stayer, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_get_match_state(v_match); st := public.rps_get_room_match(v_room); rq := public.rps_get_room_state(v_room); execute 'reset role';
    if sb->>'status' is distinct from 'completed' or sb->>'endReason' is distinct from 'forfeit'
       or (sb->>'forfeitedSeat')::int is distinct from v_leaver_seat or (sb->>'winnerSeat')::int is distinct from 3 - v_leaver_seat
       or (sb->>'stateVersion')::int is distinct from (sa->>'stateVersion')::int or sb->'moves' is distinct from 'null'::jsonb
       or (st->>'matchId')::uuid is distinct from v_match or rq->>'status' is distinct from 'closed'
       or (rq->>'closedBySeat')::int is distinct from v_leaver_seat then
      raise exception 'FAIL WS06-1: % remaining player state (% / % / %)', v_sc.fmt, sb, st, rq;
    end if;
    -- An unresolved move is seen only by the player who made it (never by the other player, before or after leaving).
    if (v_sc.hidden = v_sc.who and (sb->'viewerMove' is distinct from 'null'::jsonb or (sa->>'viewerMove') is distinct from 'scissors'))
       or (v_sc.hidden <> '' and v_sc.hidden <> v_sc.who
           and (sa->'viewerMove' is distinct from 'null'::jsonb or (sb->>'viewerMove') is distinct from 'scissors')) then
      raise exception 'FAIL WS06-1: % unresolved move visibility (% / %)', v_sc.fmt, sa, sb;
    end if;

    -- Processed once: repeated and late departures (either player) and later moves change nothing.
    select to_jsonb(m) into v_before from public.rps_matches m where m.id = v_match;
    select to_jsonb(r) - 'updated_at' into v_after from public.rps_rooms r where r.id = v_room;
    perform set_config('request.jwt.claims', json_build_object('sub', v_leaver, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); lv := public.rps_leave_room(v_room); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', v_stayer, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); st := public.rps_leave_room(v_room); execute 'reset role';
    if (lv->'match') is distinct from sa or (st->'match'->>'stateVersion')::int is distinct from (sa->>'stateVersion')::int
       or (st->'room'->>'closedBySeat')::int is distinct from v_leaver_seat
       or (select to_jsonb(m) from public.rps_matches m where m.id = v_match) is distinct from v_before
       or (select to_jsonb(r) - 'updated_at' from public.rps_rooms r where r.id = v_room) is distinct from v_after then
      raise exception 'FAIL WS06-1: % repeated departure changed the result (% / %)', v_sc.fmt, lv, st;
    end if;
    foreach v_text in array array['rock', 'paper', 'scissors'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', v_stayer, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
      begin perform public.rps_submit_move(v_match, v_text, (sa->>'currentRound')::bigint); v_text := 'accepted';
      exception when others then v_text := sqlerrm; end;
      execute 'reset role';
      -- 'accepted' is only the idempotent retry of the player's own unresolved move (nothing changes; checked below).
      if v_text not in ('MATCH_NOT_ACTIVE', 'MOVE_ALREADY_SUBMITTED', 'accepted') then
        raise exception 'FAIL WS06-1: % move after forfeit (%)', v_sc.fmt, v_text;
      end if;
    end loop;
    if (select to_jsonb(m) from public.rps_matches m where m.id = v_match) is distinct from v_before
       or (select count(*) from public.rps_match_moves where match_id = v_match)
          is distinct from coalesce(array_length(v_sc.a_moves, 1), 0) * 2 + (v_sc.hidden <> '')::int then
      raise exception 'FAIL WS06-1: % a move after the forfeit changed the match', v_sc.fmt;
    end if;

    -- The closed room: start returns the same match and creates none; it cannot be joined; no rematch follows.
    perform set_config('request.jwt.claims', json_build_object('sub', v_stayer, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); st := public.rps_start_match(v_room); execute 'reset role';
    select count(*) into v_count from public.rps_matches where source_room_id = v_room;
    if (st->>'matchId')::uuid is distinct from v_match or v_count is distinct from 1 then
      raise exception 'FAIL WS06-1: % start in a closed room (% matches, %)', v_sc.fmt, v_count, st;
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    begin perform public.rps_join_private_room(room->>'joinCode'); v_text := 'joined'; exception when others then v_text := sqlerrm; end;
    execute 'reset role';
    if v_text is distinct from 'ROOM_CLOSED' then raise exception 'FAIL WS06-1: % third user joined a closed room (%)', v_sc.fmt, v_text; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_stayer, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    begin perform public.rps_request_rematch(v_match); v_text := 'requested'; exception when others then v_text := sqlerrm; end;
    st := public.rps_get_rematch_state(v_match);
    execute 'reset role';
    if v_text is distinct from 'ROOM_CLOSED' or (st->>'roomClosed')::boolean is not true or (st->>'closedByViewer')::boolean is not false then
      raise exception 'FAIL WS06-1: % rematch after forfeit (% / %)', v_sc.fmt, v_text, st;
    end if;

    -- Statistics: one Win for the remaining player, one Loss for the leaver (winner_seat of a completed match).
    select count(*) filter (where mp.seat = m.winner_seat), count(*) filter (where m.winner_seat is not null and mp.seat <> m.winner_seat)
      into v_wins, v_losses
    from public.rps_matches m join public.rps_match_players mp on mp.match_id = m.id
    where m.id = v_match and m.status = 'completed' and mp.rps_user_id = case v_sc.who when 'a' then rps_b else rps_a end;
    if v_wins is distinct from 1 or v_losses is distinct from 0 then raise exception 'FAIL WS06-1: % remaining player not 1 Win', v_sc.fmt; end if;
    select count(*) filter (where mp.seat = m.winner_seat), count(*) filter (where m.winner_seat is not null and mp.seat <> m.winner_seat)
      into v_wins, v_losses
    from public.rps_matches m join public.rps_match_players mp on mp.match_id = m.id
    where m.id = v_match and m.status = 'completed' and mp.rps_user_id = case v_sc.who when 'a' then rps_a else rps_b end;
    if v_wins is distinct from 0 or v_losses is distinct from 1 then raise exception 'FAIL WS06-1: % leaver not 1 Loss', v_sc.fmt; end if;
  end loop;
  n := n + 1;

  -- ----- WS06-2: departure after a normal result keeps that result; the pending rematch is cancelled -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('best_of_3'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_match := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  for v_i in 1 .. 2 loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, 'rock', v_i::bigint); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, 'scissors', v_i::bigint); execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_match); execute 'reset role';
  select to_jsonb(m) into v_before from public.rps_matches m where m.id = v_match;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); lv := public.rps_leave_room(v_room); execute 'reset role';
  if lv->'room'->>'status' is distinct from 'closed' or lv->'match'->>'endReason' is distinct from 'normal'
     or (lv->'match'->>'winnerSeat')::int is distinct from 1 or lv->'match'->'forfeitedSeat' is distinct from 'null'::jsonb
     or (select to_jsonb(m) from public.rps_matches m where m.id = v_match) is distinct from v_before then
    raise exception 'FAIL WS06-2: departure after the result changed it %', lv;
  end if;
  if jsonb_array_length(lv->'match'->'moves') is distinct from 2 then
    raise exception 'FAIL WS06-2: the normal result no longer shows its last round';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  sa := public.rps_get_rematch_state(v_match);
  begin perform public.rps_accept_rematch(v_match, (rq->>'requestId')::uuid); v_text := 'accepted'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if sa->>'status' is distinct from 'cancelled' or (sa->>'roomClosed')::boolean is not true or (sa->>'closedByViewer')::boolean is not false
     or v_text is distinct from 'REMATCH_CANCELLED' then
    raise exception 'FAIL WS06-2: pending rematch after departure (% / %)', sa, v_text;
  end if;
  select count(*) into v_count from public.rps_matches where source_room_id = v_room;
  if v_count is distinct from 1 then raise exception 'FAIL WS06-2: a match was created after departure'; end if;
  n := n + 1;

  -- ----- WS06-3: Host leaves a waiting room (no match): closed, nobody can join, no match starts -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('best_of_5'); v_room := (room->>'roomId')::uuid; lv := public.rps_leave_room(v_room); execute 'reset role';
  if lv->'room'->>'status' is distinct from 'closed' or (lv->'room'->>'closedBySeat')::int is distinct from 1
     or lv->'match' is distinct from 'null'::jsonb then
    raise exception 'FAIL WS06-3: leave a waiting room %', lv;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_join_private_room(room->>'joinCode'); v_text := 'joined'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'ROOM_CLOSED' then raise exception 'FAIL WS06-3: joined a closed room (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_start_match(v_room); v_text := 'started'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'ROOM_CLOSED' or exists (select 1 from public.rps_matches where source_room_id = v_room) then
    raise exception 'FAIL WS06-3: start in a closed room (%)', v_text;
  end if;
  n := n + 1;

  -- ----- WS06-4: normal and forfeit results never both apply; final states are final; access rules -----
  -- A normal result first: a later departure keeps it (end_reason stays normal).
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('single'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_match := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_match, 'paper', 1::bigint); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_submit_move(v_match, 'rock', 1::bigint); lv := public.rps_leave_room(v_room); execute 'reset role';
  if sb->>'status' is distinct from 'completed' or lv->'match'->>'endReason' is distinct from 'normal'
     or (lv->'match'->>'winnerSeat')::int is distinct from 1 then
    raise exception 'FAIL WS06-4: normal result then departure (% / %)', sb, lv;
  end if;
  -- Owner-level changes to a completed match or a closed room are rejected (backstop).
  begin
    update public.rps_matches set winner_seat = 2 where id = v_match;
    v_text := 'updated';
  exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'MATCH_IMMUTABLE' then raise exception 'FAIL WS06-4: completed match changed (%)', v_text; end if;
  begin
    update public.rps_rooms set status = 'full', closed_at = null, closed_by_seat = null where id = v_room;
    v_text := 'updated';
  exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'ROOM_CLOSED' then raise exception 'FAIL WS06-4: closed room reopened (%)', v_text; end if;
  -- A forfeit always names the leaving seat and the other seat wins.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('single'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_other := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  begin
    update public.rps_matches set status = 'completed', completed_at = now(), winner_seat = 1, end_reason = 'forfeit', forfeited_seat = 1
    where id = v_other;
    v_text := 'updated';
  exception when others then v_text := sqlstate; end;
  if v_text is distinct from '23514' then raise exception 'FAIL WS06-4: inconsistent forfeit accepted (%)', v_text; end if;
  -- Non-members and guests cannot leave (or close) a room.
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_leave_room(v_room); v_text := 'left'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'ROOM_NOT_FOUND' then raise exception 'FAIL WS06-4: non-member left a room (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  begin perform public.rps_leave_room(v_room); v_text := 'left'; exception when others then v_text := sqlstate; end;
  execute 'reset role';
  if v_text is distinct from '42501' then raise exception 'FAIL WS06-4: guest left a room (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_leave_room(null); v_text := 'left'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'ROOM_NOT_FOUND' then raise exception 'FAIL WS06-4: null room (%)', v_text; end if;
  if exists (select 1 from public.rps_rooms where id = v_room and status = 'closed')
     or not exists (select 1 from public.rps_matches where id = v_other and status = 'in_progress') then
    raise exception 'FAIL WS06-4: rejected calls changed the room or match';
  end if;
  -- Direct table writes stay denied; function privileges.
  foreach v_text in array array[a::text, 'anon'] loop
    if v_text = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
    else
      perform set_config('request.jwt.claims', json_build_object('sub', v_text, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
    end if;
    begin
      execute format('update public.rps_rooms set status = %L where id = %L', 'closed', v_room);
      st := '"updated"'::jsonb;
    exception when others then st := to_jsonb(sqlstate); end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS06-4: % can update rooms (%)', v_text, st; end if;
    begin
      execute format('update public.rps_matches set end_reason = %L where id = %L', 'forfeit', v_other);
      st := '"updated"'::jsonb;
    exception when others then st := to_jsonb(sqlstate); end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS06-4: % can update matches (%)', v_text, st; end if;
    execute 'reset role';
  end loop;
  if has_function_privilege('authenticated', 'public.rps_leave_room(uuid)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_leave_room(uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_rooms_closed_guard()', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_matches_completed_guard()', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_match_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_room_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_rematch_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_start_match(uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_join_private_room(text)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_request_rematch(uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_accept_rematch(uuid, uuid)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_start_match(uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_join_private_room(text)', 'execute') is not false then
    raise exception 'FAIL WS06-4: function privileges wrong';
  end if;
  n := n + 1;

  -- ----- WS06-5: no departure without the explicit request (disconnect / refresh / stopped polling) -----
  -- v_other is active with A's move locked; reading it (refresh, re-entry) any number of times never ends it.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_other, 'rock', 1::bigint); execute 'reset role';
  for v_i in 1 .. 3 loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_get_room_state(v_room); perform public.rps_get_room_match(v_room); perform public.rps_start_match(v_room); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_get_match_state(v_other); execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_submit_move(v_other, 'scissors', 1::bigint); execute 'reset role';
  if sb->>'status' is distinct from 'completed' or sb->>'endReason' is distinct from 'normal' or (sb->>'winnerSeat')::int is distinct from 1
     or exists (select 1 from public.rps_rooms where id = v_room and status = 'closed') then
    raise exception 'FAIL WS06-5: the match did not continue normally after inactivity %', sb;
  end if;
  n := n + 1;

  -- ----- WS06-6: WS-05 rematch, then a departure in the rematch: only the new match is forfeited -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_other); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_accept_rematch(v_other, (rq->>'requestId')::uuid); execute 'reset role';
  v_match := (sb->>'newMatchId')::uuid;
  select to_jsonb(m) into v_before from public.rps_matches m where m.id = v_other;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); lv := public.rps_leave_room(v_room); execute 'reset role';
  if (lv->'match'->>'matchId')::uuid is distinct from v_match or lv->'match'->>'endReason' is distinct from 'forfeit'
     or (lv->'match'->>'winnerSeat')::int is distinct from 2 or lv->'room'->>'status' is distinct from 'closed'
     or (select to_jsonb(m) from public.rps_matches m where m.id = v_other) is distinct from v_before then
    raise exception 'FAIL WS06-6: departure in a rematch %', lv;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); st := public.rps_get_room_match(v_room); execute 'reset role';
  if (st->>'matchId')::uuid is distinct from v_match or st->>'endReason' is distinct from 'forfeit' then
    raise exception 'FAIL WS06-6: re-entry after the forfeit %', st;
  end if;
  n := n + 1;

  raise exception 'ALL WS-06 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
