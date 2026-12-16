#!/usr/bin/env bash
# RPS ARENA — Phase 1 tests on a DISPOSABLE LOCAL PostgreSQL only. Never point this at Supabase.
#
# Builds the database "rps_phase1_local" from supabase_stubs.sql and every migration, runs the rolled-back
# verification, checks the rollback script, then runs the races of Technical Design Section 12.2 with real parallel
# connections. It DROPS and recreates "rps_phase1_local".
#
#   PGPORT=55439 PSQL="/c/Program Files/PostgreSQL/14/bin/psql.exe" bash supabase/tests/local/phase1_local.sh
#
# The host is fixed to 127.0.0.1 and user postgres (trust authentication); no password or remote URL is read.
set -u
export PGHOST=127.0.0.1 PGPORT="${PGPORT:?set PGPORT to the port of a disposable local PostgreSQL}" PGUSER=postgres PGCLIENTENCODING=UTF8
unset PGSERVICE PGHOSTADDR PGPASSWORD
PSQL="${PSQL:-psql}"; DB=rps_phase1_local
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$HERE/../../.."; cd "$ROOT" || exit 1
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FAILED=0; ROUNDS="${ROUNDS:-25}"

q() { "$PSQL" -X -d "$DB" -qAt -v ON_ERROR_STOP=1 -c "$1" 2>&1 | tr -d '\r'; }
ok() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1: expected [$3], got [$2]"; FAILED=1; fi; }

