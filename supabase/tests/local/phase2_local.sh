#!/usr/bin/env bash
# RPS ARENA — Phase 2 tests on a DISPOSABLE LOCAL PostgreSQL only. Never point this at Supabase.
#
# Builds the database "rps_phase2_local" from supabase_stubs.sql and every migration, runs the rolled-back verification,
# then races with real parallel connections. It DROPS and recreates "rps_phase2_local".
#
#   PGPORT=55439 PSQL="/c/Program Files/PostgreSQL/14/bin/psql.exe" bash supabase/tests/local/phase2_local.sh
#
# The host is fixed to 127.0.0.1 and user postgres (trust authentication); no password or remote URL is read.
set -u
export PGHOST=127.0.0.1 PGPORT="${PGPORT:?set PGPORT to the port of a disposable local PostgreSQL}" PGUSER=postgres PGCLIENTENCODING=UTF8
unset PGSERVICE PGHOSTADDR PGPASSWORD
PSQL="${PSQL:-psql}"; DB=rps_phase2_local
cd "$(dirname "$0")/../../.." || exit 1
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
FAILED=0; ROUNDS="${ROUNDS:-15}"

q() { "$PSQL" -X -d "$DB" -qAt -v ON_ERROR_STOP=1 -c "$1" 2>&1 | tr -d '\r'; }
ok() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1: expected [$3], got [$2]"; FAILED=1; fi; }

