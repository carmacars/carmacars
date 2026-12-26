#!/usr/bin/env bash
# Release 42: the server's side of scripts/deploy/web-vps.sh (run there as root). @TAG@ and @CRON@ are filled in by
# web-vps.sh ship; the files it copied are next to this script.
#   deploy    the image loaded, /opt/carmacars/web installed, the container started and healthy, then Caddy's site file
#   rollback  the image that ran before the last deploy
#   switch    no new image: the running one restarted with the cron setting asked for, and Caddy reloaded so it asks
#             for the certificates of hostnames whose DNS has just moved here (the DNS switch, in a minute or two)
# The Supabase stack is touched in one way only: the first run gives its Caddy the folder of site files (the container
# is recreated once, a few seconds), and only when that mount is the whole difference to the server's compose file.
set -euo pipefail
T="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
W=/opt/carmacars/web
S=/opt/carmacars/supabase
TAG="@TAG@"
CRON="@CRON@"
say() { echo "[web-vps] $*"; }
# --profile swap: web-next (REQ-834) is part of the project, so --remove-orphans never takes it for an orphan; every
# "up" below names its service, so it starts only when swap_in asks for it
dcw() { docker compose --project-directory "$W" -f "$W/docker-compose.yml" --profile swap "$@"; }

healthy() { # [container]
  local c="${1:-carmacars-web}" i st=none
  for i in $(seq 1 60); do
    st=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$c" 2>/dev/null || echo none)
    [ "$st" = healthy ] && return 0
    sleep 3
  done
  say "$c is $st after 3 minutes; its last lines:"; docker logs --tail 60 "$c" 2>&1 | sed 's/^/  /' || true
  return 1
}

# REQ-834 (zero server errors through a deploy, Dec 12): before carmacars-web is recreated, the new build starts next to
# it as carmacars-web-next (cron off) and must be healthy; Caddy (site.caddy, lb_policy first) sends traffic to it while
# carmacars-web stops (its requests in flight finish first) and starts again, and to carmacars-web once it answers. Then
# web-next stops the same way. Without a healthy live site or the memory for a second one, it is a plain restart (Caddy
# holds requests up to 30 s, as before).
SWAP_MIN_MB="${SWAP_MIN_MB:-3500}"
swap_in() {
  local live avail
  [ "${site_ok:-1}" = 1 ] || { say "swap: Caddy does not know carmacars-web-next yet: plain restart"; return 1; }
  live=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' carmacars-web 2>/dev/null || true)
  [ "$live" = healthy ] || { say "swap: the live site is not healthy ($live): plain restart"; return 1; }
  avail=$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)
  [ "${avail:-0}" -ge "$SWAP_MIN_MB" ] || { say "swap: only ${avail} MB free (needs $SWAP_MIN_MB): plain restart"; return 1; }
  dcw up -d --force-recreate --no-deps web-next > /dev/null 2>&1 || { say "swap: carmacars-web-next did not start: plain restart"; swap_out; return 1; }
  healthy carmacars-web-next || { say "swap: carmacars-web-next is not healthy: plain restart"; swap_out; return 1; }
  say "swap: carmacars-web-next ($1) answers next to the live site"
}
# also clears a web-next left behind by a deploy that was cut off (the swap profile keeps it out of --remove-orphans)
swap_out() {
  docker inspect carmacars-web-next > /dev/null 2>&1 || return 0
  dcw stop -t 30 web-next > /dev/null 2>&1 || true
  dcw rm -f web-next > /dev/null 2>&1 || docker rm -f carmacars-web-next > /dev/null 2>&1 || true
  say "swap: carmacars-web-next stopped"
}

# r48 O (3080): the background remover for the cutouts of the decorative sections. Its image is built here from the files the
# deploy sent (infra/vps/web/rembg), once for each content (the tag); the site does not need it (the sections keep their photos
# and the cutout job skips), so nothing here ever fails the deploy: a build or a start that fails is a warning.
rembg_up() {
  local tag
  if [ -f "$W/rembg/Dockerfile" ]; then
    tag=$(cat "$W/rembg/Dockerfile" "$W/rembg/server.py" "$W/rembg/plates.py" | sha256sum | cut -c1-12)
    # r50 hotfix2: never built here; the deploy builds it on the runner and sends it when this server lacks it
    if ! docker image inspect "carmacars-rembg:$tag" > /dev/null 2>&1; then
      [ -s "$T/rembg-image.tgz" ] && gunzip -c "$T/rembg-image.tgz" | docker load > /dev/null
      docker image inspect "carmacars-rembg:$tag" > /dev/null 2>&1 || { say "WARNING: no carmacars-rembg:$tag image was sent; the sections keep their photos"; return 0; }
      say "carmacars-rembg:$tag loaded (built on the runner)"
    fi
    echo "$tag" > "$W/rembg.tag"; sed -i '/^REMBG_IMAGE_TAG=/d' "$W/.env"; printf 'REMBG_IMAGE_TAG=%s\n' "$tag" >> "$W/.env"
    docker images carmacars-rembg --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | awk -F'\t' 'NR>2 {print $2}' | xargs -r -I{} docker rmi "carmacars-rembg:{}" > /dev/null 2>&1 || true
  fi
  dcw up -d rembg > /dev/null 2>&1 && say "the background remover is running" || say "WARNING: the background remover did not start; the sections keep their photos"
  return 0
}

