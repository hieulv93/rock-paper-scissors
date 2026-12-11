-- =====================================================================================================================
-- RPS ARENA — WS-05 Online Rematch database verification
--
-- Run AFTER all migrations up to and including 20261212000000_ws05_rematch.sql, in the Supabase SQL Editor, as one
-- statement, only once the migration is approved and applied. Like the earlier scripts it creates SYNTHETIC auth
-- users/identities, impersonates them with `role` + `request.jwt.claims` (what PostgREST does per request) and ALWAYS
-- ends by raising an exception, so the whole block rolls back: no player, room, match or rematch data persists and
-- existing data is untouched. Assertions are NULL-safe: a missing field or value always fails.
--
--   Success →  ERROR: ALL WS-05 DATABASE CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                     — also rolled back
--
-- Synthetic actors (fake subjects; no real accounts or emails):
--   A  google  poc-ws05-google-a   creates rooms, seat 1
--   B  google  poc-ws05-google-b   joins A's rooms, seat 2
--   C  google  poc-ws05-google-c   third user / non-participant
--
-- Concurrency note: one SQL Editor statement is one session, so truly parallel requests cannot be raised here. Every
-- rematch operation locks the room row and the source match row (FOR UPDATE) before reading the request, so parallel
-- calls run one after another and see each other's result; WS05-1 shows that the second request / accept converges on
-- the first, and WS05-5 that the unique indexes reject a second pending or accepted request even without the RPCs.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a7000000-0000-4000-8000-00000000007a';
  b constant uuid := 'b7000000-0000-4000-8000-00000000007b';
  c constant uuid := 'c7000000-0000-4000-8000-00000000007c';
  n integer := 0;
  rps_a uuid; rps_b uuid;
  room jsonb; st jsonb; sa jsonb; sb jsonb; rq jsonb;
  v_room uuid; v_src uuid; v_new uuid; v_other uuid; v_req uuid; v_req_other uuid;
  v_before jsonb; v_after jsonb;
  v_text text; v_count integer; v_sc record; v_i integer; v_last integer;
  v_requester uuid; v_responder uuid;
