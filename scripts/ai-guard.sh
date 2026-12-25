#!/usr/bin/env bash
# Checks the commits an AI review or AI fix made before the workflow pushes them (REQ-789).
#   ai-guard.sh <base> <head>
# The workflow runs this file as it is at <base> (the tested commit), never the AI's copy, and it reads only git objects,
# so nothing the AI wrote runs here. It refuses:
#   - a change to CI, scripts (scripts/notification-map.json is data and allowed), infra, package files, test runner config, the test helpers or the rules documents;
#   - a deleted test file (renames count as delete and add);
#   - an added skip, only or fixme;
#   - a changed or deleted migration, or a new one with a bad name or a number already used;
#   - a commit without the AI-Fix: trailer line (the 3-in-a-row cap counts it), or more than 20 commits.
set -uo pipefail
base="$1"; head="$2"; bad=0
refuse() { echo "ai-guard: $*"; bad=1; }

changed="$(git diff --no-renames --name-status "$base" "$head")"
paths="$(printf '%s\n' "$changed" | awk 'NF{print $2}')"

prot="$(printf '%s\n' "$paths" | grep -E '^(\.github/|scripts/|infra/|apps/[^/]+/(package|scripts/)|web/scripts/|web/package(-lock)?\.json$|web/playwright\.config\.|web/tsconfig|web/eslint\.config\.|web/next\.config\.|web/wrangler\.|web/open-next\.config\.|supabase/tests/(helpers|summary)\.sql$|supabase/tests/timings\.json$|supabase/tests/shim/|CLAUDE\.md$|web/CLAUDE\.md$|web/AGENTS\.md$|docs/engineering-rules\.md$|docs/testing\.md$|docs/owner/)' | grep -vxF scripts/notification-map.json || true)"
[ -z "$prot" ] || refuse "not the AI's to change: $(echo $prot)"

del="$(printf '%s\n' "$changed" | awk '$1=="D"{print $2}' | grep -E '(^supabase/tests/|^web/tests/|\.test\.ts$)' || true)"
[ -z "$del" ] || refuse "test file deleted: $(echo $del)"

skips="$(git diff -U0 "$base" "$head" -- web/tests web/src supabase/tests | grep -E '^\+' | grep -E '\btest\.(skip|only|fixme)\b|\b(it|describe)\.(skip|only)\b|\{ *(skip|only): *true' || true)"
[ -z "$skips" ] || refuse "skipped or focused test added: $skips"

mig="$(printf '%s\n' "$changed" | awk '$2 ~ /^supabase\/migrations\//')"
printf '%s\n' "$mig" | awk 'NF && $1!="A"' | grep -q . && refuse "an existing migration was changed or deleted: $(printf '%s\n' "$mig" | awk 'NF && $1!="A"{print $2}' | paste -sd ' ' -)"
for f in $(printf '%s\n' "$mig" | awk '$1=="A"{print $2}'); do
  n="$(basename "$f")"
  [[ "$n" =~ ^[0-9]{4}_[a-z0-9_]+\.sql$ ]] || { refuse "bad migration name $n"; continue; }
  git ls-tree --name-only "$base" supabase/migrations/ | sed 's#.*/##' | cat - supabase/migrations-folded.txt | grep -q "^${n:0:4}_" && refuse "migration number ${n:0:4} is already used"
done

count="$(git rev-list --count "$base..$head")"
[ "$count" -le 20 ] || refuse "$count commits (20 at most)"
for c in $(git rev-list "$base..$head"); do
  git log -1 --format=%B "$c" | grep -q '^AI-Fix: ' || refuse "commit $(git rev-parse --short "$c") has no AI-Fix: trailer"
done

[ $bad = 0 ] && echo "ai-guard: passed ($count commits)" || echo "ai-guard: refused"
exit $bad
