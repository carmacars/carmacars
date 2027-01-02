#!/usr/bin/env bash
# REQ-1042: the server posts release updates to the "CarmaCars Team" WhatsApp group (infra/vps/wa-relay), run by the deploy-vps
# job and by .github/workflows/wa-relay.yml. Nothing here needs the owner's laptop or Chrome.
#   wa-relay.sh install           the poster's files to the server, its image built, the container started (idempotent)
#   wa-relay.sh announce          the updates not yet posted (docs/changes "## For staff", dated WA_ANNOUNCE_SINCE or later,
#                                 default 2026-12-12) put in the poster's outbox, with lines that ship later the same day; a failure
#                                 here never fails a deploy
#   wa-relay.sh pair <phone>      link the CarmaCars Business number: prints an 8-letter code to type in WhatsApp Business >
#                                 Linked devices > Link with phone number (waits up to 10 minutes)
#   wa-relay.sh status            what the poster is doing, and how many posts wait, were sent, failed
#   wa-relay.sh keep-newest       before a first link after a long wait: of the waiting updates only the newest is left to post; the
#                                 older ones move to sent/ (kept there, never deleted), so the group does not get them all at once
#   wa-relay.sh post <text>       one post now (a test line)
# Environment: VPS_SSH_KEY (as web-vps.sh). The number is typed when pairing; it is not kept in the repository.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
say() { echo "[wa-relay] $*"; }
warn() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::warning title=wa-relay::$*"; else echo "WARNING: $*"; fi; }
die() { if [ -n "${GITHUB_ACTIONS:-}" ]; then echo "::error title=wa-relay::$*"; else echo "ERROR: $*"; fi; exit 1; }
# shellcheck source=vps.sh
. "$HERE/vps.sh"
SRC="$ROOT/infra/vps/wa-relay"
ST=/var/lib/carmacars-wa
APP=/opt/carmacars/wa-relay

install_relay() {
  local t="/tmp/carmacars-wa-install"
  vps_ssh "rm -rf $t && install -d -m 700 $t"
  vps_scp "$SRC/Dockerfile" "$SRC/docker-compose.yml" "$SRC/package.json" "$SRC/relay.mjs" "$SRC/compose.mjs" "$t/"
  vps_ssh "sudo bash -s" <<REMOTE
set -euo pipefail
install -d -m 755 $APP
install -d -m 700 -o 1000 -g 1000 $ST $ST/outbox $ST/sent $ST/failed $ST/auth
changed=0
for f in Dockerfile docker-compose.yml package.json relay.mjs compose.mjs; do
  cmp -s $t/\$f $APP/\$f || { install -m 644 $t/\$f $APP/\$f; changed=1; }
done
# REQ-890: the token the poster sends to the site with staff photos, derived on the server from the site's own LINK_SIGNING_KEY
# (web/src/server/job-auth.ts waRelayToken); without the key the poster still posts updates but reads nothing
key="\$( set +x; . /opt/carmacars/web/web.env 2>/dev/null; printf %s "\${LINK_SIGNING_KEY:-}" )"
{ echo "WA_SITE_URL=https://carmacars.ca"
  [ -z "\$key" ] || echo "WA_RELAY_TOKEN=\$(printf %s carmacars-wa-relay-v1 | openssl dgst -sha256 -hmac "\$key" | awk '{print \$NF}')"
} > $t/relay.env
[ -n "\$key" ] || echo "[wa-relay] the site's LINK_SIGNING_KEY is not on the server yet: the poster will not read staff photos"
cmp -s $t/relay.env $APP/relay.env || { install -m 600 $t/relay.env $APP/relay.env; changed=1; }
rm -rf $t
cd $APP
if [ "\$changed" = 1 ] || ! docker ps --format '{{.Names}}' | grep -qx carmacars-wa-relay; then
  docker compose up -d --build 2>&1 | tail -5
  echo "[wa-relay] poster started"
else
  echo "[wa-relay] poster already running the same files"
fi
REMOTE
}

