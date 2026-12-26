#!/usr/bin/env bash
# REQ-844: the Google Play phone pictures (1080 x 1920) from the real app on the Android emulator, the same screens and
# headline bands as the App Store ones (sim-shots.sh). Run by apps-native.yml (platform android-test) after
# emulator-smoke.sh, which installs the app. Output: build/shots/android/<n>-<name>.png
set -euo pipefail
cd "$(dirname "$0")/.."
API="${APP_API_URL:-https://carmacars.ca}"
PKG=ca.carmacars.app
OUT=build/shots/android
mkdir -p "$OUT"
slug=$(curl -fsS "$API/api/m/v1/book/fleet" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const c=(j.data??j).cars??[];process.stdout.write(c[0]?.slug??"")})')
[ -n "$slug" ] || { echo "::error::no car in $API/api/m/v1/book/fleet"; exit 1; }
size=$(adb shell wm size | tr -d "\r" | awk '{print $NF}')
[ "$size" = 1080x1920 ] || { echo "::error::the emulator screen is $size, not 1080x1920 (profile in apps-native.yml)"; exit 1; }
# a clean status bar: 9:41, full battery and signal, no other icons
adb shell settings put global sysui_demo_allowed 1
demo() { adb shell am broadcast -a com.android.systemui.demo -e command "$@" >/dev/null; }
for s in "1-home|" "2-cars|cars" "3-car|cars/$slug" "4-request|book?car=$slug" "5-delivery|delivery" "6-list-your-car|list-your-car"; do
  file=${s%%|*}; path=${s#*|}
  # each picture from a fresh app: the request page showed "We kept your place" from the smoke test
  adb shell pm clear "$PKG" >/dev/null
  adb shell am start -W -a android.intent.action.VIEW -d "carmacars:///$path" "$PKG" >/dev/null
  sleep 20
  # opening a page asks a visitor for nothing (Twilio's add-on asked for the microphone at every first start, Dec 25)
  if adb shell dumpsys activity activities | grep -E "(top|m)ResumedActivity" | grep -q GrantPermissionsActivity; then
    adb exec-out screencap -p > "$OUT/$file.png"; echo "::error::the app asks for a permission as /$path opens"; exit 1
  fi
  demo enter; demo clock -e hhmm 0941; demo battery -e level 100 -e plugged false; demo network -e wifi show -e level 4 -e fully true; demo notifications -e visible false
  sleep 1
  adb exec-out screencap -p > "$OUT/$file.png"
done
demo exit
npm i --no-save --no-audit --no-fund sharp@0.34 >/dev/null
node scripts/shot-bands.mjs build/shots
