#!/usr/bin/env bash
# RPS ARENA — Quick Match tests on a DISPOSABLE LOCAL PostgreSQL only. Never point this at Supabase.
#
# Builds the database "rps_quick_match_local" from supabase_stubs.sql and every migration, checks the rollback script, runs
# the rolled-back verifications (Quick Match, and the ranking after a match), then races with real parallel connections. It DROPS and recreates that database.
#
#   PGPORT=55439 PSQL="/c/Program Files/PostgreSQL/14/bin/psql.exe" bash supabase/tests/local/quick_match_local.sh
#
# The host is fixed to 127.0.0.1 and user postgres (trust authentication); no password or remote URL is read.
set -u
export PGHOST=127.0.0.1 PGPORT="${PGPORT:?set PGPORT to the port of a disposable local PostgreSQL}" PGUSER=postgres PGCLIENTENCODING=UTF8
unset PGSERVICE PGHOSTADDR PGPASSWORD
PSQL="${PSQL:-psql}"; DB=rps_quick_match_local
cd "$(dirname "$0")/../../.." || exit 1
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FAILED=0; ROUNDS="${ROUNDS:-15}"; PLAYERS=8

q() { "$PSQL" -X -d "$DB" -qAt -v ON_ERROR_STOP=1 -c "$1" 2>&1 | tr -d '\r'; }
ok() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1: expected [$3], got [$2]"; FAILED=1; fi; }
run() { "$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f "$1" >"$TMP/out" 2>&1 || { echo "FAIL  $1"; cat "$TMP/out"; exit 1; }; }
shape() { q "select string_agg(x, E'\n' order by x) from (
  select 'c '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) x from pg_constraint where connamespace='public'::regnamespace
  union all select 'a '||attrelid::regclass||' '||attname||' '||atttypid::regtype from pg_attribute a join pg_class k on k.oid=a.attrelid where k.relnamespace='public'::regnamespace and k.relkind='r' and attnum>0 and not attisdropped
  union all select 'i '||indexdef from pg_indexes where schemaname='public'
  union all select 'f '||p.oid::regprocedure||' '||md5(replace(prosrc, E'\r', ''))||' '||coalesce(proconfig::text,'')||' '||(select string_agg(g::text, ',' order by g::text) from unnest(proacl) g) from pg_proc p where pronamespace='public'::regnamespace) s"; }