announce() {
  local since="${WA_ANNOUNCE_SINCE:-2026-12-12}" posts n=0 stage
  posts="$(vps_ssh "sudo sh -c 'cd $ST || exit 1; grep -H \"\" outbox/u*.json sent/u*.json failed/u*.json 2>/dev/null; true'")" || { warn "the server's outbox could not be read: no update was posted this time"; return 0; }
  stage="$(mktemp -d)"
  printf '%s\n' "$posts" > "$stage/posts"
  ANNOUNCE_SINCE="$since" ANNOUNCE_OUT="$stage" node --input-type=module -e "
    import { readFileSync, writeFileSync } from 'node:fs';
    import { owed, postsFrom } from '$SRC/compose.mjs';
    const data = JSON.parse(readFileSync('$ROOT/web/src/generated/whats-new.json', 'utf8'));
    const todo = owed(data, process.env.ANNOUNCE_SINCE, postsFrom(readFileSync(process.env.ANNOUNCE_OUT + '/posts', 'utf8')));
    for (const m of todo) writeFileSync(process.env.ANNOUNCE_OUT + '/' + m.id + '.json', JSON.stringify(m) + '\n');
    console.log(todo.length);
  " > "$stage/count"
  n="$(cat "$stage/count")"; rm -f "$stage/count" "$stage/posts"
  if [ "$n" = 0 ]; then say "nothing new to post (since $since)"; rm -rf "$stage"; return 0; fi
  local t="/tmp/carmacars-wa-outbox"
  vps_ssh "rm -rf $t && install -d -m 700 $t" && vps_scp "$stage"/*.json "$t/" \
    && vps_ssh "sudo sh -c 'install -m 600 -o 1000 -g 1000 $t/*.json $ST/outbox/ && rm -rf $t'" \
    || { warn "the updates could not be handed to the poster: run wa-relay.yml (announce) again"; rm -rf "$stage"; return 0; }
  rm -rf "$stage"
  say "$n update(s) handed to the poster: $(grep -c . <<<"$posts" || true) were already there"
}

status() {
  local out
  out="$(vps_ssh "sudo sh -c 'if [ ! -d $ST ]; then echo not installed; exit 0; fi; cat $ST/status.json 2>/dev/null; for d in outbox sent failed; do echo \"\$d: \$(ls $ST/\$d 2>/dev/null | wc -l)\"; done; docker ps --format \"container: {{.Names}} {{.Status}}\" | grep wa-relay || echo container: not running'")"
  sed -E 's/"(code|qr)":"[^"]*"/"\1":"(hidden)"/' <<<"$out"
  # why it does not link: the time, state and error words of the last lines. The run's log is public, so every digit run of 5 or more and every mail-like word is hidden
  echo "last lines:"
  vps_ssh "sudo docker logs --tail 60 carmacars-wa-relay 2>&1 || true" \
    | while IFS= read -r l; do if [[ "$l" == "{"* ]]; then jq -r '"\((.time // 0) / 1000 | floor | todate) \(.msg // "") \(.err.message // .error.message // "")"' <<<"$l" 2>/dev/null || true; elif [[ "$l" =~ ^20[0-9-]+T[0-9:.]+Z\ status ]]; then echo "$l"; fi; done \
    | sed -E 's/[^ ]+@[^ ]+/(hidden)/g; s/[0-9]{5,}/(hidden)/g' | cut -c1-200 | tail -40
}

# The picture never stands in the run's public log: each one is encrypted for the one browser page that shows it. PAGE_KEY is that page's public key
# (P-256, base64 DER). The lines "qr-sealed: <iv> <part>/<parts> <text>" make "<rows>,<one-time public key>,<picture>": the rows of 0 and 1
# after each other, packed in bytes, AES-256-CBC, the key is the SHA-256 of the shared secret (ECDH).
qr_ready() {
  command -v qrencode > /dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq qrencode; } > /dev/null 2>&1 || die "qrencode could not be installed"
  PAGE_PEM="$(mktemp)"; base64 -d <<<"${PAGE_KEY:-}" 2>/dev/null | openssl pkey -pubin -inform DER -out "$PAGE_PEM" 2>/dev/null || die "pair-qr needs page_key: the key of the page that shows the picture"
}
qr_line() {
  local rows key iv once bits all n i; once="$(mktemp)"
  rows="$(qrencode -l L -m 0 -t ASCII "$1" | sed 's/\(.\)\1/\1/g; s/#/1/g; s/ /0/g')"
  openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -out "$once" 2>/dev/null
  key="$(openssl pkeyutl -derive -inkey "$once" -peerkey "$PAGE_PEM" | openssl dgst -sha256 -r | cut -d' ' -f1)"; iv="$(openssl rand -hex 16)"
  bits="$(tr -d '\n' <<<"$rows")"; while [ $(( ${#bits} % 8 )) != 0 ]; do bits+=0; done
  all="$(wc -l <<<"$rows"),$(openssl pkey -in "$once" -pubout -outform DER | base64 -w0),$(fold -w8 <<<"$bits" | while read -r b; do printf "\\x$(printf %02x "$((2#$b))")"; done | openssl enc -aes-256-cbc -K "$key" -iv "$iv" | base64 -w0)"
  n=$(( (${#all} + 399) / 400 ))   # GitHub cuts a long line of a running job
  for (( i = 0; i < n; i++ )); do echo "qr-sealed: $iv $((i + 1))/$n ${all:i*400:400}"; done
  rm -f "$once"
}
# The page: scripts/deploy/wa-qr-page.js. It is tried out without WhatsApp and the server: three made-up pictures
qr_test() { qr_ready; local i; for i in 1 2 3; do qr_line "https://carmacars.ca/test-picture-$i#$(printf 'x%.0s' $(seq 1 210))"; sleep 15; done; }

pair() {
  local phone="${1//[^0-9]/}" how="${2:-code}" ask qr lastqr=""
  ask="$phone"; [ "$how" != qr ] || { ask="qr $phone"; qr_ready; }
  [[ "$phone" =~ ^[0-9]{10,15}$ ]] || die "pair needs the CarmaCars WhatsApp number with its country code, digits only (for example 1XXXXXXXXXX)"
  # the number of an earlier try goes first: a poster that asks with it and is refused deletes the new number too (most likely Jan 1, 8:42 pm: no code, no reason)
  vps_ssh "sudo rm -f $ST/pair-phone"
  install_relay
  vps_ssh "sudo sh -c 'printf %s \"$ask\" > $ST/pair-phone && chown 1000:1000 $ST/pair-phone && rm -f $ST/status.json && docker restart carmacars-wa-relay > /dev/null'"
  [ "$how" = qr ] && say "In WhatsApp Business on the CarmaCars phone: Settings > Linked devices > Link a device, then scan the picture." || say "In WhatsApp Business on the CarmaCars phone: Settings > Linked devices > Link a device > Link with phone number instead, then type the code below."
  local i last="" said="" st code state note
  for i in $(seq 1 200); do
    sleep 3
    st="$(vps_ssh "sudo cat $ST/status.json 2>/dev/null || true")"
    state="$(jq -r '.state // empty' <<<"$st" 2>/dev/null || true)"; code="$(jq -r '.code // empty' <<<"$st" 2>/dev/null || true)"
    if [ "$state" = connected ]; then say "linked: the poster is connected and found the group"; return 0; fi
    if grep -q rate-overlimit <<<"$st"; then die "WhatsApp is refusing new pairing codes for now (rate-overlimit): wait a few hours, then run pair ONCE"; fi
    if grep -q bad-request <<<"$st"; then die "WhatsApp refused to make a code (bad-request): the poster's request is wrong, trying again does not help"; fi
    if [ "$state" = group_missing ]; then die "linked, but the number is in no group named exactly \"${WA_GROUP_NAME:-CarmaCars Team}\""; fi
    note="$(jq -r '.note // empty' <<<"$st" 2>/dev/null | sed -E 's/[0-9]{5,}/(hidden)/g' || true)"
    if [ -n "$note" ] && [ "$note" != "$said" ]; then said="$note"; say "the poster says: $note"; fi
    if [ "$note" = "run wa-relay.sh pair" ]; then die "the poster has no number to link: nothing was asked of WhatsApp"; fi
    qr="$(jq -r '.qr // empty' <<<"$st" 2>/dev/null || true)"
    if [ -n "$qr" ] && [ "$qr" != "$lastqr" ]; then lastqr="$qr"; qr_line "$qr"; fi
    if [ -n "$code" ] && [ "$code" != "$last" ]; then last="$code"; echo "::notice title=wa-relay pairing code::$code"; say "pairing code: $code"; fi
  done
  die "not linked after 10 minutes: run the pair action again"
}

keep_newest() {
  vps_ssh "sudo bash -s" <<REMOTE
set -euo pipefail
cd $ST/outbox
newest="\$(ls u*.json 2>/dev/null | sort | tail -n 1)"
n=0
for f in *.json; do
  [ -e "\$f" ] && [ "\$f" != "\$newest" ] || continue
  mv -n "\$f" ../sent/ && n=\$((n + 1))
done
echo "[wa-relay] waiting: \${newest:-nothing}; \$n older kept in sent/, not posted"
REMOTE
}

post() {
  local text="${1:-}" id; [ -n "$text" ] || die "post needs the text"
  id="t$(date -u +%Y%m%d%H%M%S)"
  local f; f="$(mktemp)"; node -e "console.log(JSON.stringify({id:process.argv[1],text:process.argv[2]}))" "$id" "$text" > "$f"
  vps_scp "$f" "/tmp/$id.json"; rm -f "$f"
  vps_ssh "sudo sh -c 'install -m 600 -o 1000 -g 1000 /tmp/$id.json $ST/outbox/$id.json && rm -f /tmp/$id.json'"
  say "queued $id; the poster sends it within a minute (status shows sent: +1)"
}

cmd="${1:-}"; shift || true
case "$cmd" in
  install) install_relay ;;
  announce) install_relay; announce ;;
  pair) pair "${1:-}" ;;
  pair-qr) pair "${1:-}" qr ;;
  qr-test) qr_test ;;
  status) status ;;
  keep-newest) keep_newest ;;
  post) post "${1:-}" ;;
  *) die "usage: wa-relay.sh install | announce | pair <phone> | pair-qr <phone> | qr-test | status | keep-newest | post <text>" ;;
esac
