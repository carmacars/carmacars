#!/usr/bin/env bash
# REQ-1123: the app's widget and Live Activity on the Simulator, in every size and for every kind of person.
#   scripts/sim-widgets.sh build                                  the app for the Simulator, in build/apps.tgz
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
  mkdir -p build/after; cp -R "$(app)" build/after/
  tar -czf build/apps.tgz -C build after; exit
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
exit $ok
