#!/usr/bin/env bash
# REQ-326 (Nov 29: the paid phone-testing tool is dropped; tests use the Android emulator): installs the test APK on the
# running Android emulator, opens the public screens by their site links the way a tapped link opens them, and fails when
# the app crashes or stops. Run by apps-native.yml (platform android-test) inside the emulator step.
#   scripts/emulator-smoke.sh <apk> [out dir]      writes one screenshot a screen into the out dir
set -euo pipefail
APK="${1:?usage: emulator-smoke.sh <apk> [out dir]}"
OUT="${2:-build/emulator}"
PKG=ca.carmacars.app
mkdir -p "$OUT"
adb wait-for-device
adb install -r -g "$APK"
adb logcat -c
# the app's own first screen, then site links the app opens (app.config.ts APP_LINK_PATHS)
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null
sleep 10
adb exec-out screencap -p > "$OUT/0-launch.png"
SCREENS=("1-cars|/cars" "2-book|/book" "3-sign-in|/sign-in" "4-saved|/saved")
fail=0
adb shell pidof "$PKG" >/dev/null || { echo "::error title=emulator::the app is not running after launch"; fail=1; }
for s in "${SCREENS[@]}"; do
  name="${s%%|*}"; path="${s#*|}"
  adb shell am start -W -a android.intent.action.VIEW -d "https://carmacars.ca$path" "$PKG" >/dev/null
  sleep 8
  adb exec-out screencap -p > "$OUT/$name.png"
  if ! adb shell pidof "$PKG" >/dev/null; then echo "::error title=emulator::the app is not running after opening $path"; fail=1; fi
done
if adb logcat -d -b crash | grep -q "$PKG"; then
  echo "::error title=emulator::the app crashed"; adb logcat -d -b crash | grep -A20 "$PKG" | head -60; fail=1
fi
[ "$fail" = 0 ] && echo "emulator: launch and ${#SCREENS[@]} site links opened, no crash"
exit "$fail"
