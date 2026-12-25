#!/usr/bin/env bash
# One command: build a fresh database, apply every migration, run every test.
#
#   scripts/test.sh
#
# By default it starts a throwaway PostgreSQL server (needs initdb/pg_ctl/psql 15+ on the
# machine) and removes it afterwards. To use a server you already run, set
#   CARMACARS_TEST_PGURL=postgres://user:pass@host:5432/postgres
# and the script creates and drops the database "carmacars_test" there.
#
# CI runs the suite side by side (.github/workflows/ci.yml, db-fresh, db-base and db; REQ-1387). The migrations run once;
# the base files and the release files each start from that database, so none waits for another.
#   first files     00_ to 11_: each builds on the data the earlier ones left (04_rls needs 03_flows' statements, 07 the
#                   staff of 03 to 06), so they run in order.
#   base files      12_ to 98_: each runs on its own copy of the database the first files left.
#   release files   99_*: one suite a change. Each runs on its own copy of the fresh database, so none can lean on, or be
#                   broken by, what another left. The few in needs-base.txt lean on the first files: their copy is taken
#                   after those.
#   A file that uses what another base file makes names it near its top, "-- needs: 82_handover_signing_licence.sql": that
#   file runs first on the same copy (its assertions count in its own run only).
#   CARMACARS_TEST_PHASE=fresh    every migration and 00_owner_settings.sql, then the database is written to
#                                 CARMACARS_TEST_DUMP (pg_dump -Fc) and its roles to file.roles.sql.
#   CARMACARS_TEST_PHASE=base     restores CARMACARS_TEST_DUMP, runs the first files, then the base files and those of
#                                 needs-base.txt side by side.
#   CARMACARS_TEST_PHASE=release  restores CARMACARS_TEST_DUMP and runs the release files, CARMACARS_TEST_JOBS at once
#                                 (default: one a processor), each on its own copy.
#   CARMACARS_TEST_ONLY="99_a.sql 99_b.sql"  only these release files (a helper's local check of the files its change
#                                 touches); with PHASE=base: only these of needs-base.txt ("none" for none).
#   CARMACARS_TEST_RESULTS=dir    also writes dir/files.txt (the files this run answers for), dir/results.tsv (their
#                                 assertions) and dir/timings.tsv (seconds a file), which scripts/test-merge.sh turns
#                                 into the one summary of all jobs. A run fails on its own failed assertions.
#   No phase (local, the default): one database, every migration, every file, in order.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MIGRATIONS="$ROOT/supabase/migrations"
TESTS="$ROOT/supabase/tests"
DB="${CARMACARS_TEST_DB:-carmacars_test}"

find_bin() {
  local b
  if command -v "$1" >/dev/null 2>&1; then command -v "$1"; return; fi
  for b in /usr/lib/postgresql/*/bin/"$1" /usr/local/opt/postgresql*/bin/"$1" /opt/homebrew/opt/postgresql*/bin/"$1"; do
    [ -x "$b" ] && { echo "$b"; return; }
  done
  echo "missing PostgreSQL program: $1" >&2; exit 2
}

PSQL="$(find_bin psql)"
CLEANUP_DIR=""
AS_PG=()

cleanup() {
  if [ -n "$CLEANUP_DIR" ]; then
    ${AS_PG[@]+"${AS_PG[@]}"} "$PG_CTL" -D "$CLEANUP_DIR/data" -m immediate stop >/dev/null 2>&1 || true
    rm -rf "$CLEANUP_DIR"
  fi
}
trap cleanup EXIT

if [ -n "${CARMACARS_TEST_PGURL:-}" ]; then
  ADMIN_URL="$CARMACARS_TEST_PGURL"
  DB_URL="${CARMACARS_TEST_PGURL%/*}/$DB"
