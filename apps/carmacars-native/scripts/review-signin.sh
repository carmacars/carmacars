#!/usr/bin/env bash
# REQ-1184: Apple's demo sign-in must work, or App Review refuses the app. Signs the demo renter in with the password kept
# in the server's vault (set by apps-native.yml, platform review-account) and says yes or no. Prints no value.
set -euo pipefail
cd "$(dirname "$0")/../../.."
. scripts/deploy/lib.sh
sb_keys
EMAIL=$(tr -d '[:space:]' < apps/carmacars/store/ios/review_information/demo_user.txt)
PW=$(vault_get app_review_password)
[ -n "$PW" ] || { echo "::error::no demo password in the vault: run platform review-account"; exit 1; }
echo "::add-mask::$PW"
code=$(jq -n --arg e "$EMAIL" --arg p "$PW" '{email: $e, password: $p}' |
  curl -sS -o /dev/null -w '%{http_code}' -X POST "$SB_URL/auth/v1/token?grant_type=password" -H "apikey: $SB_SERVICE_KEY" -H 'content-type: application/json' --data-binary @-)
[ "$code" = 200 ] || { echo "::error::Apple's demo sign-in is refused ($code): run platform review-account"; exit 1; }
echo "::notice title=demo sign-in::Apple's demo account signs in"

# The same account on the live app address, as the reviewer's phone does it: every screen they can open answers.
API=https://carmacars.ca/api/m/v1; APP="x-carmacars-app: ${APP_VERSION_NAME:-1.0.39} ios"
TOKEN=$(jq -n --arg e "$EMAIL" --arg p "$PW" '{email: $e, password: $p}' |
  curl -sS -X POST "$API/auth/sign-in" -H 'content-type: application/json' -H "$APP" --data-binary @- | jq -r '.data.access_token // empty')
[ -n "$TOKEN" ] || { echo "::error::Apple's demo account cannot sign in through the app's own address"; exit 1; }
echo "::add-mask::$TOKEN"
bad=0
see() {  # name, address: yes or no only, never what it holds
  local r; r=$(curl -sS -m 40 -G "$API/$2" -H "authorization: Bearer $TOKEN" -H "$APP" -H 'x-carmacars-skin: adm' ${3:+--data-urlencode "path=$3"} | jq -r '.ok' 2>/dev/null || echo none)
  echo "demo account, $1: $([ "$r" = true ] && echo ok || echo "NOT ok")"
  [ "$r" = true ] || bad=1
}
see me me; see trips trips; see notices notices; see 'alert choices' me/notification-preferences; see 'request form' requests/account
see widget glance; see cars cars
for p in /account /account/rewards /account/profile /account/messages; do see "$p" screen "$p"; done
[ "$bad" = 0 ] || echo "::warning::a screen of Apple's demo account does not answer"

# what Apple has: with SEND=1 it gets our password
[ -z "${ASC_KEY_ID:-}" ] || APP_REVIEW_PASSWORD="${SEND:+$PW}" node apps/carmacars-native/scripts/store-demo.mjs
