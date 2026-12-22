-- =====================================================================================================================
-- RPS ARENA — Identity guard verification on Supabase Hosted (20261227010000_identity_cross_provider_guard.sql)
--
-- Run in the Supabase SQL Editor as ONE run (the whole file). It exercises the INSTALLED trigger
-- public.rps_identity_cross_provider_guard() on auth.identities with SYNTHETIC rows only and returns one result row per
-- test (step, test, result, detail). The last row is the overall verdict.
--
-- No bypass of any kind: no session_replication_role, no custom setting, no disabled trigger, no role or grant change.
-- No real user, identity, email or profile is used or changed: synthetic ids come from gen_random_uuid() and are
-- checked to be unused; synthetic emails end in @example.invalid; synthetic subjects start with "rps-guard-".
--
-- Rollback is guaranteed by structure, not only by the final ROLLBACK:
--  1. Every synthetic write happens inside one inner PL/pgSQL block (a savepoint) that ALWAYS ends by raising its own
--     exception (SQLSTATE RPSRB), so the savepoint is rolled back whether the tests pass, fail or hit an unexpected
--     error. Results are kept in PL/pgSQL variables, which survive that rollback.
--  2. After that block, T8 checks in the same transaction that no synthetic user or identity is left, and T9 that the
--     real identities (checksum of stable columns) and the auth.users count are unchanged. These are measured, not
--     assumed.
--  3. The whole run is one explicit transaction that is never committed and ends with ROLLBACK. The DO block catches
--     every error, so nothing can skip that ROLLBACK; even if something did, an uncommitted transaction cannot persist.
-- Before writing anything the script STOPS (no synthetic row is created) if the guard is not installed as expected or
-- if auth.users / auth.identities carry any other user trigger, whose side effects this script could not vouch for.
--
-- Expected result: every row PASS (or INFO), last row "OVERALL | PASS".
-- =====================================================================================================================

begin;

create temp table rps_guard_report (
  step integer primary key,
  test text not null,
  result text not null,
  detail text not null
);

do $verify$
declare
  v_test text[] := '{}';
  v_result text[] := '{}';
  v_detail text[] := '{}';
  ua uuid := gen_random_uuid();   -- synthetic Auth user A (Google first)
  ub uuid := gen_random_uuid();   -- synthetic Auth user B (Facebook first)
  v_stop text;
  v_def text;
  v_other text;
  v_real_before text;
  v_real_after text;
  v_users_before bigint;
  v_users_after bigint;
  v_rejected boolean;
  v_state text;
  v_msg text;
  v_ctx text;
  v_rows bigint;
  v_expected bigint;
  v_ok boolean;
