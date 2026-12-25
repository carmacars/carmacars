#!/usr/bin/env bash
# The website as the company's server runs it, built once and started anywhere (REQ-1387).
#   scripts/site-pack.sh build <site.tgz>          next build (standalone) with its static files, packed into one file
#   scripts/site-pack.sh start <site.tgz> <dir>    unpacked in <dir> and started on :3000 behind the Node entry
#                                                  (scripts/vps-server.mjs) with .env.local; its lines go to $SERVE_LOG
#                                                  and its process id to $SERVE_LOG.pid
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
LOG="${SERVE_LOG:-/tmp/serve.log}"
case "${1:-}" in
  build)
    SKIP_BUILD_TYPECHECK=1 npm run -s build:node   # ci.yml fast and preflight check the types
    d=.next/standalone; [ -f "$d/server.js" ] || d=.next/standalone/web
    [ -f "$d/server.js" ] || { echo "the standalone build has no server.js" >&2; exit 1; }
    mkdir -p "$d/.next"; cp -r .next/static "$d/.next/static"; cp -r public "$d/public"
    if command -v pigz > /dev/null; then z=pigz; else z=gzip; fi
    tar -C "$d" -c . | $z -1 > "${2:?file}" ;;
  start)
    mkdir -p "${3:?folder}"; tar -C "$3" -xzf "${2:?file}"
    E2E_FAULTS=1 NEXT_STANDALONE_DIR="$3" LOCAL_STORAGE_DIR="${LOCAL_STORAGE_DIR:-$PWD/.local-storage}" ENV_FILE="$PWD/.env.local" PORT=3000 DEPLOY_VERSION="${GITHUB_SHA:-local}" \
      nohup node --no-warnings scripts/vps-server.mjs > "$LOG" 2>&1 < /dev/null &
    echo $! > "$LOG.pid"
    for _ in $(seq 1 120); do curl -sf -o /dev/null http://localhost:3000/healthz && exit 0; sleep 1; done
    echo "the site did not answer on :3000 in two minutes" >&2; tail -n 60 "$LOG" >&2; exit 1 ;;
  *) echo "usage: $0 build <site.tgz> | start <site.tgz> <folder>" >&2; exit 2 ;;
esac
