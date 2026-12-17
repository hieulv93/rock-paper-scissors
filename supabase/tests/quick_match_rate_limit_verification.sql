-- =====================================================================================================================
-- RPS ARENA — Quick Match rate limit: database verification
--
-- Run AFTER 20261225000000_quick_match_rate_limit.sql as one statement. Quick Match may be switched on. It creates SYNTHETIC
-- users, impersonates them the way PostgREST does, and ALWAYS ends by raising an exception, so everything rolls back.
--
--   Success →  ERROR: ALL QUICK MATCH RATE LIMIT CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                            — also rolled back
--
-- While it runs (about a second) it holds the queue, so real searches wait. Real searches are set aside inside this
-- transaction, so that nobody is paired with a synthetic player; the rollback leaves them as they were. Best at a quiet time.
-- =====================================================================================================================
do $verify$
declare
  a constant uuid := 'a8000000-0000-4000-8000-00000000008a';
  b constant uuid := 'b8000000-0000-4000-8000-00000000008b';
  n integer := 0;
  ra uuid; rb uuid; k uuid; v_seen timestamptz; v_f text; s jsonb;
begin
  set local lock_timeout = '4s';
  if to_regprocedure('public.rps_check_search_rate(uuid)') is null then
    raise exception 'FAIL RL-0: the migration is not applied';
  end if;

  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare x jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into x;
      execute 'reset role'; return x; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then return sqlerrm; end $$ $f$;

  -- ----- RL-1: the index, execute rights, security settings -----
  if not exists (select 1 from pg_index i where i.indexrelid = to_regclass('public.rps_matchmaking_player_idx') and i.indisvalid) then
    raise exception 'FAIL RL-1: index'; end if;
  foreach v_f in array array['rps_search_start()', 'rps_search_sync(uuid)', 'rps_search_confirm(uuid,uuid)', 'rps_search_cancel(uuid)'] loop
    if not has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL RL-1: execute rights of %', v_f; end if;
  end loop;
  foreach v_f in array array['rps_check_search_rate(uuid)', 'rps_search_advance(uuid,uuid)'] loop
    if has_function_privilege('authenticated', 'public.' || v_f, 'execute') or has_function_privilege('anon', 'public.' || v_f, 'execute') then
      raise exception 'FAIL RL-1: a client role can execute %', v_f; end if;
  end loop;
  if (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.proconfig::text like '%search_path=%'
      and p.proname in ('rps_check_search_rate', 'rps_search_start', 'rps_search_advance', 'rps_search_cancel')) <> 4 then
    raise exception 'FAIL RL-1: security settings'; end if;
  n := n + 1;

  -- ----- setup: Quick Match on, real searches set aside, two synthetic players -----
  if not public.rps_quick_match_on() then
    perform public.rps_set_online_switch('match_clock', true);
    perform public.rps_set_online_switch('room_lifecycle', true);
    perform public.rps_set_online_switch('quick_match', true);
  end if;
  perform public.rps_lock_online_settings();
  perform public.rps_lock_matchmaking();
  update public.rps_matchmaking_requests set status = 'cancelled', ended_at = clock_timestamp(), pair_id = null, pair_seat = null,
    paired_at = null, start_pressed_at = null where ended_at is null;
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select x.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', x.k || '@example.invalid', '{}', '{}', now(), now()
  from (values (a, 'poc-rl-a'), (b, 'poc-rl-b')) x(id, k);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), x.k, x.id, json_build_object('sub', x.k), 'google', now(), now(), now()
  from (values (a, 'poc-rl-a'), (b, 'poc-rl-b')) x(id, k);
  perform pg_temp.rpc(x, 'public.rps_resolve_identity()') from unnest(array[a, b]) x;

  -- ----- RL-2: ten searches in a minute are allowed, the next one is refused and stores nothing -----
  for i in 1..10 loop
    s := pg_temp.rpc(a, 'public.rps_search_start()'); ra := (s->>'requestId')::uuid;
    if s->>'status' <> 'searching' then raise exception 'FAIL RL-2: search % is %', i, s->>'status'; end if;
    if i = 1 and pg_temp.err(a, 'public.rps_search_start()') <> 'ALREADY_ACTIVE' then raise exception 'FAIL RL-2: two searches at once'; end if;
    if pg_temp.rpc(a, format('public.rps_search_cancel(%L)', ra))->>'status' <> 'cancelled' then raise exception 'FAIL RL-2: cancel %', i; end if;
  end loop;
  if pg_temp.err(a, 'public.rps_search_start()') <> 'RATE_LIMITED' then raise exception 'FAIL RL-2: the 11th search was not refused'; end if;
  if (select count(*) from public.rps_matchmaking_requests q join public.rps_user_identities i using (rps_user_id) where i.auth_user_id = a) <> 10 then
    raise exception 'FAIL RL-2: a refused search was stored'; end if;
  n := n + 1;

  -- ----- RL-3: Private Room is not limited -----
  s := pg_temp.rpc(a, 'public.rps_create_private_room()');
  if s->>'status' <> 'waiting' then raise exception 'FAIL RL-3: %', s; end if;
  perform pg_temp.rpc(a, format('public.rps_leave_room_checked(%L, null)', s->>'roomId'));
  n := n + 1;

  -- ----- RL-4: another player is not affected -----
  s := pg_temp.rpc(b, 'public.rps_search_start()'); rb := (s->>'requestId')::uuid;
  if s->>'status' <> 'searching' then raise exception 'FAIL RL-4: %', s; end if;
  n := n + 1;

  -- ----- RL-5: a repeated sync is answered without a write; a later one counts as contact -----
  update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() + interval '5 seconds' where id = rb returning last_seen_at into v_seen;
  if pg_temp.rpc(b, format('public.rps_search_sync(%L)', rb))->>'status' <> 'searching' or (select last_seen_at from public.rps_matchmaking_requests where id = rb) <> v_seen then
    raise exception 'FAIL RL-5: repeated sync'; end if;
  update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() - interval '1 second' where id = rb returning last_seen_at into v_seen;
  perform pg_temp.rpc(b, format('public.rps_search_sync(%L)', rb));
  if (select last_seen_at from public.rps_matchmaking_requests where id = rb) <= v_seen then raise exception 'FAIL RL-5: normal sync'; end if;
  n := n + 1;

  -- ----- RL-6: free again after a minute; START MATCH right after another request is never skipped -----
  update public.rps_matchmaking_requests set created_at = created_at - interval '61 seconds'
  where rps_user_id = (select rps_user_id from public.rps_user_identities where auth_user_id = a);
  s := pg_temp.rpc(a, 'public.rps_search_start()'); ra := (s->>'requestId')::uuid; k := (s#>>'{pair,pairId}')::uuid;
  if s->>'status' <> 'paired' then raise exception 'FAIL RL-6: %', s; end if;
  update public.rps_matchmaking_requests set last_seen_at = clock_timestamp() where id in (ra, rb);
  perform pg_temp.rpc(a, format('public.rps_search_confirm(%L, %L)', ra, k));
  s := pg_temp.rpc(b, format('public.rps_search_confirm(%L, %L)', rb, k));
  if s->>'status' <> 'matched' or s->>'matchId' is null then raise exception 'FAIL RL-6: start %', s; end if;
  n := n + 1;

  raise exception 'ALL QUICK MATCH RATE LIMIT CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