# REQ-561 (Dec 4): the staff pool, a second PostgREST next to the site (docker-compose.yml rest-staff). Its settings are the
# Supabase stack's own PostgREST's (the database address, the keys it checks tokens with), copied from the running
# supabase-rest into rest-staff.env (mode 600); its pool size is in the compose file. The site uses it only once it is
# ready (DB_STAFF_REST_URL in web.env), else everything stays on the public API: nothing here fails the deploy.
# REQ-1059: the site's own API address (DB_REST_URL), or none (the public API)
rest_web_url() {
  if [ -n "$1" ]; then printf "DB_REST_URL='%s'\n" "$1" >> "$W/web.env"; say "own API: on (${1#http://})"
  else say "own API: off (no PostgREST on the Docker network); the site uses the public API"; fi
}
pg_ready() { local i; for i in $(seq 1 20); do docker exec "$1" postgrest --ready > /dev/null 2>&1 && return 0; sleep 3; done; return 1; }

rest_staff_up() {
  sed -i '/^DB_STAFF_REST_URL=/d; /^DB_REST_URL=/d' "$W/web.env"
  # REQ-1059 (Dec 19): the site's other database calls go to the stack's PostgREST on the Docker network, past Caddy, whose
  # reload during this deploy reset the site's open connections ("fetch failed", 4z17). When it does not answer, the
  # site keeps using the public API (web/src/lib/db/postgrest.ts directRest).
  # REQ-1059 (Dec 22): its own pool (carmacars-rest-web) once the settings are copied below, so clients of the public API
  # can never hold the connections a page render needs; supabase-rest until then (rest_web_url)
  local own=''
  if [ "$(docker inspect -f '{{.State.Running}}' supabase-rest 2>/dev/null)" = true ]; then own='http://supabase-rest:3000'; fi
  # the compose file names rest-staff.env: it must exist (empty when off) or no service of the file starts
  [ -f "$W/rest-staff.env" ] || (umask 077; : > "$W/rest-staff.env")
  local envs
  envs=$(docker inspect supabase-rest --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null \
    | grep -E '^PGRST_(DB_URI|DB_SCHEMAS|DB_MAX_ROWS|DB_EXTRA_SEARCH_PATH|DB_ANON_ROLE|JWT_SECRET|DB_USE_LEGACY_GUCS|APP_SETTINGS_JWT_EXP)=' || true)
  if ! grep -q '^PGRST_DB_URI=' <<<"$envs" || ! grep -q '^PGRST_JWT_SECRET=' <<<"$envs"; then say "staff pool: off (supabase-rest's settings could not be read)"; rest_web_url "$own"; return 0; fi
  if grep -q "'" <<<"$envs"; then say "staff pool: off (a setting holds a quote)"; rest_web_url "$own"; return 0; fi
  (umask 077; sed -E "s/^([A-Z_]+)=(.*)$/\1='\2'/" <<<"$envs" > "$W/rest-staff.env")
  if dcw up -d rest-web > /dev/null 2>&1 && pg_ready carmacars-rest-web; then own='http://carmacars-rest-web:3000'
  else say "WARNING: site pool: carmacars-rest-web not ready; the site's calls use supabase-rest"; fi
  rest_web_url "$own"
  dcw up -d rest-staff > /dev/null 2>&1 || { say "WARNING: staff pool: did not start; staff calls use the public API"; return 0; }
  local i
  for i in $(seq 1 20); do
    if docker exec carmacars-rest-staff postgrest --ready > /dev/null 2>&1; then
      printf "DB_STAFF_REST_URL='http://carmacars-rest-staff:3000'\n" >> "$W/web.env"
      say "staff pool: on (carmacars-rest-staff)"; return 0
    fi
    sleep 3
  done
  say "WARNING: staff pool: not ready after a minute; staff calls use the public API"
  return 0
}