begin
  -- ----- synthetic auth users and identities (as postgres) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws05-a@example.invalid', '{}', '{}', now(), now()),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws05-b@example.invalid', '{}', '{}', now(), now()),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'poc-ws05-c@example.invalid', '{}', '{}', now(), now());

  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values
    (gen_random_uuid(), 'poc-ws05-google-a', a, '{"sub":"poc-ws05-google-a"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws05-google-b', b, '{"sub":"poc-ws05-google-b"}', 'google', now(), now(), now()),
    (gen_random_uuid(), 'poc-ws05-google-c', c, '{"sub":"poc-ws05-google-c"}', 'google', now(), now(), now());

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_a := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rps_b := public.rps_resolve_identity(); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_resolve_identity(); execute 'reset role';

  -- ----- WS05-1: rematch after Single Round (Draw and Win), Best of 3 (2–0 and through Tie-break) and Best of 5 -----
  for v_sc in
    select * from (values
      -- format, A moves, B moves, requester ('a' | 'b'), source winner, source phase
      ('single'::text, array['paper']::text[], array['paper']::text[], 'a'::text, null::int, 'main'::text),
      ('single', array['rock'], array['scissors'], 'b', 1, 'main'),
      ('best_of_3', array['rock', 'paper'], array['scissors', 'rock'], 'b', 1, 'main'),
      -- A wins, B wins, Draw → Tie-break; A wins Tie-break round 1.
      ('best_of_3', array['rock', 'scissors', 'rock', 'rock'], array['scissors', 'rock', 'rock', 'scissors'], 'a', 1, 'tiebreak'),
      ('best_of_5', array['rock', 'rock', 'rock'], array['paper', 'paper', 'paper'], 'b', 2, 'main')
    ) as t(fmt, a_moves, b_moves, who, winner, phase)
  loop
    v_requester := case v_sc.who when 'a' then a else b end;
    v_responder := case v_sc.who when 'a' then b else a end;

    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room(v_sc.fmt); execute 'reset role';
    v_room := (room->>'roomId')::uuid;
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    perform public.rps_join_private_room(room->>'joinCode');
    v_src := (public.rps_start_match(v_room)->>'matchId')::uuid;
    execute 'reset role';
    v_last := array_length(v_sc.a_moves, 1);
    for v_i in 1 .. v_last loop
      perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, v_sc.a_moves[v_i], v_i::bigint); execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_submit_move(v_src, v_sc.b_moves[v_i], v_i::bigint); execute 'reset role';
    end loop;
    if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::int is distinct from v_sc.winner
       or sb->>'phase' is distinct from v_sc.phase then
      raise exception 'FAIL WS05-1: % source match not completed as expected %', v_sc.fmt, sb;
    end if;
    select to_jsonb(m) || jsonb_build_object(
             'players', (select jsonb_agg(to_jsonb(p) order by p.seat) from public.rps_match_players p where p.match_id = m.id),
             'moves', (select count(*) from public.rps_match_moves mm where mm.match_id = m.id),
             'rounds', (select count(*) from public.rps_match_rounds r where r.match_id = m.id))
      into v_before from public.rps_matches m where m.id = v_src;

    -- Starting the room again after completion returns the completed match and creates nothing (consent required).
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); st := public.rps_start_match(v_room); execute 'reset role';
    select count(*) into v_count from public.rps_matches where source_room_id = v_room;
    if (st->>'matchId')::uuid is distinct from v_src or st->>'status' is distinct from 'completed' or v_count is distinct from 1 then
      raise exception 'FAIL WS05-1: % start after completion created or returned another match (%)', v_sc.fmt, st;
    end if;

    -- No request yet; reading never creates one.
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); st := public.rps_get_rematch_state(v_src); execute 'reset role';
    if st->>'status' is distinct from 'none' or st->'requestId' is distinct from 'null'::jsonb
       or (st->>'sourceMatchId')::uuid is distinct from v_src then
      raise exception 'FAIL WS05-1: % initial rematch state %', v_sc.fmt, st;
    end if;

    -- Request; retried request and the other player's request converge on the same pending request.
    perform set_config('request.jwt.claims', json_build_object('sub', v_requester, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_src); sa := public.rps_request_rematch(v_src); execute 'reset role';
    v_req := (rq->>'requestId')::uuid;
    if rq->>'status' is distinct from 'pending' or (rq->>'requestedByViewer')::boolean is not true or v_req is null
       or (sa->>'requestId')::uuid is distinct from v_req then
      raise exception 'FAIL WS05-1: % request not idempotent (% / %)', v_sc.fmt, rq, sa;
    end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_responder, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_get_rematch_state(v_src); st := public.rps_request_rematch(v_src); execute 'reset role';
    if sb->>'status' is distinct from 'pending' or (sb->>'requestedByViewer')::boolean is not false
       or (sb->>'requestId')::uuid is distinct from v_req or (st->>'requestId')::uuid is distinct from v_req
       or (st->>'requestedByViewer')::boolean is not false then
      raise exception 'FAIL WS05-1: % other player does not see the one pending request (% / %)', v_sc.fmt, sb, st;
    end if;
    select count(*) into v_count from public.rps_match_rematches where source_match_id = v_src;
    if v_count is distinct from 1 then raise exception 'FAIL WS05-1: % has % requests (expected 1)', v_sc.fmt, v_count; end if;
    select count(*) into v_count from public.rps_matches where source_room_id = v_room;
    if v_count is distinct from 1 then raise exception 'FAIL WS05-1: % a match was created before acceptance', v_sc.fmt; end if;

    -- Accept; a retried accept returns the same new match.
    perform set_config('request.jwt.claims', json_build_object('sub', v_responder, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_accept_rematch(v_src, v_req); st := public.rps_accept_rematch(v_src, v_req); execute 'reset role';
    v_new := (sb->>'newMatchId')::uuid;
    if sb->>'status' is distinct from 'accepted' or v_new is null or v_new = v_src
       or (st->>'newMatchId')::uuid is distinct from v_new or st->>'status' is distinct from 'accepted' then
      raise exception 'FAIL WS05-1: % accept (% / %)', v_sc.fmt, sb, st;
    end if;
    -- The requester sees the same new match (state, and a request after acceptance).
    perform set_config('request.jwt.claims', json_build_object('sub', v_requester, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sa := public.rps_get_rematch_state(v_src); st := public.rps_request_rematch(v_src); execute 'reset role';
    if sa->>'status' is distinct from 'accepted' or (sa->>'newMatchId')::uuid is distinct from v_new
       or (sa->>'requestedByViewer')::boolean is not true or (st->>'newMatchId')::uuid is distinct from v_new then
      raise exception 'FAIL WS05-1: % requester does not see the new match (% / %)', v_sc.fmt, sa, st;
    end if;
    select count(*) into v_count from public.rps_matches where source_room_id = v_room;
    if v_count is distinct from 2 then raise exception 'FAIL WS05-1: % has % matches after accept (expected 2)', v_sc.fmt, v_count; end if;

    -- New match: same room, participants, seats and format; clean state.
    if not exists (
      select 1 from public.rps_matches m
      where m.id = v_new and m.source_room_id = v_room and m.source_type = 'private_room' and m.match_format = v_sc.fmt
        and m.status = 'in_progress' and m.state_version = 1 and m.current_round = 1 and m.phase = 'main'
        and m.seat1_wins = 0 and m.seat2_wins = 0 and m.draws = 0 and m.tiebreak_draws = 0
        and m.winner_seat is null and m.completed_at is null and m.started_at is not null
    ) then
      raise exception 'FAIL WS05-1: % new match not clean / not inherited', v_sc.fmt;
    end if;
    if (select jsonb_agg(jsonb_build_object('u', p.rps_user_id, 's', p.seat) order by p.seat) from public.rps_match_players p where p.match_id = v_new)
       is distinct from
       (select jsonb_agg(jsonb_build_object('u', p.rps_user_id, 's', p.seat) order by p.seat) from public.rps_match_players p where p.match_id = v_src) then
      raise exception 'FAIL WS05-1: % new match participants / seats differ', v_sc.fmt;
    end if;
    if exists (select 1 from public.rps_match_moves where match_id = v_new) or exists (select 1 from public.rps_match_rounds where match_id = v_new) then
      raise exception 'FAIL WS05-1: % new match carries moves or rounds', v_sc.fmt;
    end if;
    -- Both players recover the same new match (refresh / re-entry), with their seats.
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sa := public.rps_get_room_match(v_room); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_get_room_match(v_room); execute 'reset role';
    if (sa->>'matchId')::uuid is distinct from v_new or (sb->>'matchId')::uuid is distinct from v_new
       or (sa->>'viewerSeat')::int is distinct from 1 or (sb->>'viewerSeat')::int is distinct from 2
       or (sa->>'currentRound')::int is distinct from 1 or sa->>'phase' is distinct from 'main' or jsonb_array_length(sa->'rounds') is distinct from 0 then
      raise exception 'FAIL WS05-1: % re-entry does not open the new match (% / %)', v_sc.fmt, sa, sb;
    end if;

    -- Decline / cancel after acceptance are stale.
    perform set_config('request.jwt.claims', json_build_object('sub', v_responder, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    begin perform public.rps_decline_rematch(v_src, v_req); v_text := 'declined'; exception when others then v_text := sqlerrm; end;
    execute 'reset role';
    if v_text is distinct from 'REMATCH_ALREADY_CREATED' then raise exception 'FAIL WS05-1: % decline after accept (%)', v_sc.fmt, v_text; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', v_requester, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
    begin perform public.rps_cancel_rematch(v_src, v_req); v_text := 'cancelled'; exception when others then v_text := sqlerrm; end;
    execute 'reset role';
    if v_text is distinct from 'REMATCH_ALREADY_CREATED' then raise exception 'FAIL WS05-1: % cancel after accept (%)', v_sc.fmt, v_text; end if;

    -- WS-04 rules are unchanged in the rematch: the same moves give the same result.
    for v_i in 1 .. v_last loop
      perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_new, v_sc.a_moves[v_i], v_i::bigint); execute 'reset role';
      perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_submit_move(v_new, v_sc.b_moves[v_i], v_i::bigint); execute 'reset role';
    end loop;
    if sb->>'status' is distinct from 'completed' or (sb->>'winnerSeat')::int is distinct from v_sc.winner
       or sb->>'phase' is distinct from v_sc.phase or (sb->>'currentRound')::int is distinct from v_last then
      raise exception 'FAIL WS05-1: % rematch did not follow the WS-04 rules %', v_sc.fmt, sb;
    end if;

    -- The completed source match is unchanged.
    select to_jsonb(m) || jsonb_build_object(
             'players', (select jsonb_agg(to_jsonb(p) order by p.seat) from public.rps_match_players p where p.match_id = m.id),
             'moves', (select count(*) from public.rps_match_moves mm where mm.match_id = m.id),
             'rounds', (select count(*) from public.rps_match_rounds r where r.match_id = m.id))
      into v_after from public.rps_matches m where m.id = v_src;
    if v_after is distinct from v_before then raise exception 'FAIL WS05-1: % source match changed', v_sc.fmt; end if;
    v_req_other := v_req;
  end loop;
  -- A rematch of a rematch (the last scenario's completed new match) works the same way.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_new); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_accept_rematch(v_new, (rq->>'requestId')::uuid); execute 'reset role';
  if sb->>'status' is distinct from 'accepted' or (sb->>'newMatchId')::uuid is null then
    raise exception 'FAIL WS05-1: rematch of a rematch %', sb;
  end if;
  n := n + 1;

  -- ----- WS05-2: decline and cancel paths; stale responses; no match is created -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('best_of_3'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_src := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  for v_i in 1 .. 2 loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'rock', v_i::bigint); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'scissors', v_i::bigint); execute 'reset role';
  end loop;

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_src); execute 'reset role';
  v_req := (rq->>'requestId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_decline_rematch(v_src, v_req); st := public.rps_decline_rematch(v_src, v_req); execute 'reset role';
  if sb->>'status' is distinct from 'declined' or st->>'status' is distinct from 'declined' or (sb->>'requestedByViewer')::boolean is not false then
    raise exception 'FAIL WS05-2: decline (% / %)', sb, st;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sa := public.rps_get_rematch_state(v_src); execute 'reset role';
  if sa->>'status' is distinct from 'declined' or (sa->>'requestedByViewer')::boolean is not true or sa->'newMatchId' is distinct from 'null'::jsonb then
    raise exception 'FAIL WS05-2: requester does not see the decline %', sa;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_accept_rematch(v_src, v_req); v_text := 'accepted'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'REMATCH_DECLINED' then raise exception 'FAIL WS05-2: stale accept after decline (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_cancel_rematch(v_src, v_req); v_text := 'cancelled'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'REMATCH_DECLINED' then raise exception 'FAIL WS05-2: cancel after decline (%)', v_text; end if;

  -- The other player may ask afterwards; the requester cancels.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_src); sb := public.rps_cancel_rematch(v_src, (rq->>'requestId')::uuid);
  st := public.rps_cancel_rematch(v_src, (rq->>'requestId')::uuid); execute 'reset role';
  if rq->>'status' is distinct from 'pending' or (rq->>'requestId')::uuid = v_req or (rq->>'requestedByViewer')::boolean is not true
     or sb->>'status' is distinct from 'cancelled' or st->>'status' is distinct from 'cancelled' then
    raise exception 'FAIL WS05-2: request after decline / cancel (% / % / %)', rq, sb, st;
  end if;
  v_req := (rq->>'requestId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_accept_rematch(v_src, v_req); v_text := 'accepted'; exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_CANCELLED' then execute 'reset role'; raise exception 'FAIL WS05-2: stale accept after cancel (%)', v_text; end if;
  begin perform public.rps_decline_rematch(v_src, v_req); v_text := 'declined'; exception when others then v_text := sqlerrm; end;
  sa := public.rps_get_rematch_state(v_src);
  execute 'reset role';
  if v_text is distinct from 'REMATCH_CANCELLED' then raise exception 'FAIL WS05-2: decline after cancel (%)', v_text; end if;
  if sa->>'status' is distinct from 'cancelled' or (sa->>'requestId')::uuid is distinct from v_req then
    raise exception 'FAIL WS05-2: latest state after cancel %', sa;
  end if;
  select count(*) into v_count from public.rps_matches where source_room_id = v_room;
  if v_count is distinct from 1 then raise exception 'FAIL WS05-2: decline / cancel created a match (% matches)', v_count; end if;
  -- A new request afterwards is a new pending request (history kept).
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_src); execute 'reset role';
  v_req := (rq->>'requestId')::uuid;
  select count(*) into v_count from public.rps_match_rematches where source_match_id = v_src;
  if rq->>'status' is distinct from 'pending' or v_count is distinct from 3 then
    raise exception 'FAIL WS05-2: new request after cancel (%; % rows)', rq, v_count;
  end if;
  n := n + 1;

  -- ----- WS05-3: roles, non-participants, guests, wrong request IDs (pending request of A from WS05-2) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_accept_rematch(v_src, v_req); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_NOT_ALLOWED' then execute 'reset role'; raise exception 'FAIL WS05-3: requester accepted (%)', v_text; end if;
  begin perform public.rps_decline_rematch(v_src, v_req); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_NOT_ALLOWED' then execute 'reset role'; raise exception 'FAIL WS05-3: requester declined (%)', v_text; end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_cancel_rematch(v_src, v_req); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_NOT_ALLOWED' then execute 'reset role'; raise exception 'FAIL WS05-3: other player cancelled (%)', v_text; end if;
  foreach v_other in array array[gen_random_uuid(), v_req_other] loop
    begin perform public.rps_accept_rematch(v_src, v_other); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
    if v_text is distinct from 'REMATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS05-3: foreign request id (%)', v_text; end if;
  end loop;
  begin perform public.rps_decline_rematch(v_src, null); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_NOT_FOUND' then execute 'reset role'; raise exception 'FAIL WS05-3: null request id (%)', v_text; end if;
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  foreach v_text in array array['get', 'request', 'accept', 'decline', 'cancel'] loop
    begin
      case v_text
        when 'get' then perform public.rps_get_rematch_state(v_src);
        when 'request' then perform public.rps_request_rematch(v_src);
        when 'accept' then perform public.rps_accept_rematch(v_src, v_req);
        when 'decline' then perform public.rps_decline_rematch(v_src, v_req);
        else perform public.rps_cancel_rematch(v_src, v_req);
      end case;
      st := to_jsonb('allowed'::text);
    exception when others then
      st := to_jsonb(sqlerrm);
    end;
    if st is distinct from '"MATCH_NOT_FOUND"'::jsonb then execute 'reset role'; raise exception 'FAIL WS05-3: third user % (%)', v_text, st; end if;
  end loop;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
  foreach v_text in array array['get', 'request', 'accept', 'decline', 'cancel'] loop
    begin
      case v_text
        when 'get' then perform public.rps_get_rematch_state(v_src);
        when 'request' then perform public.rps_request_rematch(v_src);
        when 'accept' then perform public.rps_accept_rematch(v_src, v_req);
        when 'decline' then perform public.rps_decline_rematch(v_src, v_req);
        else perform public.rps_cancel_rematch(v_src, v_req);
      end case;
      st := to_jsonb('allowed'::text);
    exception when others then
      st := to_jsonb(sqlstate);
    end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS05-3: guest % (%)', v_text, st; end if;
  end loop;
  execute 'reset role';
  select count(*) into v_count from public.rps_match_rematches where source_match_id = v_src and status = 'pending' and id = v_req;
  if v_count is distinct from 1 then raise exception 'FAIL WS05-3: rejected calls changed the pending request'; end if;
  n := n + 1;

  -- ----- WS05-4: only a completed, latest match can be rematched; an active match blocks acceptance -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('single'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_src := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_request_rematch(v_src); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'MATCH_NOT_COMPLETED' then raise exception 'FAIL WS05-4: rematch of an active match (%)', v_text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'rock', 1::bigint); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'paper', 1::bigint); execute 'reset role';
  -- A newer completed match in the room (as a pre-WS-05 start could leave) supersedes the older one.
  insert into public.rps_matches (source_type, source_room_id, status, created_at, started_at, completed_at, match_format)
  values ('private_room', v_room, 'completed', clock_timestamp(), clock_timestamp(), clock_timestamp(), 'single')
  returning id into v_other;
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_other, rps_a, 1), (v_other, rps_b, 2);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_request_rematch(v_src); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  rq := public.rps_request_rematch(v_other);
  execute 'reset role';
  if v_text is distinct from 'REMATCH_NOT_AVAILABLE' then raise exception 'FAIL WS05-4: superseded match rematched (%)', v_text; end if;
  if rq->>'status' is distinct from 'pending' then raise exception 'FAIL WS05-4: latest match not rematchable %', rq; end if;
  -- An active match in the room blocks acceptance.
  insert into public.rps_matches (source_type, source_room_id, status, created_at, started_at, match_format)
  values ('private_room', v_room, 'in_progress', clock_timestamp(), clock_timestamp(), 'single')
  returning id into v_new;
  insert into public.rps_match_players (match_id, rps_user_id, seat) values (v_new, rps_a, 1), (v_new, rps_b, 2);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true);
  begin perform public.rps_accept_rematch(v_other, (rq->>'requestId')::uuid); v_text := 'ok'; exception when others then v_text := sqlerrm; end;
  execute 'reset role';
  if v_text is distinct from 'REMATCH_NOT_AVAILABLE' then raise exception 'FAIL WS05-4: accept with an active match (%)', v_text; end if;
  n := n + 1;

  -- ----- WS05-5: database backstops (as owner, bypassing the RPCs) -----
  -- v_other has a pending request (WS05-4): a second pending one is rejected.
  begin
    insert into public.rps_match_rematches (source_match_id, requested_by) values (v_other, rps_a);
    v_text := 'inserted';
  exception when others then v_text := sqlstate; end;
  if v_text is distinct from '23505' then raise exception 'FAIL WS05-5: second pending request (%)', v_text; end if;
  -- Two accepted requests for one source are rejected.
  begin
    insert into public.rps_match_rematches (source_match_id, requested_by, status, new_match_id) values (v_other, rps_a, 'accepted', v_new);
    insert into public.rps_match_rematches (source_match_id, requested_by, status, new_match_id) values (v_other, rps_b, 'accepted', v_src);
    v_text := 'inserted';
  exception when others then v_text := sqlstate; end;
  if v_text is distinct from '23505' then raise exception 'FAIL WS05-5: second accepted request (%)', v_text; end if;
  -- Accepted without a new match, and a requester who is not a participant, are rejected.
  begin
    insert into public.rps_match_rematches (source_match_id, requested_by, status) values (v_src, rps_a, 'accepted');
    v_text := 'inserted';
  exception when others then v_text := sqlstate; end;
  if v_text is distinct from '23514' then raise exception 'FAIL WS05-5: accepted without match (%)', v_text; end if;
  begin
    insert into public.rps_match_rematches (source_match_id, requested_by)
    values (v_src, (select id from public.rps_users where id not in (rps_a, rps_b) limit 1));
    v_text := 'inserted';
  exception when others then v_text := sqlstate; end;
  if v_text is distinct from '23503' then raise exception 'FAIL WS05-5: non-participant requester (%)', v_text; end if;
  -- A request that left 'pending' never changes again.
  begin
    update public.rps_match_rematches set status = 'pending' where status = 'declined';
    v_text := case when found then 'updated' else 'no declined request' end;
  exception when others then v_text := sqlerrm; end;
  if v_text is distinct from 'REMATCH_IMMUTABLE' then raise exception 'FAIL WS05-5: decided request changed (%)', v_text; end if;
  n := n + 1;

  -- ----- WS05-6: RPC-only access to rematch requests; function privileges -----
  foreach v_text in array array[a::text, 'anon'] loop
    if v_text = 'anon' then
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true); perform set_config('role', 'anon', true);
    else
      perform set_config('request.jwt.claims', json_build_object('sub', v_text, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
    end if;
    begin
      execute 'select count(*) from public.rps_match_rematches' into v_count;
      st := '"readable"'::jsonb;
    exception when others then st := to_jsonb(sqlstate); end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS05-6: % can read rps_match_rematches (%)', v_text, st; end if;
    begin
      execute format('insert into public.rps_match_rematches (source_match_id, requested_by) values (%L, %L)', v_src, rps_a);
      st := '"inserted"'::jsonb;
    exception when others then st := to_jsonb(sqlstate); end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS05-6: % can insert a request (%)', v_text, st; end if;
    begin
      execute 'update public.rps_match_rematches set status = ''accepted''';
      st := '"updated"'::jsonb;
    exception when others then st := to_jsonb(sqlstate); end;
    if st is distinct from '"42501"'::jsonb then execute 'reset role'; raise exception 'FAIL WS05-6: % can update a request (%)', v_text, st; end if;
    execute 'reset role';
  end loop;
  if has_function_privilege('authenticated', 'public.rps_rematch_state(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_require_match_participant(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_lock_rematch_source(uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_match_rematches_guard()', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_rematch_state(uuid, uuid)', 'execute') is not false then
    raise exception 'FAIL WS05-6: internal helper executable by a client role';
  end if;
  if has_function_privilege('authenticated', 'public.rps_get_rematch_state(uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_request_rematch(uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_accept_rematch(uuid, uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_decline_rematch(uuid, uuid)', 'execute') is not true
     or has_function_privilege('authenticated', 'public.rps_cancel_rematch(uuid, uuid)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_get_rematch_state(uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_request_rematch(uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_accept_rematch(uuid, uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_decline_rematch(uuid, uuid)', 'execute') is not false
     or has_function_privilege('anon', 'public.rps_cancel_rematch(uuid, uuid)', 'execute') is not false
     or has_function_privilege('authenticated', 'public.rps_start_match(uuid)', 'execute') is not true
     or has_function_privilege('anon', 'public.rps_start_match(uuid)', 'execute') is not false then
    raise exception 'FAIL WS05-6: client RPC privileges wrong';
  end if;
  select count(*) into v_count from pg_class t join pg_namespace s on s.oid = t.relnamespace
  where s.nspname = 'public' and t.relname = 'rps_match_rematches' and t.relrowsecurity;
  if v_count is distinct from 1 then raise exception 'FAIL WS05-6: RLS not enabled on rps_match_rematches'; end if;
  n := n + 1;

  -- ----- WS05-7: rematch state never exposes moves (a hidden move in the new match stays hidden) -----
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); room := public.rps_create_private_room('best_of_3'); execute 'reset role';
  v_room := (room->>'roomId')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_join_private_room(room->>'joinCode'); v_src := (public.rps_start_match(v_room)->>'matchId')::uuid; execute 'reset role';
  for v_i in 1 .. 2 loop
    perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'rock', v_i::bigint); execute 'reset role';
    perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); perform public.rps_submit_move(v_src, 'scissors', v_i::bigint); execute 'reset role';
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); rq := public.rps_request_rematch(v_src); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sa := public.rps_accept_rematch(v_src, (rq->>'requestId')::uuid);
  perform public.rps_submit_move((sa->>'newMatchId')::uuid, 'paper', 1::bigint); execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true); perform set_config('role', 'authenticated', true); sb := public.rps_get_rematch_state(v_src); st := public.rps_get_room_match(v_room); execute 'reset role';
  if (sb::text ~* '(rock|paper|scissors)') is not false or (st::text ~* 'paper') is not false
     or (sb::text like '%' || rps_a::text || '%') is not false then
    raise exception 'FAIL WS05-7: rematch / room state exposes a move or user id (% / %)', sb, st;
  end if;
  n := n + 1;

  raise exception 'ALL WS-05 DATABASE CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