begin
  begin
    -- ----- P0 preflight (read-only) -----
    select pg_get_triggerdef(t.oid) into v_def
    from pg_trigger t
    where t.tgrelid = 'auth.identities'::regclass
      and t.tgname = 'rps_identity_cross_provider_guard'
      and t.tgenabled = 'O'
      and t.tgfoid = to_regprocedure('public.rps_identity_cross_provider_guard()');
    if v_def is null or v_def not like '%BEFORE INSERT OR UPDATE OF user_id, provider ON auth.identities%' then
      v_stop := 'installed guard not found, disabled, bound to another function or with another scope';
    end if;
    v_test := v_test || 'P0 installed guard'::text;
    v_result := v_result || case when v_stop is null then 'INFO' else 'STOP' end;
    v_detail := v_detail || coalesce(v_def, v_stop);

    select string_agg(t.tgrelid::regclass || '.' || t.tgname, ', ' order by t.tgname) into v_other
    from pg_trigger t
    where t.tgrelid in ('auth.users'::regclass, 'auth.identities'::regclass)
      and not t.tgisinternal
      and t.tgname <> 'rps_identity_cross_provider_guard';
    if v_other is not null then
      v_stop := coalesce(v_stop || '; ', '') || 'other user triggers present: ' || v_other;
    end if;
    v_ok := not exists (select 1 from auth.users where id in (ua, ub));
    if not v_ok then
      v_stop := coalesce(v_stop || '; ', '') || 'generated synthetic id already in use';
    end if;
    v_test := v_test || 'P1 no other triggers, synthetic ids unused'::text;
    v_result := v_result || case when v_other is null and v_ok then 'INFO' else 'STOP' end;
    v_detail := v_detail || (coalesce('other user triggers: ' || v_other, 'auth.users / auth.identities: no trigger but the guard')
                             || case when v_ok then '; synthetic ids unused' else '; synthetic id in use' end);

    -- Real data baseline (only a checksum and counts are kept).
    select md5(coalesce(string_agg(id::text || '|' || user_id::text || '|' || provider || '|' || provider_id, ','
                                   order by id), ''))
    into v_real_before
    from auth.identities;
    select count(*) into v_users_before from auth.users;

    if v_stop is null then
      -- ----- synthetic writes: ALWAYS rolled back at the end of this block -----
      begin
        insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
        values
          (ua, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'rps-guard-' || ua || '@example.invalid', '{}', '{}', now(), now()),
          (ub, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
           'rps-guard-' || ub || '@example.invalid', '{}', '{}', now(), now());

        -- T1: first identity of a new Auth user is allowed.
        begin
          insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
          values (gen_random_uuid(), 'rps-guard-google-' || ua, ua, jsonb_build_object('sub', 'rps-guard-google-' || ua),
                  'google', now(), now(), now());
          v_ok := (select count(*) from auth.identities where user_id = ua) = 1;
          v_test := v_test || 'T1 first identity (google) allowed'::text;
          v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
          v_detail := v_detail || ('synthetic user A has ' || (select count(*) from auth.identities where user_id = ua) || ' identity');
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
          v_test := v_test || 'T1 first identity (google) allowed'::text;
          v_result := v_result || 'FAIL'::text;
          v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
        end;

        -- T2: a different provider on the same user is rejected BY THE INSTALLED GUARD. The rejected statement and an
        -- Auth user change made just before it (as Supabase Auth's own transaction would) are undone together.
        v_rejected := false; v_state := null; v_msg := null; v_ctx := null;
        begin
          update auth.users set raw_app_meta_data = raw_app_meta_data || '{"rps_guard_probe":"linked"}' where id = ua;
          insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
          values (gen_random_uuid(), 'rps-guard-facebook-' || ua, ua, jsonb_build_object('sub', 'rps-guard-facebook-' || ua),
                  'facebook', now(), now(), now());
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_ctx = pg_exception_context;
          v_rejected := true;
        end;
        v_ok := v_rejected and v_state = 'P0001' and v_msg = 'CROSS_PROVIDER_IDENTITY_BLOCKED'
                and v_ctx like '%function public.rps_identity_cross_provider_guard()%';
        v_test := v_test || 'T2 different provider (facebook) rejected by the installed guard'::text;
        v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
        v_detail := v_detail || case when v_rejected
          then v_state || ' ' || v_msg || ' | raised in: ' || coalesce(substring(v_ctx from 'function [^ ]+'), '(no context)')
          else 'NOT rejected: the facebook identity was accepted' end;

        v_ok := not ((select raw_app_meta_data from auth.users where id = ua) ? 'rps_guard_probe');
        v_test := v_test || 'T2b Auth user change in the rejected transaction undone'::text;
        v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
        v_detail := v_detail || case when v_ok then 'raw_app_meta_data unchanged' else 'probe change survived' end;

        -- T3: still exactly one identity.
        v_rows := (select count(*) from auth.identities where user_id = ua);
        v_test := v_test || 'T3 user still has exactly one identity'::text;
        v_result := v_result || case when v_rows = 1 then 'PASS' else 'FAIL' end;
        v_detail := v_detail || ('identities of synthetic user A: ' || v_rows);

        -- T4: the rejected identity is not stored.
        v_ok := not exists (select 1 from auth.identities where provider_id = 'rps-guard-facebook-' || ua);
        v_test := v_test || 'T4 rejected identity not in auth.identities'::text;
        v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
        v_detail := v_detail || case when v_ok then 'no row with the rejected subject' else 'rejected row found' end;

        -- T5: a second identity of the SAME provider is not blocked by the guard (intended: the guard only stops
        -- cross-provider rows; RPS itself still refuses such a session in rps_resolve_identity, not exercised here).
        begin
          insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
          values (gen_random_uuid(), 'rps-guard-google-2-' || ua, ua, jsonb_build_object('sub', 'rps-guard-google-2-' || ua),
                  'google', now(), now(), now());
          v_rows := (select count(*) from auth.identities where user_id = ua and provider = 'google');
          v_test := v_test || 'T5 same-provider second identity allowed by the guard'::text;
          v_result := v_result || case when v_rows = 2 then 'PASS' else 'FAIL' end;
          v_detail := v_detail || ('google identities of synthetic user A: ' || v_rows);
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
          v_test := v_test || 'T5 same-provider second identity allowed by the guard'::text;
          v_result := v_result || 'FAIL'::text;
          v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
        end;

        -- T6: a normal login update (data and timestamps; user_id and provider written but unchanged) is not blocked.
        begin
          v_expected := (select count(*) from auth.identities where user_id = ua);
          update auth.identities
          set last_sign_in_at = now(), updated_at = now(),
              identity_data = identity_data || '{"rps_guard_login":true}',
              user_id = user_id, provider = provider
          where user_id = ua;
          get diagnostics v_rows = row_count;
          v_test := v_test || 'T6 normal UPDATE (user_id/provider unchanged) not blocked'::text;
          v_result := v_result || case when v_rows = v_expected and v_rows > 0 then 'PASS' else 'FAIL' end;
          v_detail := v_detail || ('rows updated: ' || v_rows || ' of ' || v_expected);
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
          v_test := v_test || 'T6 normal UPDATE (user_id/provider unchanged) not blocked'::text;
          v_result := v_result || 'FAIL'::text;
          v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
        end;

        -- T7a: an UPDATE turning one of A's google identities into facebook (another google remains) is rejected.
        v_rejected := false; v_state := null; v_msg := null; v_ctx := null;
        begin
          update auth.identities set provider = 'facebook' where provider_id = 'rps-guard-google-2-' || ua;
          get diagnostics v_rows = row_count;
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_ctx = pg_exception_context;
          v_rejected := true;
        end;
        v_ok := v_rejected and v_msg = 'CROSS_PROVIDER_IDENTITY_BLOCKED'
                and v_ctx like '%function public.rps_identity_cross_provider_guard()%'
                and not exists (select 1 from auth.identities where user_id = ua and provider <> 'google');
        v_test := v_test || 'T7a UPDATE of provider into a cross-provider state rejected'::text;
        v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
        v_detail := v_detail || case when v_rejected
          then v_state || ' ' || v_msg || ' | raised in: ' || coalesce(substring(v_ctx from 'function [^ ]+'), '(no context)')
          else 'NOT rejected (rows updated: ' || coalesce(v_rows, 0) || ')' end;

        -- T7b: an UPDATE moving B's facebook identity onto A (google) is rejected; B keeps it.
        v_rejected := false; v_state := null; v_msg := null; v_ctx := null; v_rows := null;
        begin
          insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at, last_sign_in_at)
          values (gen_random_uuid(), 'rps-guard-facebook-b-' || ub, ub, jsonb_build_object('sub', 'rps-guard-facebook-b-' || ub),
                  'facebook', now(), now(), now());
          begin
            update auth.identities set user_id = ua where provider_id = 'rps-guard-facebook-b-' || ub;
            get diagnostics v_rows = row_count;
          exception when others then
            get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_ctx = pg_exception_context;
            v_rejected := true;
          end;
          v_ok := v_rejected and v_msg = 'CROSS_PROVIDER_IDENTITY_BLOCKED'
                  and v_ctx like '%function public.rps_identity_cross_provider_guard()%'
                  and exists (select 1 from auth.identities where provider_id = 'rps-guard-facebook-b-' || ub and user_id = ub);
          v_test := v_test || 'T7b UPDATE of user_id into a cross-provider state rejected'::text;
          v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
          v_detail := v_detail || case when v_rejected
            then v_state || ' ' || v_msg || ' | raised in: ' || coalesce(substring(v_ctx from 'function [^ ]+'), '(no context)')
            else 'NOT rejected (rows updated: ' || coalesce(v_rows, 0) || ')' end;
        exception when others then
          get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
          v_test := v_test || 'T7b UPDATE of user_id into a cross-provider state rejected'::text;
          v_result := v_result || 'FAIL'::text;
          v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
        end;

        -- Discard every synthetic write made in this block.
        raise exception using errcode = 'RPSRB', message = 'rps guard verification: discard synthetic data';
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
        if v_state <> 'RPSRB' then
          v_test := v_test || 'ERROR synthetic block stopped early'::text;
          v_result := v_result || 'FAIL'::text;
          v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
        end if;
      end;
    end if;

    -- ----- after the synthetic block: measured, in this same transaction -----
    v_ok := not exists (select 1 from auth.users where id in (ua, ub))
        and not exists (select 1 from auth.identities where user_id in (ua, ub))
        and not exists (select 1 from auth.identities where provider_id like 'rps-guard-%' and provider_id like '%' || ua || '%')
        and not exists (select 1 from auth.identities where provider_id like 'rps-guard-%' and provider_id like '%' || ub || '%');
    v_test := v_test || 'T8 synthetic users and identities rolled back'::text;
    v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
    v_detail := v_detail || case when v_ok then 'no synthetic auth user or identity remains (checked before the final ROLLBACK)'
                                 else 'synthetic rows remain before the final ROLLBACK' end;

    select md5(coalesce(string_agg(id::text || '|' || user_id::text || '|' || provider || '|' || provider_id, ','
                                   order by id), ''))
    into v_real_after
    from auth.identities;
    select count(*) into v_users_after from auth.users;
    v_ok := v_real_after = v_real_before and v_users_after = v_users_before;
    v_test := v_test || 'T9 real identities and auth.users unchanged'::text;
    v_result := v_result || case when v_ok then 'PASS' else 'FAIL' end;
    v_detail := v_detail || ('identity checksum ' || case when v_real_after = v_real_before then 'unchanged' else 'CHANGED' end
                             || ', auth.users ' || v_users_before || ' -> ' || v_users_after);
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    v_test := v_test || 'ERROR verification stopped'::text;
    v_result := v_result || 'FAIL'::text;
    v_detail := v_detail || ('unexpected error ' || v_state || ': ' || v_msg);
  end;

  v_test := v_test || 'OVERALL'::text;
  v_result := v_result || case
    when 'STOP' = any(v_result) then 'STOP'
    when 'FAIL' = any(v_result) then 'FAIL'
    else 'PASS' end;
  v_detail := v_detail || case
    when 'STOP' = any(v_result) then 'stopped before writing any synthetic row: ' || coalesce(v_stop, '')
    when 'FAIL' = any(v_result) then 'at least one check failed; everything is rolled back'
    else 'installed guard verified; everything is rolled back' end;

  insert into rps_guard_report (step, test, result, detail)
  select i, t, r, d
  from unnest(v_test, v_result, v_detail) with ordinality as x(t, r, d, i);
end;
$verify$;

select step, test, result, detail from rps_guard_report order by step;

rollback;