start() { # tag
  local cron
  cron=$(grep -s '^CRON_ENABLED=' "$W/.env" | cut -d= -f2 || true)
  case "$CRON" in on) cron=1 ;; off) cron=0 ;; esac
  printf 'WEB_IMAGE_TAG=%s\nCRON_ENABLED=%s\n' "$1" "${cron:-0}" > "$W/.env"
  if [ -s "$W/rembg.tag" ]; then printf 'REMBG_IMAGE_TAG=%s\n' "$(cat "$W/rembg.tag")" >> "$W/.env"; fi
  swap_in "$1" || true
  dcw up -d --remove-orphans web || { swap_out; return 1; }
  healthy || { swap_out; return 1; }
  swap_out
  rembg_up
  say "running carmacars-web:$1 (cron $( [ "${cron:-0}" = 1 ] && echo on || echo off ))"
}

# r48 O: the site finds the background remover by its container name on the Docker network (not a secret: always written)
rembg_env() {
  grep -q '^REMBG_URL=' "$W/web.env" || echo "REMBG_URL='http://carmacars-rembg:7000'" >> "$W/web.env"
  if [ -f "$T/rembg.tgz" ]; then rm -rf "$W/rembg"; install -d -m 755 "$W/rembg"; tar -C "$W/rembg" -xzf "$T/rembg.tgz"; fi
}

# r48 (migration 2980): the site's LISTEN for queued texts and emails (web/src/lib/platform/db-listen.ts) logs in as
# carmacars_listen, a role that may connect and listen and nothing else. Its password is made here once and kept
# ($W/listen.pw, mode 600); the address is added to web.env. No role yet (the migration not applied): no listen, the
# minute tick sends as before.
listen_env() {
  local pw has
  has=$(docker exec supabase-db psql -U supabase_admin -d postgres -XAtq -c "select 1 from pg_roles where rolname = 'carmacars_listen'" 2>/dev/null || true)
  if [ "$has" != 1 ]; then say "listen: off (the database has no carmacars_listen role yet)"; return 0; fi
  [ -s "$W/listen.pw" ] || (umask 077; openssl rand -hex 24 > "$W/listen.pw")
  pw=$(tr -dc 'a-f0-9' < "$W/listen.pw")
  docker exec -i supabase-db psql -U supabase_admin -d postgres -XAtq -v ON_ERROR_STOP=1 > /dev/null <<SQL || { say "listen: off (the password was not set)"; return 0; }
alter role carmacars_listen with login password '$pw';
SQL
  printf "DATABASE_LISTEN_URL='postgresql://carmacars_listen:%s@supabase-db:5432/postgres'\n" "$pw" >> "$W/web.env"
  say "listen: on"
}

