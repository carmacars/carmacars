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
  # "nocode": the phone does not hand the activity's drawing code to the widget, as on every build before 1.0.32 (the owner's
  # empty black box, Dec 23 and 24). The activity must then still say its title and line. The same app, started with
  # -endsAtOnce 1, has its activity ended at once and left on the Lock Screen, as iOS does after 8 hours; with -keepLeftover 1 it
  # leaves it there, as every build before 1.0.36 did (sim-widgets.mjs, --only lock).
  node scripts/sim-nocode.mjs || exit 1
  build || exit 1
  mkdir -p build/nocode; cp -R "$(app)" build/nocode/
  tar -czf build/apps.tgz -C build after nocode; exit
fi
id=$1; out=$2; mkdir -p "$out"
say() { echo "$(date +%T) $*" | tee -a "$out/log.txt"; }
load() { sysctl -n vm.loadavg | awk '{print int($2)}'; }
put() { xcrun simctl uninstall "$id" ca.carmacars.app 2>/dev/null; xcrun simctl install "$id" "$(ls -d build/"$1"/*.app | head -1)"; }
# a Simulator can hang while it starts (Dec 24: one Mac waited an hour): 6 minutes, then it is started again, three times at most
up=0
for _ in 1 2 3; do
  perl -e 'alarm 360; exec @ARGV' xcrun simctl bootstatus "$id" -b > /dev/null && { up=1; break; }
  say "Simulator did not start: again"; xcrun simctl shutdown "$id"; killall -9 com.apple.CoreSimulator.CoreSimulatorService 2>/dev/null; sleep 10
done
[ "$up" = 1 ] || { say "Simulator does not start"; exit 1; }
for _ in $(seq 1 40); do [ "$(load)" -lt 25 ] && break; sleep 15; done; say "Simulator up, load $(load)"
put after; say "app installed"
command -v xcodegen >/dev/null || brew install -q xcodegen
(cd scripts/widget-check && xcodegen -q) || exit 1
ok=0
node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name after --only cards 2>&1 | tee -a "$out/log.txt"; [ "${PIPESTATUS[0]}" = 0 ] || ok=1
if [ -d build/nocode ]; then
  put nocode; say "app without the activity's drawing code installed"
  node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name nocode --only lock 2>&1 | tee -a "$out/log.txt"; [ "${PIPESTATUS[0]}" = 0 ] || ok=1
fi
[ "${ONLY_CARDS:-}" = true ] && exit $ok
put after; say "app installed again"
node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name after 2>&1 | tee -a "$out/log.txt"; [ "${PIPESTATUS[0]}" = 0 ] || ok=1
exit $ok
