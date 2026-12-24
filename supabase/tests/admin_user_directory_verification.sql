-- =====================================================================================================================
-- RPS ARENA — Admin user directory: database verification
--
-- Run AFTER 20261229000000_admin_user_directory.sql as one statement. It creates SYNTHETIC Auth users, identities and an
-- Admin (e-mails on the reserved domain rps-dir-verify.invalid), impersonates them the way PostgREST does, and ALWAYS
-- ends by raising an exception, so everything rolls back.
--
--   Success →  ERROR: ALL ADMIN USER DIRECTORY CHECKS PASSED (n checks) — rolled back intentionally
--   Failure →  ERROR: FAIL <test id>: <reason>                            — also rolled back
--
-- Existing users do not matter: searches are on the synthetic domain, and the unfiltered list is checked through a
-- synthetic user registered "in the future" (so it sorts first). Nothing of a real user is printed.
-- =====================================================================================================================
do $verify$
declare
  d constant uuid := 'ad100000-0000-4000-8000-0000000000d1'; -- the synthetic Admin
  x constant uuid := 'ad100000-0000-4000-8000-0000000000e1'; -- a normal player
  a constant uuid := 'ad100000-0000-4000-8000-0000000000a1';
  b constant uuid := 'ad100000-0000-4000-8000-0000000000b1';
  c constant uuid := 'ad100000-0000-4000-8000-0000000000c1'; -- blank e-mail
  g constant uuid := 'ad100000-0000-4000-8000-000000000011'; -- "dup": Google first ...
  f constant uuid := 'ad100000-0000-4000-8000-000000000012'; -- ... then Facebook, another Auth user
  rg constant uuid := 'ad100000-0000-4000-8000-000000000021'; -- "rev": Google identity linked later ...
  rf constant uuid := 'ad100000-0000-4000-8000-000000000022'; -- ... than its Facebook identity
  p constant uuid := 'ad100000-0000-4000-8000-000000000031'; -- e-mail with % and _
  tg constant uuid := 'ad100000-0000-4000-8000-000000000041'; -- "tie": Google and Facebook identities linked at the
  tf constant uuid := 'ad100000-0000-4000-8000-000000000042'; -- same instant (own domain, so UD-3..UD-8 are unaffected)
  dom constant text := 'rps-dir-verify.invalid';
  tie_dom constant text := 'rps-dir-tie.invalid';
  n integer := 0;
  z jsonb; v_err text; v_ids uuid[];
  dup_rps uuid; rev_rps uuid; c_rps uuid; d_rps uuid; tie_rps uuid; none_rps uuid;
