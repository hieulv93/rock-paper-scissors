-- =====================================================================================================================
-- RPS ARENA - WS-09 Online Player Presence database verification
--
-- Run AFTER 20261219000000_ws09_online_presence.sql, in the Supabase SQL Editor, as ONE complete script
-- (BEGIN ... DO ... ROLLBACK), only once that migration is approved and applied. It creates SYNTHETIC players, rooms and
-- matches, impersonates them with `role` + `request.jwt.claims` and calls the functions as a browser could. Nothing is
-- committed.
--
--   Success -> NOTICE: ALL WS-09 PRESENCE CHECKS PASSED (n checks) - rolling back synthetic data
--   Failure -> ERROR: FAIL <test id>: <reason>. The transaction is aborted; run `rollback;` once if the editor asks.
--
-- The policies are checked by definition and through the predicate they call. A real channel join (two signed-in players,
-- a guest being refused) is checked in the browser: SQL cannot open a Realtime connection.
-- Synthetic actors: A, B, C play; V views; U is signed in but was never resolved (unmapped).
-- =====================================================================================================================
begin;

do $verify$
declare
  v_letters constant text[] := array['A', 'B', 'C', 'V', 'U'];
  v_keys_re constant text[] := array['avatarObjectName', 'displayName', 'key', 'status'];
  n integer := 0;
  i integer;
  v_letter text;
  v_auth jsonb := '{}';
  v_rps jsonb := '{}';
  v_key jsonb := '{}';
  v_res jsonb;
  v_room uuid; v_code text; v_match uuid; v_request uuid;
  v_count integer;
  v_fn text;

