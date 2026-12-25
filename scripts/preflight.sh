#!/usr/bin/env bash
# One command that gives a thread the result CI will give (REQ-783).
#
#   scripts/preflight.sh [--train <branch>] [--no-e2e] [--keep] [--db-only] [--files "99_a.sql 99_b.sql"]
#
# Run it before you send a branch head. What makes it match CI (Dec 5: tests passed on the branches and failed in CI):
#   1. It tests the branch MERGED with the train (origin/<train>, default the newest release/* branch, else main), in a
#      throwaway worktree. A branch is only ever tested alone otherwise, and run 9 broke where two branches meet
#      (one branch's test, another branch's code). A merge conflict stops here, as it will in the train.
#   2. Fresh database from every migration of the merged tree, then the base files (00_ to 98_) beside the release files, the
#      way CI does (scripts/test.sh, timezone UTC, same Postgres 16). Never an older dump.
#   3. The release files (99_) that the branch's changes touch (scripts/affected-tests.mjs, measured against the train, so
#      the tests of OTHER branches that name what you changed run too), plus any you name with --files.
#   4. The same cheap gates as CI's fast job (text, migrations, date-safe, notification map, services, requirements,
#      release notes, guides, lint, types, unit tests).
#   5. The browser tests those changes touch, at 375 and 1440, against the site as the server runs it and a local
#      stack (the same web/scripts/local-db.sh and site-pack.sh the full-suite jobs use), not the dev server.
# Output: PREFLIGHT PASSED or PREFLIGHT FAILED with the failing assertions and the log directory. Nothing is pushed.
# The date: tests that read the clock are caught by check-date-safe; this script prints today's date so a failure that
# differs from CI is read with it in mind (CI runs on the real date too).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TRAIN=""; E2E=1; KEEP=0; DBONLY=0; EXTRA=""
while [ $# -gt 0 ]; do
  case "$1" in
    --train) TRAIN="$2"; shift 2 ;;
    --no-e2e) E2E=0; shift ;;
    --db-only) DBONLY=1; E2E=0; shift ;;
    --keep) KEEP=1; shift ;;
    --files) EXTRA="$2"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done

cd "$ROOT"
git fetch -q origin 2>/dev/null || echo "warning: git fetch failed; using the refs you have"
if [ -z "$TRAIN" ]; then
  TRAIN="$(git for-each-ref --sort=-committerdate --format='%(refname:short)' 'refs/remotes/origin/release/*' | grep -vxE 'origin/release/(registry|size-probe)' | head -1 | sed 's|^origin/||')"
  TRAIN="${TRAIN:-main}"
fi
BASEREF="origin/$TRAIN"
git rev-parse --verify -q "$BASEREF" >/dev/null || { echo "no such train branch: $BASEREF" >&2; exit 2; }
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "commit your changes first: preflight tests what is committed" >&2; exit 2; }

LOGS="${PREFLIGHT_LOGS:-/tmp/preflight-$$}"; mkdir -p "$LOGS"
WT="$LOGS/tree"
git worktree add -q --detach "$WT" HEAD || exit 2
# The site runs as "node scripts/vps-server.mjs" (relative), so a pkill on the worktree path never matched it and the
# server outlived the run: the next preflight then tested the OLD build on port 3000 (Dec 6). Stop it by its PID.
# It starts the app as a child on port 3100: stop the child too, or the next run cannot bind 3100 and its
# requests reach the old build (Dec 6: three local runs measured a stale build this way).
# The browser tests get their own database, built and seeded fresh by this run. `local-db.sh up` on a database that is already
# there skips the seed, so the new tree had no seeded photo files (public/_local): every car photo was a 404 and the photo
# fallback then broke hydration (Dec 11: React #418 on nine phone tests of the REQ-844 head).
PORT_DB="${CARMACARS_LOCAL_PORT:-54322}"; E2E_DB="pf_$$"; E2E_URL="postgresql://postgres@127.0.0.1:$PORT_DB/$E2E_DB"
cleanup() { cd "$ROOT"; [ -f "$LOGS/serve.log.pid" ] && { pkill -P "$(cat "$LOGS/serve.log.pid")"; kill "$(cat "$LOGS/serve.log.pid")"; } 2>/dev/null; [ "$KEEP" = 1 ] || { git worktree remove --force "$WT" 2>/dev/null; psql -X -q "postgresql://postgres@127.0.0.1:$PORT_DB/postgres" -c "drop database if exists $E2E_DB with (force)" 2>/dev/null; }; }
trap cleanup EXIT

