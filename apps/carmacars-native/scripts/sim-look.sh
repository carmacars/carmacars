#!/usr/bin/env bash
# What the system draws over a page of the real app on the iPhone Simulator, and which switch takes it away (REQ-1323): sim-look.m
# is loaded into the app that is already built and does one step at a time, with a picture after each.
#   bash scripts/sim-look.sh      (platform sim-look, with apps_run = the run that built the app)
set -uo pipefail
mkdir -p build/tour; out=$PWD/build/tour; app=ca.carmacars.app; rm -f /tmp/look.*
node -e 'import("./scripts/answers.mjs").then((m)=>m.replay({dir:"build/answers",port:3000}))' > build/web.log 2>&1 &
sdk=$(xcrun --sdk iphonesimulator --show-sdk-path)
xcrun --sdk iphonesimulator clang -arch arm64 -target arm64-apple-ios26.0-simulator -isysroot "$sdk" -fobjc-arc -dynamiclib -framework UIKit -framework Foundation scripts/sim-look.m -o /tmp/look.dylib || exit 1
codesign -s - /tmp/look.dylib
shot() { sleep 4; xcrun simctl io "$SIM" screenshot "$out/$1.png" >/dev/null 2>&1; }
xcrun simctl terminate "$SIM" $app 2>/dev/null
SIMCTL_CHILD_DYLD_INSERT_LIBRARIES=/tmp/look.dylib xcrun simctl launch "$SIM" $app; sleep 60; shot 0-start
for n in 1 2 3 4 5 6 7 8 9; do echo $n > /tmp/look.cmd; sleep 3; shot "$n"; cp /tmp/look.txt "$out/look.txt"; done
bash scripts/tour-shots.sh "$RUN"
