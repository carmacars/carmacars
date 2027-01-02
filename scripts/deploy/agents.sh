#!/usr/bin/env bash
# REQ-1148: the role agents (office-agent/, REQ-781/856/1071) run on the company's server as a container, not on an office PC.
# Run by the deploy-vps job (install) and by .github/workflows/agents.yml. Nothing here needs the owner's laptop.
#   agents.sh install    the runner's files to the server, its image built, the container started once the Anthropic key is there
#                        (idempotent). CARMA_ANTHROPIC_KEY (the repository secret) is written to the server when set; when it is
#                        not set the key already on the server is kept. A role with no site key yet gets one, made ON the server
#                        (it never leaves it); the keys of the other roles stay as they are.
#   agents.sh keys       new site keys for every agent account (Admin > Agents "Set up all agents", done on the server): the
#                        earlier "office agent" keys are revoked, so an old office PC runner stops at once
#   agents.sh status     container state, the month's spend ledger, which keys are set (never their values), the last log lines
#   agents.sh academy    each agent takes the quiz of its role's academy path (needed before a role can be switched on)
#   agents.sh once       each role signs in and takes one waiting item (the live test)
#   agents.sh stop       the container stopped and kept stopped across deploys until install (Admin > Agents switches single roles off)
# Environment: VPS_SSH_KEY (as web-vps.sh); CARMA_ANTHROPIC_KEY optional (install only). Never echo a secret value.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
say() { echo "[agents] $*"; }
die() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error title=agents::$*"; else echo "ERROR: $*"; fi; exit 1; }
# shellcheck source=vps.sh
. "$HERE/vps.sh"
SRC="$ROOT/office-agent"
APP=/opt/carmacars/agents
ST=/var/lib/carmacars-agents
ROLES="$(node -e "console.log(Object.keys(require('$SRC/roles.json')).join(' '))")"