begin
  -- ----- WS09-0: functions and privileges -----
  select count(*) into v_count
  from pg_proc p
  where p.oid in ('public.rps_get_my_presence_key()'::regprocedure, 'public.rps_presence_can_connect()'::regprocedure,
                  'public.rps_get_online_players(uuid[])'::regprocedure)
    and p.prosecdef and p.provolatile = 's' and 'search_path=""' = any (p.proconfig)
    and has_function_privilege('authenticated', p.oid, 'execute')
    and not has_function_privilege('anon', p.oid, 'execute');
  if v_count <> 3 then raise exception 'FAIL WS09-0: RPC configuration or grants are wrong'; end if;
  if has_function_privilege('authenticated', 'public.rps_presence_key(uuid)', 'execute')
     or has_function_privilege('anon', 'public.rps_presence_key(uuid)', 'execute') then
    raise exception 'FAIL WS09-0: rps_presence_key must not be callable by clients';
  end if;
  n := n + 1;

  -- ----- WS09-1: channel policies: authenticated only, this topic only, nobody may send a broadcast -----
  select count(*) into v_count from pg_policies
  where schemaname = 'realtime' and tablename = 'messages' and policyname like 'rps\_online\_players\_%'
    and roles = array['authenticated']::name[]
    and coalesce(qual, with_check) like '%rps-online-players%'
    and coalesce(qual, with_check) like '%rps_presence_can_connect%'
    and ((cmd = 'SELECT') or (cmd = 'INSERT' and with_check not like '%broadcast%'));
  if v_count <> 2 then raise exception 'FAIL WS09-1: channel policies are missing or too wide'; end if;
  n := n + 1;

  -- ----- synthetic players -----
  for i in 1 .. array_length(v_letters, 1) loop
    v_letter := v_letters[i];
    v_auth := v_auth || jsonb_build_object(v_letter, ('a9020000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid);
    insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values ((v_auth->>v_letter)::uuid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'poc-ws09-' || lower(v_letter) || '@example.invalid', '{}', '{}', now(), now());
    insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
    values (gen_random_uuid(), 'poc-ws09-google-' || lower(v_letter), (v_auth->>v_letter)::uuid,
            jsonb_build_object('sub', 'poc-ws09-google-' || lower(v_letter)), 'google', now(), now(), now());
    if v_letter <> 'U' then
      perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>v_letter, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      v_rps := v_rps || jsonb_build_object(v_letter, public.rps_resolve_identity());
      perform public.rps_update_my_profile('PRV ' || v_letter || ' ws09');
      v_key := v_key || jsonb_build_object(v_letter, public.rps_get_my_presence_key());
      if not public.rps_presence_can_connect() then raise exception 'FAIL WS09-2: a mapped player cannot connect'; end if;
      execute 'reset role';
    end if;
  end loop;

  -- ----- WS09-2: the key is stable, distinct per player and not the RPS User ID -----
  if (select count(distinct value) from jsonb_each_text(v_key)) <> 4
     or exists (select 1 from jsonb_each_text(v_key) k join jsonb_each_text(v_rps) r on r.value = k.value) then
    raise exception 'FAIL WS09-2: presence keys are not distinct or reveal the RPS User ID';
  end if;
  n := n + 1;

  -- ----- WS09-3: an unmapped account is refused everywhere -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'U', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  if public.rps_presence_can_connect() then raise exception 'FAIL WS09-3: an unmapped account can connect'; end if;
  foreach v_fn in array array['select public.rps_get_my_presence_key()', 'select public.rps_get_online_players(''{}'')'] loop
    begin
      execute v_fn;
      raise exception 'FAIL WS09-3: allowed for an unmapped account: %', v_fn;
    exception when others then
      if sqlerrm <> 'IDENTITY_NOT_MAPPED' then raise; end if;
    end;
  end loop;
  execute 'reset role';
  n := n + 1;

  -- ----- WS09-4: a guest has no EXECUTE at all -----
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
  begin
    perform public.rps_get_online_players('{}');
    raise exception 'FAIL WS09-4: a guest can read online players';
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  n := n + 1;

  -- ----- WS09-5: only the whitelisted fields, only requested keys, everyone available; argument bounds -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'V', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid, gen_random_uuid()]);
  if jsonb_array_length(v_res) <> 2
     or exists (select 1 from jsonb_array_elements(v_res) e
                where e->>'status' <> 'available' or (select array_agg(k order by k) from jsonb_object_keys(e) k) <> v_keys_re)
     or v_res::text like '%' || (v_rps->>'A') || '%' then
    raise exception 'FAIL WS09-5: unexpected player list %', v_res;
  end if;
  begin
    perform public.rps_get_online_players((select array_agg(gen_random_uuid()) from generate_series(1, 201)));
    raise exception 'FAIL WS09-5: more than 200 keys accepted';
  exception when others then
    if sqlerrm <> 'INVALID_PRESENCE_KEYS' then raise; end if;
  end;
  execute 'reset role';
  n := n + 1;

  -- ----- WS09-6: waiting in a private room -> online, never available -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'A', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  v_res := public.rps_create_private_room();
  v_room := (v_res->>'roomId')::uuid; v_code := v_res->>'joinCode';
  if public.rps_get_online_players(array[(v_key->>'A')::uuid])->0->>'status' <> 'online' then
    raise exception 'FAIL WS09-6: a player waiting in a room is not "online"';
  end if;
  execute 'reset role';
  n := n + 1;

  -- ----- WS09-7: full room without a match -> online; match started -> in_match for both, not for others -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'B', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_join_private_room(v_code);
  if public.rps_get_online_players(array[(v_key->>'B')::uuid])->0->>'status' <> 'online' then
    raise exception 'FAIL WS09-7: a player in a full room without a match is not "online"';
  end if;
  v_match := (public.rps_start_match(v_room)->>'matchId')::uuid;
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid, (v_key->>'C')::uuid]);
  if (select count(*) from jsonb_array_elements(v_res) e where e->>'status' = 'in_match') <> 2
     or (select e->>'status' from jsonb_array_elements(v_res) e where e->>'key' = v_key->>'C') <> 'available' then
    raise exception 'FAIL WS09-7: wrong status during a match: %', v_res;
  end if;
  execute 'reset role';
  n := n + 1;

  -- ----- WS09-8: completed match -> both available again -----
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'B', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_submit_move(v_match, 'rock', 1);
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'A', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_submit_move(v_match, 'paper', 1);
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid]);
  if (select count(*) from jsonb_array_elements(v_res) e where e->>'status' = 'available') <> 2 then
    raise exception 'FAIL WS09-8: players are not available after the match: %', v_res;
  end if;
  n := n + 1;

  -- ----- WS09-9: own pending rematch request -> online for the requester only; accepted -> in_match -----
  v_request := (public.rps_request_rematch(v_match)->>'requestId')::uuid;
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid]);
  if (select e->>'status' from jsonb_array_elements(v_res) e where e->>'key' = v_key->>'A') <> 'online'
     or (select e->>'status' from jsonb_array_elements(v_res) e where e->>'key' = v_key->>'B') <> 'available' then
    raise exception 'FAIL WS09-9: wrong status with a pending rematch: %', v_res;
  end if;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', v_auth->>'B', 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  perform public.rps_accept_rematch(v_match, v_request);
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid]);
  if (select count(*) from jsonb_array_elements(v_res) e where e->>'status' = 'in_match') <> 2 then
    raise exception 'FAIL WS09-9: an accepted rematch is not "in_match": %', v_res;
  end if;
  n := n + 1;

  -- ----- WS09-10: leaving the room (forfeit) frees both players; reading changed nothing before that -----
  if (select status from public.rps_get_room_state(v_room) s(x), lateral (select s.x->>'status' as status) t) <> 'full' then
    raise exception 'FAIL WS09-10: reading presence changed the room';
  end if;
  perform public.rps_leave_room(v_room);
  v_res := public.rps_get_online_players(array[(v_key->>'A')::uuid, (v_key->>'B')::uuid]);
  execute 'reset role';
  if (select count(*) from jsonb_array_elements(v_res) e where e->>'status' = 'available') <> 2 then
    raise exception 'FAIL WS09-10: players are not available after leaving: %', v_res;
  end if;
  n := n + 1;

  raise notice 'ALL WS-09 PRESENCE CHECKS PASSED (% checks) - rolling back synthetic data', n;
end;
$verify$;

-- Always discard the synthetic data, even after a full pass. Never replace this with COMMIT.
rollback;
