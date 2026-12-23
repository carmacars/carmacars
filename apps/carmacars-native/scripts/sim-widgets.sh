#!/usr/bin/env bash
# REQ-1123: the app's widget and Live Activity on the Simulator, twice: as it is now, then with the storage every build up to
# 1.0.31 had (expo-widgets' own, with no App Group in the signature), which is what the owner's phone showed. Only the first
# result counts; the second is the proof of the cause.
#   scripts/sim-widgets.sh build                                  the app for the Simulator, both ways, in build/apps.tgz
#   scripts/sim-widgets.sh <simulator> <folder for the pictures>
set -uo pipefail
cd "$(dirname "$0")/.."
build() {
  local ws; ws=$(ls -d ios/*.xcworkspace | head -1)
  xcodebuild -workspace "$ws" -scheme "$(basename "$ws" .xcworkspace)" -configuration Release -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGN_IDENTITY=- ARCHS=arm64 ONLY_ACTIVE_ARCH=NO -quiet
}
if [ "$1" = build ]; then
  app() { ls -d build/sim/Build/Products/Release-iphonesimulator/*.app | head -1; }
  build || exit 1
  mkdir -p build/after build/before; cp -R "$(app)" build/after/
  v=$(node -p "require('expo-widgets/package.json').version")
  t=$(mktemp -d); (cd "$t" && npm pack -s "expo-widgets@$v" >/dev/null && tar -xzf ./*.tgz)
  cp "$t/package/ios/WidgetsStorage.swift" node_modules/expo-widgets/ios/WidgetsStorage.swift
  build && cp -R "$(app)" build/before/
  tar -czf build/apps.tgz -C build after before; exit
fi
id=$1; out=$2; mkdir -p "$out"
say() { echo "$(date +%T) $*" | tee -a "$out/log.txt"; }
load() { sysctl -n vm.loadavg | awk '{print int($2)}'; }
put() { xcrun simctl uninstall "$id" ca.carmacars.app 2>/dev/null; xcrun simctl install "$id" "$(ls -d build/"$1"/*.app | head -1)"; }
xcrun simctl bootstatus "$id" -b > /dev/null
for _ in $(seq 1 40); do [ "$(load)" -lt 25 ] && break; sleep 15; done; say "Simulator up, load $(load)"
put after; say "app installed"
command -v xcodegen >/dev/null || brew install -q xcodegen
(cd scripts/widget-check && xcodegen -q) || exit 1
node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name after 2>&1 | tee -a "$out/log.txt"; ok=${PIPESTATUS[0]}
if ls -d build/before/*.app >/dev/null 2>&1; then
  say "with the old storage"; put before
  node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name before 2>&1 | tee -a "$out/log.txt"
fi
exit $ok