# --- build ---
"$PSQL" -X -d postgres -q -c "drop database if exists $DB with (force)" -c "create database $DB" 2>&1 | grep -v NOTICE
run() { "$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f "$1" >"$TMP/out" 2>&1 || { echo "FAIL  $1"; cat "$TMP/out"; exit 1; }; }
run supabase/tests/local/supabase_stubs.sql
shape() { q "select string_agg(x, E'\n' order by x) from (
  select 'c '||conrelid::regclass||' '||conname||' '||pg_get_constraintdef(oid) x from pg_constraint where connamespace='public'::regnamespace
  union all select 'a '||attrelid::regclass||' '||attname||' '||atttypid::regtype from pg_attribute a join pg_class k on k.oid=a.attrelid where k.relnamespace='public'::regnamespace and k.relkind='r' and attnum>0 and not attisdropped
  union all select 'i '||indexdef from pg_indexes where schemaname='public'
  union all select 'f '||p.oid::regprocedure||' '||md5(replace(prosrc, E'\r', ''))||' '||coalesce(proconfig::text,'')||' '||(select string_agg(g::text, ',' order by g::text) from unnest(proacl) g) from pg_proc p where pronamespace='public'::regnamespace) t"; }
for f in supabase/migrations/*.sql; do
  case "$f" in *online_mvp_phase1*) shape >"$TMP/before" ;; esac
  run "$f"
  case "$f" in *online_mvp_phase1*)
    # Rollback round trip, before any later migration (the clock was never switched on).
    run supabase/operations/phase1_rollback.sql; shape >"$TMP/after"
    ok "rollback restores the schema, functions and grants" "$(diff "$TMP/before" "$TMP/after" | head -20)" ""
    run "$f" ;;
  esac
done
# Everything below also runs with the later migrations applied and their switches off.
echo "PASS  every migration applies"

# --- verification scripts ---
for f in phase1_match_clock ws04 ws05 ws06; do
  out="$("$PSQL" -X -d "$DB" -q -f "supabase/tests/${f}_verification.sql" 2>&1 | tr -d '\r' | grep ERROR | head -1)"
  case "$out" in *"CHECKS PASSED"*) echo "PASS  $f: ${out#*ERROR:  }" ;; *) echo "FAIL  $f: $out"; FAILED=1 ;; esac
done

# --- helpers for the races: call <a|b> <expression> runs one request as that player in its own connection ---
A=a7000000-0000-4000-8000-00000000007a; B=b7000000-0000-4000-8000-00000000007b
q "insert into auth.users(id) values ('$A'),('$B');
   insert into auth.identities(id,provider_id,user_id,provider) values (gen_random_uuid(),'race-a','$A','google'),(gen_random_uuid(),'race-b','$B','google')" >/dev/null
call() { local u=$A; [ "$1" = b ] && u=$B
  "$PSQL" -X -d "$DB" -qAt -c "select set_config('request.jwt.claims','{\"sub\":\"$u\",\"role\":\"authenticated\"}',false)" -c "set role authenticated" -c "select $2" 2>&1 | tr -d '\r' | tail -n +2; }
call a "public.rps_resolve_identity()" >/dev/null; call b "public.rps_resolve_identity()" >/dev/null
q "select public.rps_set_online_switch('match_clock', true); update public.rps_online_settings set match_clock_resumed_at = now() - interval '1 day'" >/dev/null
game() { # → M (match) and R (room)
  local code; code="$(call a "public.rps_create_private_room('${1:-best_of_3}')->>'joinCode'")"
  call b "public.rps_join_private_room('$code')->>'status'" >/dev/null
  R="$(q "select id from public.rps_rooms where join_code='$code'")"
  M="$(call b "public.rps_start_match('$R')->>'matchId'")"; }
opened() { q "update public.rps_matches set round_deadline_at = round_deadline_at - (round_opens_at - clock_timestamp()), round_opens_at = clock_timestamp() where id='$M'" >/dev/null; }
overdue() { q "update public.rps_matches set round_opens_at = clock_timestamp() - interval '10 s', round_deadline_at = clock_timestamp() where id='$M'" >/dev/null; }
mv() { call "$1" "public.rps_submit_move('$M','$2',$3,$4::smallint)->>'stateVersion'"; }
col() { q "select $1 from public.rps_matches where id='$M'"; }
deadlocks() { q "select deadlocks from pg_stat_database where datname='$DB'"; }

# --- races, repeated ---
bad=""
for i in $(seq "$ROUNDS"); do
  game; opened
  mv a rock 1 1 >"$TMP/1" & mv b scissors 1 1 >"$TMP/2" & wait
  [ "$(col "current_round||','||seat1_wins||','||state_version")" = "2,1,3" ] || bad="$bad moves:$(col "current_round||','||state_version")"
  call a "public.rps_ready_next_round('$M',2,1::smallint)->>'stateVersion'" >/dev/null & call b "public.rps_ready_next_round('$M',2,1::smallint)->>'stateVersion'" >/dev/null & wait
  [ "$(col "seat1_ready and seat2_ready and round_opens_at < round_result_sent_at + interval '7 s' and state_version = 5")" = t ] || bad="$bad ready"
  opened; mv a rock 2 1 >/dev/null; overdue
  # The last moment: B's move, both syncs and the sweep settle the same timeout.
  mv b paper 2 1 >"$TMP/1" & call a "public.rps_sync_match('$M')->>'status'" >"$TMP/2" & call b "public.rps_sync_match('$M')->>'status'" >"$TMP/3" & q "select public.rps_sweep_games()" >"$TMP/4" & wait
  [ "$(q "select m.status||','||m.winner_seat||','||m.seat1_wins||','||(select count(*) from public.rps_match_rounds r where r.match_id=m.id) from public.rps_matches m where m.id='$M'")" = "completed,1,2,2" ] || bad="$bad timeout:$(cat "$TMP"/[1-4])"
done
ok "both moves / both Next Round / move, syncs and sweep at the deadline ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  game; overdue; call a "public.rps_sync_match('$M')->>'status'" >/dev/null; overdue
  # Cancellation closes the room while the other player leaves: room-first locking, no deadlock, one outcome.
  call a "public.rps_leave_room_checked('$R','$M')->>'accepted'" >"$TMP/1" & mv b rock 1 2 >"$TMP/2" & q "select public.rps_sweep_games()" >"$TMP/3" & call b "public.rps_sync_match('$M')->>'status'" >"$TMP/4" & wait
  [ "$(col "status||','||coalesce(winner_seat,0)")" = "cancelled,0" ] && [ "$(q "select status||','||close_reason from public.rps_rooms where id='$R'")" = "closed,match_cancelled" ] && ! grep -h ERROR "$TMP"/[1-4] | grep -qv MATCH_NOT_ACTIVE || bad="$bad [$(col status) $(cat "$TMP"/[1-4])]"
done
ok "cancellation, Leave, late move and sweep together ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  game single; opened; mv a rock 1 1 >/dev/null; mv b paper 1 1 >/dev/null; OLD=$M
  REQ="$(call a "public.rps_request_rematch('$OLD')->>'requestId'")"
  call b "public.rps_accept_rematch('$OLD','$REQ')->>'status'" >"$TMP/1" & call a "public.rps_leave_room_checked('$R','$OLD')->>'accepted'" >"$TMP/2" & wait
  # Either the rematch runs and Leave changed nothing, or the room closed first and there is no rematch.
  got="$(q "select (select status from public.rps_rooms where id='$R')||','||count(*)||','||count(*) filter (where status='in_progress')||','||count(*) filter (where end_reason='forfeit') from public.rps_matches where source_room_id='$R'")"
  { [ "$got" = "full,2,1,0" ] && [ "$(cat "$TMP/2")" = false ]; } || { [ "$got" = "closed,1,0,0" ] && [ "$(cat "$TMP/2")" = true ]; } || bad="$bad [$got $(cat "$TMP/1" "$TMP/2")]"
done
ok "rematch accepted while leaving the old result ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  code="$(call a "public.rps_create_private_room('best_of_3')->>'joinCode'")"; call b "public.rps_join_private_room('$code')->>'status'" >/dev/null; R="$(q "select id from public.rps_rooms where join_code='$code'")"
  call a "public.rps_start_match('$R')->>'roundOpensAt'" >"$TMP/1" & call b "public.rps_start_match('$R')->>'roundOpensAt'" >"$TMP/2" & wait
  [ "$(q "select count(*) from public.rps_matches where source_room_id='$R'")" = 1 ] && [ "$(cat "$TMP/1")" = "$(cat "$TMP/2")" ] && [ -s "$TMP/1" ] || bad="$bad start"
done
ok "both browsers start the match: one match, one opening time ($ROUNDS rounds)" "$bad" ""

# --- no browser at all: only the sweep runs, also several at the same moment ---
sweeps() { for _ in 1 2 3; do q "select public.rps_sweep_games()" >/dev/null & done; wait; }
bad=""
for i in $(seq "$ROUNDS"); do
  game best_of_5
  overdue; sweeps
  [ "$(col "status||','||round_attempt||','||state_version")" = "in_progress,2,2" ] || bad="$bad retry:$(col "status||','||round_attempt||','||state_version")"
  overdue; sweeps
  [ "$(q "select m.status||','||coalesce(m.winner_seat,0)||','||m.state_version||','||r.status from public.rps_matches m join public.rps_rooms r on r.id=m.source_room_id where m.id='$M'")" = "cancelled,0,3,closed" ] || bad="$bad cancel:$(col status)"
  game best_of_5
  opened; mv a rock 1 1 >/dev/null; overdue; sweeps
  [ "$(col "status||','||current_round||','||seat1_wins||','||seat2_timeouts")" = "in_progress,2,1,1" ] || bad="$bad timeout1"
  opened; mv a rock 2 1 >/dev/null; overdue; sweeps
  [ "$(col "status||','||winner_seat||','||end_reason||','||seat1_wins")" = "completed,1,timeout,2" ] || bad="$bad timeout2"
done
ok "only parallel sweeps: replay, cancellation, one and two timeouts, each once ($ROUNDS rounds)" "$bad" ""

# --- the scheduling script, against a STAND-IN for pg_cron (same tables and upsert rule; it does not run jobs) ---
q "create schema cron;
   create table cron.job(jobid bigserial primary key, schedule text, command text, database text default current_database(), username text default current_user, active boolean default true, jobname text, unique(jobname, username));
   create function cron.schedule(n text, s text, c text) returns bigint language sql as 'insert into cron.job(jobname,schedule,command) values(n,s,c) on conflict (jobname,username) do update set schedule=excluded.schedule, command=excluded.command returning jobid';
   create function cron.unschedule(i bigint) returns boolean language sql as 'delete from cron.job where jobid=i returning true';
   insert into cron.job(jobname,schedule,command,active) values ('unrelated','0 0 * * *','select 1',false)" >/dev/null
schedule() { sed "s/from pg_extension where extname = 'pg_cron'/from pg_namespace where nspname = 'cron'/" supabase/operations/phase1_sweep_schedule.sql | "$PSQL" -X -d "$DB" -qAt -v ON_ERROR_STOP=1 2>&1 | tr -d '\r'; }
jobs() { q "select string_agg(jobname||'|'||schedule||'|'||command||'|'||active, ' ; ' order by jobname) from cron.job"; }
WANT="rps-arena-phase1-match-sweep|* * * * *|select public.rps_sweep_games();|true ; unrelated|0 0 * * *|select 1|false"
schedule >/dev/null; schedule >/dev/null; ok "scheduling twice leaves one job and other jobs untouched" "$(jobs)" "$WANT"
q "update cron.job set active=false, schedule='0 * * * *' where jobname like 'rps%'" >/dev/null
schedule >/dev/null; ok "scheduling repairs a deactivated or changed job" "$(jobs)" "$WANT"
game; overdue; q "$(q "select command from cron.job where jobname like 'rps%'")" >/dev/null
ok "the scheduled command settles an overdue match" "$(col round_attempt)" 2
q "insert into cron.job(jobname,schedule,command) values ('other','* * * * *','select public.rps_sweep_games()')" >/dev/null
BEFORE="$(q "select string_agg(j::text, ' ' order by jobid) from cron.job j")"
ok "a second sweep job under another name is refused" "$(schedule | grep -c 'nothing was changed')" 1
ok "and nothing was changed" "$(q "select string_agg(j::text, ' ' order by jobid) from cron.job j")" "$BEFORE"

# A busy room is skipped by the sweep; a switch change waits for a running request.
game; overdue
"$PSQL" -X -d "$DB" -qAt -c "begin" -c "select 1 from public.rps_rooms where id='$R' for update" -c "select pg_sleep(2)" -c "commit" >/dev/null & sleep 0.7
ok "sweep skips a room held by a player request" "$(q "select (public.rps_sweep_games()->>'skipped')::int >= 1")" t
wait; q "select public.rps_sweep_games()" >/dev/null
ok "and settles it on the next run" "$(col round_attempt)" 2
"$PSQL" -X -d "$DB" -qAt -c "begin" -c "select public.rps_lock_online_settings()" -c "select pg_sleep(2)" -c "commit" >/dev/null & sleep 0.7
ok "a switch change waits for a running request" "$(q "select public.rps_set_online_switch('match_clock', false) is not null and clock_timestamp() - now() > interval '0.5 s'")" t
wait
if "$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f supabase/operations/phase1_rollback.sql >"$TMP/out" 2>&1; then ok "rollback refused after activation" ran refused; else ok "rollback refused after activation" "$(grep -c 'Rollback refused' "$TMP/out")" 1; fi
sleep 1; ok "no deadlock occurred" "$(deadlocks)" 0
[ "$FAILED" = 0 ] && echo "ALL LOCAL PHASE 1 TESTS PASSED" || { echo "LOCAL PHASE 1 TESTS FAILED"; exit 1; }
