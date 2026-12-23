#!/usr/bin/env bash
# REQ-1123: the app's widget and Live Activity on the Simulator, twice: as it is now, then with the storage every build up to
# 1.0.31 had (expo-widgets' own, with no App Group in the signature), which is what the owner's phone showed. Only the first
# result counts; the second is the proof of the cause.
#   scripts/sim-widgets.sh <simulator> <folder for the pictures>
set -uo pipefail
cd "$(dirname "$0")/.."
id=$1; out=$2
command -v xcodegen >/dev/null || brew install -q xcodegen
(cd scripts/widget-check && xcodegen -q) || exit 1
node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name after; ok=$?
v=$(node -p "require('expo-widgets/package.json').version")
t=$(mktemp -d); (cd "$t" && npm pack -s "expo-widgets@$v" >/dev/null && tar -xzf ./*.tgz)
cp "$t/package/ios/WidgetsStorage.swift" node_modules/expo-widgets/ios/WidgetsStorage.swift
ws=$(ls -d ios/*.xcworkspace | head -1)
if xcodebuild -workspace "$ws" -scheme "$(basename "$ws" .xcworkspace)" -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGN_IDENTITY=- ARCHS=arm64 ONLY_ACTIVE_ARCH=NO -quiet; then
  xcrun simctl uninstall "$id" ca.carmacars.app
  xcrun simctl install "$id" "$(ls -d build/sim/Build/Products/Release-iphonesimulator/*.app | head -1)"
  node scripts/sim-widgets.mjs --udid "$id" --out "$out" --name before || echo "the old storage: as expected, no data"
fi
exit $ok