begin
  if to_regprocedure('public.rps_admin_list_users(text, integer, integer)') is null then
    raise exception 'FAIL UD-0: the migration is not applied';
  end if;

  -- ----- helpers (pg_temp, rolled back) -----
  execute $f$create function pg_temp.rpc(who uuid, q text) returns jsonb language plpgsql as $$
    declare v jsonb; begin
      perform set_config('request.jwt.claims', json_build_object('sub', who, 'role', 'authenticated')::text, true);
      perform set_config('role', 'authenticated', true);
      execute 'select to_jsonb(' || q || ')' into v;
      execute 'reset role'; return v; end $$ $f$;
  execute $f$create function pg_temp.err(who uuid, q text) returns text language plpgsql as $$
    begin perform pg_temp.rpc(who, q); return ''; exception when others then execute 'reset role'; return sqlerrm; end $$ $f$;
  execute $f$create function pg_temp.anon_err(q text) returns text language plpgsql as $$
    begin
      perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
      perform set_config('role', 'anon', true);
      execute 'select to_jsonb(' || q || ')';
      execute 'reset role'; return '';
    exception when others then execute 'reset role'; return sqlerrm; end $$ $f$;
  -- the Admin's call; s is the search text exactly as typed
  execute $f$create function pg_temp.list(who uuid, s text, l integer, o integer) returns jsonb language sql as $$
    select pg_temp.rpc(who, format('public.rps_admin_list_users(%L, %s, %s)', s, coalesce(l::text, 'null'), coalesce(o::text, 'null'))) $$ $f$;
  execute $f$create function pg_temp.emails(j jsonb) returns text language sql as $$
    select coalesce(string_agg(coalesce(e->>'email', '<null>'), ' ' order by ord), '') from jsonb_array_elements(j->'users') with ordinality t(e, ord) $$ $f$;

  -- ----- setup -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.mail, '{}', '{}', now(), now()
  from (values
    (d, 'admin@' || dom), (x, 'xavier@' || dom), (a, 'Alice.One@' || upper(dom)), (b, 'bob@' || dom), (c, '   '),
    (g, 'dup.google@' || dom), (f, 'dup.facebook@' || dom), (rg, 'rev.google@' || dom), (rf, 'rev.facebook@' || dom),
    (p, 'percent%sign_x@' || dom)) u(id, mail);
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  select gen_random_uuid(), 'poc-dir-' || u.k, u.id, json_build_object('sub', 'poc-dir-' || u.k), u.prov, now(), now(), now()
  from (values (d, 'd', 'google'), (x, 'x', 'google'), (a, 'a', 'google'), (b, 'b', 'google'), (c, 'c', 'google'),
               (g, 'g', 'google'), (f, 'f', 'facebook'), (rg, 'rg', 'google'), (rf, 'rf', 'facebook'), (p, 'p', 'google')) u(id, k, prov);
  perform pg_temp.rpc(u, 'public.rps_resolve_identity()') from unnest(array[d, x, a, b, c, g, rg, p]) u;
  select rps_user_id into d_rps from public.rps_user_identities where auth_user_id = d;
  select rps_user_id into c_rps from public.rps_user_identities where auth_user_id = c;
  select rps_user_id into dup_rps from public.rps_user_identities where auth_user_id = g;
  select rps_user_id into rev_rps from public.rps_user_identities where auth_user_id = rg;
  -- Second identities (another Auth user each, as an explicit link would record them).
  insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method, linked_at)
  values (dup_rps, 'facebook', 'poc-dir-f', f, 'explicit_link', now() + interval '1 minute'),
         (rev_rps, 'facebook', 'poc-dir-rf', rf, 'explicit_link', now() - interval '1 day');
  -- Distinct registration times, newest first: c (in the future), then a, b, dup, rev, p, x, d.
  update public.rps_users u set created_at = now() - (t.i || ' minutes')::interval
  from (select r.rps_user_id, r.i from unnest(array[
          (select rps_user_id from public.rps_user_identities where auth_user_id = a),
          (select rps_user_id from public.rps_user_identities where auth_user_id = b),
          dup_rps, rev_rps,
          (select rps_user_id from public.rps_user_identities where auth_user_id = p),
          (select rps_user_id from public.rps_user_identities where auth_user_id = x),
          d_rps]) with ordinality r(rps_user_id, i)) t
  where u.id = t.rps_user_id;
  update public.rps_users set created_at = now() + interval '1 hour' where id = c_rps;
  insert into public.rps_admins (rps_user_id, note) values (d_rps, 'verification');

  -- ----- UD-1: structure -----
  if has_function_privilege('anon', 'public.rps_admin_list_users(text, integer, integer)', 'execute')
     or not has_function_privilege('authenticated', 'public.rps_admin_list_users(text, integer, integer)', 'execute')
     or exists (select 1 from pg_proc pr where pr.oid = 'public.rps_admin_list_users(text, integer, integer)'::regprocedure
                and (not pr.prosecdef or pr.proconfig is distinct from array['search_path=""'] or pr.provolatile <> 's')) then
    raise exception 'FAIL UD-1: privileges or function settings';
  end if;
  select string_agg(r.role_name || ' on ' || t.table_name, ', ') into v_err
  from unnest(array['anon', 'authenticated']) r(role_name)
  cross join unnest(array['public.rps_admins', 'public.rps_user_identities', 'auth.users']) t(table_name)
  where has_table_privilege(r.role_name, t.table_name, 'select');
  if v_err is not null then
    raise exception 'FAIL UD-1: a client role can read a private table: %', v_err;
  end if;
  n := n + 1;

  -- ----- UD-2: nobody but an Admin gets a single e-mail -----
  foreach v_err in array array[
    pg_temp.err(x, format('public.rps_admin_list_users(%L, 25, 0)', dom)),
    pg_temp.err(x, 'public.rps_admin_list_users(null, 25, 0)'),
    pg_temp.err(x, 'public.rps_admin_list_users(null, 0, -1)'),                -- bad arguments: still refused first
    pg_temp.err(gen_random_uuid(), 'public.rps_admin_list_users(null, 25, 0)')] loop -- an unmapped Auth user
    if v_err <> 'ADMIN_REQUIRED' then raise exception 'FAIL UD-2: a non-Admin got %', v_err; end if;
  end loop;
  v_err := pg_temp.anon_err('public.rps_admin_list_users(null, 25, 0)');
  if v_err not like 'permission denied for function rps_admin_list_users%' then raise exception 'FAIL UD-2: anon: %', v_err; end if;
  n := n + 1;

  -- ----- UD-3: the Admin: one row per user, exactly three fields, newest first, the e-mail as stored -----
  z := pg_temp.list(d, dom, 50, 0);
  if (z->>'total')::integer <> 7 or jsonb_array_length(z->'users') <> 7 then
    raise exception 'FAIL UD-3: expected 7 synthetic users with an e-mail, got %', z->'total';
  end if;
  if pg_temp.emails(z) <> 'Alice.One@RPS-DIR-VERIFY.INVALID bob@rps-dir-verify.invalid dup.google@rps-dir-verify.invalid '
       || 'rev.facebook@rps-dir-verify.invalid percent%sign_x@rps-dir-verify.invalid xavier@rps-dir-verify.invalid admin@rps-dir-verify.invalid' then
    raise exception 'FAIL UD-3: rows %', pg_temp.emails(z);
  end if;
  if exists (select 1 from jsonb_array_elements(z->'users') e
             where (select array_agg(k order by k) from jsonb_object_keys(e) k) <> array['email', 'registeredAt', 'rpsUserId'])
     or (select count(distinct e->>'rpsUserId') from jsonb_array_elements(z->'users') e) <> 7
     or exists (select 1 from jsonb_array_elements(z->'users') e join public.rps_users u on u.id = (e->>'rpsUserId')::uuid
                where (e->>'registeredAt')::timestamptz <> u.created_at) then
    raise exception 'FAIL UD-3: fields, duplicates or registeredAt: %', z->'users'->0;
  end if;
  n := n + 1;

  -- ----- UD-4: several identities: one row; the earliest linked identity's e-mail; found by either e-mail -----
  if pg_temp.emails(pg_temp.list(d, 'dup.', 50, 0)) <> 'dup.google@rps-dir-verify.invalid'
     or pg_temp.emails(pg_temp.list(d, 'dup.facebook', 50, 0)) <> 'dup.google@rps-dir-verify.invalid'
     or pg_temp.emails(pg_temp.list(d, 'rev.', 50, 0)) <> 'rev.facebook@rps-dir-verify.invalid'   -- not "Google first"
     or pg_temp.emails(pg_temp.list(d, 'rev.google', 50, 0)) <> 'rev.facebook@rps-dir-verify.invalid' then
    raise exception 'FAIL UD-4: duplicate identities';
  end if;
  n := n + 1;

  -- ----- UD-5: case-insensitive, trimmed; %, _ and \ are plain characters, never a pattern -----
  if pg_temp.emails(pg_temp.list(d, '  ALICE.one@' || dom || E' \t', 50, 0)) <> 'Alice.One@RPS-DIR-VERIFY.INVALID'
     or pg_temp.emails(pg_temp.list(d, 'BOB@RPS-DIR', 50, 0)) <> 'bob@rps-dir-verify.invalid'
     or pg_temp.emails(pg_temp.list(d, 'nt%sign_x@' || dom, 50, 0)) <> 'percent%sign_x@rps-dir-verify.invalid' then
    raise exception 'FAIL UD-5: search';
  end if;
  if (pg_temp.list(d, 'alice%' || dom, 50, 0)->>'total') <> '0'      -- LIKE would match Alice
     or (pg_temp.list(d, 'dup_google@' || dom, 50, 0)->>'total') <> '0' -- LIKE would match dup.google
     or (pg_temp.list(d, 'x\@' || dom, 50, 0)->>'total') <> '0' then
    raise exception 'FAIL UD-5: a search was treated as a pattern';
  end if;
  n := n + 1;

  -- ----- UD-6: no match: an empty page; empty search lists everybody (the blank e-mail as null, never found) -----
  z := pg_temp.list(d, 'no-such-user@' || dom, 25, 0);
  if z->>'total' <> '0' or z->'users' <> '[]'::jsonb then raise exception 'FAIL UD-6: no match %', z; end if;
  foreach v_err in array array['', '   ', null] loop
    z := pg_temp.list(d, v_err, 1, 0);
    if (z->>'total')::bigint <> (select count(*) from public.rps_users)
       or z->'users'->0->>'rpsUserId' <> c_rps::text or z->'users'->0->'email' <> 'null'::jsonb or z->>'search' <> '' then
      raise exception 'FAIL UD-6: empty search [%] %', v_err, z;
    end if;
  end loop;
  n := n + 1;

  -- ----- UD-7: pages: bounded, complete, without overlap -----
  select array_agg((e->>'rpsUserId')::uuid order by ord) into v_ids
  from generate_series(0, 6, 3) o, jsonb_array_elements(pg_temp.list(d, dom, 3, o)->'users') with ordinality t(e, ord);
  if cardinality(v_ids) <> 7 or (select count(distinct i) from unnest(v_ids) i) <> 7
     or jsonb_array_length(pg_temp.list(d, dom, 3, 6)->'users') <> 1
     or (pg_temp.list(d, dom, 3, 7)->'users') <> '[]'::jsonb or (pg_temp.list(d, dom, 3, 7)->>'total') <> '7' then
    raise exception 'FAIL UD-7: pagination %', v_ids;
  end if;
  n := n + 1;

  -- ----- UD-8: out-of-range arguments are refused, not clamped silently -----
  if pg_temp.err(d, 'public.rps_admin_list_users(null, 0, 0)') <> 'INVALID_PAGE'
     or pg_temp.err(d, 'public.rps_admin_list_users(null, 51, 0)') <> 'INVALID_PAGE'
     or pg_temp.err(d, 'public.rps_admin_list_users(null, null, 0)') <> 'INVALID_PAGE'
     or pg_temp.err(d, 'public.rps_admin_list_users(null, 25, -1)') <> 'INVALID_PAGE'
     or pg_temp.err(d, format('public.rps_admin_list_users(%L, 25, 0)', repeat('a', 255))) <> 'INVALID_SEARCH'
     or pg_temp.err(d, format('public.rps_admin_list_users(%L, 25, 0)', repeat('a', 254))) <> '' then
    raise exception 'FAIL UD-8: bounds';
  end if;
  n := n + 1;

  -- ----- UD-9: identities linked at the same instant: the provider name decides (facebook before google) -----
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (tg, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tie.google@' || tie_dom, '{}', '{}', now(), now()),
         (tf, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tie.facebook@' || tie_dom, '{}', '{}', now(), now());
  insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), 'poc-dir-tg', tg, json_build_object('sub', 'poc-dir-tg'), 'google', now(), now(), now()),
         (gen_random_uuid(), 'poc-dir-tf', tf, json_build_object('sub', 'poc-dir-tf'), 'facebook', now(), now(), now());
  perform pg_temp.rpc(tg, 'public.rps_resolve_identity()');
  select rps_user_id into tie_rps from public.rps_user_identities where auth_user_id = tg;
  insert into public.rps_user_identities (rps_user_id, provider, provider_subject, auth_user_id, link_method, linked_at)
  select tie_rps, 'facebook', 'poc-dir-tf', tf, 'explicit_link', i.linked_at
  from public.rps_user_identities i where i.auth_user_id = tg;
  if (select count(distinct linked_at) from public.rps_user_identities where rps_user_id = tie_rps) <> 1
     or (select count(*) from public.rps_user_identities where rps_user_id = tie_rps) <> 2 then
    raise exception 'FAIL UD-9: setup: expected two identities linked at the same instant';
  end if;
  z := pg_temp.list(d, tie_dom, 50, 0);
  if pg_temp.emails(z) <> 'tie.facebook@' || tie_dom or z->>'total' <> '1'
     or pg_temp.emails(pg_temp.list(d, 'tie.google@' || tie_dom, 50, 0)) <> 'tie.facebook@' || tie_dom then
    raise exception 'FAIL UD-9: tie on linked_at: %', pg_temp.emails(z);
  end if;
  n := n + 1;

  -- ----- UD-10: an RPS user without any identity row: listed once, email null, never found by a search -----
  insert into public.rps_users default values returning id into none_rps;
  update public.rps_users set created_at = now() + interval '30 minutes' where id = none_rps; -- right after c
  z := pg_temp.list(d, null, 2, 0);
  if z->'users'->0->>'rpsUserId' <> c_rps::text or z->'users'->1->>'rpsUserId' <> none_rps::text
     or z->'users'->1->'email' <> 'null'::jsonb
     or (z->>'total')::bigint <> (select count(*) from public.rps_users) then
    raise exception 'FAIL UD-10: a user without identities %', z;
  end if;
  if (pg_temp.list(d, '@', 50, 0)->'users') @> jsonb_build_array(jsonb_build_object('rpsUserId', none_rps)) then
    raise exception 'FAIL UD-10: a user without an email was found by a search';
  end if;
  n := n + 1;

  -- ----- UD-11: removing the Admin row takes effect at once -----
  delete from public.rps_admins where rps_user_id = d_rps;
  if pg_temp.err(d, 'public.rps_admin_list_users(null, 25, 0)') <> 'ADMIN_REQUIRED' then
    raise exception 'FAIL UD-11: a removed Admin still gets users';
  end if;
  n := n + 1;

  raise exception 'ALL ADMIN USER DIRECTORY CHECKS PASSED (% checks) — rolled back intentionally', n;
end;
$verify$;
