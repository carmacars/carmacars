#!/usr/bin/env bash
# Supabase side of the deploy (run by the ci workflow's deploy job; also runnable by hand with the same
# variables). Every part is idempotent and safe to run again.
#
#   scripts/deploy/supabase.sh secrets   fetch the project's keys and the deploy_* vault secrets, mask them,
#                                        export them to the next steps (GITHUB_ENV)
#   scripts/deploy/supabase.sh migrate   apply only the migrations not yet applied, through the Management API
#   scripts/deploy/supabase.sh templates load the email templates into the catalogue (the sender renders them)
#   scripts/deploy/supabase.sh auth      redirect URLs and the invitation email link (Supabase Auth)
#   scripts/deploy/supabase.sh outbox    deploy the send-outbox Edge Function and schedule it every minute
#   scripts/deploy/supabase.sh alertcheck the Admin alert path after a deploy (REQ-541; its own last CI step): fails only
#                                        when nothing can send an alert, warns on delays
#   scripts/deploy/supabase.sh calsync   deploy the calendar-sync Edge Function (Turo and other calendar links) and
#                                        schedule it every 5 minutes
#   scripts/deploy/supabase.sh fnsync    the two Edge Functions and their secrets only: no pg_cron change and no call
#                                        (infra/vps: the copy to the company's server, before its cutover)
#   scripts/deploy/supabase.sh storage   the file buckets in Supabase Storage (used when the Cloudflare account
#                                        has no R2: STORAGE_PROVIDER=supabase); vehicle-public is public
#   scripts/deploy/supabase.sh photos    the stand-in photos into vehicle-public (once; a marker object records it)
#   scripts/deploy/supabase.sh quo       the Quo phone line (0085): the key (repository secret QUO_API_KEY, kept in the
#                                        vault as deploy_quo_api_key), our webhook for the CarmaCars number (Site settings,
#                                        phone) and its signing secret in the vault (deploy_quo_webhook_secret); exports
#                                        QUO_API_KEY and QUO_WEBHOOK_SECRET for the Worker. Never another Quo account.
#   scripts/deploy/supabase.sh smshook   sign-in by phone (0091): the Send SMS hook's signing secret in the vault
#                                        (deploy_auth_sms_hook_secret, made once) exported as AUTH_SMS_HOOK_SECRET for the
#                                        Worker. Changes nothing in Supabase Auth.
#   scripts/deploy/supabase.sh phoneauth sign-in by phone (0091), production only, after the Worker is deployed: the phone
#                                        provider with 6-digit codes valid 5 minutes, the SMS text, and the Send SMS hook
#                                        to $APP_URL/api/webhooks/auth-sms with that secret (Management API, config/auth).
#                                        Only the settings that differ are sent.
#
# Needs SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF; APP_URL (default https://carmacars.ca).
# DB_BACKEND=vps (repository variable) runs every step against the company's own server instead (lib.sh, vps.sh,
# infra/vps/CUTOVER.md); the default, supabase, is the hosted project as before.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
# shellcheck source=lib.sh
. "$HERE/lib.sh"
APP_URL="${APP_URL:-https://carmacars.ca}"
REF="${SUPABASE_PROJECT_REF:-}"

# Migrations 0001 to 0030 were applied to the live project through the Management API before this
# runner existed. On a project that already has the schema but an empty history, they are recorded
# as applied (never run again); everything after them runs once, in order.
BASELINE_MAX="0030"