"$PSQL" -X -d postgres -q -c "drop database if exists $DB with (force)" -c "create database $DB" 2>&1 | grep -v NOTICE
for f in supabase/tests/local/supabase_stubs.sql supabase/migrations/*.sql; do
  "$PSQL" -X -d "$DB" -q -v ON_ERROR_STOP=1 -f "$f" >"$TMP/out" 2>&1 || { echo "FAIL  $f"; cat "$TMP/out"; exit 1; }
done
echo "PASS  every migration applies"
out="$("$PSQL" -X -d "$DB" -q -f supabase/tests/phase2_room_lifecycle_verification.sql 2>&1 | tr -d '\r' | grep ERROR | head -1)"
case "$out" in *"CHECKS PASSED"*) echo "PASS  ${out#*ERROR:  }" ;; *) echo "FAIL  verification: $out"; FAILED=1 ;; esac
ok "both switches are off after the migration" "$(q "select match_clock||','||room_lifecycle from public.rps_online_settings")" "false,false"

A=a7000000-0000-4000-8000-00000000007a; B=b7000000-0000-4000-8000-00000000007b; C=c7000000-0000-4000-8000-00000000007c
call() { local u=$A; [ "$1" = b ] && u=$B; [ "$1" = c ] && u=$C
  "$PSQL" -X -d "$DB" -qAt -c "select set_config('request.jwt.claims','{\"sub\":\"$u\",\"role\":\"authenticated\"}',false)" -c "set role authenticated" -c "select $2" 2>&1 | tr -d '\r' | tail -n +2; }
q "insert into auth.users(id) values ('$A'),('$B'),('$C');
   insert into auth.identities(id,provider_id,user_id,provider) select gen_random_uuid(), id::text, id, 'google' from auth.users" >/dev/null
for p in a b c; do call $p "public.rps_resolve_identity()" >/dev/null; done
q "select public.rps_set_online_switch('match_clock', true), public.rps_set_online_switch('room_lifecycle', true);
   update public.rps_online_settings set match_clock_resumed_at = now() - interval '1 day', room_lifecycle_resumed_at = now() - interval '1 day'" >/dev/null

room() { CODE="$(call "$1" "public.rps_create_private_room('best_of_3')->>'joinCode'")"; R="$(q "select id from public.rps_rooms where join_code='$CODE'")"; }
reset() { q "update public.rps_matches set status='cancelled', cancelled_at=now(), cancel_reason='mutual_timeout' where status='in_progress'; update public.rps_rooms set status='closed', closed_at=now(), close_reason='match_cancelled' where status<>'closed'" >/dev/null; }
sweep() { q "select public.rps_sweep_games()"; }
state() { q "select r.status||coalesce(':'||r.close_reason,'')||','||(select count(*) from public.rps_room_members m where m.room_id=r.id)||','||(select count(*) from public.rps_matches m where m.source_room_id=r.id) from public.rps_rooms r where r.id='$R'"; }

bad=""
for i in $(seq "$ROUNDS"); do
  reset; room a; R1=$R C1=$CODE; room b; R2=$R C2=$CODE
  # One player in two tabs: joins two rooms and creates a third at the same moment.
  call c "public.rps_join_private_room('$C1')->>'status'" >"$TMP/1" & call c "public.rps_join_private_room('$C2')->>'status'" >"$TMP/2" & call c "public.rps_create_private_room()->>'status'" >"$TMP/3" & wait
  [ "$(q "select count(*) from public.rps_room_members m join public.rps_rooms r on r.id=m.room_id where r.status<>'closed' and m.rps_user_id=(select rps_user_id from public.rps_user_identities where auth_user_id='$C')")" = 1 ] \
    && [ "$(cat "$TMP"/[123] | grep -c ALREADY_ACTIVE)" = 2 ] || bad="$bad [$(cat "$TMP"/[123])]"
done
ok "two joins and a create by one player at once: exactly one activity ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  reset; room a
  call b "public.rps_join_private_room('$CODE')->>'status'" >"$TMP/1" & call c "public.rps_join_private_room('$CODE')->>'status'" >"$TMP/2" & wait
  [ "$(state)" = "full,2,0" ] && [ "$(cat "$TMP"/[12] | grep -c ROOM_FULL)" = 1 ] || bad="$bad seat[$(cat "$TMP"/[12])]"
  G=b; grep -q ROOM_FULL "$TMP/1" && G=c
  for _ in 1 2; do call a "public.rps_sync_room('$R')->'match'->>'matchId'" >"$TMP/3" & call $G "public.rps_sync_room('$R')->'match'->>'matchId'" >"$TMP/4" & call a "public.rps_sync_room('$R')->'match'->>'matchId'" >"$TMP/5" & wait; done
  [ "$(state)" = "full,2,1" ] && [ -n "$(cat "$TMP/3")" ] && [ "$(sort -u "$TMP"/[345] | wc -l | tr -d ' ')" = 1 ] || bad="$bad start[$(state) $(cat "$TMP"/[345])]"
done
ok "two players for one seat; both browsers start the match: one match ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  reset; room a
  # Expiry against join, the Host's sync and two sweeps.
  q "update public.rps_rooms set expires_at=clock_timestamp() where id='$R'" >/dev/null
  call b "public.rps_join_private_room('$CODE')->>'status'" >"$TMP/1" & call a "public.rps_sync_room('$R')->'room'->>'status'" >"$TMP/2" & sweep >"$TMP/3" & sweep >"$TMP/4" & wait; sweep >/dev/null
  [ "$(state)" = "closed:waiting_expired,1,0" ] && grep -q ROOM_CLOSED "$TMP/1" && [ "$(q "select count(*) from public.rps_lifecycle_events where object_id='$R' and event='room_expired'")" = 1 ] || bad="$bad expiry[$(state) $(cat "$TMP"/[1-4])]"

  reset; room a; call b "public.rps_join_private_room('$CODE')" >/dev/null
  # The Host is 15 s late: the Host's own sync, the Guest's syncs and the sweep. Removed once; only the Guest stays.
  q "update public.rps_rooms set pair_formed_at=clock_timestamp()-interval '15 s' where id='$R'; update public.rps_room_members set last_seen_at=clock_timestamp()-interval '15 s' where room_id='$R' and seat=1" >/dev/null
  call a "public.rps_sync_room('$R')->>'removed'" >"$TMP/1" & call b "public.rps_sync_room('$R')->'room'->>'viewerSeat'" >"$TMP/2" & call b "public.rps_sync_room('$R')->'room'->>'viewerSeat'" >"$TMP/3" & sweep >"$TMP/4" & wait
  got="$(state) $(q "select count(*) from public.rps_lifecycle_events where object_id='$R' and event='member_removed'") $(q "select m.seat from public.rps_room_members m join public.rps_user_identities i using (rps_user_id) where m.room_id='$R' and i.auth_user_id='$B'")"
  [ "$got" = "waiting,1,0 1 1" ] && grep -qE 'true|ROOM_NOT_FOUND' "$TMP/1" || bad="$bad removal[$got $(cat "$TMP"/[1-4])]"
done
ok "expiry and reconnect limit against joins, syncs and sweeps: applied once ($ROUNDS rounds)" "$bad" ""

bad=""
for i in $(seq "$ROUNDS"); do
  reset; room a; call b "public.rps_join_private_room('$CODE')" >/dev/null
  M="$(call a "public.rps_sync_room('$R')->'match'->>'matchId'")"
  for n in 1 2; do q "update public.rps_matches set round_opens_at=clock_timestamp(), round_deadline_at=clock_timestamp()+interval '10 s' where id='$M'" >/dev/null
    call a "public.rps_submit_move('$M','rock',$n,1::smallint)" >/dev/null; call b "public.rps_submit_move('$M','scissors',$n,1::smallint)" >/dev/null; done
  REQ="$(call a "public.rps_request_rematch('$M')->>'requestId'")"
  if [ $((i % 2)) = 0 ]; then # The retention ends while the rematch is accepted: either a rematch, or a closed room.
    q "update public.rps_rooms set expires_at=clock_timestamp()+interval '150 ms' where id='$R'" >/dev/null
    call b "public.rps_accept_rematch('$M','$REQ')->>'status'" >"$TMP/1" & sweep >"$TMP/2" & call a "public.rps_sync_match('$M')->>'status'" >"$TMP/3" & wait; sleep 0.2; sweep >/dev/null
    case "$(state)" in "full,2,2") grep -q accepted "$TMP/1" ;; "closed:retention_expired,2,1") grep -qE "ROOM_CLOSED|REMATCH_CANCELLED" "$TMP/1" ;; *) false ;; esac || bad="$bad retention[$(state) $(cat "$TMP"/[123])]"
  else # One of them opens a new room in another tab while the rematch is accepted: never two activities.
    call a "public.rps_create_private_room()->>'status'" >"$TMP/1" & call b "public.rps_accept_rematch('$M','$REQ')->>'status'" >"$TMP/2" & wait
    case "$(cat "$TMP/1")|$(cat "$TMP/2")" in "waiting|"*OPPONENT_BUSY*|*ALREADY_ACTIVE*"|accepted") ;; *) bad="$bad busy[$(cat "$TMP"/[12])]" ;; esac
  fi
done
ok "rematch against the end of the retention and against a second activity ($ROUNDS rounds)" "$bad" ""

# No browser: only the sweep. A busy room is skipped and handled by the next run.
reset; room a; call b "public.rps_join_private_room('$CODE')" >/dev/null
q "update public.rps_rooms set pair_formed_at=clock_timestamp()-interval '30 s' where id='$R'; update public.rps_room_members set last_seen_at=clock_timestamp()-interval '20 s'*seat where room_id='$R'" >/dev/null
"$PSQL" -X -d "$DB" -qAt -c "begin" -c "select 1 from public.rps_rooms where id='$R' for update" -c "select pg_sleep(2)" -c "commit" >/dev/null & sleep 0.7
ok "sweep skips a room held by a player request" "$(q "select (public.rps_sweep_games()->>'skipped')::int")" 1; wait
sweep >/dev/null; ok "both browsers closed: one player removed" "$(state)" "waiting,1,0"
q "update public.rps_rooms set expires_at=clock_timestamp() where id='$R'" >/dev/null; sweep >/dev/null
ok "and the room closed at its expiry" "$(state)" "closed:waiting_expired,1,0"
ok "no failed settlement" "$(q "select count(*) from public.rps_lifecycle_events where event='settlement_failed'")" 0
sleep 1; ok "no deadlock occurred" "$(q "select deadlocks from pg_stat_database where datname='$DB'")" 0
[ "$FAILED" = 0 ] && echo "ALL LOCAL PHASE 2 TESTS PASSED" || { echo "LOCAL PHASE 2 TESTS FAILED"; exit 1; }
