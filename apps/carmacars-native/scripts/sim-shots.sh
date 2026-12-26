#!/usr/bin/env bash
# App Store screenshots from the real app (REQ-844, REQ-855): a Release build for the iOS Simulator, opened on the newest
# iPhone Pro Max (6.9", 1320 x 2868), iPad Pro 13" (2064 x 2752) and iPhone Duo (closed 1398 x 2034, open 2853 x 2007), each public screen opened by its site link the way
# a tapped link opens it, the clock set to 9:41 with a full battery. Run by apps-native.yml (platform screenshots) after
# `expo prebuild --platform ios`. Output: build/shots/<device>/<n>-<name>.png
set -euo pipefail
cd "$(dirname "$0")/.."
API="${APP_API_URL:-https://carmacars.ca}"
OUT=build/shots
mkdir -p "$OUT"

# signed ad hoc like sim-widgets.sh: unsigned, the app has no keychain group and every launch reported a widget error to the live site
ws=$(ls -d ios/*.xcworkspace | head -1)
scheme=$(basename "$ws" .xcworkspace)
xcodebuild -workspace "$ws" -scheme "$scheme" -configuration Release -sdk iphonesimulator \
  -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGN_IDENTITY=- ARCHS=arm64 ONLY_ACTIVE_ARCH=NO -quiet
app=$(ls -d build/sim/Build/Products/Release-iphonesimulator/*.app | head -1)
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")

# a real car for the car page and the request form: the first car of the live fleet
slug=$(curl -fsS "$API/api/m/v1/book/fleet" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const c=(j.data??j).cars??[];process.stdout.write(c[0]?.slug??"")})')
[ -n "$slug" ] || { echo "::error::no car in $API/api/m/v1/book/fleet"; exit 1; }

SCREENS=("1-home|/" "2-cars|/cars" "3-car|/cars/$slug" "4-request|/book?car=$slug" "5-delivery|/delivery" "6-list-your-car|/list-your-car")

# an available device of that kind on the newest iOS runtime the runner has (device type and runtime must match)
pick() {
  xcrun simctl list devices available -j | node -e '
    let s=""; process.stdin.on("data",d=>s+=d).on("end",()=>{
      const re=new RegExp(process.argv[1]); const all=[];
      for (const [rt,ds] of Object.entries(JSON.parse(s).devices)) { const m=/iOS-(\d+)-(\d+)/.exec(rt); if (!m) continue;
        for (const d of ds) if (re.test(d.name)) all.push({v:+m[1]*100+ +m[2], name:d.name, id:d.udid}); }
      all.sort((x,y)=>y.v-x.v||y.name.localeCompare(x.name, undefined, {numeric:true}));
      if (all[0]) { console.error("simulator: "+all[0].name); process.stdout.write(all[0].id); }
    })' "$1"
}

# the iPhone Duo, closed and open: its pictures put the iPhone Duo mark on the App Store page
. scripts/duo-device.sh
duo() { build/duoctl/bin/duoctl -d "$(cat build/duo.id)" "$@"; }
# right after a boot the inner screen stays dark (Dec 25, run 51718776070): the app is opened first, then the phone, up to 5 times
unfold() { for _ in 1 2 3 4 5; do duo open && return 0; duo close || true; xcrun simctl launch "$(cat build/duo.id)" "$bundle" >/dev/null || true; sleep 10; done; return 1; }

# DEVICES: only some of them, for a trial
for dev in ${DEVICES:-iphone ipad duo-closed duo-open}; do
  name=$dev
  case $dev in iphone) id=$(pick '^iPhone [0-9]+ Pro Max$');; ipad) id=$(pick '^iPad Pro 13-inch');; *) id=$(cat build/duo.id);; esac
  [ -n "$id" ] || { echo "::error::no available simulator for $dev"; xcrun simctl list devices available; exit 1; }
  xcrun simctl boot "$id" 2>/dev/null || true # the iPhone Duo is still on from its closed round
  xcrun simctl bootstatus "$id" -b >/dev/null
  xcrun simctl status_bar "$id" override --time 9:41 --batteryState discharging --batteryLevel 100 --cellularBars 4 --wifiBars 3
  # a fresh app: the opened Duo showed "We kept your place" from its closed round
  xcrun simctl uninstall "$id" "$bundle" 2>/dev/null || true
  xcrun simctl install "$id" "$app"
  case $dev in duo-closed) duo close; duo rotate portrait;; duo-open) xcrun simctl launch "$id" "$bundle" >/dev/null; sleep 20; unfold; duo rotate landscape;; esac
  # the alert permission is asked at sign-in, never on these screens; location is not asked either
  pid=$(xcrun simctl launch "$id" "$bundle" | awk '{print $NF}')
  sleep 25
  # a crash at start shows here: the app's process, its crash reports and its last log lines go with the shots
  mkdir -p "$OUT/diag/$name"
  if ps -p "$pid" >/dev/null 2>&1; then echo "APP RUNNING after 25 s (pid $pid)"; else echo "APP NOT RUNNING after 25 s (pid $pid)"; fi | tee "$OUT/diag/$name/running.txt"
  for r in ~/Library/Logs/DiagnosticReports/*CarmaCars*; do [ -f "$r" ] || continue; cp "$r" "$OUT/diag/$name/"; echo "CRASH REPORT $r"; head -c 4000 "$r"; echo; grep -A6 "\"exception\"\|\"asi\"\|NSInvalidArgument\|reason" "$r" | head -60; done
  xcrun simctl spawn "$id" log show --last 2m --style compact --predicate 'process == "CarmaCars" AND (messageType == error OR messageType == fault OR eventMessage CONTAINS[c] "exception" OR eventMessage CONTAINS[c] "fatal")' > "$OUT/diag/$name/log.txt" 2>&1 || true
  tail -40 "$OUT/diag/$name/log.txt" || true
  mkdir -p "$OUT/$name"
  for s in "${SCREENS[@]}"; do
    file=${s%%|*}; path=${s#*|}
    # a launch argument, not a carmacars:// link: the simulator asks "Open in CarmaCars?" over the screen for a link
    xcrun simctl launch --terminate-running-process "$id" "$bundle" -shotPath "$path" >/dev/null
    sleep 18
    case $dev in duo-*) duo screenshot "$OUT/$name/$file.png";; *) xcrun simctl io "$id" screenshot --type=png "$OUT/$name/$file.png";; esac >/dev/null
  done
  # the whole home page on the iPhone, stretch by stretch (a layout check of the real build: tall or cut sections show here)
  if [ "$name" = iphone ]; then
    mkdir -p "$OUT/diag/iphone/home"
    for y in 0 800 1600 2400 3200 4000 4800 5600 6400 7200 8000 8800 9600 10400; do
      xcrun simctl launch --terminate-running-process "$id" "$bundle" -shotPath / -shotScroll "$y" >/dev/null
      sleep 16
      xcrun simctl io "$id" screenshot --type=png "$OUT/diag/iphone/home/$(printf %05d "$y").png" >/dev/null
    done
  fi
  [ "$dev" = duo-closed ] || xcrun simctl shutdown "$id"
done
# REQ-1006: a short headline band over each shot that says what the person gets (scripts/shot-bands.mjs)
npm i --no-save --no-audit --no-fund sharp@0.34 >/dev/null
node scripts/shot-bands.mjs "$OUT"
ls -R "$OUT"
