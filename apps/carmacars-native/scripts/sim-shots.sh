#!/usr/bin/env bash
# App Store screenshots from the real app (REQ-844, REQ-855): a Release build for the iOS Simulator, opened on the newest
# iPhone Pro Max (6.9", 1320 x 2868) and iPad Pro 13" (2064 x 2752), each public screen opened by its site link the way
# a tapped link opens it, the clock set to 9:41 with a full battery. Run by apps-native.yml (platform screenshots) after
# `expo prebuild --platform ios`. Output: build/shots/<device>/<n>-<name>.png
set -euo pipefail
cd "$(dirname "$0")/.."
API="${APP_API_URL:-https://carmacars.ca}"
OUT=build/shots
mkdir -p "$OUT"

ws=$(ls -d ios/*.xcworkspace | head -1)
scheme=$(basename "$ws" .xcworkspace)
xcodebuild -workspace "$ws" -scheme "$scheme" -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGNING_ALLOWED=NO -quiet
app=$(ls -d build/sim/Build/Products/Release-iphonesimulator/*.app | head -1)
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")

# a real car for the car page and the request form: the first car of the live fleet
slug=$(curl -fsS "$API/api/m/v1/book/fleet" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const c=(j.data??j).cars??[];process.stdout.write(c[0]?.slug??"")})')
[ -n "$slug" ] || { echo "::error::no car in $API/api/m/v1/book/fleet"; exit 1; }

SCREENS=("1-home|/" "2-cars|/cars" "3-car|/cars/$slug" "4-request|/book?car=$slug" "5-how-it-works|/how-it-works" "6-list-your-car|/list-your-car")

newest() { xcrun simctl list devicetypes | grep -E "$1" | sed -E 's/.*\((com\.apple[^)]*)\).*/\1/' | tail -1; }
runtime=$(xcrun simctl list runtimes | grep -E '^iOS' | grep -v unavailable | sed -E 's/.* - (com\.apple[^ ]*).*/\1/' | tail -1)

for dev in "iphone|iPhone [0-9]+ Pro Max" "ipad|iPad Pro 13-inch"; do
  name=${dev%%|*}; type=$(newest "${dev#*|}")
  [ -n "$type" ] || { echo "::error::no simulator type for ${dev#*|}"; exit 1; }
  id=$(xcrun simctl create "shots-$name" "$type" "$runtime")
  xcrun simctl boot "$id"
  xcrun simctl bootstatus "$id" -b >/dev/null
  xcrun simctl status_bar "$id" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  xcrun simctl install "$id" "$app"
  # the alert permission is asked at sign-in, never on these screens; location is not asked either
  xcrun simctl launch "$id" "$bundle" >/dev/null
  sleep 25
  mkdir -p "$OUT/$name"
  for s in "${SCREENS[@]}"; do
    file=${s%%|*}; path=${s#*|}
    xcrun simctl openurl "$id" "carmacars://${path}"
    sleep 12
    xcrun simctl io "$id" screenshot --type=png "$OUT/$name/$file.png" >/dev/null
  done
  xcrun simctl shutdown "$id"; xcrun simctl delete "$id"
done
ls -R "$OUT"
