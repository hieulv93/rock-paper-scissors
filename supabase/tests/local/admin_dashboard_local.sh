#!/usr/bin/env bash
# RPS ARENA — Admin Dashboard tests on a DISPOSABLE LOCAL PostgreSQL only. Never point this at Supabase.
#
# Builds the database "rps_admin_local" from supabase_stubs.sql and every migration, checks that the rollback restores
# the schema exactly, runs the rolled-back verification, and checks the bootstrap and candidate scripts. It DROPS and
# recreates that database.
#
#   PGPORT=55441 PSQL="/c/Program Files/PostgreSQL/14/bin/psql.exe" bash supabase/tests/local/admin_dashboard_local.sh
#
# The host is fixed to 127.0.0.1 and user postgres (trust authentication); no password or remote URL is read.
set -u
export PGHOST=127.0.0.1 PGPORT="${PGPORT:?set PGPORT to the port of a disposable local PostgreSQL}" PGUSER=postgres PGCLIENTENCODING=UTF8
unset PGSERVICE PGHOSTADDR PGPASSWORD
PSQL="${PSQL:-psql}"; DB=rps_admin_local
cd "$(dirname "$0")/../../.." || exit 1
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FAILED=0
ADMIN=supabase/migrations/20261228000000_admin_dashboard.sql
USERS=supabase/migrations/20261229000000_admin_user_directory.sql

q() { "$PSQL" -X -d "$DB" -qAt -v ON_ERROR_STOP=1 -c "$1" 2>&1 | tr -d '\r'; }
ok() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1: expected [$3], got [$2]"; FAILED=1; fi; }
run() { "$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f "$1" >"$TMP/out" 2>&1 || { echo "FAIL  $1"; cat "$TMP/out"; exit 1; }; }
shape() { q "select string_agg(x, E'\n' order by x) from (
  select 'c '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) x from pg_constraint where connamespace='public'::regnamespace
  union all select 'a '||attrelid::regclass||' '||attname||' '||atttypid::regtype from pg_attribute a join pg_class k on k.oid=a.attrelid where k.relnamespace='public'::regnamespace and k.relkind='r' and attnum>0 and not attisdropped
  union all select 'i '||indexdef from pg_indexes where schemaname='public'
  union all select 't '||relname||' '||coalesce(relacl::text,'')||' '||relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'
  union all select 'p '||tablename||' '||policyname from pg_policies where schemaname='public'
  union all select 'f '||p.oid::regprocedure||' '||md5(replace(prosrc, E'\r', ''))||' '||coalesce(proconfig::text,'')||' '||(select string_agg(g::text, ',' order by g::text) from unnest(proacl) g) from pg_proc p where pronamespace='public'::regnamespace) s"; }

"$PSQL" -X -d postgres -q -c "drop database if exists $DB with (force)" -c "create database $DB" 2>&1 | grep -v NOTICE
run supabase/tests/local/supabase_stubs.sql
for f in supabase/migrations/*.sql; do [ "$f" = "$ADMIN" ] && break; run "$f"; done
shape >"$TMP/before"
run "$ADMIN"
echo "PASS  the migration applies (its postconditions passed)"
run supabase/operations/admin_dashboard_rollback.sql; shape >"$TMP/after"
ok "rollback restores the schema, functions, grants and policies" "$(diff "$TMP/before" "$TMP/after" | head -20)" ""
run "$ADMIN"
# Later migrations; the user directory (F-03) also gets its rollback checked.
for f in supabase/migrations/*.sql; do
  if [[ "$f" > "$ADMIN" ]]; then
    if [ "$f" = "$USERS" ]; then
      shape >"$TMP/before_users"; run "$f"
      run supabase/operations/admin_user_directory_rollback.sql; shape >"$TMP/after_users"
      ok "user directory: rollback restores the schema, functions and grants" "$(diff "$TMP/before_users" "$TMP/after_users" | head -20)" ""
    fi
    run "$f"
  fi
done
echo "PASS  the user directory migration applies (its postconditions passed)"

out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/admin_dashboard_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  verification: $out"; FAILED=1 ;; esac
out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/admin_user_directory_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  user directory verification: $out"; FAILED=1 ;; esac
ok "the verifications left no Admin and no synthetic user" "$(q "select (select count(*) from public.rps_admins) || '/' || (select count(*) from auth.users where email like 'poc-ad-%' or email like '%rps-dir-verify.invalid' or email like '%rps-dir-tie.invalid')")" "0/0"

out="$("$PSQL" -X -d "$DB" -q -f supabase/operations/admin_bootstrap.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
ok "bootstrap refuses the unchanged placeholder" "$(echo "$out" | grep -c 'replace <rps_user_id>')" "1"
sed "s/'<rps_user_id>'/'00000000-0000-4000-8000-000000000000'/" supabase/operations/admin_bootstrap.sql >"$TMP/unknown.sql"
out="$("$PSQL" -X -d "$DB" -q -f "$TMP/unknown.sql" 2>&1 | tr -d '\r' | grep ERROR | head -1)"
ok "bootstrap refuses an unknown RPS user" "$(echo "$out" | grep -c 'no RPS user has this ID')" "1"
U="$(q "insert into public.rps_users default values returning id" | head -1)"
sed "s/'<rps_user_id>'/'$U'/" supabase/operations/admin_bootstrap.sql >"$TMP/grant.sql"
run "$TMP/grant.sql"
ok "bootstrap grants Admin to an existing RPS user" "$(q "select count(*) from public.rps_admins where rps_user_id = '$U'")" "1"
out="$("$PSQL" -X -d "$DB" -q -f "$TMP/grant.sql" 2>&1 | tr -d '\r' | grep ERROR | head -1)"
ok "bootstrap refuses a second grant" "$(echo "$out" | grep -c 'already an Admin')" "1"

"$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/operations/admin_test_account_candidates.sql >"$TMP/cand" 2>&1
ok "the test-account candidate query runs and lists the Admin" "$(grep -c 'admin_account' "$TMP/cand")" "1"

if [ "$FAILED" = 0 ]; then echo "ALL LOCAL ADMIN DASHBOARD CHECKS PASSED"; else echo "SOME CHECKS FAILED"; exit 1; fi