echo "== preflight: $(git rev-parse --short HEAD) merged with $BASEREF ($(git rev-parse --short "$BASEREF")), $(date -u +%F\ %H:%M) UTC, logs in $LOGS"
cd "$WT"
if ! git merge --no-edit -q "$BASEREF" > "$LOGS/merge.log" 2>&1; then
  echo "PREFLIGHT FAILED: merging $BASEREF conflicts. Merge it into your branch and resolve first."; git diff --name-only --diff-filter=U; exit 1
fi
FAIL=0
step() { local name="$1"; shift; if "$@" > "$LOGS/$name.log" 2>&1; then echo "  ok    $name"; else echo "  FAIL  $name  (tail of $LOGS/$name.log)"; tail -n 12 "$LOGS/$name.log" | sed 's/^/        /'; FAIL=1; fi; }

echo "== gates (CI: fast)"
# the text and notification checks read the built emails (CI builds them first; Dec 6: a fresh worktree failed both)
node emails/build.mjs > "$LOGS/emails.log" 2>&1 || echo "  FAIL  emails build (see $LOGS/emails.log)"
step text scripts/check-text.sh
step migrations node scripts/check-migrations.mjs
step format-strings node scripts/cron-jobs.mjs --check
step definer-search-path node scripts/check-definer-search-path.mjs
step date-safe node scripts/check-date-safe.mjs --base "$BASEREF"
step notification-map node scripts/check-notification-map.mjs
step services node scripts/check-services.mjs
step personal-details bash -c 'node scripts/check-personal-details.mjs --self-test && node scripts/check-personal-details.mjs'
step requirements node scripts/check-requirements.mjs
step release-notes node scripts/check-release-notes.mjs
step change-guides node scripts/check-change-guides.mjs
# REQ-1172 (Dec 15): these ran in CI's fast job but not here, so a head passed preflight and failed CI
step whats-new node scripts/check-whats-new.mjs
step scheduled-runner node scripts/check-scheduled-runner.mjs
step test-budget node scripts/check-test-budget.mjs
step app bash -c 'cd apps/carmacars && node scripts/check-app.mjs'
# REQ-1281: words outside a Text close the app on a phone; ci.yml runs the same check once the app packages are in
[ -d apps/carmacars-native/node_modules/typescript ] && step app-words bash -c 'cd apps/carmacars-native && node scripts/check-words.mjs && npx tsc --noEmit -p tsconfig.check.json'
# REQ-326 (Dec 20): a web style change left the native app's css.gen.ts stale twice; ci.yml fast runs the same check
step css-native bash -c 'd="${TMPDIR:-/tmp}/cssdeps-$$"; npm i -s --no-save --no-package-lock --no-audit --no-fund --prefix "$d" css-tree@1.1.3 && cd apps/carmacars-native && NODE_PATH="$d/node_modules" node scripts/css-native.mjs --check; r=$?; rm -rf "$d"; exit $r'
step guides-accuracy node scripts/check-guides-accuracy.mjs
# REQ-1210 (Dec 18): CI's guides-published check was missing here, so an address change passed preflight and failed the train.
# Same base as ci.yml: the file .github/train-base on a train branch, else origin/main.
GBASE=origin/main; [ -f .github/train-base ] && GBASE="$(head -n1 .github/train-base | tr -d ' \r')"
step guides-published node scripts/check-guides-published.mjs --base "$GBASE"
if [ "$DBONLY" = 0 ]; then
  ( cd web && npm ci --no-audit --no-fund > "$LOGS/npm-ci.log" 2>&1 ) || { echo "  FAIL  npm ci"; FAIL=1; }
  step lint bash -c 'cd web && npm run lint'
  # REQ-328: the phone app's design rules; after web's npm ci, whose TypeScript it reads the screens with
  step app-style node apps/carmacars-native/scripts/style-rules.mjs
  step typecheck bash -c 'cd web && npm run typecheck'
  step unit bash -c 'cd web && npm run test:unit'
fi