caddy_site() {
  install -d -m 755 "$S/caddy/sites"
  if ! docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' supabase-caddy | grep -q '/etc/caddy/sites'; then
    # the mount and the import line must be the whole difference: anything else waits for vps-ops (never applied from here)
    if ! diff -q <(grep -v -e 'caddy/sites' -e 'release 42: the website' "$T/supabase-compose.yml") "$S/docker-compose.yml" > /dev/null; then
      say "the server's Supabase compose file differs from this commit's by more than the site folder: run vps-ops (reboot installs it), then this job again"; return 1
    fi
    # the Caddyfile of this commit is checked with the same Caddy image before the container is recreated with it
    if ! docker run --rm -e API_HOSTNAME=api.example.com -e ACME_EMAIL=admin@example.com -v "$T/Caddyfile:/etc/caddy/Caddyfile:ro" \
         "$(docker inspect -f '{{.Config.Image}}' supabase-caddy)" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > /dev/null 2>&1; then
      say "this commit's Caddyfile does not validate: nothing was changed"; return 1
    fi
    cp -p "$S/docker-compose.yml" "/opt/carmacars/state/docker-compose.yml.$(date -u +%Y%m%dT%H%M%SZ)" 2>/dev/null || true
    install -m 644 "$T/supabase-compose.yml" "$S/docker-compose.yml"
    cat "$T/Caddyfile" > "$S/caddy/Caddyfile"
    # no site file yet: Caddy comes back with exactly what it served before
    rm -f "$S/caddy/sites/web.caddy"
    /opt/carmacars/bin/dc up -d --no-deps caddy
    sleep 5
    say "Caddy recreated with the site folder"
  fi
  # r49.1: Caddy must see the import line of the site folder, else it never loads the site file and never asks for its
  # certificate (runs 44931738642, 45528578743: 525). The Caddyfile is a single-file bind mount: a file replaced on the
  # host (install, mv) is a new inode the container never sees, so it is checked inside the container and written in
  # place (same inode), after this commit's is validated with the same image.
  if ! docker exec supabase-caddy grep -q '^import sites/\*\.caddy' /etc/caddy/Caddyfile; then
    if docker run --rm -e API_HOSTNAME=api.example.com -e ACME_EMAIL=admin@example.com -v "$T/Caddyfile:/etc/caddy/Caddyfile:ro" \
         "$(docker inspect -f '{{.Config.Image}}' supabase-caddy)" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > /dev/null 2>&1; then
      cp -p "$S/caddy/Caddyfile" "/opt/carmacars/state/Caddyfile.$(date -u +%Y%m%dT%H%M%SZ)" 2>/dev/null || true
      cat "$T/Caddyfile" > "$S/caddy/Caddyfile"
      if ! docker exec supabase-caddy grep -q '^import sites/\*\.caddy' /etc/caddy/Caddyfile; then
        # the mount still points at an older inode: recreate the container so it mounts the file as it is now
        /opt/carmacars/bin/dc up -d --no-deps --force-recreate caddy; sleep 5
        docker exec supabase-caddy grep -q '^import sites/\*\.caddy' /etc/caddy/Caddyfile \
          || { say "Caddy still does not see the import of the site folder after it was recreated"; return 1; }
      fi
      say "Caddy's Caddyfile had no import of the site folder: this commit's put in place"
    else say "Caddy's Caddyfile has no import of the site folder and this commit's does not validate"; return 1; fi
  fi
  # r48 (3070): the Cloudflare Origin CA certificate. A new one (sent by this deploy) is installed only when its key matches;
  # the site file's origin-tls block is dropped (Let's Encrypt over HTTP-01) when the server has no matching pair
  local O="$S/caddy/sites/origin"
  pair() { [ -s "$1" ] && [ -s "$2" ] && [ "$(openssl x509 -in "$1" -noout -pubkey 2>/dev/null)" = "$(openssl pkey -in "$2" -pubout 2>/dev/null)" ]; }
  if [ -s "$T/origin-cert.pem" ]; then
    if pair "$T/origin-cert.pem" "$T/origin-key.pem"; then
      install -d -m 700 "$O"
      [ -s "$O/cert.pem" ] && cp -p "$O/cert.pem" "$O/cert.pem.prev" && cp -p "$O/key.pem" "$O/key.pem.prev"
      install -m 644 "$T/origin-cert.pem" "$O/cert.pem"; install -m 600 "$T/origin-key.pem" "$O/key.pem"
      say "Origin CA certificate installed (until $(openssl x509 -in "$O/cert.pem" -noout -enddate | cut -d= -f2))"
    else say "the Origin CA certificate sent does not match its key: not installed"; fi
  fi
  if grep -q 'origin-tls-begin' "$T/web.caddy" && ! pair "$O/cert.pem" "$O/key.pem"; then
    sed -i '/# origin-tls-begin/,/# origin-tls-end/d' "$T/web.caddy"
    say "no Origin CA certificate on the server: Let's Encrypt over HTTP-01"
  fi
  local old=""
  [ -f "$S/caddy/sites/web.caddy" ] && old="$(mktemp)" && cp "$S/caddy/sites/web.caddy" "$old"
  install -m 644 "$T/web.caddy" "$S/caddy/sites/web.caddy"
  # a reload Caddy refuses leaves the running configuration as it was; the file is then put back. --force: a new certificate
  # at the same path leaves the config text unchanged, and without it Caddy skips the reload (r50 hotfix2, below)
  if ! docker exec supabase-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force; then
    if [ -n "$old" ]; then install -m 644 "$old" "$S/caddy/sites/web.caddy"; else rm -f "$S/caddy/sites/web.caddy"; fi
    say "Caddy refused the site file; it keeps serving what it served"; return 1
  fi
  [ -n "$old" ] && rm -f "$old"
  say "Caddy serves: $(sed -n 's/ {$//p' "$S/caddy/sites/web.caddy" | grep -v '^[[:space:]#]' | head -1)"
}