secrets() {
  sb_keys || die "The project's anon or service_role key was not returned"
  export_env NEXT_PUBLIC_SUPABASE_URL "$SB_PUBLIC_URL"
  export_env NEXT_PUBLIC_SUPABASE_ANON_KEY "$SB_ANON_KEY"
  export_env SUPABASE_SERVICE_ROLE_KEY "$SB_SERVICE_KEY"
  # on the company's server the session cookie keeps the hosted project's name (sb-<ref>-auth-token), so nobody is
  # signed out by the cutover (web/src/lib/supabase/server.ts)
  if [ "$DB_BACKEND" = vps ] && [ -n "$REF" ]; then export_env NEXT_PUBLIC_SUPABASE_AUTH_COOKIE "sb-$REF-auth-token"; fi
  # the project's JWT secret (the legacy HS256 key the database API still accepts): Admin "view as" reads a renter's or
  # owner's portal with a 5-minute token for that person, made on the server (web/src/server/view-as.ts)
  local jwt
  jwt=$(sb_jwt_secret)
  if [ -n "$jwt" ]; then mask "$jwt"; export_env SUPABASE_JWT_SECRET "$jwt"
  else notice "No JWT secret from the project: Admin view as cannot open the renter and owner portals"; fi
  # Google Wallet (queue 240): a repository secret, when set, is written to the vault first (the deploy reads the vault below)
  local gw gwn gwv gwe
  # the secret may be the whole key file Google gives out (JSON): take its private_key (and the email when that secret is unset)
  if [[ "${GOOGLE_WALLET_SA_KEY:-}" == "{"* ]]; then
    local gk
    gk=$(jq -r '.private_key // empty' <<<"$GOOGLE_WALLET_SA_KEY") || gk=""
    [ -n "$gk" ] || die "GOOGLE_WALLET_SA_KEY is JSON but has no private_key"
    [ -n "${GOOGLE_WALLET_SA_EMAIL:-}" ] || GOOGLE_WALLET_SA_EMAIL=$(jq -r '.client_email // empty' <<<"$GOOGLE_WALLET_SA_KEY")
    GOOGLE_WALLET_SA_KEY="$gk"
  fi
  for gw in google_wallet_issuer_id:GOOGLE_WALLET_ISSUER_ID google_wallet_sa_email:GOOGLE_WALLET_SA_EMAIL google_wallet_sa_key:GOOGLE_WALLET_SA_KEY; do
    gwn="deploy_${gw%%:*}"; gwe="${gw##*:}"
    gwv="${!gwe:-}"
    [ -n "$gwv" ] || continue
    while IFS= read -r l; do [ ${#l} -ge 8 ] && mask "$l"; done <<<"$gwv"
    [ "$(vault_get "$gwn")" = "$gwv" ] || vault_set "$gwn" "$gwv" "Google Wallet ($gwn), set by the deploy from the repository secret"
  done
  # REQ-112: the same for the site's Google OAuth client (the owner setup guide, B2, said to paste it in GitHub, and no deploy read it).
  # The Maps key is only read from the vault, where it is: an old repository secret must not replace it
  # both or neither, and only into an empty vault: a Google connection works only with the client pair that made it, so an
  # older repository secret must never replace the pair the site already uses
  if [ -n "${GOOGLE_REVIEWS_CLIENT_ID:-}" ] && [ -n "${GOOGLE_REVIEWS_CLIENT_SECRET:-}" ]; then
    mask "$GOOGLE_REVIEWS_CLIENT_SECRET"
    gwi=$(vault_get deploy_google_reviews_client_id); gws=$(vault_get deploy_google_reviews_client_secret)
    if [ -n "$gwi$gws" ]; then
      notice "Google OAuth client: kept the one in the vault"
    else
      for gw in google_reviews_client_id:GOOGLE_REVIEWS_CLIENT_ID google_reviews_client_secret:GOOGLE_REVIEWS_CLIENT_SECRET; do
        gwn="deploy_${gw%%:*}"; gwe="${gw##*:}"
        vault_set "$gwn" "${!gwe}" "Google ($gwn), set by the deploy from the repository secret"
      done
    fi
  fi
  local rows
  rows=$(sbq "select name, decrypted_secret as v from vault.decrypted_secrets where name like 'deploy\_%'")
  local pair name var val
  # REQ-689: the Stripe keys are no longer read (Stripe closed the account; cards are Airwallex)
  for pair in resend_api_key:RESEND_API_KEY link_signing_key:LINK_SIGNING_KEY payout_encryption_key:PAYOUT_ENCRYPTION_KEY; do
    name="deploy_${pair%%:*}"; var="${pair##*:}"
    val=$(jq -r --arg n "$name" '[.[] | select(.name == $n)][0].v // empty' <<<"$rows")
    [ -n "$val" ] || die "Vault secret $name is missing"
    mask "$val"
    export_env "$var" "$val"
  done
  # 2026-12-04 (Quo turned its webhook off on Dec 2): the webhook signing secrets the quo and smshook steps keep in the
  # vault. Before, only the ci deploy job exported them (to the Worker), so the website on the server (deploy-vps reads
  # this step) had neither: Quo got 401 on every delivery and the Send SMS hook was refused.
  for pair in quo_webhook_secret:QUO_WEBHOOK_SECRET auth_sms_hook_secret:AUTH_SMS_HOOK_SECRET; do
    name="deploy_${pair%%:*}"; var="${pair##*:}"
    val=$(jq -r --arg n "$name" '[.[] | select(.name == $n)][0].v // empty' <<<"$rows")
    if [ -n "$val" ]; then mask "$val"; mask "${val#v1,}"; export_env "$var" "$val"; else notice "No $name in the vault yet (the ci deploy's quo or smshook step makes it)"; fi
  done
  # optional: the Google Maps server key (Places API (New) and Routes); without it the site uses the fake adapter
  val=$(jq -r '[.[] | select(.name == "deploy_google_maps_api_key")][0].v // empty' <<<"$rows")
  if [ -n "$val" ]; then
    mask "$val"; export_env GOOGLE_MAPS_API_KEY "$val"; export_env MAPS_PROVIDER google
    notice "Maps: Google (deploy_google_maps_api_key is in the vault)"
  else
    export_env MAPS_PROVIDER fake
    notice "Maps: the fake adapter (add deploy_google_maps_api_key to the vault for Google Places and Routes)"
  fi
  # optional: the Google reviews sync's OAuth client (0146); without it Admin > Settings > Reviews says the keys are not set
  local gid gsec
  gid=$(jq -r '[.[] | select(.name == "deploy_google_reviews_client_id")][0].v // empty' <<<"$rows")
  gsec=$(jq -r '[.[] | select(.name == "deploy_google_reviews_client_secret")][0].v // empty' <<<"$rows")
  if [ -n "$gid" ] && [ -n "$gsec" ]; then
    mask "$gsec"; export_env GOOGLE_REVIEWS_CLIENT_ID "$gid"; export_env GOOGLE_REVIEWS_CLIENT_SECRET "$gsec"
    notice "Google reviews sync: OAuth client set (deploy_google_reviews_client_id and _secret are in the vault)"
  else
    notice "Google reviews sync: no OAuth client: reviews, Search Console in Admin and Connect Google Calendar stay off (add the repository secrets GOOGLE_REVIEWS_CLIENT_ID and GOOGLE_REVIEWS_CLIENT_SECRET, docs/runbooks/owner-setup-guide.md B2)"
  fi
  # phone and browser alerts (0300), the VAPID key pair, in the vault of the live database. 0321 (the owner's approval of
  # November 1, 2026): when the vault has no pair, the deploy makes one here (scripts/deploy/vapid.sh) and stores it; a
  # later deploy reads the stored pair and never makes another (a new pair would end every subscription). Never printed.
  local vpub vpriv vpair
  vpub=$(jq -r '[.[] | select(.name == "deploy_vapid_public_key")][0].v // empty' <<<"$rows")
  vpriv=$(jq -r '[.[] | select(.name == "deploy_vapid_private_key")][0].v // empty' <<<"$rows")
  # shellcheck source=vapid.sh
  . "$HERE/vapid.sh"
  if vapid_need "$vpub" "$vpriv"; then
    vpair=$(vapid_make) || vpair=""
    vpub="${vpair%% *}"; vpriv="${vpair##* }"
    if [ -n "$vpair" ] && [ -n "$vpub" ] && [ -n "$vpriv" ] && [ "$vpub" != "$vpriv" ]; then
      mask "$vpriv"; mask "$vpub"
      vault_set deploy_vapid_public_key "$vpub" "Phone alerts: the VAPID public key (made by the deploy, 0321)"
      vault_set deploy_vapid_private_key "$vpriv" "Phone alerts: the VAPID private key (made by the deploy, 0321)"
      notice "Phone alerts: keys created and stored"
    else
      vpub=""; vpriv=""; warn "Phone alerts: the key pair could not be made on the runner; alerts stay off until the next deploy"
    fi
  fi
  if [ -n "$vpub" ] && [ -n "$vpriv" ]; then
    mask "$vpriv"; export_env VAPID_PUBLIC_KEY "$vpub"; export_env VAPID_PRIVATE_KEY "$vpriv"
    notice "Phone alerts: on (the stored VAPID keys)"
  fi
  # optional: Add to Apple Wallet (R24, docs/changes/2026-11-02-wallet-calendar.md), the five values of CarmaCars' own Pass
  # Type ID certificate, from the same vault; without all five the button stays hidden and the route answers 404 (0320:
  # the deploy never passed them to the Worker before)
  local w wv wn=0 wpair
  for wpair in pass_cert:WALLET_PASS_CERT pass_key:WALLET_PASS_KEY wwdr_cert:WALLET_WWDR_CERT pass_type_id:WALLET_PASS_TYPE_ID team_id:WALLET_TEAM_ID; do
    w="deploy_wallet_${wpair%%:*}"
    wv=$(jq -r --arg n "$w" '[.[] | select(.name == $n)][0].v // empty' <<<"$rows")
    [ -n "$wv" ] || continue
    # a certificate or key has several lines: each is masked
    while IFS= read -r l; do [ ${#l} -ge 8 ] && mask "$l"; done <<<"$wv"
    export_env "${wpair##*:}" "$wv"; wn=$((wn + 1))
  done
  if [ "$wn" = 5 ]; then notice "Apple Wallet: on (the five deploy_wallet_* values are in the vault)"
  else notice "Apple Wallet: off and hidden ($wn of the five deploy_wallet_* values are in the vault)"; fi
  # optional: Add to Google Wallet (queue 240): the issuer ID and a service account (email and PKCS#8 key), from the same vault
  local gn=0 gpair
  for gpair in google_wallet_issuer_id:GOOGLE_WALLET_ISSUER_ID google_wallet_sa_email:GOOGLE_WALLET_SA_EMAIL google_wallet_sa_key:GOOGLE_WALLET_SA_KEY; do
    w="deploy_${gpair%%:*}"
    wv=$(jq -r --arg n "$w" '[.[] | select(.name == $n)][0].v // empty' <<<"$rows")
    [ -n "$wv" ] || continue
    while IFS= read -r l; do [ ${#l} -ge 8 ] && mask "$l"; done <<<"$wv"
    export_env "${gpair##*:}" "$wv"; gn=$((gn + 1))
  done
  if [ "$gn" = 3 ]; then notice "Google Wallet: on (the three deploy_google_wallet_* values are in the vault)"
  else notice "Google Wallet: off and hidden ($gn of the three deploy_google_wallet_* values are in the vault)"; fi
  # optional: alerts in the App Store and Google Play app (0390), the Firebase project's service account JSON (Firebase,
  # Project settings, Service accounts, Generate new private key; docs/apps/publish.md). Passed on as one line of base64 so
  # the whole value is masked in the logs. Without it the app's alerts card stays hidden; browser alerts are unaffected.
  local fcm
  fcm=$(jq -r '[.[] | select(.name == "deploy_fcm_service_account")][0].v // empty' <<<"$rows")
  if [ -n "$fcm" ] && jq -e '.project_id and .client_email and .private_key' >/dev/null 2>&1 <<<"$fcm"; then
    fcm=$(printf '%s' "$fcm" | base64 -w0); mask "$fcm"; export_env FCM_SERVICE_ACCOUNT "$fcm"
    notice "App alerts: on (deploy_fcm_service_account is in the vault)"
  elif [ -n "$fcm" ]; then
    notice "App alerts: off (deploy_fcm_service_account is not a Firebase service account JSON)"
  else
    notice "App alerts: off (add deploy_fcm_service_account to the vault once the Firebase project exists)"
  fi
  # optional: staff calls ring in the app (REQ-844): the two Twilio push credential ids the voip-push job of
  # apps-native.yml keeps in the vault. They are ids, not keys. A repository secret of the same name is the fallback.
  local tpair tv
  for tpair in deploy_twilio_push_ios:TWILIO_PUSH_CREDENTIAL_IOS deploy_twilio_push_android:TWILIO_PUSH_CREDENTIAL_ANDROID; do
    tv=$(jq -r --arg n "${tpair%%:*}" '[.[] | select(.name == $n)][0].v // empty' <<<"$rows")
    [ -n "$tv" ] || continue
    export_env "${tpair##*:}" "$tv"
    notice "Calls in the app: ${tpair##*:} is on"
  done
  # session pooler (IPv4) for the seed script; on the server, Postgres through this job's SSH tunnel
  local dburl
  dburl=$(sb_db_url)
  if [ -n "$dburl" ]; then export_env DATABASE_URL "$dburl"; fi
  log "secrets: Supabase keys, vault secrets and the database address are exported ($DB_BACKEND)"
}

migrate() {
  sbq "create schema if not exists supabase_migrations;
       create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);" > /dev/null
  local n has_schema
  n=$(sbq "select count(*)::int as n from supabase_migrations.schema_migrations" | jq -r '.[0].n')
  has_schema=$(sbq "select to_regclass('public.notification_catalogue') is not null as x" | jq -r '.[0].x')
  if [ "$n" = "0" ] && [ "$has_schema" = "true" ]; then
    local values="" f v
    for f in "$ROOT"/supabase/migrations/*.sql; do
      v=$(basename "$f"); v="${v%%_*}"
      [[ "$v" > "$BASELINE_MAX" ]] && continue
      values+="${values:+,}('$v', '$(basename "$f" .sql)')"
    done
    sbq "insert into supabase_migrations.schema_migrations (version, name) values $values on conflict do nothing" > /dev/null
    notice "Migrations: recorded 0001 to $BASELINE_MAX as already applied (baseline); they were not run again"
  fi
  local applied f v name count=0
  applied=$(sbq "select version from supabase_migrations.schema_migrations" | jq -r '.[].version')
  for f in "$ROOT"/supabase/migrations/*.sql; do
    name=$(basename "$f" .sql); v="${name%%_*}"
    grep -qx "$v" <<<"$applied" && continue
    # before the first one: every migration makes the API reload its table list, and that reload is the slow part (REQ-1059)
    [ "$count" = 0 ] && settings_defaults
    log "applying $name"
    # The file and its history row in one call: one implicit transaction, so a failure leaves nothing behind.
    # REQ-1059 (Dec 12): a table lock is waited for at most 2 s (lock_timeout). A migration that waits on a busy table
    # behind live reads otherwise queues every later read of that table behind it (train 4u, Dec 12 03:30 UTC: staff pages
    # and the connector timed out). It gives up, rolls back whole and is tried again a few seconds later, up to 12 times.
    # Dec 25: it was 5 s, as long as a visitor's page may take, so a page behind the wait failed (4z99, 7648). It stays well under that.
    local tmp err try=1; tmp=$(mktemp); err=$(mktemp)
    { printf "set local lock_timeout = '2s';\n"; cat "$f"; printf '\n;\ninsert into supabase_migrations.schema_migrations (version, name) values (%s, %s);\n' "'$v'" "'$name'"; } > "$tmp"
    until sbq_file "$tmp" > /dev/null 2> "$err"; do
      if grep -qi 'lock timeout' "$err" && [ "$try" -lt 12 ]; then
        log "  $name waited over 2 s for a table lock: rolled back, trying again ($try of 11)"
        try=$((try + 1)); sleep $((try < 5 ? try * 2 : 10)); continue
      fi
      cat "$err" >&2; rm -f "$tmp" "$err"
      die "Migration $name failed and was rolled back; later migrations were not run"
    done
    rm -f "$tmp" "$err"
    count=$((count + 1))
  done
  notice "Migrations: $count new migration(s) applied; history has $(sbq "select count(*)::int as n from supabase_migrations.schema_migrations" | jq -r '.[0].n') rows"
  [ "$count" -gt 0 ] && fresh_api_sessions
  # REQ-1059 (7345): a job a migration put on '*/5' (or */10, */15, */30) starts 1 to 4 minutes into its period, so the
  # jobs never all start on the same minute (that stalled the public pages at :00)
  [ "$count" -gt 0 ] && log "scheduled jobs spread: $(sbq "select app.spread_cron_schedules() as n" | jq -r '.[0].n')"
  return 0
}

# REQ-1059 (Dec 23): the settings table's column defaults cleared on the live database, so the API's table list reloads in about
# a second instead of 5 to 8 (settings-defaults.sql says why). Never worth failing a deploy: the next one with a migration tries again.
settings_defaults() {
  [ "$DB_BACKEND" = vps ] || return 0
  local url left i; url=$(vps_psql_url)
  for i in $(seq 1 20); do
    left=$(psql "$url" -XAtq -v ON_ERROR_STOP=1 -f "$ROOT/scripts/deploy/settings-defaults.sql" \
      -c "select count(*) - 2 from pg_attrdef where adrelid = 'public.program_settings'::regclass" 2>/dev/null) || { warn "settings defaults: not cleared (psql failed or the table was busy); the next deploy with a migration tries again"; return 0; }
    [ "$left" -le 0 ] && { log "settings defaults: only id and created_at left on the live table"; return 0; }
    sleep 0.5
  done
  warn "settings defaults: $left left after 20 steps"
}

# REQ-1059 (Dec 12): after migrations, the database API's idle sessions are ended so each reconnects with fresh plans.
# A session keeps the plan of a function it ran before; once a migration changed a table that function returns, that
# plan fails with "return type mismatch in function declared to return program_settings" (8 errors after train 4u)
# until the session ends. Only idle sessions of the API's own role are ended: no query is cut short.
# The session that listens for "reload" stays (Dec 23): ending it made each API reload its table list a second time.
fresh_api_sessions() {
  [ "$DB_BACKEND" = vps ] || return 0
  local n
  n=$(psql "$(vps_psql_url)" -XAtq -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where usename = 'authenticator' and state = 'idle' and state_change < now() - interval '1 second' and query !~* '^\s*listen' and pid <> pg_backend_pid()" 2>/dev/null) \
    && log "database API: $n idle sessions renewed after the migrations" \
    || warn "database API: idle sessions not renewed (psql failed); a stale plan can fail a page until its session ends"
}

# The email templates: migration 0018 stores only the file names; the sender renders the contents.
# Rebuilds emails/ and loads every template's HTML and text into notification_catalogue.
templates() {
  local tmp out total off=0 step=40; tmp=$(mktemp)
  (cd "$ROOT/emails" && node build.mjs > /dev/null)
  total=$(jq '.emails | length' "$ROOT/emails/catalogue.json")
  # in parts of 40 emails: the database API refuses a request body over its limit (r26)
  while [ "$off" -lt "$total" ]; do
    node "$ROOT/scripts/deploy/email-templates-sql.mjs" "$off" "$step" > "$tmp" 2>/dev/null
    out=$(sbq_file "$tmp") || { rm -f "$tmp"; die "Loading the email templates failed (emails $off to $((off + step)))"; }
    off=$((off + step))
  done
  rm -f "$tmp"
  [ "$(jq -r '.[0].still_paths' <<<"$out")" = "0" ] || die "Some email templates are still file names: $out"
  notice "Email templates: $(jq -r '.[0].total' <<<"$out") loaded"
}

auth() {
  local cfg list want u patch
  cfg=$(sb_auth_get)
  list=$(jq -r '.uri_allow_list // ""' <<<"$cfg")
  want="$list"
  for u in "$APP_URL/auth/callback" "${APP_URL/https:\/\//https://www.}/auth/callback" "$APP_URL/update-password" "${APP_URL/https:\/\//https://www.}/update-password"; do
    tr ',' '\n' <<<"$want" | grep -qxF "$u" || want="${want:+$want,}$u"
  done
  patch=$(jq -n --arg l "$want" '{uri_allow_list: $l}')
  # Every Supabase Auth email links to /auth/callback with a token hash (scripts/deploy/auth-templates.mjs).
  local tpl; tpl=$(node "$ROOT/scripts/deploy/auth-templates.mjs")
  # any subject or template that differs from the file (all of them, not only the first three)
  if [ "$(jq -n --argjson c "$cfg" --argjson t "$tpl" '[$t | to_entries[] | select($c[.key] != .value)] | length')" != 0 ]; then
    patch=$(jq -s '.[0] + .[1]' <(echo "$patch") <(echo "$tpl"))
  fi
  if [ "$want" != "$list" ] || jq -e 'has("mailer_templates_confirmation_content")' <<<"$patch" > /dev/null; then
    sb_auth_patch "$patch" > /dev/null
    notice "Auth: redirect allow list and email templates updated"
  else
    log "auth: already configured"
  fi
  [ "$DB_BACKEND" = vps ] && [ "${DEPLOY_ENV:-production}" = production ] && auth_server
  return 0
}

# REQ-165 (Nov 29): on the company server GoTrue keeps what the October copy gave it. The hosted API showed the Google
# client secret as a hash, so Google refused every code ("Unable to exchange external code"), and the sign-in emails
# went through Resend SMTP, whose daily count marketing shares (REQ-147).
#   Google: the current client secret, from the GitHub secret AUTH_GOOGLE_CLIENT_SECRET (kept in the vault as
#           deploy_auth_google_secret) or the vault alone.
#   SMTP:   Amazon SES (the outbox's AWS_SES_* keys; the SMTP password is derived from the secret key). When SES refuses
#           the probe reset email, the previous SMTP settings go back and the deploy warns.
auth_server() {
  local cfg g patch="{}" old new r
  cfg=$(sb_auth_get)
  g="${AUTH_GOOGLE_CLIENT_SECRET:-}"
  if [ -n "$g" ]; then
    mask "$g"
    [ "$(vault_get deploy_auth_google_secret)" = "$g" ] || vault_set deploy_auth_google_secret "$g" "Google sign-in: the OAuth client secret (Supabase Auth on the company server)"
  else
    g=$(vault_get deploy_auth_google_secret); mask "$g"
  fi
  if [ -n "$g" ] && jq -e '.external_google_enabled == true' <<<"$cfg" > /dev/null; then
    patch=$(jq -n --arg g "$g" --argjson c "$cfg" 'if $c.external_google_secret == $g then {} else {external_google_secret: $g} end')
  elif [ -z "$g" ]; then
    warn "Google sign-in: no client secret in AUTH_GOOGLE_CLIENT_SECRET or the vault (deploy_auth_google_secret): the server keeps the copied one"
  fi
  if [ -n "${AWS_SES_ACCESS_KEY_ID:-}" ] && [ -n "${AWS_SES_SECRET_ACCESS_KEY:-}" ]; then
    local region="${AWS_SES_REGION:-ca-central-1}" pass
    pass=$(node "$HERE/auth-check.mjs" smtp-pass); mask "$pass"
    new=$(jq -n --arg h "email-smtp.$region.amazonaws.com" --arg u "$AWS_SES_ACCESS_KEY_ID" --arg p "$pass" '{smtp_host: $h, smtp_port: "465", smtp_user: $u, smtp_pass: $p}')
    old=$(jq '{smtp_host, smtp_port, smtp_user, smtp_pass}' <<<"$cfg")
    if [ "$(jq -n --argjson c "$cfg" --argjson n "$new" '[$n | to_entries[] | select($c[.key] != .value)] | length')" != 0 ]; then
      patch=$(jq -s '.[0] + .[1]' <(echo "$patch") <(echo "$new"))
    else old=""; fi
  fi
  if [ "$patch" = "{}" ]; then log "auth: Google secret and SMTP already set"; return 0; fi
  sb_auth_patch "$patch" > /dev/null
  notice "Auth on the company server: updated $(jq -r 'keys - ["smtp_pass", "smtp_user", "external_google_secret"] + (if has("external_google_secret") then ["the Google client secret"] else [] end) | join(", ")' <<<"$patch")"
  if [ -n "${old:-}" ] && jq -e 'has("smtp_host")' <<<"$patch" > /dev/null; then
    sb_keys || die "auth: the anon or service_role key was not returned"
    # only "recover 200" proves SES sends; a 429 (a probe in the last minute) is not a test: wait out GoTrue's
    # per-address minute once and try again, then go back to the previous SMTP settings
    local try sent=""
    for try in 1 2; do
      r=$(sb_auth_get | SB_URL="$SB_URL" SB_ANON_KEY="$SB_ANON_KEY" SB_SERVICE_KEY="$SB_SERVICE_KEY" APP_URL="$APP_URL" node "$HERE/auth-check.mjs" check --recover-only) || true
      if jq -e '.notes | any(startswith("recover 200"))' <<<"$r" > /dev/null 2>&1; then sent=1; break; fi
      jq -e '.warns | any(test("answered 429"))' <<<"$r" > /dev/null 2>&1 && [ "$try" = 1 ] || break
      log "auth: the probe reset email was rate limited (429); trying again in 65 s"
      sleep 65
    done
    if [ -n "$sent" ]; then
      notice "Auth emails: Amazon SES SMTP ($(jq -r '.notes | join("; ")' <<<"$r"))"
    else
      sb_auth_patch "$old" > /dev/null
      warn "Auth emails: Amazon SES SMTP did not send the probe reset email ($(jq -r '(.fails + .warns) | join("; ")' <<<"$r" 2>/dev/null)); the previous SMTP settings are back. The SES key needs ses:SendRawEmail"
    fi
  fi
}

# REQ-165: the deploy's sign-in check on the company server (scripts/deploy/auth-check.mjs): SITE_URL and the allow list,
# Google on, Google accepts the client secret, and the recover email endpoint answers 200. A failure stops the deploy.
authcheck() {
  if [ "$DB_BACKEND" != vps ] || [ "${DEPLOY_ENV:-production}" != production ]; then log "authcheck: the company server in production only"; return 0; fi
  sb_keys || die "authcheck: the anon or service_role key was not returned"
  local r
  if r=$(sb_auth_get | SB_URL="$SB_URL" SB_ANON_KEY="$SB_ANON_KEY" SB_SERVICE_KEY="$SB_SERVICE_KEY" APP_URL="$APP_URL" node "$HERE/auth-check.mjs" check); then
    notice "Sign-in check: $(jq -r '.notes | join("; ")' <<<"$r")$(jq -r 'if (.warns | length) > 0 then "; warnings: " + (.warns | join("; ")) else "" end' <<<"$r")"
  else
    die "Sign-in check failed: $(jq -r '(.fails + .warns) | join("; ")' <<<"$r" 2>/dev/null || echo "$r")"
  fi
}

# One Edge Function called by pg_cron through pg_net with a bearer token kept in the vault: deploy the files, set the
# function's secrets, schedule the job, then check that the function refuses a call without the token and answers
# one with it. On the company's server (DB_BACKEND=vps) the call with the token is made only once the server is the
# live backend (the cutover is done): before that it would send emails or debits from a copy of the data.
cron_function() { # slug job schedule timeout_ms token_name label dir
  local slug="$1" job="$2" schedule="$3" timeout="$4" tname="$5" label="$6" dir="$7" out code
  out=$(sb_fn_deploy "$slug" "$dir") || die "$slug deploy failed"
  log "$slug deployed: $out"
  sbq "select cron.schedule('$job', '$schedule', \$c\$
         select net.http_post(
           url := '$(sb_fn_url "$slug")',
           headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization',
                        'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = '$tname')),
           body := '{}'::jsonb, timeout_milliseconds := $timeout)
       \$c\$)" > /dev/null
  # the function answers 403 without the token
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$(sb_fn_test_url "$slug")")
  [ "$code" = "403" ] || warn "$slug without a token answered $code (expected 403)"
  if [ "$DB_BACKEND" = vps ] && ! vps_is_live; then
    notice "$label: $slug deployed and refuses calls without its token; not called with the token (the server is not live yet)"
    return 0
  fi
  out=$(mktemp)
  code=$(curl -sS -o "$out" -w '%{http_code}' -X POST "$(sb_fn_test_url "$slug")" -H "Authorization: Bearer $(vault_get "$tname")")
  [ "$code" = "200" ] && notice "$label: Edge Function $slug answers ($(head -c 300 "$out")), pg_cron job $job ($schedule)" \
    || warn "$slug with the token answered $code: $(head -c 300 "$out")"
  rm -f "$out"
}

# A job token in the vault (made once).
job_token() { # vault_name description
  local token
  token=$(vault_get "$1")
  if [ -z "$token" ]; then
    token=$(openssl rand -hex 32)
    vault_set "$1" "$token" "$2"
  fi
  mask "$token"
  printf '%s' "$token"
}

# The files of each Edge Function, as deployed (index.ts and what it imports), into a directory.
fn_files() { # slug dir
  case "$1" in
    send-outbox) cp "$ROOT/supabase/functions/send-outbox/index.ts" "$2/index.ts"; cp "$ROOT/emails/src/engine.mjs" "$2/engine.mjs"; cp "$ROOT/web/src/lib/email-combine.ts" "$2/combine.ts"
                 cp "$ROOT/web/src/lib/email-ses.ts" "$2/ses.ts" ;;
    calendar-sync) cp "$ROOT/supabase/functions/calendar-sync/index.ts" "$2/index.ts"
                   cp "$ROOT/web/src/features/calendar/ical.ts" "$2/ical.ts"
                   cp "$ROOT/web/src/features/calendar/sync-run.ts" "$2/run.ts" ;;
    *) die "unknown function $1" ;;
  esac
}
# The secrets of each function (JSON for sb_fn_secrets); the job tokens are made once in the vault.
fn_secrets_json() { # slug
  local token
  case "$1" in
    send-outbox)
      token=$(job_token outbox_job_token "Bearer token pg_cron sends to the send-outbox Edge Function")
      : "${RESEND_API_KEY:=$(vault_get deploy_resend_api_key)}"; mask "$RESEND_API_KEY"
      # LINK_SIGNING_KEY: the 7-day file links in emails are signed here and opened by the site (/d/<token>)
      : "${LINK_SIGNING_KEY:=$(vault_get deploy_link_signing_key)}"; mask "$LINK_SIGNING_KEY"
      # r41 (2570): Amazon SES first when the repository secrets AWS_SES_ACCESS_KEY_ID and AWS_SES_SECRET_ACCESS_KEY are set
      # (docs/email-providers.md); without them the function skips SES (Cloudflare, then Resend, as before)
      local ses='[]'
      if [ -n "${AWS_SES_ACCESS_KEY_ID:-}" ] && [ -n "${AWS_SES_SECRET_ACCESS_KEY:-}" ]; then
        mask "$AWS_SES_ACCESS_KEY_ID"; mask "$AWS_SES_SECRET_ACCESS_KEY"
        ses=$(jq -n --arg k "$AWS_SES_ACCESS_KEY_ID" --arg s "$AWS_SES_SECRET_ACCESS_KEY" --arg g "${AWS_SES_REGION:-ca-central-1}" --arg c "${AWS_SES_CONFIGURATION_SET:-}" \
          '[{name: "AWS_SES_ACCESS_KEY_ID", value: $k}, {name: "AWS_SES_SECRET_ACCESS_KEY", value: $s}, {name: "AWS_SES_REGION", value: $g}]
           + (if $c == "" then [] else [{name: "AWS_SES_CONFIGURATION_SET", value: $c}] end)')
      fi
      jq -n --arg t "$token" --arg r "$RESEND_API_KEY" --arg u "$APP_URL" --arg l "$LINK_SIGNING_KEY" --argjson ses "$ses" \
        '[{name: "OUTBOX_JOB_TOKEN", value: $t}, {name: "RESEND_API_KEY", value: $r}, {name: "APP_URL", value: $u}, {name: "LINK_SIGNING_KEY", value: $l}] + $ses' ;;
    calendar-sync)
      token=$(job_token calsync_job_token "Bearer token pg_cron sends to the calendar-sync Edge Function")
      jq -n --arg t "$token" '[{name: "CALSYNC_JOB_TOKEN", value: $t}]' ;;
  esac
}
deploy_fn() { # slug job schedule timeout_ms token_name label
  local dir
  sb_fn_secrets "$(fn_secrets_json "$1")"
  dir=$(mktemp -d)
  fn_files "$1" "$dir"
  cron_function "$1" "$2" "$3" "$4" "$5" "$6" "$dir"
  rm -rf "$dir"
}

outbox() { deploy_fn send-outbox carmacars-send-outbox '* * * * *' 30000 outbox_job_token "Outbox sender"; ses_report; }

# REQ-541 (Nov 29: "the notifications have turned off automatically with the new deploy yet again"): the Admin alert
# path after a deploy (app.admin_alert_check, 5470, 5471). Its own CI step, the last before "Tell the Admins", so it never
# stops another step. It fails the deploy only when nothing can send an alert: the send-outbox pg_cron job missing or
# paused (no_sender_job), no pg_cron (no_scheduler), and, in production, no Admin who gets alert emails (no_admin).
# Due email waiting with nothing sent (outbox_stalled) and Admin digest lines held past their digest (digest_held, or
# the backlog from before 5471) are warnings: the check waits up to ALERT_CHECK_WAIT minutes (default 10; 0 on an
# emergency run) for them to clear first. A failed query is tried again twice.
alert_query() { # minutes
  local i r
  for i in 1 2 3; do
    r=$(sbq "select app.admin_alert_check($1) as c") && { printf '%s' "$r"; return 0; }
    [ "$i" = 3 ] || { warn "Admin alerts: the check query failed (try $i of 3), trying again in 10 seconds"; sleep 10; }
  done
  return 1
}
alertcheck() {
  if [ "$DB_BACKEND" = vps ] && ! vps_is_live; then notice "Admin alerts: not checked (the company server is not live yet)"; return 0; fi
  local minutes="${ALERT_CHECK_MINUTES:-10}" wait="${ALERT_CHECK_WAIT:-10}" r hard soft deadline
  local blocking='["no_sender_job", "no_scheduler"]'
  [ "${DEPLOY_ENV:-production}" = production ] && blocking='["no_sender_job", "no_scheduler", "no_admin"]'
  deadline=$(( $(date +%s) + wait * 60 ))
  while :; do
    r=$(alert_query "$minutes") || die "Admin alerts: the check could not run (3 tries)"
    hard=$(jq -r --argjson b "$blocking" '.[0].c | [.keys, .problems] | transpose | map(select(.[0] as $k | $b | index($k))) | map(.[1]) | join("; ")' <<<"$r")
    [ -z "$hard" ] || die "Admin alerts are off after this deploy: $hard"
    soft=$(jq -r --argjson b "$blocking" '.[0].c | [.keys, .problems] | transpose | map(select(.[0] as $k | $b | index($k) | not)) | map(.[1]) | join("; ")' <<<"$r")
    [ -n "$soft" ] && [ "$(date +%s)" -lt "$deadline" ] && { sleep 30; continue; }
    [ -z "$soft" ] || warn "Admin alerts: $soft"
    [ "$(jq -r '.[0].c.warnings // [] | length' <<<"$r")" = 0 ] || warn "Admin alerts: $(jq -r '.[0].c.warnings | join("; ")' <<<"$r")"
    notice "Admin alerts: on ($(jq -r '.[0].c.admins' <<<"$r") Admin(s) get alert emails; the outbox sent $(jq -r '.[0].c.sent_recent' <<<"$r") in the last $minutes minutes)"
    return 0
  done
}

# REQ-147 (Nov 28: "it seems like the emails still have not switched over to Amazon SES"): the deploy says whether the
# sender it just called sends through SES, and names what is missing when not. Names only, never a value.
ses_report() {
  if [ -z "${AWS_SES_ACCESS_KEY_ID:-}" ] || [ -z "${AWS_SES_SECRET_ACCESS_KEY:-}" ]; then
    warn "Amazon SES is off for the outbox: the GitHub secret(s) $( [ -z "${AWS_SES_ACCESS_KEY_ID:-}" ] && printf 'AWS_SES_ACCESS_KEY_ID ')$( [ -z "${AWS_SES_SECRET_ACCESS_KEY:-}" ] && printf 'AWS_SES_SECRET_ACCESS_KEY ')are not set: booking and system email goes through Resend"
    return 0
  fi
  if [ "$DB_BACKEND" = vps ] && ! vps_is_live; then return 0; fi
  local r
  r=$(sbq "select s.email_ses_enabled as enabled, s.email_ses_daily_max as max, coalesce(e.ses_seen_at > now() - interval '10 minutes', false) as seen,
              coalesce(e.ses_failed_at > now() - interval '15 minutes', false) as resting, left(coalesce(e.ses_error, ''), 200) as error, app.ses_email_left(now()) as left_today
         from app.settings() s left join email_provider_state e on true limit 1") || { warn "Amazon SES: its state could not be read"; return 0; }
  if [ "$(jq -r '.[0].enabled' <<<"$r")" != true ]; then warn "Amazon SES: the Program setting email_ses_enabled is off: booking and system email goes through Resend"
  elif [ "$(jq -r '.[0].seen' <<<"$r")" != true ]; then warn "Amazon SES: the sender did not report its SES keys after this deploy: check the send-outbox secrets AWS_SES_ACCESS_KEY_ID and AWS_SES_SECRET_ACCESS_KEY"
  elif [ "$(jq -r '.[0].resting' <<<"$r")" = true ]; then warn "Amazon SES refused the account in the last 15 minutes ($(jq -r '.[0].error' <<<"$r")): Resend sends until it rests"
  else notice "Amazon SES: first for booking, payment, account, staff and owner email; $(jq -r '.[0].left_today' <<<"$r") of $(jq -r '.[0].max' <<<"$r") left today; Resend after it, and for marketing"
  fi
}

# The automatic monthly owner debit (REQ-792, 6260): sent by the site's job /api/jobs/owner-debit through Airwallex; the hourly
# pg_cron job app.owner_debit_fallback moves what the job cannot send to the payout, inside the database: no deploy step.

# Calendar sync (docs/changes/2026-10-19-calendar-sync-recovery-uptime.md): the calendar-sync Edge Function with the
# site's own reader (web/src/features/calendar/ical.ts and sync-run.ts, copied beside index.ts), its job token in the
# vault, and the pg_cron call every 5 minutes. The database decides which calendar links are due
# (calendar_sync_minutes, 10 by default), so a call with nothing due costs one query.
calsync() { deploy_fn calendar-sync carmacars-calendar-sync '*/5 * * * *' 120000 calsync_job_token "Calendar sync"; }

# The three functions and their secrets only: no pg_cron change, no call (the vps-copy workflow, before the cutover:
# the copied jobs stay paused until then).
fnsync() {
  local slug dir out
  for slug in send-outbox calendar-sync; do
    sb_fn_secrets "$(fn_secrets_json "$slug")"
    dir=$(mktemp -d); fn_files "$slug" "$dir"
    out=$(sb_fn_deploy "$slug" "$dir") || die "$slug deploy failed"
    rm -rf "$dir"
    log "$slug deployed: $out; without a token it answers $(curl -sS -o /dev/null -w '%{http_code}' -X POST "$(sb_fn_test_url "$slug")") (403 expected)"
  done
  notice "Edge Functions: send-outbox, calendar-sync and their secrets deployed ($DB_BACKEND); pg_cron unchanged"
}

service_key() {
  if [ -z "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
    sb_keys
    SUPABASE_SERVICE_ROLE_KEY="$SB_SERVICE_KEY"
  fi
}

storage() {
  service_key
  local b pub code
  for b in vehicle-public vehicle-originals documents identity condition-photos agreements; do
    pub=false; [ "$b" = vehicle-public ] && pub=true
    code=$(curl -sS -o /dev/null -w '%{http_code}' "$SB_URL/storage/v1/bucket/$b" \
      -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY")
    if [ "$code" = 200 ]; then log "storage: bucket $b exists"; continue; fi
    code=$(curl -sS -o /tmp/sb-bucket.json -w '%{http_code}' -X POST "$SB_URL/storage/v1/bucket" \
      -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H 'content-type: application/json' \
      --data "$(jq -n --arg b "$b" --argjson p "$pub" '{id: $b, name: $b, public: $p, file_size_limit: 15728640}')")
    [ "${code:0:1}" = 2 ] || die "Could not create the storage bucket $b ($code): $(head -c 300 /tmp/sb-bucket.json)"
    notice "Storage: bucket $b created (public: $pub)"
  done
}

# The listing pipeline's studio backdrop and shadow (web/src/features/listing/presets), under site/backdrop/.
presets() {
  service_key
  local base="$SB_URL/storage/v1/object" f
  for f in brand_background_v1.png studio_v2.png shadow_v1.png; do
    curl -sS -f -o /dev/null -X POST "$base/vehicle-public/site/backdrop/$f" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
      -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H 'content-type: image/png' -H 'x-upsert: true' -H 'cache-control: max-age=31536000' \
      --data-binary "@$ROOT/web/src/features/listing/presets/$f" || die "Could not upload the listing preset $f"
  done
  log "photos: listing backdrop presets uploaded"
}

photos() {
  service_key
  presets
  local base="$SB_URL/storage/v1/object" marker=".seeded/stand-in-photos-v1"
  if [ "$(curl -sS -o /dev/null -w '%{http_code}' "$base/public/vehicle-public/$marker")" = 200 ]; then
    log "photos: already uploaded"; return
  fi
  local list
  list=$(mktemp)
  node -e '
    const fs = require("fs"), path = require("path");
    const dir = path.join(process.argv[1], "prototype/assets/photos");
    const cars = Object.keys(JSON.parse(fs.readFileSync(path.join(process.argv[1], "prototype/assets/photos.json"), "utf8")).cars);
    for (const f of fs.readdirSync(dir)) console.log((cars.some((s) => f.startsWith(s + "-")) ? "vehicles/" : "site/") + f + "\t" + path.join(dir, f));
  ' "$ROOT" > "$list"
  export SUPABASE_SERVICE_ROLE_KEY base
  # shellcheck disable=SC2016
  tr '\t' '\n' < "$list" | xargs -n 2 -P 8 sh -c 'ct=image/jpeg; case "$0" in *.svg) ct=image/svg+xml;; *.webp) ct=image/webp;; *.png) ct=image/png;; esac
    code=$(curl -sS -o /dev/null -w "%{http_code}" -X POST "$base/vehicle-public/$0" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
      -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H "content-type: $ct" -H "x-upsert: true" -H "cache-control: max-age=31536000" --data-binary "@$1")
    case "$code" in 2*) ;; *) echo "upload failed ($code): $0" >&2; exit 255;; esac'
  date -u +%FT%TZ | curl -sS -f -o /dev/null -X POST "$base/vehicle-public/$marker" -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
    -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H 'content-type: text/plain' -H 'x-upsert: true' --data-binary @-
  notice "Photos: $(wc -l < "$list") stand-in photos uploaded to Supabase Storage vehicle-public"
  rm -f "$list"
}

quo() {
  # the key: the repository secret when set (then kept in the vault), otherwise the vault's copy
  if [ -n "${QUO_API_KEY:-}" ]; then
    mask "$QUO_API_KEY"
    [ "$(vault_get deploy_quo_api_key)" = "$QUO_API_KEY" ] || vault_set deploy_quo_api_key "$QUO_API_KEY" "Quo API key of the CarmaCars workspace (the phone line, 0085)"
  else
    QUO_API_KEY=$(vault_get deploy_quo_api_key)
  fi
  if [ -z "$QUO_API_KEY" ]; then
    notice "Phone line: no Quo key (repository secret QUO_API_KEY). Calls and texts are not recorded and no text is sent until it is set."
    return 0
  fi
  mask "$QUO_API_KEY"
  export_env QUO_API_KEY "$QUO_API_KEY"
  local number secret have out res
  number=$(sbq "select app.phone_our_number() as n" | jq -r '.[0].n // empty')
  [ -n "$number" ] || { warn "Phone line: Site settings has no phone number; the Quo webhook was not set up"; return 0; }
  secret=$(vault_get deploy_quo_webhook_secret)
  have=no; [ -n "$secret" ] && have=yes
  out=$(mktemp); chmod 600 "$out"
  if ! res=$(cd "$ROOT" && QUO_API_KEY="$QUO_API_KEY" node --experimental-strip-types --no-warnings scripts/deploy/quo.mjs setup \
        --url "$APP_URL/api/webhooks/quo" --number "$number" --have-key "$have" --out "$out" 2>&1); then
    rm -f "$out"
    warn "Phone line: the Quo webhook could not be set up: $res"
    [ -n "$secret" ] && { mask "$secret"; export_env QUO_WEBHOOK_SECRET "$secret"; }
    return 0
  fi
  if [ -s "$out" ]; then
    secret=$(cat "$out"); mask "$secret"
    vault_set deploy_quo_webhook_secret "$secret" "Signing secret of the Quo webhook $APP_URL/api/webhooks/quo"
  fi
  rm -f "$out"
  mask "$secret"
  export_env QUO_WEBHOOK_SECRET "$secret"
  local pn wid action
  pn=$(jq -r '.phone_number_id' <<<"$res"); wid=$(jq -r '.webhook_id' <<<"$res"); action=$(jq -r '.action' <<<"$res")
  sbq "update quo_config set phone_number_id = '$(tr -cd 'A-Za-z0-9' <<<"$pn")', webhook_id = '$(tr -cd 'A-Za-z0-9' <<<"$wid")', checked_at = now()" > /dev/null
  notice "Phone line: Quo inbox $(jq -r '.number_name // "?"' <<<"$res") ($pn) for $number; webhook $wid $action"
}

# ---------------------------------------------------------------- sign-in by phone (migration 0091)
# The Standard Webhooks secret Supabase signs each Send SMS hook call with ("v1,whsec_<base64 of 32 random bytes>").
smshook() {
  local secret
  secret=$(vault_get deploy_auth_sms_hook_secret)
  if [ -z "$secret" ]; then
    secret="v1,whsec_$(openssl rand -base64 32 | tr -d '\n')"
    vault_set deploy_auth_sms_hook_secret "$secret" "Signing secret of Supabase Auth's Send SMS hook ($APP_URL/api/webhooks/auth-sms)"
    notice "Sign-in by phone: a new Send SMS hook secret is in the vault (deploy_auth_sms_hook_secret)"
  fi
  mask "$secret"; mask "${secret#v1,}"
  export_env AUTH_SMS_HOOK_SECRET "$secret"
}

# The SMS text, as web/src/features/auth/sms-hook.ts SMS_TEMPLATE says it (the hook texts it; Supabase keeps it too).
SMS_TEMPLATE="CarmaCars code: {{ .Code }}. It expires in 5 minutes. Don't share it."
phoneauth() {
  if [ "${DEPLOY_ENV:-production}" != production ]; then log "phoneauth: production only (DEPLOY_ENV=$DEPLOY_ENV); nothing changed"; return 0; fi
  : "${AUTH_SMS_HOOK_SECRET:=$(vault_get deploy_auth_sms_hook_secret)}"
  [ -n "$AUTH_SMS_HOOK_SECRET" ] || die "No Send SMS hook secret (run the smshook step before the Worker deploy)"
  mask "$AUTH_SMS_HOOK_SECRET"; mask "${AUTH_SMS_HOOK_SECRET#v1,}"
  local uri="$APP_URL/api/webhooks/auth-sms" code cfg want diff
  # the hook must be live (and refuse an unsigned call) before Supabase is told to use it
  code=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$uri" -H 'content-type: application/json' --data '{}' || true)
  if [ "$code" != 401 ]; then
    warn "Sign-in by phone: $uri answered $code to an unsigned call (expected 401); the phone provider was not switched on"
    return 0
  fi
  cfg=$(sb_auth_get)
  want=$(jq -n --arg uri "$uri" --arg sec "$AUTH_SMS_HOOK_SECRET" --arg tpl "$SMS_TEMPLATE" '{
    external_phone_enabled: true, sms_autoconfirm: false, sms_otp_length: 6, sms_otp_exp: 300, sms_max_frequency: 60, sms_template: $tpl,
    hook_send_sms_enabled: true, hook_send_sms_uri: $uri, hook_send_sms_secrets: $sec }')
  # only what differs (a secret Supabase does not show back is sent again: the same value, so nothing changes)
  diff=$(jq -n --argjson c "$cfg" --argjson w "$want" '[$w | to_entries[] | select($c[.key] != .value)] | from_entries')
  if [ "$diff" = "{}" ]; then log "phoneauth: already configured"; return 0; fi
  sb_auth_patch "$diff" > /dev/null
  cfg=$(sb_auth_get)
  jq -e --arg uri "$uri" '.external_phone_enabled == true and .hook_send_sms_enabled == true and .hook_send_sms_uri == $uri and .sms_otp_length == 6 and .sms_otp_exp == 300' <<<"$cfg" > /dev/null \
    || die "Sign-in by phone: Supabase Auth did not keep the phone settings"
  notice "Sign-in by phone: phone provider on (6-digit codes, 5 minutes), Send SMS hook $uri; changed: $(jq -r 'keys - ["hook_send_sms_secrets"] | join(", ")' <<<"$diff")$(jq -r 'if has("hook_send_sms_secrets") then ", hook secret" else "" end' <<<"$diff")"
}

for step in "$@"; do "$step"; done
