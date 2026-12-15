#!/usr/bin/env bash
# REQ-1123: the signed app and its widget extension must both carry the app group, or the widget never sees what the app
# writes (Dec 13: the archive was built unsigned, the export kept no entitlements, and every widget said "Sign in" while
# signed in). Run on the exported .ipa before the upload; it fails the build when a needed entitlement is missing.
set -euo pipefail
ipa=${1:-build/CarmaCars.ipa}
group=${2:-group.ca.carmacars.app}
mode=${3:-group} # nogroup: a build made on purpose without the group still needs push
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
unzip -q "$ipa" -d "$dir"
app=$(ls -d "$dir"/Payload/*.app | head -1)
fail=0
check() { # bundle, label, keys...
  local b=$1 label=$2; shift 2
  local ent; ent=$(codesign -d --entitlements - --xml "$b" 2>/dev/null | plutil -convert xml1 -o - - 2>/dev/null || true)
  echo "== $label entitlements"; echo "$ent" | grep -E '<key>|<string>' | sed 's/^[[:space:]]*//' | head -40
  for k in "$@"; do
    [ "$mode" = nogroup ] && [ "$k" = com.apple.security.application-groups ] && continue
    if ! grep -q "<key>$k</key>" <<<"$ent"; then echo "::error::$label is signed without $k"; fail=1; fi
  done
  if [ "$mode" != nogroup ] && ! grep -q "<string>$group</string>" <<<"$ent"; then echo "::error::$label has no app group $group"; fail=1; fi
}
check "$app" "app" com.apple.security.application-groups aps-environment
for ext in "$app"/PlugIns/*.appex; do
  [ -d "$ext" ] || continue
  case "$(basename "$ext")" in ExpoWidgets*) check "$ext" "$(basename "$ext")" com.apple.security.application-groups ;; esac
done
exit $fail