# REQ-1359: this commit's Caddyfile on the server. It is checked with the same Caddy image, the one before it is kept in
# state/, and it stays only when the website's own sign-in call still gets the sign-in service's answer (400 for a made-up
# account); otherwise the one before it goes back. Runs once the new site is healthy, so the site itself makes the call.
sign_in_answers() {
  docker exec carmacars-web node -e '
    const u = String(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, ""), k = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    fetch(u + "/auth/v1/token?grant_type=password", { method: "POST", headers: { apikey: k, "content-type": "application/json" },
      body: JSON.stringify({ email: "deploy-check@example.com", password: crypto.randomUUID() }), signal: AbortSignal.timeout(15000) })
      .then((r) => process.exit(r.status === 400 ? 0 : 1), () => process.exit(1));' > /dev/null 2>&1
}
caddyfile_put() { # file: written in place (a single-file bind mount keeps its inode), then loaded
  cat "$1" > "$S/caddy/Caddyfile"
  if ! docker exec supabase-caddy cat /etc/caddy/Caddyfile | cmp -s - "$1"; then
    # the mount still points at an older inode: the container is recreated so it mounts the file as it is now
    /opt/carmacars/bin/dc up -d --no-deps --force-recreate caddy > /dev/null 2>&1 || return 1
    sleep 5
  fi
  docker exec supabase-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force > /dev/null 2>&1
}
caddyfile_sync() {
  local keep i
  cmp -s "$T/Caddyfile" "$S/caddy/Caddyfile" && return 0
  if ! docker run --rm -e API_HOSTNAME=api.example.com -e ACME_EMAIL=admin@example.com -v "$T/Caddyfile:/etc/caddy/Caddyfile:ro" \
       "$(docker inspect -f '{{.Config.Image}}' supabase-caddy)" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > /dev/null 2>&1; then
    say "WARNING: this commit's Caddyfile does not validate: the server keeps its own"; return 1
  fi
  sign_in_answers || { say "WARNING: the site's sign-in call had no answer before the change: the server keeps its Caddyfile"; return 1; }
  keep="/opt/carmacars/state/Caddyfile.$(date -u +%Y%m%dT%H%M%SZ)"
  if ! cp -p "$S/caddy/Caddyfile" "$keep" || ! cmp -s "$S/caddy/Caddyfile" "$keep"; then
    say "WARNING: the server's Caddyfile could not be kept aside: nothing was changed"; return 1
  fi
  if caddyfile_put "$T/Caddyfile"; then
    for i in 1 2 3; do sign_in_answers && { say "Caddyfile: this commit's is in place (the one before: $keep)"; return 0; }; sleep 2; done
  fi
  caddyfile_put "$keep" || true
  if sign_in_answers; then say "WARNING: Caddyfile: the one before is back and answers"; else say "WARNING: Caddyfile: the one before is back; sign-in does not answer yet"; fi
  return 1
}

# r50 hotfix2: Caddy must hand out the certificate on disk. A reload whose config text is unchanged is skipped, and a
# certificate loaded from a file stays in Caddy's memory: after the Origin CA certificate lost *.carmacars.ca (f4df37d3)
# Caddy 2.10.2 still served the old wildcard one for api. and meet. (deploy-vps 45956912204, tls-report), which browsers,
# the web container (/api/health 503) and vps-health refuse. When the web host's certificate differs from the file, or
# a DNS-only host (the API, the media server) gets an Origin CA certificate, Caddy is restarted: it then loads the file
# and manages the Let's Encrypt certificates of the other hosts again (kept in its data volume).
served() { echo | timeout 10 openssl s_client -connect 127.0.0.1:443 -servername "$1" 2>/dev/null | openssl x509 -noout "${@:2}" 2>/dev/null; }
caddy_cert_sync() {
  # review (r50 hotfix2): a restart only when a served certificate differs from the expected one (the web host: the file's
  # fingerprint; a DNS-only host: anything but a Cloudflare Origin CA certificate); a host that answers nothing is not a
  # reason; no API_HOSTNAME means no API wait; a failed restart warns and leaves the running deploy as it is
  local O="$S/caddy/sites/origin/cert.pem" web api h why="" i fp want
  web=$(sed -n 's/ {$//p' "$S/caddy/sites/web.caddy" 2>/dev/null | grep -v '^[[:space:]#]' | head -1 | cut -d, -f1 | tr -d ' ')
  api=$(grep -m1 '^API_HOSTNAME=' "$S/defaults.env" 2>/dev/null | cut -d= -f2)
  if [ -n "$web" ] && [ -s "$O" ] && grep -q 'sites/origin/cert.pem' "$S/caddy/sites/web.caddy"; then
    want=$(openssl x509 -in "$O" -noout -fingerprint -sha256 2>/dev/null); fp=$(served "$web" -fingerprint -sha256)
    [ -n "$fp" ] && [ -n "$want" ] && [ "$fp" != "$want" ] && why="$web is not served the certificate on disk"
  fi
  for h in "$api" $(sed -n 's/ {$//p' "$S/caddy/sites/meet.caddy" 2>/dev/null | grep -v '^[[:space:]#]' | head -1); do
    [ -n "$h" ] && served "$h" -issuer | grep -qi 'CloudFlare Origin' && why="${why:+$why; }$h is served a Cloudflare Origin CA certificate" || true
  done
  [ -n "$why" ] || return 0
  say "Caddy restarted: $why"
  if ! docker restart supabase-caddy > /dev/null 2>&1; then say "WARNING: Caddy could not be restarted ($why); it keeps serving what it served"; return 0; fi
  for i in $(seq 1 30); do docker exec supabase-caddy wget -qO /dev/null http://localhost:2019/config/ 2>/dev/null && break; sleep 2; done
  [ -n "$api" ] || return 0
  # Let's Encrypt for the DNS-only hosts: up to 3 minutes (HTTP-01 or TLS-ALPN-01, straight to Caddy)
  for i in $(seq 1 36); do
    served "$api" -issuer | grep -qi 'CloudFlare Origin' || break
    sleep 5
  done
  say "Caddy now serves $api a certificate from: $(served "$api" -issuer | sed 's/.*O = //; s/,.*//')"
}

