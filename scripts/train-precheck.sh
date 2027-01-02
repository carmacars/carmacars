#!/usr/bin/env bash
# REQ-857: run before every ci.yml dispatch on a release train. Catches the avoidable reds (Dec 11): a lost train base,
# test files over budget, vendor names in docs, a stale requirements board, conflict markers, a stale schema marker.
#   scripts/train-precheck.sh [release/trainNx]
set -u
ref="${1:-$(git rev-parse --abbrev-ref HEAD)}"
fail=0
step() { local name="$1"; shift; if "$@" >/tmp/precheck.out 2>&1; then echo "ok   $name"; else echo "FAIL $name"; sed 's/^/     /' /tmp/precheck.out | tail -15; fail=1; fi; }
base=$(head -n1 .github/train-base 2>/dev/null | tr -d ' \r')
[ -n "$base" ] || { echo "FAIL .github/train-base missing"; exit 1; }
git rev-parse --verify -q "$base" >/dev/null || git fetch -q origin "${base#origin/}"
step "train-base is an ancestor of HEAD" git merge-base --is-ancestor "$base" HEAD
step "train size (base $base)" env GITHUB_REF_NAME="$ref" node scripts/check-train-size.mjs --base "$base"
step "test budget" node scripts/check-test-budget.mjs
step "vendor names" node scripts/check-vendor-names.mjs
step "partner docs name no other business (Almash REQ-042)" node scripts/check-partner-docs.mjs
step "services" node scripts/check-services.mjs
step "personal details (REQ-1382)" bash -c 'node scripts/check-personal-details.mjs --self-test && node scripts/check-personal-details.mjs'
step "date-safe tests" node scripts/check-date-safe.mjs --base "$base"
step "a test with every change (REQ-937)" node scripts/check-change-has-test.mjs --base "$base"
step "text and release notes" bash scripts/check-text.sh
step "change notes name their guides" node scripts/check-change-guides.mjs
step "guides accuracy" node scripts/check-guides-accuracy.mjs
step "guide sources parse" python3 -c "import ast,glob; [ast.parse(open(f,encoding='utf-8').read(),f) for f in glob.glob('docs/guides/src/**/*.py',recursive=True)]"
step "guide sources export" bash scripts/check-guides-export.sh
step "migrations" node scripts/check-migrations.mjs
step "format() strings PostgreSQL accepts (REQ-1059)" node scripts/cron-jobs.mjs --check
step "duplicates" node scripts/check-duplicates.mjs
step "security definer search_path ends with pg_temp (REQ-1075)" node scripts/check-definer-search-path.mjs
step "scheduled workflows run on our own server (REQ-1099)" node scripts/check-scheduled-runner.mjs
step "web lint (eslint, design and density rules)" bash -c 'cd web && npm run lint'
step "web unit tests (emails build, then every *.test.ts)" bash -c 'cd web && npm run test:unit'
# Dec 25: a website part was removed while the app still named it; only CI ran the app's tests, after the push
step "browser test types" bash -c 'cd web && npx tsc --noEmit && npx tsc --noEmit -p tests/tsconfig.json'
# as ci.yml fast runs them: a clean copy of the commit with only the packages ci.yml fetches (5z23: a test that needs react-native passed here and failed in CI)
step "phone app tests (nothing installed, as in CI)" bash -c 'set -e; d=$(mktemp -d); trap "rm -rf $d" EXIT; git archive HEAD | tar -x -C "$d"
  mkdir -p "$d/apps/carmacars-native/node_modules"; for p in expo-widgets expo react-native-screens react-native; do cp -r "apps/carmacars-native/node_modules/$p" "$d/apps/carmacars-native/node_modules/"; done
  cd "$d/apps/carmacars-native"; node --test --experimental-strip-types --no-warnings "src/**/*.test.ts"'
step "phone app words, types and style" bash -c 'cd apps/carmacars-native && node scripts/check-words.mjs && npx tsc --noEmit -p tsconfig.check.json && node scripts/style-rules.mjs'
before=$(git diff | sha1sum)
step "requirements export" node scripts/check-requirements.mjs --export
step "requirements board" node web/scripts/requirements-board.mjs
step "requirements files were already up to date (commit the regenerated ones)" test "$before" = "$(git diff | sha1sum)"
step "no conflict markers" bash -c '! git grep -nE "^(<<<<<<<|>>>>>>>) " -- . ":(exclude)*.md" ":(exclude)docs" | head -5 | grep .'
last=$(ls supabase/migrations | sed 's/_.*//' | sort -n | tail -1)
marker=$(grep -oE '[0-9]{4}' web/src/lib/schema-marker.ts | sort -n | tail -1)
step "schema marker ($marker) >= highest migration ($last)" test "${marker:-0}" -ge "${last:-0}"
[ $fail = 0 ] && echo "TRAIN PRECHECK PASSED" || { echo "TRAIN PRECHECK FAILED"; exit 1; }
