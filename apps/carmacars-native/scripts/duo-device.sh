#!/usr/bin/env bash
# The iPhone Duo of the Simulator and the tool that folds it, for sim-devices.sh and sim-shots.sh (both source this file):
# build/duo.id = its id, build/duoctl/bin/duoctl = the tool. Needs Xcode 27.1.
x=$(xcodebuild -version | awk 'NR==1{print $2}')
[ "$(printf '%s\n' 27.1 "$x" | sort -V | head -1)" = 27.1 ] || { echo "::error::the iPhone Duo Simulator needs Xcode 27.1, this Mac has $x"; exit 1; }
runtime() { xcrun simctl list runtimes -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s).runtimes.filter(r=>r.isAvailable&&(r.supportedDeviceTypes??[]).some(t=>/iPhone-Duo/.test(t.identifier)));process.stdout.write(r.at(-1)?.identifier??"")})'; }
rt=$(runtime); [ -n "$rt" ] || { xcodebuild -downloadPlatform iOS; rt=$(runtime); }
[ -n "$rt" ] || { echo "::error::no iOS runtime here has the iPhone Duo"; xcrun simctl list runtimes; exit 1; }
id=$(xcrun simctl list devices available -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(Object.values(JSON.parse(s).devices).flat().find(d=>/^iPhone Duo/.test(d.name))?.udid??""))'); [ -n "$id" ] || id=$(xcrun simctl create 'iPhone Duo' com.apple.CoreSimulator.SimDeviceType.iPhone-Duo "$rt")
# pinned: read before use (Dec 24), MIT, no network
git init -q build/duoctl; git -C build/duoctl fetch -q --depth 1 https://github.com/skarol/duoctl c6ff3e961a9858fb061907448e702d7d1617dc4a; git -C build/duoctl checkout -q FETCH_HEAD
mkdir -p build; printf %s "$id" > build/duo.id
