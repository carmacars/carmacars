#!/usr/bin/env bash
# REQ-1123: the signed app and its widget extension must both carry the shared keychain group, or the widget never sees what
# the app writes and a Live Activity is an empty black box (Dec 13 to 23: every widget said "Sign in" while signed in). Run on
# the exported .ipa before the upload; it fails the build when a needed entitlement is missing.
set -euo pipefail
ipa=${1:-build/CarmaCars.ipa}
suffix=.ca.carmacars.app.widgets
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
unzip -q "$ipa" -d "$dir"
app=$(ls -d "$dir"/Payload/*.app | head -1)
fail=0
check() { # bundle, label, keys...
  local b=$1 label=$2; shift 2
  local ent team; ent=$(codesign -d --entitlements - --xml "$b" 2>/dev/null | plutil -convert xml1 -o - - 2>/dev/null || true)
  echo "== $label entitlements"; echo "$ent" | grep -E '<key>|<string>' | sed 's/^[[:space:]]*//' | head -40
  for k in "$@"; do grep -q "<key>$k</key>" <<<"$ent" || { echo "::error::$label is signed without $k"; fail=1; }; done
  # the group's prefix must be the one Apple gave this app, or the phone refuses the storage
  team=$(grep -A1 '<key>application-identifier</key>' <<<"$ent" | sed -n 's/.*<string>\([A-Z0-9]*\)\..*/\1/p')
  grep -q "<string>$team$suffix</string>" <<<"$ent" || { echo "::error::$label has no keychain group $team$suffix"; fail=1; }
}
check "$app" "app" keychain-access-groups aps-environment
# REQ-1364: a build for the store takes alerts from Apple's live service, and lets the site start and change Dynamic Island cards
codesign -d --entitlements - --xml "$app" 2>/dev/null | plutil -extract aps-environment raw -o - - 2>/dev/null | grep -qx production || { echo "::error::app is not signed for Apple's live alerts (aps-environment production)"; fail=1; }
# REQ-1560: urgent alerts come through a Focus; without it they still arrive, as ordinary ones, so the build goes on
codesign -d --entitlements - --xml "$app" 2>/dev/null | grep -q 'usernotifications.time-sensitive' || echo "::warning::app is signed without time-sensitive alerts: turn the capability on for the App ID"
[ "$(plutil -extract ExpoWidgets_EnablePushNotifications raw -o - "$app/Info.plist" 2>/dev/null)" = true ] || { echo "::error::Dynamic Island cards cannot be pushed (ExpoWidgets_EnablePushNotifications)"; fail=1; }
n=0
for ext in "$app"/PlugIns/ExpoWidgets*.appex; do
  [ -d "$ext" ] || continue
  n=$((n + 1)); check "$ext" "$(basename "$ext")" keychain-access-groups
done
[ "$n" = 1 ] || { echo "::error::the widget extension is not in the app"; fail=1; }
exit $fail