else
  INITDB="$(find_bin initdb)"; PG_CTL="$(find_bin pg_ctl)"
  BASE="${CARMACARS_TEST_TMP:-${TMPDIR:-/tmp}}"
  # PostgreSQL refuses to run as root: use the postgres account for the server only.
  if [ "$(id -u)" = "0" ]; then
    id postgres >/dev/null 2>&1 || { echo "running as root needs a 'postgres' system user" >&2; exit 2; }
    AS_PG=(runuser -u postgres --)
    [ -n "${CARMACARS_TEST_TMP:-}" ] || BASE="$(getent passwd postgres | cut -d: -f6)"
  fi
  CLEANUP_DIR="$(${AS_PG[@]+"${AS_PG[@]}"} mktemp -d "$BASE/carmacars-pg.XXXXXX")"
  PORT="${CARMACARS_TEST_PORT:-54329}"
  ${AS_PG[@]+"${AS_PG[@]}"} "$INITDB" -D "$CLEANUP_DIR/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
  ${AS_PG[@]+"${AS_PG[@]}"} "$PG_CTL" -D "$CLEANUP_DIR/data" -l "$CLEANUP_DIR/log" -w \
      -o "-k $CLEANUP_DIR -p $PORT -c listen_addresses='' -c timezone=UTC -c fsync=off" start >/dev/null
  chmod 755 "$CLEANUP_DIR" 2>/dev/null || ${AS_PG[@]+"${AS_PG[@]}"} chmod 755 "$CLEANUP_DIR"
  ADMIN_URL="postgresql://postgres@/postgres?host=$CLEANUP_DIR&port=$PORT"
  DB_URL="postgresql://postgres@/$DB?host=$CLEANUP_DIR&port=$PORT"
fi

run() { "$PSQL" -X -q -v ON_ERROR_STOP=1 "$@"; }

is_base() { case "$1" in 99_*) return 1 ;; *) return 0 ;; esac; }
is_first() { case "$1" in 0[0-9]_*|1[01]_*) return 0 ;; *) return 1 ;; esac; }
PHASE="${CARMACARS_TEST_PHASE:-all}"
case "$PHASE" in all|fresh|base|release) ;; *) echo "CARMACARS_TEST_PHASE must be all, fresh, base or release" >&2; exit 2 ;; esac
DUMP="${CARMACARS_TEST_DUMP:-}"
[ "$PHASE" = all ] || [ "$PHASE" = fresh ] || [ -f "$DUMP" ] || { echo "CARMACARS_TEST_PHASE=$PHASE needs CARMACARS_TEST_DUMP (the file a fresh run wrote)" >&2; exit 2; }
# the owner's settings as the migrations leave them: checked, and the holiday prices put at zero, before the dump is taken
FIRST=00_owner_settings.sql
needs_base() { grep -qxF "$1" "$TESTS/needs-base.txt"; }
if [ -n "${CARMACARS_TEST_ONLY:-}" ] && [ "$PHASE" = release ]; then
  here=0
  for f in $CARMACARS_TEST_ONLY; do
    if needs_base "$f"; then echo "not run here: $f (supabase/tests/needs-base.txt: CARMACARS_TEST_PHASE=base runs it)"; else here=1; fi
  done
  [ "$here" = 1 ] || { echo "no file left for this phase" >&2; exit 2; }
fi
selected() {
  if [ "$PHASE" = fresh ]; then [ "$1" = "$FIRST" ]; return; fi
  if [ "$PHASE" = base ]; then
    [ "$1" != "$FIRST" ] || return 1
    if is_base "$1"; then return 0; fi
    needs_base "$1" || return 1
    [ -z "${CARMACARS_TEST_ONLY:-}" ] || [[ " $CARMACARS_TEST_ONLY " == *" $1 "* ]]; return
  fi
  if [ "$PHASE" = release ] && { is_base "$1" || needs_base "$1"; }; then return 1; fi
  [ -z "${CARMACARS_TEST_ONLY:-}" ] || is_base "$1" || [[ " $CARMACARS_TEST_ONLY " == *" $1 "* ]]
}
# test.results rows up to FROM_ID were reported by the run that made the database
FROM_ID=0
RESULTS="${CARMACARS_TEST_RESULTS:-}"
if [ -n "$RESULTS" ]; then mkdir -p "$RESULTS"; : > "$RESULTS/files.txt"; : > "$RESULTS/timings.tsv"; fi

if [ "$PHASE" = release ] || [ "$PHASE" = base ]; then
  echo "== the fresh database (restored from $DUMP)"
  run "$ADMIN_URL" -c "drop database if exists $DB"
  "$PSQL" -X -q "$ADMIN_URL" -f "$DUMP.roles.sql" >/dev/null 2>&1 || true   # anon, authenticated, service_role and their settings
  PG_RESTORE="$(find_bin pg_restore)"
  # --create keeps the database's own settings (time zone UTC, app.read_cache off of helpers.sql)
  "$PG_RESTORE" --create --exit-on-error -j 4 -d "$ADMIN_URL" "$DUMP"
  [ "$("$PSQL" -X -q -At "$ADMIN_URL" -c "select datname from pg_database where datname = '$DB'")" = "$DB" ] \
    || { echo "the dump holds another database than $DB" >&2; exit 2; }
  FROM_ID="$("$PSQL" -X -q -At "$DB_URL" -c "select coalesce(max(id), 0) from test.results")"