# REQ-835: the server's OCR (infra/vps/ai). Installed with each deploy and started in the background at low priority; the
# same warm-up removes the local models REQ-836 retired (Ollama, whisper). Never fails the deploy: until OCR is ready,
# reads go to the AI API.
ai_local() {
  local A=/opt/carmacars/ai v
  [ -s "$T/ai-compose.yml" ] || { say "OCR: not part of this deploy"; return 0; }
  install -d -m 755 "$A"
  install -m 644 "$T/ai-compose.yml" "$A/docker-compose.yml"
  install -m 644 "$T/ai-models.env" "$A/models.env"
  install -m 755 "$T/ai-warm.sh" "$A/warm.sh"
  rm -rf "$A/stt"
  if [ -s "$T/ocr-image.tgz" ]; then gunzip -c "$T/ocr-image.tgz" | docker load > /dev/null && say "OCR: the image loaded (built on the runner)"; fi
  # the OCR container is small: (re)started here even when a warm-up is running, so a new image always takes over
  if docker image inspect "carmacars-ocr:$(grep -m1 '^OCR_VERSION=' "$A/models.env" | cut -d= -f2)" > /dev/null 2>&1; then
    docker compose --project-directory "$A" --env-file "$A/models.env" -f "$A/docker-compose.yml" up -d ocr > /dev/null 2>&1 || say "OCR: the container did not start"
  fi
  if systemctl is-active --quiet carmacars-ai-warm 2>/dev/null; then say "OCR: a warm-up is already running"
  elif command -v systemd-run > /dev/null 2>&1 && systemd-run --unit carmacars-ai-warm --collect --nice 19 -p IOSchedulingClass=idle bash "$A/warm.sh" > /dev/null 2>&1; then
    say "OCR: warm-up started in the background (journalctl -u carmacars-ai-warm)"
  else
    setsid nohup nice -n 19 bash "$A/warm.sh" > "$A/warm.log" 2>&1 < /dev/null &
    say "OCR: warm-up started in the background ($A/warm.log)"
  fi
  v=$(grep -s "^ocr=" "$A/state" | tail -1 | cut -d= -f2-)
  say "OCR: ${v:-starting}"
  # REQ-836: the retired local models, by name, so the log of every deploy shows whether they are gone
  v=$(docker ps -a --format '{{.Names}}' | grep -E '^carmacars-(llm|stt)$' | tr '\n' ' ' || true)
  say "local AI models: ${v:-gone}"
}