"$PSQL" -X -d postgres -q -c "drop database if exists $DB with (force)" -c "create database $DB" 2>&1 | grep -v NOTICE
run supabase/tests/local/supabase_stubs.sql
for f in supabase/migrations/*.sql; do
  case "$f" in *_rate_limit.sql) break ;; *_quick_match.sql) shape >"$TMP/before" ;; esac
  run "$f"
  case "$f" in *_quick_match.sql)
    run supabase/operations/quick_match_rollback.sql; shape >"$TMP/after"
    ok "rollback restores the schema, functions and grants" "$(diff "$TMP/before" "$TMP/after" | head -20)" ""
    run "$f" ;;
  esac
done
# The rate limit: its rollback, its verification, and the rollback of Quick Match on top of it.
LIMIT=supabase/migrations/20261225000000_quick_match_rate_limit.sql
shape >"$TMP/unlimited"; run "$LIMIT"; run supabase/operations/quick_match_rate_limit_rollback.sql; shape >"$TMP/after"
ok "rate limit: rollback restores the functions, index and grants" "$(diff "$TMP/unlimited" "$TMP/after" | head -20)" ""
run "$LIMIT"; run supabase/operations/quick_match_rollback.sql; shape >"$TMP/after"
ok "the Quick Match rollback also removes the rate limit" "$(diff "$TMP/before" "$TMP/after" | head -20)" ""
run supabase/migrations/20261224000000_quick_match.sql; run "$LIMIT"
# Then every later migration, in order: the ranking verification needs the F-01 Ranked leaderboard (20261227000000).
for f in supabase/migrations/*.sql; do if [[ "$f" > "$LIMIT" ]]; then run "$f"; fi; done
echo "PASS  every migration applies"
out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/quick_match_rate_limit_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  rate limit: $out"; FAILED=1 ;; esac
# The checks below start far more than 10 searches a minute and move time by hand: same functions, wider limits.
run supabase/operations/quick_match_rate_limit_rollback.sql
sed -e 's/limit 10) x) >= 10 /limit 100000) x) >= 100000 /' -e "s/interval '500 milliseconds'/interval '0'/" "$LIMIT" >"$TMP/wide.sql"
ok "the wider limits are in place" "$(grep -c ">= 100000 \|interval '0'" "$TMP/wide.sql")" 2
run "$TMP/wide.sql"
out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/quick_match_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  verification: $out"; FAILED=1 ;; esac
out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/ranking_result_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  ranking: $out"; FAILED=1 ;; esac
ok "the switch is off after the migration" "$(q "select quick_match from public.rps_online_settings")" "f"

uid() { printf 'e%07d-0000-4000-8000-000000000000' "$1"; }
call() { "$PSQL" -X -d "$DB" -qAt -c "select set_config('request.jwt.claims','{\"sub\":\"$(uid "$1")\",\"role\":\"authenticated\"}',false)" -c "set role authenticated" -c "select $2" 2>&1 | tr -d '\r' | tail -n +2; }
for i in $(seq $PLAYERS); do
  q "insert into auth.users(id) values ('$(uid $i)'); insert into auth.identities(id,provider_id,user_id,provider) values (gen_random_uuid(),'qm-$i','$(uid $i)','google')" >/dev/null
  call $i "public.rps_resolve_identity()" >/dev/null
done
q "select public.rps_set_online_switch('match_clock', true); select public.rps_set_online_switch('room_lifecycle', true); select public.rps_set_online_switch('quick_match', true);
   update public.rps_online_settings set match_clock_resumed_at = now() - interval '1 day', room_lifecycle_resumed_at = now() - interval '1 day'" >/dev/null
reset() { q "update public.rps_matchmaking_requests set status='cancelled', ended_at=now(), pair_id=null, pair_seat=null, paired_at=null, start_pressed_at=null where ended_at is null;
  update public.rps_matches set status='cancelled', cancelled_at=now(), cancel_reason='mutual_timeout' where status='in_progress'; update public.rps_rooms set status='closed', closed_at=now(), close_reason='match_cancelled' where status<>'closed'" >/dev/null; }
req() { q "select q.id from public.rps_matchmaking_requests q join public.rps_user_identities i using (rps_user_id) where i.auth_user_id='$(uid "$1")' and q.ended_at is null"; }
pair() { q "select pair_id from public.rps_matchmaking_requests where id='$1'"; }
two_activities() { q "select count(*) from (select rps_user_id from (
    select rps_user_id from public.rps_matchmaking_requests where ended_at is null
    union all select p.rps_user_id from public.rps_match_players p join public.rps_matches m on m.id=p.match_id where m.status in ('ready','in_progress')
    union all select rm.rps_user_id from public.rps_room_members rm join public.rps_rooms r on r.id=rm.room_id where r.status<>'closed') x group by 1 having count(*)>1) y"; }

bad=""
for i in $(seq "$ROUNDS"); do
  reset
  # Eight players press QUICK MATCH at the same moment, each in two tabs.
  for p in $(seq $PLAYERS); do call "$p" "public.rps_search_start()->>'status'" >"$TMP/a$p" & call "$p" "public.rps_search_start()->>'status'" >"$TMP/b$p" & done; wait
  got="$(q "select count(*)||','||count(distinct rps_user_id)||','||count(distinct pair_id)||','||count(*) filter (where status='paired') from public.rps_matchmaking_requests where ended_at is null")"
  [ "$got" = "8,8,4,8" ] && [ "$(cat "$TMP"/[ab][1-8] | grep -c ALREADY_ACTIVE)" = 8 ] || bad="$bad [$got]"
  # Everybody presses START MATCH twice while the page also syncs.
  before="$(q "select count(*) from public.rps_matches")"
  q "select substr(i.auth_user_id::text,2,7)::int||' '||r.id||' '||r.pair_id from public.rps_matchmaking_requests r join public.rps_user_identities i using (rps_user_id) where r.ended_at is null" >"$TMP/list"
  q "update public.rps_matchmaking_requests set last_seen_at=clock_timestamp() where ended_at is null" >/dev/null
  while read -r p r k; do for _ in 1 2; do call "$p" "public.rps_search_confirm('$r','$k')" >/dev/null & done; call "$p" "public.rps_search_sync('$r')" >/dev/null & done <"$TMP/list"; wait
  got="$(($(q "select count(*) from public.rps_matches") - before)),$(two_activities),$(q "select count(*) from (select match_id from public.rps_match_players p join public.rps_matches m on m.id=p.match_id where m.status='in_progress' group by 1 having count(distinct rps_user_id)=2) x"),$(q "select count(*) from public.rps_matchmaking_requests where ended_at is null")"
  [ "$got" = "4,0,4,0" ] || bad="$bad start[$got]"
done
ok "8 players x 2 tabs at once: 8 requests, 4 pairs, 4 matches, nobody twice ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  reset; call 1 "public.rps_search_start()" >/dev/null; r="$(req 1)"
  call 1 "public.rps_search_cancel('$r')->>'status'" >"$TMP/1" & call 2 "public.rps_search_start()->>'status'" >"$TMP/2" & call 1 "public.rps_search_sync('$r')->>'status'" >"$TMP/3" & wait
  got="$(q "select status from public.rps_matchmaking_requests where id='$r'"),$(q "select string_agg(status,'') from public.rps_matchmaking_requests where ended_at is null")"
  [ "$(cat "$TMP/1"),$got" = "cancelled,cancelled,searching" ] || bad="$bad pairing[$got $(cat "$TMP"/[123])]"

  # Cancel against the last START MATCH: either cancelled without a match, or matched and the cancel says so.
  reset; for p in 1 2; do call $p "public.rps_search_start()" >/dev/null; done; r1="$(req 1)"; r2="$(req 2)"; k="$(pair "$r1")"
  call 1 "public.rps_search_confirm('$r1','$k')" >/dev/null
  call 1 "public.rps_search_cancel('$r1')->>'status'" >"$TMP/1" & call 2 "public.rps_search_confirm('$r2','$k')->>'status'" >"$TMP/2" & wait
  got="$(cat "$TMP/1"),$(cat "$TMP/2"),$(q "select count(*) from public.rps_matches where status='in_progress'")"
  case "$got" in "cancelled,searching,0"|"matched,matched,1") ;; *) bad="$bad start[$got]" ;; esac
done
ok "cancel against pairing and against the start of the match: exactly one wins ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  reset; code="$(call 3 "public.rps_create_private_room()->>'joinCode'")"
  # One player in four tabs: Quick Match, create a room, join a room, Quick Match. Player 2 searches as well.
  call 1 "public.rps_search_start()->>'status'" >"$TMP/1" & call 1 "public.rps_create_private_room()->>'status'" >"$TMP/2" & call 1 "public.rps_join_private_room('$code')->>'status'" >"$TMP/3" & call 1 "public.rps_search_start()->>'status'" >"$TMP/4" & call 2 "public.rps_search_start()" >/dev/null & wait
  [ "$(cat "$TMP"/[1-4] | grep -c ALREADY_ACTIVE)" = 3 ] && [ "$(two_activities)" = 0 ] || bad="$bad [$(cat "$TMP"/[1-4])]"
done
ok "Quick Match, create and join by one player at once: exactly one activity ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  # The 3 minutes end while the player, a newcomer and two sweeps ask.
  reset; call 1 "public.rps_search_start()" >/dev/null; r="$(req 1)"; q "update public.rps_matchmaking_requests set expires_at=clock_timestamp() where id='$r'" >/dev/null
  call 1 "public.rps_search_sync('$r')->>'status'" >"$TMP/1" & call 2 "public.rps_search_start()->>'status'" >"$TMP/2" & q "select public.rps_sweep_games()" >/dev/null & q "select public.rps_sweep_games()" >/dev/null & wait
  [ "$(cat "$TMP/1"),$(cat "$TMP/2")" = "expired,searching" ] || bad="$bad expiry[$(cat "$TMP"/[12])]"
  # The 15 seconds end for a player who did not press, against that player's late press.
  reset; for p in 1 2; do call $p "public.rps_search_start()" >/dev/null; done; r1="$(req 1)"; r2="$(req 2)"; k="$(pair "$r1")"; call 1 "public.rps_search_confirm('$r1','$k')" >/dev/null
  q "update public.rps_matchmaking_requests set paired_at=clock_timestamp()-interval '15 s' where pair_id='$k'" >/dev/null
  call 2 "public.rps_search_confirm('$r2','$k')->>'status'" >"$TMP/1" & call 1 "public.rps_search_sync('$r1')->>'status'" >"$TMP/2" & q "select public.rps_sweep_games()" >/dev/null & wait
  [ "$(cat "$TMP/1"),$(call 1 "public.rps_search_sync('$r1')->>'status'"),$(q "select count(*) from public.rps_matches where status='in_progress'")" = "dropped,searching,0" ] || bad="$bad late[$(cat "$TMP"/[12])]"
done
ok "end of the search and of the 15 seconds against requests and sweeps ($ROUNDS rounds)" "$bad" ""

# The sweep never waits for the queue.
reset; "$PSQL" -X -d "$DB" -qAt -c "begin" -c "select public.rps_lock_matchmaking()" -c "select pg_sleep(2)" -c "commit" >/dev/null & sleep 0.7
ok "sweep while a request holds the queue" "$(q "set statement_timeout='1s'; select public.rps_sweep_games()->>'searches'" | tail -1)" 0; wait
sleep 1; ok "no deadlock occurred" "$(q "select deadlocks from pg_stat_database where datname='$DB'")" 0
[ "$FAILED" = 0 ] && echo "ALL LOCAL QUICK MATCH TESTS PASSED" || { echo "LOCAL QUICK MATCH TESTS FAILED"; exit 1; }