PLAN="$LOGS/plan.json"
node scripts/affected-tests.mjs --base "$BASEREF" > "$PLAN"
DBF="$(node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(p.db.join(" "))' "$PLAN") $EXTRA"
# a release file that reads another file's data says "-- slice-with: 99_x.sql" in its first lines: run that file first
# (Dec 13: 99_r33f_signatures_terms.sql chosen alone stopped the run on test.q33owner(), defined by 99_r33_fleet_supplier.sql)
DBF="$(node -e '
const fs = require("fs"); const out = [];
for (const f of process.argv.slice(1)) {
  const p = "supabase/tests/" + f; const m = fs.existsSync(p) && /slice-with: (99_\S+\.sql)/.exec(fs.readFileSync(p, "utf8").slice(0, 2000));
  if (m && !out.includes(m[1])) out.push(m[1]);
  if (!out.includes(f)) out.push(f);
}
console.log(out.join(" "));' $DBF)"
E2EF="$(node -e 'const p=JSON.parse(require("fs").readFileSync(process.argv[1]));console.log(p.e2e.join(" "))' "$PLAN")"
FULL="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).full)' "$PLAN")"
[ "$FULL" = true ] && echo "NOTE: shared files changed ($(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).reasons.slice(0,3).join("; "))' "$PLAN")): also run ci.yml with full=true"

echo "== database: fresh from every migration, base files, then ${DBF:-no} release files"
export CARMACARS_TEST_TMP="$LOGS/pg"; mkdir -p "$CARMACARS_TEST_TMP"; chmod 777 "$LOGS" "$CARMACARS_TEST_TMP" 2>/dev/null
mkdir -p "$LOGS/db-base" "$LOGS/res"; chmod 777 "$LOGS/db-base" "$LOGS/res" 2>/dev/null
# The fresh database depends only on the migrations, helpers, 00_ and test.sh; the base files' result also on the files
# themselves. A state that passed once is kept in ~/.cache/carmacars-preflight and not run again.
key() { (git ls-tree -r HEAD -- supabase/migrations supabase/tests scripts/test.sh scripts/cron-jobs.mjs | grep -vE "$1") | sha1sum | cut -c1-16; }
KEY="$(key 'supabase/tests/([1-9]|0[1-9]|timings\.json|needs-base)')"; BKEY="$(key 'supabase/tests/(99_|timings\.json|needs-base)')"
CACHE="${XDG_CACHE_HOME:-$HOME/.cache}/carmacars-preflight"
if [ -f "$CACHE/$KEY/base.dump" ]; then
  cp "$CACHE/$KEY"/base.dump* "$LOGS/db-base/"; echo "  ok    migrations (same as an earlier run: cached $KEY)"
elif CARMACARS_TEST_PHASE=fresh CARMACARS_TEST_DUMP="$LOGS/db-base/base.dump" scripts/test.sh > "$LOGS/db-fresh.log" 2>&1; then
  echo "  ok    migrations"; mkdir -p "$CACHE/$KEY" && cp "$LOGS"/db-base/base.dump* "$CACHE/$KEY/"
else echo "  FAIL  migrations"; grep -E "FAIL|FAILED|ERROR" "$LOGS/db-fresh.log" | head -20 | sed 's/^/        /'; FAIL=1; rm -f "$LOGS/db-base/base.dump"; fi
# the base files (and the release files that lean on them) beside the release lanes below, not before them
NB=""; REST=""; for f in $DBF; do if grep -qxF "$f" supabase/tests/needs-base.txt; then NB="$NB $f"; else REST="$REST $f"; fi; done
DBF="$REST"; BASEPID=""
if [ -f "$LOGS/db-base/base.dump" ] && { [ -n "$NB" ] || [ ! -f "$CACHE/$BKEY.passed" ]; }; then
  CARMACARS_TEST_PHASE=base CARMACARS_TEST_DUMP="$LOGS/db-base/base.dump" CARMACARS_TEST_ONLY="${NB:-none}" scripts/test.sh > "$LOGS/db-base.log" 2>&1 < /dev/null &
  BASEPID=$!
elif [ -f "$CACHE/$BKEY.passed" ]; then echo "  ok    base files (passed in an earlier run: $BKEY)"; fi
if [ -n "${DBF// /}" ] && [ -f "$LOGS/db-base/base.dump" ]; then
  # three lists at once, each on its own server (a 99_ file never needs another's data; a slice-with pair stays together):
  # one after another they took 30 minutes (Dec 22). The longest files first, by supabase/tests/timings.json.
  node -e '
