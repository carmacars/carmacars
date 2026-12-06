#!/usr/bin/env bash
# Checks the commits an AI review or fix job made before the workflow pushes them (REQ-789). Usage: ai-guard.sh <base>
# Refuses: changes to CI, the guard and check scripts, the rules documents; a deleted or renamed test file; a skipped,
# focused or fixme test added; an edited migration (scripts/check-migrations.mjs). Prints what it refused.
set -uo pipefail
base="$1"; bad=0
changed="$(git diff --name-status "$base"..HEAD)"
echo "$changed" | awk '{print $NF}' | grep -E '^(\.github/|scripts/ai-guard\.sh$|scripts/check-|CLAUDE\.md$|docs/engineering-rules\.md$|docs/testing\.md$)' \
  && { echo "ai-guard: the files above are not the AI's to change"; bad=1; }
echo "$changed" | grep -E '^(D|R[0-9]*)\s' | grep -E '(supabase/tests/|web/tests/|\.test\.ts)' \
  && { echo "ai-guard: a test file was deleted or renamed"; bad=1; }
git diff "$base"..HEAD -U0 -- 'web/tests' 'web/src/**/*.test.ts' 'supabase/tests' | grep -E '^\+.*(\btest\.(skip|only|fixme)\b|\b(it|describe)\.(skip|only)\b|\{ *skip: *true)' \
  && { echo "ai-guard: a skipped or focused test was added"; bad=1; }
MIGRATIONS_BASE="$base" node scripts/check-migrations.mjs || { echo "ai-guard: migrations check failed"; bad=1; }
[ $bad = 0 ] && echo "ai-guard: passed" || echo "ai-guard: refused"
exit $bad