# r50 (5010): the media server for the calls in the site (infra/vps/livekit). Never fails the deploy: while it is down
# the site offers the outside call link (an Admin switches the townhall to it on the Townhall page).
livekit_up() {
  local L=/opt/carmacars/livekit gw net old=""
  [ -s "$T/livekit.tgz" ] || { say "media server: not part of this deploy (CALLS_PROVIDER off)"; return 0; }
  install -d -m 750 "$L"
  tar -C "$L" -xzf "$T/livekit.tgz"; chmod 755 "$L/up.sh"
  install -m 600 "$T/livekit.env" "$L/livekit.env"
  # the firewall: WebRTC (TCP 7881, UDP 50000-50199) and TURN (UDP 3478, TLS 5349) from anywhere; the signal port 7880
  # from the Docker networks only (Caddy proxies wss to it). Rules already there are left as they are.
  if command -v ufw > /dev/null 2>&1; then
    ufw allow 7881/tcp > /dev/null; ufw allow 50000:50199/udp > /dev/null; ufw allow 3478/udp > /dev/null; ufw allow 5349/tcp > /dev/null
    ufw allow from 172.16.0.0/12 to any port 7880 proto tcp > /dev/null; ufw allow from 192.168.0.0/16 to any port 7880 proto tcp > /dev/null
    say "media server: firewall open for 7881/tcp, 50000-50199/udp, 3478/udp, 5349/tcp (7880 from Docker only)"
  fi
  # Caddy reaches the host network through its own network's gateway
  net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' supabase-caddy 2>/dev/null | awk '{print $1}')
  gw=$(docker network inspect -f '{{range .IPAM.Config}}{{.Gateway}} {{end}}' "$net" 2>/dev/null | awk '{print $1}')
  [[ "$gw" =~ ^[0-9.]+$ ]] || { say "WARNING: media server: the Docker gateway of $net was not found; the calls use the outside link"; return 0; }
  [ -f "$S/caddy/sites/meet.caddy" ] && old="$(mktemp)" && cp "$S/caddy/sites/meet.caddy" "$old"
  sed "s/__LIVEKIT_UPSTREAM__/$gw:7880/" "$T/meet.caddy" > "$S/caddy/sites/meet.caddy"; chmod 644 "$S/caddy/sites/meet.caddy"
  if ! docker exec supabase-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force > /dev/null 2>&1; then
    if [ -n "$old" ]; then install -m 644 "$old" "$S/caddy/sites/meet.caddy"; else rm -f "$S/caddy/sites/meet.caddy"; fi
    say "WARNING: Caddy refused the media server's site file; it keeps serving what it served"; return 0
  fi
  [ -n "$old" ] && rm -f "$old"
  # the certificate for TURN over TLS: Caddy asks for it now; up.sh starts without TURN/TLS until it is there and the
  # timer (and the run in 3 minutes) picks it up
  install -m 644 "$T/carmacars-livekit-tls.service" /etc/systemd/system/carmacars-livekit-tls.service
  install -m 644 "$T/carmacars-livekit-tls.timer" /etc/systemd/system/carmacars-livekit-tls.timer
  systemctl daemon-reload && systemctl enable --now carmacars-livekit-tls.timer > /dev/null 2>&1 || true
  "$L/up.sh" || true
  systemd-run --on-active=180 --unit "carmacars-livekit-tls-$(date +%s)" --collect "$L/up.sh" > /dev/null 2>&1 || true
}

# r50 (4800): the heal agent (a systemd timer, every minute): reports the server to the self-healing engine and runs its
# whitelisted server actions (restart, certificates, disk, idle connections, the previous build). Never fails the deploy.
heal_agent_up() {
  [ -f "$T/heal-agent" ] || return 0
  install -d -m 755 /opt/carmacars/bin /opt/carmacars/state/heal
  install -m 755 "$T/heal-agent" /opt/carmacars/bin/heal-agent
  install -m 644 "$T/carmacars-heal-agent.service" /etc/systemd/system/carmacars-heal-agent.service
  install -m 644 "$T/carmacars-heal-agent.timer" /etc/systemd/system/carmacars-heal-agent.timer
  if systemctl daemon-reload && systemctl enable --now carmacars-heal-agent.timer > /dev/null 2>&1; then say "heal agent: on (every minute)"
  else say "WARNING: the heal agent's timer did not start"; fi
}

# REQ-676: the Live map's own street tiles: the build script and its monthly timer are installed, but a build never starts from
# a deploy (it needs about 4 GB and an hour: the production server is busy). An ops person starts the first one (workflow vps-ops,
# action map-tiles); the timer only refreshes a file that exists. Until then the map uses OpenFreeMap's tiles. Never fails the deploy.
tiles_up() {
  [ -f "$T/live-map-tiles" ] || return 0
  install -d -m 755 /opt/carmacars/bin /opt/carmacars/tiles
  install -m 755 "$T/live-map-tiles" /opt/carmacars/bin/live-map-tiles
  install -m 644 "$T/carmacars-live-map-tiles.service" /etc/systemd/system/carmacars-live-map-tiles.service
  install -m 644 "$T/carmacars-live-map-tiles.timer" /etc/systemd/system/carmacars-live-map-tiles.timer
  if systemctl daemon-reload && systemctl enable --now carmacars-live-map-tiles.timer > /dev/null 2>&1; then say "map tiles: monthly refresh on; the first build is started by hand (vps-ops, action map-tiles)"
  else say "WARNING: the map tiles timer did not start"; fi
}