else
echo "== fresh database"
run "$ADMIN_URL" -c "drop database if exists $DB" -c "create database $DB"
# The session time zone is UTC on purpose: nothing may depend on the server's zone.
run "$DB_URL" -c "alter database $DB set timezone to 'UTC'"

echo "== local shim (auth schema; not a migration)"
run "$DB_URL" -f "$TESTS/shim/00_supabase_shim.sql"

echo "== migrations"
for f in "$MIGRATIONS"/*.sql; do
  echo "   $(basename "$f")"
  run "$DB_URL" -1 -f "$f" >/dev/null          # each migration is one transaction
done
echo "   tables: $("$PSQL" -X -q -At "$DB_URL" -c "select count(*) from pg_tables where schemaname = 'public'")" \
     " policies: $("$PSQL" -X -q -At "$DB_URL" -c "select count(*) from pg_policies where schemaname = 'public'")"
run "$DB_URL" -f "$TESTS/helpers.sql" >/dev/null
fi

echo "== tests (a failed assertion prints a WARNING line here and is listed in the summary)$([ "$PHASE" = all ] || echo "; $PHASE")"
# a release file starts with no event left unprocessed: app.process_events takes the oldest first, one batch at a time, so
# leftovers would delay or add to its own notices (REQ-117)
NO_EVENTS="update app_events set processed_at = now(), process_note = 'left by an earlier test file' where processed_at is null"
seconds() { awk -v b="$1" -v t0="$2" -v t1="$(date +%s.%N)" 'BEGIN { printf "%s\t%.1f\n", b, t1 - t0 }'; }
# REQ-1059 (Dec 12): every pg_cron job of the migrations runs once on this database (each in its own subtransaction, all
# rolled back), so a job that fails on every run fails here and never reaches production.
jobs_once() {
  local url="$1" out failed
  out="$(node "$ROOT/scripts/cron-jobs.mjs" --sql | "$PSQL" -X -q "$url" 2>&1)" || { echo "$out"; return 1; }
  # no failed job: grep finds nothing and exits 1, which pipefail and set -e would turn into a failed run (4z, Dec 12)
  failed="$(echo "$out" | { grep -o 'CRON-JOB-FAILED.*' || true; } | sed 's/CRON-JOB-FAILED //' | tr '\n' ';' | tr -d "'")"
  "$PSQL" -X -q -v ON_ERROR_STOP=1 "$url" \
    -c "select test.ok('every scheduled job runs once without an error (REQ-1059)', '${failed}' = '', nullif('${failed}', ''))" >/dev/null
  echo "$out" | grep -o 'CRON-JOB.*' | sed 's/^/   /'
}
# one release file on its own copy; its assertions go to $OWN/<file>.tsv, and a file that stops is a failed assertion
own_copy() {
  local b="$1" d="${DB}_$2" t0 url err need ok=1 from; url="${DB_URL/\/$DB/\/$d}"; t0="$(date +%s.%N)"
  run "$ADMIN_URL" -c "create database $d template $DB strategy file_copy"
  : > "$OWN/$b.err"
  for need in $(sed -n '1,12s/^-- needs: //p' "$TESTS/$b"); do run "$url" -f "$TESTS/$need" >/dev/null 2>"$OWN/$b.err" || { ok=0; break; }; done
  from="$("$PSQL" -X -q -At "$url" -c "select coalesce(max(id), 0) from test.results")"
  run "$url" -c "$NO_EVENTS" >/dev/null
  if [ "$ok" = 0 ] || ! run "$url" -f "$TESTS/$b" >/dev/null 2>"$OWN/$b.err"; then
    err="$(grep -m1 'ERROR:' "$OWN/$b.err" || true)"
    "$PSQL" -X -q -v ON_ERROR_STOP=1 -v b="$b" -v err="${err:-the file stopped}" "$url" <<< "insert into test.results (suite, name, passed, detail) values ('files that stopped', :'b', false, left(:'err', 400))"
  fi
  # the scheduled jobs also run on the rows the 12 largest of these files leave (they take 10 seconds or more a copy)
  if [ "$PHASE" = base ] && [ "$2" -le 12 ]; then jobs_once "$url" >/dev/null; fi
  "$PSQL" -X -q -v ON_ERROR_STOP=1 "$url" -c "copy (select suite, name, passed, detail from test.results where id > $from order by id) to stdout" > "$OWN/$b.tsv"
  run "$ADMIN_URL" -c "drop database $d with (force)"
  seconds "$b" "$t0" > "$OWN/$b.sec"
  cat "$OWN/$b.err" >&2; echo "   $b"
}
# every scheduled job on a copy of the first files' database, beside the other files
jobs_copy() {
  local d="${DB}_jobs" url; url="${DB_URL/\/$DB/\/$d}"
  run "$ADMIN_URL" -c "create database $d template $DB strategy file_copy"
  run "$url" -c "delete from test.results where true"
  jobs_once "$url"
  "$PSQL" -X -q -v ON_ERROR_STOP=1 "$url" -c "copy (select suite, name, passed, detail from test.results order by id) to stdout" > "$OWN/jobs.tsv"
  run "$ADMIN_URL" -c "drop database $d with (force)"
}
ORDERED=(); OWN_FILES=()
for f in "$TESTS"/[0-9]*.sql; do
  b="$(basename "$f")"; selected "$b" || continue
  if is_first "$b" || [ "$PHASE" = all ]; then ORDERED+=("$b"); else OWN_FILES+=("$b"); fi
done
for b in ${ORDERED[@]+"${ORDERED[@]}"}; do
  echo "   $b"; t0="$(date +%s.%N)"
  is_base "$b" || run "$DB_URL" -c "$NO_EVENTS" >/dev/null
  run "$DB_URL" -f "$TESTS/$b" >/dev/null
  if [ -n "$RESULTS" ]; then seconds "$b" "$t0" >> "$RESULTS/timings.tsv"; echo "$b" >> "$RESULTS/files.txt"; fi
done
if [ "$PHASE" = all ]; then
  echo "== every scheduled job once (scripts/cron-jobs.mjs)"
  jobs_once "$DB_URL"
fi
if [ "${#OWN_FILES[@]}" -gt 0 ]; then
  OWN="$(mktemp -d)"; n=0
  if [ "$PHASE" = base ]; then jobs_copy & fi
  # the largest files first, so the last ones to end are short
  for b in $(cd "$TESTS" && ls -S "${OWN_FILES[@]}"); do
    n=$((n + 1))
    while [ "$(jobs -rp | wc -l)" -ge "${CARMACARS_TEST_JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu)}" ]; do wait -n || true; done
    own_copy "$b" "$n" &
  done
  wait
  if [ "$PHASE" = base ]; then
    [ -s "$OWN/jobs.tsv" ] || { echo "the scheduled jobs did not run to their end" >&2; exit 1; }
    "$PSQL" -X -q -v ON_ERROR_STOP=1 "$DB_URL" -c "copy test.results (suite, name, passed, detail) from stdin" < "$OWN/jobs.tsv"
  fi
  for b in "${OWN_FILES[@]}"; do
    [ -f "$OWN/$b.sec" ] || { echo "$b did not run to its end" >&2; exit 1; }
    "$PSQL" -X -q -v ON_ERROR_STOP=1 "$DB_URL" -c "copy test.results (suite, name, passed, detail) from stdin" < "$OWN/$b.tsv"
    if [ -n "$RESULTS" ]; then cat "$OWN/$b.sec" >> "$RESULTS/timings.tsv"; echo "$b" >> "$RESULTS/files.txt"; fi
  done
  rm -rf "$OWN"
fi
if [ -n "$RESULTS" ]; then
  "$PSQL" -X -q -v ON_ERROR_STOP=1 "$DB_URL" \
    -c "copy (select suite, passed, name, coalesce(detail, '') from test.results where id > $FROM_ID order by id) to stdout" > "$RESULTS/results.tsv"
fi

if [ "$PHASE" = fresh ] && [ -n "$DUMP" ]; then
  echo "== the fresh database for the other jobs: $DUMP"
  PG_DUMP="$(find_bin pg_dump)"; PG_DUMPALL="$(find_bin pg_dumpall)"
  "$PG_DUMP" -Fc -Z 1 -f "$DUMP" "$DB_URL"
  "$PG_DUMPALL" -r --no-role-passwords -d "$ADMIN_URL" > "$DUMP.roles.sql"
fi

echo "== summary"
if [ "$PHASE" = release ] || [ "$PHASE" = base ]; then
  # the rows of the fresh run were reported (and failed, if any failed) there
  "$PSQL" -X -q -At "$DB_URL" -c "delete from test.results where id <= $FROM_ID"
fi
"$PSQL" -X -q -At "$DB_URL" -f "$TESTS/summary.sql"
FAILED="$("$PSQL" -X -q -At "$DB_URL" -c "select count(*) from test.results where not passed")"
[ "$FAILED" = "0" ] || { echo "FAILED: $FAILED assertion(s)"; exit 1; }
echo "ALL TESTS PASSED"