install_agents() {
  local t="/tmp/carmacars-agents-$$-$RANDOM"
  vps_ssh "rm -rf $t && install -d -m 700 $t $t/briefs"
  vps_scp "$ROOT/infra/vps/agents/Dockerfile" "$ROOT/infra/vps/agents/docker-compose.yml" "$ROOT/infra/vps/agents/make-keys.sh" "$ROOT/infra/vps/agents/.dockerignore" "$SRC/package.json" "$SRC/package-lock.json" \
    "$SRC/agent.mjs" "$SRC/mcp-relay.mjs" "$SRC/plain-words.mjs" "$SRC/free-words.mjs" "$SRC/review.mjs" "$SRC/business.json" "$SRC/sdk-runner.mjs" "$SRC/guardrails.mjs" "$SRC/roles.json" "$t/"
  vps_scp "$SRC"/briefs/*.md "$t/briefs/"
  # the Anthropic key goes over stdin into a root-only file, never on a command line
  local k="${CARMA_ANTHROPIC_KEY:-}"; k="${k//[$'\r\n ']/}"
  if [ -n "$k" ]; then
    printf 'CARMA_ANTHROPIC_KEY=%s\n' "$k" | vps_ssh "umask 077 && cat > $t/anthropic.env"
  fi
  # REQ-1217/1230: the browser's secret values (the 407 ETR sign-in; no card: agent paying waits for hard limits in code),
  # over stdin into a root-only file, moved to the state folder below. The agent types only the names; the browser fills in
  # the values, which the model never sees. Written only when the 407 sign-in is set (a run without secrets keeps the file).
  if [ -n "${CARMA_407_USER:-}" ] && [ -n "${CARMA_407_PASSWORD:-}" ]; then
    local sec="" n v q
    for n in CARMA_407_USER CARMA_407_PASSWORD; do
      v="${!n:-}"; v="${v//[$'\r\n']/}"
      # dotenv quoting (Playwright --secrets): single quotes keep # and spaces as they are; a value with a single quote in double quotes
      if [[ "$v" == *"'"* ]]; then q='"'; else q="'"; fi
      [ -n "$v" ] && sec+="$n=$q$v$q"$'\n'
    done
    printf '%s' "$sec" | vps_ssh "umask 077 && cat > $t/browser-secrets.env"
  fi
  vps_ssh "sudo ROLES='$ROLES' AGENTS_START=${AGENTS_START:-0} bash -s" <<REMOTE
set -euo pipefail
trap 'rm -rf $t' EXIT
install -d -m 755 $APP $APP/briefs
install -m 755 $t/make-keys.sh $APP/make-keys.sh
install -d -m 700 -o 1000 -g 1000 $ST
changed=0
for f in .dockerignore Dockerfile docker-compose.yml package.json package-lock.json agent.mjs mcp-relay.mjs plain-words.mjs free-words.mjs review.mjs business.json sdk-runner.mjs guardrails.mjs roles.json; do
  cmp -s $t/\$f $APP/\$f || { install -m 644 $t/\$f $APP/\$f; changed=1; }
done
for f in $t/briefs/*.md; do b=\$(basename \$f); cmp -s \$f $APP/briefs/\$b || { install -m 644 \$f $APP/briefs/\$b; changed=1; }; done
touch $APP/agents.env; chmod 600 $APP/agents.env
if [ -f $t/anthropic.env ] && grep -q '^CARMA_ANTHROPIC_KEY=.' $t/anthropic.env; then
  if ! grep -qxF "\$(grep '^CARMA_ANTHROPIC_KEY=' $t/anthropic.env)" $APP/agents.env; then
    { grep -v '^CARMA_ANTHROPIC_KEY=' $APP/agents.env || true; cat $t/anthropic.env; } > $APP/agents.env.new
    install -m 600 $APP/agents.env.new $APP/agents.env; rm -f $APP/agents.env.new; changed=1
    echo "[agents] Anthropic key updated on the server"
  fi
fi
for kv in CARMA_SITE=https://carmacars.ca; do
  grep -q "^\${kv%%=*}=" $APP/agents.env || { echo "\$kv" >> $APP/agents.env; changed=1; }
done
# REQ-1276 (owner Dec 22: "the agents have to last a month with the \$200"): these are set on every install, not only when absent
# CARMA_DAY_USD: one day with another limit (owner Dec 26 2026: raised for today); it counts for that date only
for kv in CARMA_CREDIT_USD=200 CARMA_PAUSE_PERCENT=95 CARMA_DAILY_USD=6 CARMA_DAY_USD=2026-12-26:15; do
  grep -qxF "\$kv" $APP/agents.env || { { grep -v "^\${kv%%=*}=" $APP/agents.env || true; echo "\$kv"; } > $APP/agents.env.new; install -m 600 $APP/agents.env.new $APP/agents.env; rm -f $APP/agents.env.new; changed=1; }
done
# REQ-1330: a role that has no key yet (all of them the first time, a new role later) gets one; the other roles keep theirs
missing=""
for r in \$ROLES; do grep -q "^CARMA_KEY_\${r^^}=." $APP/agents.env || missing="\$missing \$r"; done
if [ -n "\$missing" ]; then APP=$APP ROLES="\${missing# }" $APP/make-keys.sh; changed=1; fi
if [ -f $t/browser-secrets.env ]; then
  cmp -s $t/browser-secrets.env $ST/browser-secrets.env || { install -m 600 -o 1000 -g 1000 $t/browser-secrets.env $ST/browser-secrets.env; changed=1; }
fi
rm -rf $t
cd $APP
if ! grep -q '^CARMA_ANTHROPIC_KEY=.' agents.env; then
  docker compose build -q 2>&1 | tail -3 || true
  echo "[agents] installed, NOT started: no Anthropic key yet (repository secret CARMA_ANTHROPIC_KEY, then run agents.yml install)"
  exit 0
fi
if [ -f $APP/stopped ]; then
  echo "[agents] stopped by hand (agents.yml stop): not started. agents.yml install starts it again"
  [ "\$AGENTS_START" = 1 ] || exit 0
  rm -f $APP/stopped
fi
if [ "\$changed" = 1 ] || [ "\$(docker inspect -f '{{.State.Status}}' carmacars-agents 2>/dev/null)" != running ]; then
  docker compose up -d --build 2>&1 | tail -5
  # Jan 2 2027: a missing file made the runner stop and start again all the time, and the deploy still said "started"
  sleep 15
  s="\$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' carmacars-agents 2>/dev/null || echo none)"
  if [ "\$s" != "running 0" ]; then
    docker logs --tail 12 carmacars-agents 2>&1 | grep -E "Error|ERR_" | head -4 || true
    echo "[agents] the runner does NOT stay up: \$s"; exit 1
  fi
  echo "[agents] runner started and still up after 15 seconds"
else
  echo "[agents] runner already running the same files"
fi
REMOTE
}

keys() {
  vps_ssh "sudo ROLES='$ROLES' bash -s" <<REMOTE
set -euo pipefail
[ -x $APP/make-keys.sh ] || { echo "[agents] not installed yet: run install first"; exit 1; }
APP=$APP ROLES="\$ROLES" $APP/make-keys.sh
if docker ps --format '{{.Names}}' | grep -qx carmacars-agents; then cd $APP && docker compose up -d --force-recreate 2>&1 | tail -2; fi
REMOTE
}

status() {
  vps_ssh "sudo bash -s" <<REMOTE
if [ ! -d $APP ]; then echo "not installed"; exit 0; fi
echo "keys set: \$(sed -n 's/^\(CARMA_[A-Z_]*\)=.\+/\1/p' $APP/agents.env | tr '\n' ' ')"
echo "ledger: \$(cat $ST/spend.json 2>/dev/null || echo 'no run yet')"
docker ps -a --format 'container: {{.Names}} {{.Status}}' | grep carmacars-agents || echo "container: not created"
docker logs --tail 40 carmacars-agents 2>&1 | sed 's/cc_live_[A-Za-z0-9_-]*/cc_live_(hidden)/g; s/sk-ant-[A-Za-z0-9_-]*/sk-ant-(hidden)/g; s/ \(takes\|handed back\) \(AG-[0-9]*\).*/ \1 \2/' || true
echo "connector relay errors (last 10):"; tail -n 10 $ST/relay.log 2>/dev/null || echo "  none"
REMOTE
}