# REQ-1410: the nightly copy of the backups on the company's Google Drive (infra/vps/bin/drive-backup). It waits until an Admin
# connects the Drive. Never fails the deploy.
drive_backup_up() {
  [ -f "$T/drive-backup.tgz" ] || return 0
  install -d -m 755 /opt/carmacars/drive-backup
  if tar -C /opt/carmacars/drive-backup --no-same-owner -xzf "$T/drive-backup.tgz" && bash /opt/carmacars/drive-backup/infra/vps/bin/drive-backup install; then say "copy of the backups on Google Drive: nightly timer on"
  else say "WARNING: the timer of the backups' Google Drive copy did not start"; fi
}

case "${1:-}" in
  deploy)
    install -d -m 750 "$W"
    install -d -m 755 /opt/carmacars/tiles
    docker load < "$T/image.tar.zst"  # docker reads zstd itself
    install -m 644 "$T/docker-compose.yml" "$W/docker-compose.yml"
    install -m 600 "$T/web.env" "$W/web.env"
    rembg_env
    swap_out
    listen_env
    rest_staff_up
    prev=$(docker inspect -f '{{.Config.Image}}' carmacars-web 2>/dev/null | sed 's/^carmacars-web://' || true)
    if [ -n "$prev" ] && [ "$prev" != "$TAG" ]; then echo "$prev" > "$W/previous-tag"; fi
    # r50 (4800): a build that never gets healthy goes straight back to the one before it (kept on the server), and the
    # deploy fails; within 30 minutes of a deploy the heal agent does the same if the site turns unhealthy or its errors spike
    # REQ-834: Caddy's site file first, so it knows carmacars-web-next before the swap (a refused file keeps the old one)
    site_ok=1; caddy_site || { site_ok=0; say "WARNING: Caddy kept its site file: this swap is a plain restart"; }
    if ! start "$TAG"; then
      if [ -n "$prev" ] && [ "$prev" != "$TAG" ] && docker image inspect "carmacars-web:$prev" > /dev/null 2>&1; then
        say "carmacars-web:$TAG is not healthy: going back to carmacars-web:$prev"
        start "$prev" || say "WARNING: carmacars-web:$prev is not healthy either"
        echo "$TAG" > "$W/rolled-back-from"
      fi
      heal_agent_up
      exit 1
    fi
    install -d -m 755 /opt/carmacars/state
    date -u +%Y-%m-%dT%H:%M:%SZ > /opt/carmacars/state/web-deployed-at
    rm -f "$W/rolled-back-from"
    heal_agent_up
    tiles_up
    drive_backup_up
    [ "$site_ok" = 1 ] || caddy_site
    caddyfile_sync || true
    ai_local || say "OCR: the warm-up could not be started (reads go to the AI API until it is ready)"
    livekit_up || say "media server: not started (the calls use the outside link meanwhile)"
    caddy_cert_sync
    # the last four images are kept (a rollback needs the one before)
    docker images carmacars-web --format '{{.CreatedAt}}\t{{.Tag}}' | sort -r | awk -F'\t' 'NR>4 {print $2}' | xargs -r -I{} docker rmi "carmacars-web:{}" > /dev/null 2>&1 || true
    ;;
  rollback)
    prev=$(cat "$W/previous-tag" 2>/dev/null || true)
    [ -n "$prev" ] || { say "no earlier image is recorded"; exit 1; }
    docker image inspect "carmacars-web:$prev" > /dev/null 2>&1 || { say "the image carmacars-web:$prev is no longer on the server"; exit 1; }
    CRON=keep
    start "$prev"
    rm -f /opt/carmacars/state/web-deployed-at
    ;;
  switch)
    cur=$(grep -s '^WEB_IMAGE_TAG=' "$W/.env" | cut -d= -f2 || true)
    [ -n "$cur" ] || { say "nothing is deployed yet: run the deploy action first"; exit 1; }
    start "$cur"
    docker exec supabase-caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile --force
    say "Caddy reloaded (certificates are asked for again now)"
    ;;
  *) echo "usage: remote.sh deploy|rollback|switch" >&2; exit 2 ;;
esac
