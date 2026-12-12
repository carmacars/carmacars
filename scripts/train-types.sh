#!/usr/bin/env bash
# REQ-857: regenerate web/src/lib/db/types.ts from a throwaway database built from every migration (about 4 minutes).
# CI fails "Types are generated from the schema" when a migration changed a column or function and this was not run.
#   scripts/train-types.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
B=""; for d in /usr/lib/postgresql/*/bin; do [ -x "$d/initdb" ] && B="$d"; done
[ -n "$B" ] || { echo "needs PostgreSQL 15+ (initdb)"; exit 2; }
AS=(); BASE="${TMPDIR:-/tmp}"
if [ "$(id -u)" = 0 ]; then AS=(runuser -u postgres --); BASE="$(getent passwd postgres | cut -d: -f6)"; fi
D="$("${AS[@]}" mktemp -d "$BASE/pgtypes.XXXXXX")"; PORT="${CARMACARS_TYPES_PORT:-54322}"
trap '"${AS[@]}" "$B/pg_ctl" -D "$D/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$D"' EXIT
chmod -R a+rX "$ROOT/supabase" 2>/dev/null || true
"${AS[@]}" "$B/initdb" -D "$D/data" -U postgres -A trust -E UTF8 --locale=C >/dev/null
"${AS[@]}" "$B/pg_ctl" -D "$D/data" -l "$D/log" -w -o "-p $PORT -c listen_addresses=127.0.0.1 -c timezone=UTC -c fsync=off" start >/dev/null
U="postgresql://postgres@127.0.0.1:$PORT"; P=("$B/psql" -X -q -v ON_ERROR_STOP=1)
"${P[@]}" "$U/postgres" -c "create database carmacars" -c "alter database carmacars set timezone to 'UTC'"
"${P[@]}" "$U/carmacars" -f "$ROOT/supabase/tests/shim/00_supabase_shim.sql" >/dev/null
for f in "$ROOT"/supabase/migrations/*.sql; do "${P[@]}" "$U/carmacars" -1 -f "$f" >/dev/null 2>&1 || { echo "migration failed: $f"; exit 1; }; done
(cd "$ROOT/web" && DATABASE_URL="$U/carmacars" node scripts/gen-types.mjs)
