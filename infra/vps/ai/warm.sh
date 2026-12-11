#!/usr/bin/env bash
# Run on the server in the background by a deploy (scripts/deploy/web-vps-remote.sh ai_local), never waited for, at low
# priority. Starts the OCR container (REQ-835) and, once, removes what REQ-836 retired: the local language and vision
# models (carmacars-llm, Ollama) and the speech model (carmacars-stt, whisper), with their volumes and images, so their
# 7.5 GB of memory and their disk go back to the site and the database. The state goes to /opt/carmacars/ai/state (ocr=).
set -uo pipefail
A=/opt/carmacars/ai
# shellcheck source=models.env
. "$A/models.env"
state() { # key value
  touch "$A/state"; grep -v "^$1=" "$A/state" > "$A/state.tmp" 2>/dev/null || true; echo "$1=$2" >> "$A/state.tmp"; mv "$A/state.tmp" "$A/state"
}
dca() { docker compose --project-directory "$A" --env-file "$A/models.env" -f "$A/docker-compose.yml" "$@"; }
log() { echo "[ai-warm $(date -u +%H:%M:%S)] $*"; }

# REQ-836: the retired local models (idempotent: nothing to do once they are gone)
for c in carmacars-llm carmacars-stt; do
  if docker inspect "$c" > /dev/null 2>&1; then log "removing $c (REQ-836: the paid API answers)"; docker rm -f "$c" > /dev/null 2>&1 || true; fi
done
for v in carmacars-ai_llm-models carmacars-ai_stt-models; do docker volume rm "$v" > /dev/null 2>&1 && log "removed volume $v"; done
docker image ls --format '{{.Repository}}:{{.Tag}}' 2>/dev/null | grep -E '^(ollama/ollama|carmacars-stt):' | while read -r i; do
  docker image rm "$i" > /dev/null 2>&1 && log "removed image $i"
done
grep -vE '^(text|vision|speech)=' "$A/state" > "$A/state.tmp" 2>/dev/null && mv "$A/state.tmp" "$A/state" || true

if ! docker image inspect "carmacars-ocr:${OCR_VERSION:-1}" > /dev/null 2>&1; then
  state ocr "waiting: the next deploy sends the OCR image (built on the runner)"; exit 0
fi
dca up -d --remove-orphans ocr > /dev/null 2>&1 || { state ocr "failed: carmacars-ocr did not start"; exit 0; }
state ocr ready; log "ocr ready"
