#!/usr/bin/env bash
# The Simulator run's pictures and result (sim-tour.mjs; seeded local people only) to the app-shots branch: tour-<run id>/
set -euo pipefail
mkdir -p build/tour
{ date -u; uptime; top -l 1 -o mem -n 14 -stats pid,command,cpu,mem 2>/dev/null | tail -24; } >> build/tour/mac.txt || true
d="$(mktemp -d)"; git clone -q --depth 1 --branch app-shots "$REPO" "$d"
mkdir -p "$d/tour-$1"; cp -R build/tour/. "$d/tour-$1/"; tail -c 20000 build/web.log > "$d/tour-$1/web.log" || true
cd "$d"; git config user.name carmacars-ci; git config user.email ci@users.noreply.github.com
git add -A; git diff --cached --quiet && exit 0
git commit -qm "Simulator tour $1 [skip ci]"; git push -q || { git pull -q --rebase; git push -q; }