oneoff() {
  local flag="$1"
  vps_ssh "sudo bash -s" <<REMOTE
set -euo pipefail
cd $APP
grep -q '^CARMA_ANTHROPIC_KEY=.' agents.env || { echo "[agents] no Anthropic key on the server yet"; exit 1; }
was=0; docker ps --format '{{.Names}}' | grep -qx carmacars-agents && { was=1; docker compose stop 2>&1 | tail -1; }
trap '[ \$was = 1 ] && docker compose start 2>&1 | tail -1' EXIT
docker compose run --rm --no-deps -T agents node agent.mjs $flag 2>&1 | sed 's/cc_live_[A-Za-z0-9_-]*/cc_live_(hidden)/g; s/sk-ant-[A-Za-z0-9_-]*/sk-ant-(hidden)/g; s/ \(takes\|handed back\) \(AG-[0-9]*\).*/ \1 \2/'
REMOTE
}

cmd="${1:-}"; shift || true
case "$cmd" in
  install) AGENTS_START="${AGENTS_START:-1}" install_agents ;;
  keys) keys ;;
  status) status ;;
  academy) oneoff --academy ;;
  once) oneoff --once ;;
  stop) vps_ssh "sudo sh -c 'cd $APP 2>/dev/null && touch stopped && docker compose stop 2>&1 | tail -2 || echo not installed'" ;;
  *) die "usage: agents.sh install | keys | status | academy | once | stop" ;;
esac