const fs = require("fs"); const t = JSON.parse(fs.readFileSync("supabase/tests/timings.json", "utf8")); const secs = t.files ?? t;
const list = process.argv.slice(1); const groups = []; const of = {};
for (const f of list) {
  const p = "supabase/tests/" + f; const m = fs.existsSync(p) && /slice-with: (99_\S+\.sql)/.exec(fs.readFileSync(p, "utf8").slice(0, 2000));
  const g = m && of[m[1]] ? of[m[1]] : { files: [], s: 0 };
  if (!g.files.length) groups.push(g);
  g.files.push(f); g.s += Number(secs[f]) || 5; of[f] = g;
}
const lanes = [0, 1, 2].map(() => ({ files: [], s: 0 }));
for (const g of groups.sort((a, b) => b.s - a.s)) { const l = lanes.sort((a, b) => a.s - b.s)[0]; l.files.push(...g.files); l.s += g.s; }
console.log(lanes.filter((l) => l.files.length).map((l) => l.files.join(" ")).join("\n"));' $DBF > "$LOGS/db-lanes.txt"
  n=0; pids=()
  while IFS= read -r lane; do
    n=$((n + 1))
    CARMACARS_TEST_PHASE=release CARMACARS_TEST_DUMP="$LOGS/db-base/base.dump" CARMACARS_TEST_ONLY="$lane" scripts/test.sh > "$LOGS/db-release-$n.log" 2>&1 < /dev/null &
    pids+=($!)
  done < "$LOGS/db-lanes.txt"
  BAD=0; for pid in "${pids[@]}"; do wait "$pid" || BAD=1; done
  if [ "$n" = 0 ] || [ "$BAD" = 1 ]; then echo "  FAIL  release files"; grep -hE "^FAILED|WARNING:  FAIL|ERROR:" "$LOGS"/db-release-*.log | head -30 | sed 's/^/        /'; FAIL=1; else echo "  ok    release files: $DBF"; fi
fi

if [ -n "$BASEPID" ]; then
  if wait "$BASEPID"; then echo "  ok    base files$NB"; mkdir -p "$CACHE"; touch "$CACHE/$BKEY.passed"
  else echo "  FAIL  base files"; grep -E "^FAILED|WARNING:  FAIL|ERROR:" "$LOGS/db-base.log" | head -20 | sed 's/^/        /'; FAIL=1; fi
fi

if [ "$E2E" = 1 ] && [ -n "${E2EF// /}" ]; then
  echo "== browser tests on the real build: $E2EF"
  export CARMACARS_LOCAL_DB="$E2E_DB" DATABASE_URL="$E2E_URL"
  ( cd web && sed "s#^DATABASE_URL=.*#DATABASE_URL=$E2E_URL#" .env.example > .env.local && bash scripts/local-db.sh up > "$LOGS/local-stack.log" 2>&1 && scripts/site-pack.sh build "$LOGS/site.tgz" > "$LOGS/build.log" 2>&1 ) || { echo "  FAIL  local stack or site build (see $LOGS/local-stack.log, build.log)"; FAIL=1; E2E=0; }
  if [ "$E2E" = 1 ]; then
    if curl -sf -o /dev/null http://localhost:3000/robots.txt || curl -s -o /dev/null http://127.0.0.1:3100/; then echo "  FAIL  port 3000 or 3100 already serves another build (an old preflight or dev server): stop it and run again"; exit 1; fi
    SERVE_LOG="$LOGS/serve.log" web/scripts/site-pack.sh start "$LOGS/site.tgz" "$LOGS/site" || { echo "  FAIL  the site did not start"; FAIL=1; }
    for proj in phone-375 desktop-1440; do
      ( cd web && npx playwright test --project "$proj" --max-failures=20 $E2EF > "$LOGS/e2e-$proj.log" 2>&1 )
      if [ $? -ne 0 ]; then echo "  FAIL  e2e $proj"; grep -E "^\s+[0-9]+\) |Error:" "$LOGS/e2e-$proj.log" | head -20 | sed 's/^/        /'; FAIL=1; else echo "  ok    e2e $proj"; fi
    done
  fi
elif [ "$E2E" = 1 ]; then echo "== browser tests: none touched by this change"; fi

if [ $FAIL = 0 ]; then echo "PREFLIGHT PASSED ($LOGS)"; else echo "PREFLIGHT FAILED ($LOGS)"; exit 1; fi
