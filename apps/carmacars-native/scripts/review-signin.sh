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
