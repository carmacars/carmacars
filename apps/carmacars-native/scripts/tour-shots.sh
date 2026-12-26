#!/usr/bin/env bash
# The Simulator run's pictures and result (sim-tour.mjs; seeded local people only) to the app-shots branch: tour-<run id>/
# Only the branch's list of files is fetched, never its pictures: a whole copy every 5 minutes (5 GB) filled the Mac's disk on
# Dec 26 and stopped the iPhone Duo's walk.
set -euo pipefail
mkdir -p build/tour
{ date -u; uptime; df -h . | tail -1; top -l 1 -o mem -n 14 -stats pid,command,cpu,mem 2>/dev/null | tail -24; } >> build/tour/mac.txt || true
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
mkdir -p "$d/tour-$1"; cp -R build/tour/. "$d/tour-$1/"; tail -c 20000 build/web.log > "$d/tour-$1/web.log" 2>/dev/null || true
cd "$d"; git init -q; git remote add origin "$REPO"; git config user.name carmacars-ci; git config user.email ci@users.noreply.github.com
git config remote.origin.promisor true; git config remote.origin.partialclonefilter blob:none
# three devices write at the same time: a push that came second starts again from the new head
for i in 1 2 3 4 5; do
  git fetch -q --depth 1 --filter=blob:none origin app-shots; git reset -q --soft FETCH_HEAD; git read-tree FETCH_HEAD
  git add -A "tour-$1"; git diff --cached --quiet FETCH_HEAD -- "tour-$1" && exit 0
  git commit -q -m "Pictures of run $1 [skip ci]"; git push -q origin HEAD:app-shots && exit 0; sleep $((RANDOM % 8 + 2))
done
exit 1
