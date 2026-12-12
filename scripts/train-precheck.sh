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
step "services" node scripts/check-services.mjs
step "date-safe tests" node scripts/check-date-safe.mjs --base "$base"
step "a test with every change (REQ-937)" node scripts/check-change-has-test.mjs --base "$base"
before=$(git diff | sha1sum)
step "requirements export" node scripts/check-requirements.mjs --export
step "requirements board" node web/scripts/requirements-board.mjs
step "requirements files were already up to date (commit the regenerated ones)" test "$before" = "$(git diff | sha1sum)"
step "no conflict markers" bash -c '! git grep -nE "^(<<<<<<<|>>>>>>>) " -- . ":(exclude)*.md" ":(exclude)docs" | head -5 | grep .'
last=$(ls supabase/migrations | sed 's/_.*//' | sort -n | tail -1)
marker=$(grep -oE '[0-9]{4}' web/src/lib/schema-marker.ts | sort -n | tail -1)
step "schema marker ($marker) >= highest migration ($last)" test "${marker:-0}" -ge "${last:-0}"
[ $fail = 0 ] && echo "TRAIN PRECHECK PASSED" || { echo "TRAIN PRECHECK FAILED"; exit 1; }
