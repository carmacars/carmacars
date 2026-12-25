#!/usr/bin/env bash
# What the system draws over a page of the real app on the iPhone Simulator, and which switch takes it away (REQ-1323): the
# debugger reads the running app's views, tries one thing at a time and takes a picture after each. No new build is needed.
#   bash scripts/sim-look.sh      (platform sim-look, with apps_run = the run that built the app)
set -uo pipefail
mkdir -p build/tour; out=$PWD/build/tour; app=ca.carmacars.app
node -e 'import("./scripts/answers.mjs").then((m)=>m.replay({dir:"build/answers",port:3000}))' > build/web.log 2>&1 &
sleep 3
sudo DevToolsSecurity -enable >/dev/null 2>&1
xcrun simctl launch "$SIM" $app; sleep 45; xcrun simctl launch "$SIM" $app; sleep 10
shot() { sleep 3; xcrun simctl io "$SIM" screenshot "$out/$1.png" >/dev/null 2>&1; bash scripts/tour-shots.sh "$RUN" || true; }
pid=$(pgrep -f 'CarmaCars.app/CarmaCars' | head -1); echo "pid $pid"
db() { { echo "== $1"; sudo lldb -p "$pid" --batch -o "expr -l objc -O -- $2" -o detach 2>&1 | tail -n +4; } >> "$out/look.txt"; }
each() { echo "NSMutableArray *q=(id)[NSMutableArray arrayWithArray:(id)[(id)[UIApplication sharedApplication] windows]]; NSMutableString *o=(id)[NSMutableString string]; while((unsigned long)[q count]>0){ id v=(id)[q objectAtIndex:0]; (void)[q removeObjectAtIndex:0]; (void)[q addObjectsFromArray:(id)[v subviews]]; NSString *n=(id)NSStringFromClass((Class)[v class]); $1 } o"; }
is() { echo "(BOOL)[v isKindOfClass:(Class)NSClassFromString(@\"$1\")]"; }
shot 0-start
db views "(id)[(id)[(id)[UIApplication sharedApplication] keyWindow] recursiveDescription]"
db scrolls "$(each "if($(is UIScrollView)) (void)[o appendFormat:@\"%@ %p hidden=%@ style=%@ ui=%@\n\", n, v, (id)[v valueForKeyPath:@\"topEdgeEffect.hidden\"], (id)[v valueForKeyPath:@\"topEdgeEffect.style\"], (id)[v valueForKey:@\"overrideUserInterfaceStyle\"]];")"
db bars "$(each "if($(is UINavigationBar)) (void)[o appendFormat:@\"%@ %@ ui=%@\n%@\n\", n, v, (id)[v valueForKey:@\"overrideUserInterfaceStyle\"], (id)[v valueForKey:@\"standardAppearance\"]];")"
db hide-every-veil "$(each "if($(is UIScrollView)) { (void)[v setValue:(id)[(Class)NSClassFromString(@\"UIScrollEdgeEffectStyle\") softStyle] forKeyPath:@\"topEdgeEffect.style\"]; (void)[v setValue:@YES forKeyPath:@\"topEdgeEffect.hidden\"]; (void)[o appendString:@\"x\"]; }")"; shot 1-every-veil-hidden
db svg "$(each "if((BOOL)[n containsString:@\"SvgView\"] && (BOOL)[[v superview] isKindOfClass:(Class)NSClassFromString(@\"UIView\")]) (void)[o appendFormat:@\"%@\n\", v];")"
db pocket "$(each "if((BOOL)[n containsString:@\"Pocket\"] || (BOOL)[n containsString:@\"EdgeEffect\"]) { (void)[o appendFormat:@\"%@ in %@\n\", v, (id)[v superview]]; (void)[v setValue:@YES forKey:@\"hidden\"]; }")"; shot 2-pockets-hidden
db barback "$(each "if((BOOL)[n containsString:@\"BarBackground\"]) { (void)[o appendFormat:@\"%@ in %@\n\", v, (id)[v superview]]; (void)[v setValue:@YES forKey:@\"hidden\"]; }")"; shot 3-bar-back-hidden
db dark "$(each "if($(is UIWindow)) (void)[v setValue:@2 forKey:@\"overrideUserInterfaceStyle\"];")"; shot 4-window-dark
db nobar "$(each "if($(is UINavigationBar)) (void)[v setValue:@YES forKey:@\"hidden\"];")"; shot 5-no-bar
db views-after "(id)[(id)[(id)[UIApplication sharedApplication] keyWindow] recursiveDescription]"
shot 6-end
