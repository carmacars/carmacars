#!/usr/bin/env bash
# REQ-1323: the Mac's side of sim-devices.mjs.
#   scripts/sim-devices.sh build                  the app for the Simulator (its site is localhost), in build/app.tgz
#   scripts/sim-devices.sh boot duo|phone|pad     starts that device with the app on it; its id goes to $GITHUB_ENV as SIM
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$1" = build ]; then
  ws=$(ls -d ios/*.xcworkspace | head -1)
  xcodebuild -workspace "$ws" -scheme "$(basename "$ws" .xcworkspace)" -configuration Release -sdk iphonesimulator \
    -destination 'generic/platform=iOS Simulator' -derivedDataPath build/sim CODE_SIGN_IDENTITY=- ARCHS=arm64 ONLY_ACTIVE_ARCH=NO -quiet
  mkdir -p build/app; cp -R "$(ls -d build/sim/Build/Products/Release-iphonesimulator/*.app | head -1)" build/app/
  tar -czf build/app.tgz -C build app; exit
fi
kind=$2
sudo xcode-select -s "$(ls -d /Applications/Xcode_*.app | sort -V | tail -1)"
x=$(xcodebuild -version | awk 'NR==1{print $2}'); echo "Xcode $x"
sudo mdutil -a -i off >/dev/null 2>&1 || true
tar -xzf build/app.tgz -C build; tar -xzf build/answers.tgz -C build
newest() { # the newest iOS runtime's device whose name matches
  xcrun simctl list devices available -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const all=[];for(const [rt,ds] of Object.entries(JSON.parse(s).devices)){const m=/iOS-(\d+)-(\d+)/.exec(rt);if(m)for(const d of ds)if(new RegExp(process.argv[1]).test(d.name))all.push([m[1]*100+ +m[2],d.name,d.udid])}all.sort((a,b)=>b[0]-a[0]||b[1].localeCompare(a[1],undefined,{numeric:true}));process.stdout.write(all[0]?.[2]??"")})' "$1"
}
if [ "$kind" = duo ]; then
  [ "$(printf '%s\n' 27.1 "$x" | sort -V | head -1)" = 27.1 ] || { echo "::error::the iPhone Duo Simulator needs Xcode 27.1, this Mac has $x"; exit 1; }
  runtime() { xcrun simctl list runtimes -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).runtimes.filter(r=>r.isAvailable&&(r.supportedDeviceTypes??[]).some(t=>/iPhone-Duo/.test(t.identifier)));process.stdout.write(r.at(-1)?.identifier??"")})'; }
  rt=$(runtime); [ -n "$rt" ] || { xcodebuild -downloadPlatform iOS; rt=$(runtime); }
  [ -n "$rt" ] || { echo "::error::no iOS runtime here has the iPhone Duo"; xcrun simctl list runtimes; exit 1; }
  id=$(newest '^iPhone Duo'); [ -n "$id" ] || id=$(xcrun simctl create 'iPhone Duo' com.apple.CoreSimulator.SimDeviceType.iPhone-Duo "$rt")
  # pinned: read before use (Dec 24), MIT, no network
  git init -q build/duoctl; git -C build/duoctl fetch -q --depth 1 https://github.com/skarol/duoctl c6ff3e961a9858fb061907448e702d7d1617dc4a; git -C build/duoctl checkout -q FETCH_HEAD
  echo "DUOCTL=$PWD/build/duoctl/bin/duoctl" >> "$GITHUB_ENV"
elif [ "$kind" = pad ]; then id=$(newest '^iPad Pro 13')
else id=$(newest '^iPhone [0-9]+ Pro$'); fi
[ -n "$id" ] || { echo "::error::no Simulator for $kind"; xcrun simctl list devices available; exit 1; }
[ "$kind" = duo ] || command -v xcodegen >/dev/null || brew install -q xcodegen
xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b >/dev/null
# a Simulator's first start keeps the Mac busy for minutes and the app then looks stuck (Dec 23)
for _ in $(seq 1 40); do l=$(sysctl -n vm.loadavg | awk '{print int($2)}'); [ "$l" -lt 25 ] && break; sleep 15; done; echo "load $l"
xcrun simctl install "$id" "$(ls -d build/app/*.app | head -1)"
echo "SIM=$id" >> "$GITHUB_ENV"
