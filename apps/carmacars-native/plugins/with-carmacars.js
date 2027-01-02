// What the generated Android project needs beyond the Expo plugins: the phone's backups never carry the app's data (the
// session lives in the Keystore and must not move to another phone), no clear-text traffic, and the "can this phone
// call or text" question Android 11 and later only answers for declared intents.
// One AudioSwitch on Android: LiveKit (team calls) ships its fork of Twilio's AudioSwitch (com.github.davidliu) and the Twilio
// Voice SDK (phone calls) pulls com.twilio:audioswitch, the same classes twice, so the release build stops at
// checkReleaseDuplicateClasses. The app keeps the fork, which keeps the original API the Voice SDK calls.
const fs = require('node:fs');
const path = require('node:path');
// loaded when a plugin runs, not when the file is read: the tests read neverEmpty without an installed app (the CI fast job)
const lazy = (name) => (...args) => require('expo/config-plugins')[name](...args);
const [withAndroidManifest, withAppBuildGradle, withDangerousMod, withEntitlementsPlist, withGradleProperties] = ['withAndroidManifest', 'withAppBuildGradle', 'withDangerousMod', 'withEntitlementsPlist', 'withGradleProperties'].map(lazy);
const withMainActivity = lazy('withMainActivity');

// REQ-1123: the app hands the widget and the Live Activities their data through a keychain group of the team, not an App
// Group (WidgetsStorage.swift says why). The app's own group stays first: that is where the sign-in is kept, out of the
// widget's reach.
const TEAM = process.env.APP_APPLE_TEAM_ID || 'MU84735TV9';
const WIDGET_GROUP = `${TEAM}.ca.carmacars.app.widgets`;
const EXT = 'ExpoWidgetsTarget';
// REQ-1123: a Live Activity whose widget code is missing says its title and line (ActivityFallback.swift), never an empty box
const PATCHES = [
  ['Widgets/WidgetLiveActivity.swift', `      WidgetsDynamicView(name: context.activityID, kind: .liveActivity, node: node)
    } else {
      EmptyView()
    }
  }
}

private struct LiveActivityBannerView`, `      WidgetsDynamicView(name: context.activityID, kind: .liveActivity, node: node)
    } else if nodes.isEmpty {
      ActivitySectionFallback(sectionName: sectionName, props: context.state.props)
    }
  }
}

private struct LiveActivityBannerView`],
  ['Widgets/WidgetLiveActivity.swift', `    } else if let node = nodes["banner"] as? [String: Any] {
      WidgetsDynamicView(name: context.activityID, kind: .liveActivity, node: node)
    } else {
      EmptyView()
    }`, `    } else if let node = nodes["banner"] as? [String: Any] {
      WidgetsDynamicView(name: context.activityID, kind: .liveActivity, node: node)
    } else {
      ActivityFallback(props: context.state.props)
    }`],
  // iOS ends an activity after 8 hours and can leave it on the Lock Screen for 4 more; expo-widgets never lists those, so opening
  // the app could not take one away (the owner, Dec 24). They are cleared when the app starts and each time it looks at its activities.
  ['LiveActivityFactory.swift', `    WidgetsStorage.set(layout, forKey: "__expo_widgets_live_activity_\\(name)_layout")
  }
`, `    WidgetsStorage.set(layout, forKey: "__expo_widgets_live_activity_\\(name)_layout")
    Self.clearEnded()
  }

  static func clearEnded() {
    for activity in Activity<LiveActivityAttributes>.activities where activity.activityState == .ended {
      Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
  }
`],
  ['LiveActivityFactory.swift', `  func getInstances() throws -> [LiveActivity] {
`, `  func getInstances() throws -> [LiveActivity] {
    Self.clearEnded()
`],
  // REQ-084: the Control Center button says the new figure as soon as the widget has it
  ['WidgetObject.swift', '    WidgetCenter.shared.reloadTimelines(ofKind: name)\n', '    WidgetCenter.shared.reloadTimelines(ofKind: name)\n    if #available(iOS 18.0, *) { ControlCenter.shared.reloadControls(ofKind: "CarmaCarsControl") }\n'],
  ['Widgets/LiveActivityBanner.swift', '      EmptyView()\n', '      ActivityFallback(props: context.state.props)\n'],
  ['Widgets/Utils.swift', '    return ["banner": createRedBox(message: error.message)]\n', '    return [:]\n']
];
function neverEmpty(lib) {
  fs.copyFileSync(path.join(__dirname, 'ActivityFallback.swift'), path.join(lib, 'Widgets/ActivityFallback.swift'));
  for (const [f, from, to] of PATCHES) {
    const p = path.join(lib, f); const s = fs.readFileSync(p, 'utf8');
    if (s.includes(to)) continue; // done by an earlier prebuild
    // a new expo-widgets with other code stops the build here instead of shipping a box that can be empty
    if (s.split(from).length !== 2) throw new Error(`expo-widgets' ${f} changed: update PATCHES in plugins/with-carmacars.js`);
    fs.writeFileSync(p, s.replace(from, () => to));
  }
}
// REQ-1323: the iPhone's bar follows the page's own scroll view (its large title goes into the bar, its edge gets the system's
// material). The screens library tells the bar only in its new containers; ours is the older one, which asks for it here.
const SCREEN = ['RNSScreen.mm', '- (void)updateContentScrollViewEdgeEffectsIfExists\n{\n', `- (void)registerDescendantScrollView:(UIScrollView *)scrollView fromMarker:(UIView *)marker
{
  [CarmaListTop list:scrollView isOf:self.controller];
  [self.controller setContentScrollView:scrollView forEdge:NSDirectionalRectEdgeTop];
  if ([marker conformsToProtocol:@protocol(RNSScrollEdgeEffectProviding)]) {
    [RNSScrollEdgeEffectApplicator applyToScrollView:scrollView withProvider:(id<RNSScrollEdgeEffectProviding>)marker];
  }
  // a list that comes after its page was waiting starts under the small title: at its top the large one stands
  [self largeTitleOver:scrollView left:25];
}

// Once was not enough: a tab opened for the first time still had the small title in 5 of 14 (Bookings, Cars, To do, Dec 25), as
// its list or its bar was not in place yet. It is asked for 5 seconds, until a finger moves the list.
- (void)largeTitleOver:(UIScrollView *)scrollView left:(int)left
{
  __weak UIScrollView *list = scrollView;
  __weak RNSScreenView *me = self;
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (left == 25 ? 100 : 200) * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
    UIScrollView *v = list;
    UINavigationController *n = me.controller.navigationController;
    if (v == nil || v.isTracking || v.isDragging || v.isDecelerating) return;
    BOOL atTop = v.contentOffset.y <= (left == 25 ? 0 : 1 - v.adjustedContentInset.top);
    if (v.window != nil && n != nil && atTop && n.navigationBar.prefersLargeTitles) {
      CGFloat was = n.navigationBar.frame.size.height;
      [n.navigationBar sizeToFit];
      CGFloat more = n.navigationBar.frame.size.height - was;
      if (left == 25 || more > 1) {
        if (more > 1) [v setContentOffset:CGPointMake(v.contentOffset.x, v.contentOffset.y - more) animated:NO];
        [n.view layoutIfNeeded];
        [v setContentOffset:CGPointMake(v.contentOffset.x, -v.adjustedContentInset.top) animated:NO];
      }
    }
    if (left > 1) [me largeTitleOver:v left:left - 1];
  });
}

- (void)updateContentScrollViewEdgeEffectsIfExists
{
`];
// Over a dark top the system's veil under the bar is hidden. Setting its style after `hidden` brought it back, in grey (Home, Dec 25):
// the style goes first. The word reaches only a list inside a PageScroll (ui/system-bar.ios.tsx): Home and the car page had none,
// so the grey stayed (iOS 27, Dec 25).
const EDGE = 'helpers/scroll-view/RNSScrollEdgeEffectApplicator.mm';
// The screen of all the tabs finds the same list and gave it its own word (automatic) as it appeared, which put the grey back
// (Home, Dec 25, second look): a list with a marker takes the marker's word only.
const VEIL = [
  [EDGE, '#import "RNSEnums.h"\n', '#import "RNSEnums.h"\n#import <objc/runtime.h>\n'],
  [EDGE, '             withProvider:(nonnull id<RNSScrollEdgeEffectProviding>)provider\n{\n', `             withProvider:(nonnull id<RNSScrollEdgeEffectProviding>)provider
{
  static char marked;
  if (scrollView == nil) return;
  if ([(NSObject *)provider isKindOfClass:NSClassFromString(@"RNSScrollViewMarkerComponentView")]) {
    objc_setAssociatedObject(scrollView, &marked, @YES, OBJC_ASSOCIATION_RETAIN_NONATOMIC);
  } else if (objc_getAssociatedObject(scrollView, &marked) != nil) {
    return;
  }
`],
  [EDGE, '        edgeEffect.hidden = true;\n        edgeEffect.style = UIScrollEdgeEffectStyle.automaticStyle;\n', '        edgeEffect.style = UIScrollEdgeEffectStyle.automaticStyle;\n        edgeEffect.hidden = true;\n']
];
// The list's search field stands under the page's name. The library hands the field over first and says where it goes after, so
// iOS 26 sometimes had put it at the foot of the screen already (staff Messages), or over the bar on a page that was already
// open (Messages with large text, Dec 25): the place is said first, a field is handed over once, and the bar is laid out again.
const FIELD = ['RNSScreenStackHeaderConfig.mm', '          navitem.searchController = searchBar.controller;\n', `          if (@available(iOS 16.0, *)) {
            navitem.preferredSearchBarPlacement = [searchBar placementAsUINavigationItemSearchBarPlacement];
#if RNS_IPHONE_OS_VERSION_AVAILABLE(26_0)
            if (@available(iOS 26.0, *)) {
              if (navitem.preferredSearchBarPlacement == UINavigationItemSearchBarPlacementStacked) {
                navitem.searchBarPlacementAllowsToolbarIntegration = NO;
              }
            }
#endif
          }
          if (navitem.searchController != searchBar.controller) {
            navitem.searchController = searchBar.controller;
            __weak UINavigationController *fieldNav = navctr;
            dispatch_async(dispatch_get_main_queue(), ^{
              [fieldNav.navigationBar setNeedsLayout];
              [fieldNav.view setNeedsLayout];
              [fieldNav.view layoutIfNeeded];
            });
          }
`];
// Letters typed fast in a field of one line landed in the middle of the words (iOS 26, Jan 1). After each letter
// React Native finds that the field's words look a little different from its own copy and writes the same words again; the letters that
// wait come in meanwhile and the cursor goes back to before them. While somebody types there only the words are compared, as React
// Native does for passwords. The grey word iOS guesses behind the cursor is off: it was taken for typed letters. Keyboard: ui/keyboard.tsx.
const TYPING = `@interface CarmaTyping : NSObject
@end

@implementation CarmaTyping
+ (void)load
{
  if (@available(iOS 17.0, *)) {
    for (NSString *name in @[ @"RCTUITextField", @"RCTUITextView" ]) {
      Class field = NSClassFromString(name);
      Method m = field == nil ? nil : class_getInstanceMethod(field, @selector(initWithFrame:));
      if (m == nil) continue;
      id (*was)(id, SEL, CGRect) = (id (*)(id, SEL, CGRect))method_getImplementation(m);
      IMP now = imp_implementationWithBlock(^id(id me, CGRect frame) {
        id<UITextInputTraits> made = was(me, @selector(initWithFrame:), frame);
        made.inlinePredictionType = UITextInlinePredictionTypeNo;
        return made;
      });
      if (!class_addMethod(field, @selector(initWithFrame:), now, method_getTypeEncoding(m))) method_setImplementation(m, now);
    }
  }
  Class box = NSClassFromString(@"RCTTextInputComponentView");
  SEL same = NSSelectorFromString(@"_textOf:equals:");
  Method m = box == nil ? nil : class_getInstanceMethod(box, same);
  if (m == nil) return;
  BOOL (*was)(id, SEL, id, id) = (BOOL (*)(id, SEL, id, id))method_getImplementation(m);
  method_setImplementation(m, imp_implementationWithBlock(^BOOL(id me, NSAttributedString *words, NSAttributedString *shown) {
    UIView *field = [me valueForKey:@"_backedTextInputView"];
    if ([field isKindOfClass:UITextField.class] && field.isFirstResponder) return [words.string ?: @"" isEqualToString:shown.string ?: @""];
    return was(me, same, words, shown);
  }));
}
@end
`;
// React Native takes 0 for a list's top. Under the system's bar the top is above 0 by the bar's height, so each keyboard, and the one
// an iPhone Duo speaks of as it is opened, moved a page at its top up under its bar (the first line gone, Dec 25), and "back to the
// top" stopped there too.
// React Native keeps a list that has gone and gives it to another page. A bar that still names a list of another page sent iOS round in
// circles, and an app closed the second time an iPhone Duo was opened (Jan 1): the bar lets go of the list first.
const TOP = ['RNSScreen.mm', '@implementation RNSScreenView {\n', `@interface CarmaListTop : NSObject
+ (void)list:(UIScrollView *)list isOf:(UIViewController *)page;
@end

@implementation CarmaListTop
static NSMapTable<UIScrollView *, UIViewController *> *carmaPages;

+ (void)list:(UIScrollView *)list isOf:(UIViewController *)page
{
  if (list == nil) return;
  if (carmaPages == nil) carmaPages = [NSMapTable weakToWeakObjectsMapTable];
  UIViewController *before = [carmaPages objectForKey:list];
  if (before != nil && before != page && [before contentScrollViewForEdge:NSDirectionalRectEdgeTop] == list) {
    [before setContentScrollView:nil forEdge:NSDirectionalRectEdgeTop];
  }
  if (page == nil) [carmaPages removeObjectForKey:list]; else [carmaPages setObject:page forKey:list];
}
+ (void)load
{
  Method gone = class_getInstanceMethod([RCTScrollViewComponentView class], @selector(prepareForRecycle));
  if (gone != nil) {
    void (*then)(id, SEL) = (void (*)(id, SEL))method_getImplementation(gone);
    method_setImplementation(gone, imp_implementationWithBlock(^(RCTScrollViewComponentView *me) {
      [CarmaListTop list:me.scrollView isOf:nil];
      then(me, @selector(prepareForRecycle));
    }));
  }
  Method m = class_getInstanceMethod([RCTScrollViewComponentView class], @selector(scrollTo:y:animated:));
  if (m == nil) return;
  void (*was)(id, SEL, double, double, BOOL) = (void (*)(id, SEL, double, double, BOOL))method_getImplementation(m);
  method_setImplementation(m, imp_implementationWithBlock(^(RCTScrollViewComponentView *me, double x, double y, BOOL animated) {
    UIScrollView *v = me.scrollView;
    CGFloat bar = v.adjustedContentInset.top;
    if (y < 0 && bar > 0 && v.contentInset.top <= 0 && v.contentInsetAdjustmentBehavior == UIScrollViewContentInsetAdjustmentAutomatic) {
      [me scrollToOffset:CGPointMake(x, fmax(y, -bar)) animated:animated];
    } else {
      was(me, @selector(scrollTo:y:animated:), x, y, animated);
    }
  }));
}
@end

${TYPING}
@implementation RNSScreenView {
`];
// REQ-1428: since iOS 26 a stroke to the right anywhere on a page goes back, so a signature with a sideways stroke closed its own
// page (Dec 26). A view that takes the drag itself carries nativeID OWN_DRAG (src/ui/hold-page.ts); a touch there never goes back.
const DRAG = ['RNSScreenStack.mm', `- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceivePressOrTouchEvent:(NSObject *)event
{
`, `- (BOOL)gestureRecognizer:(UIGestureRecognizer *)gestureRecognizer shouldReceivePressOrTouchEvent:(NSObject *)event
{
  if ([event isKindOfClass:[UITouch class]]) {
    for (UIView *v = ((UITouch *)event).view; v != nil && v != self; v = v.superview) {
      if ([v isKindOfClass:[RCTViewComponentView class]] && [((RCTViewComponentView *)v).nativeId isEqualToString:@"own-drag"]) {
        return NO;
      }
    }
  }
`];
function barFollows(lib) {
  for (const [f, from, to] of [['RNSScreen.mm', '#import "RNSScreen.h"\n', '#import "RNSScreen.h"\n#import <objc/runtime.h>\n'], TOP, SCREEN, FIELD, ['RNSScreenStack.mm', '#import <React/RCTSurfaceView.h>\n', '#import <React/RCTSurfaceView.h>\n#import <React/RCTViewComponentView.h>\n'], DRAG, ...VEIL]) {
    const p = path.join(lib, f); const s = fs.readFileSync(p, 'utf8');
    if (s.includes(to)) continue;
    if (s.split(from).length !== 2) throw new Error(`react-native-screens' ${f} changed: update TOP, SCREEN, FIELD, DRAG and VEIL in plugins/with-carmacars.js`);
    fs.writeFileSync(p, s.replace(from, () => to));
  }
}
/** REQ-084: the widget extension's index.swift with the Control Center button (ControlCenter.swift) in its bundle. */
function withControl(index) {
  const last = '    WidgetLiveActivity()\n';
  if (index.includes('CarmaCarsControl')) return index;
  if (index.split(last).length !== 2) throw new Error("expo-widgets' index.swift changed: update withControl in plugins/with-carmacars.js");
  return `${index.replace(last, `${last}    if #available(iOS 18.0, *) {\n      CarmaCarsControl()\n    }\n`)}\n\n${fs.readFileSync(path.join(__dirname, 'ControlCenter.swift'), 'utf8')}`;
}
/** REQ-084: Android's Quick Settings tile: its class (the manifest entry is below). */
const withQuickTile = (config) => withDangerousMod(config, ['android', (c) => {
  const pkg = c.android.package;
  const dir = path.join(c.modRequest.platformProjectRoot, 'app/src/main/java', ...pkg.split('.'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'QuickTile.kt'), fs.readFileSync(path.join(__dirname, 'QuickTile.kt'), 'utf8').replace('__PACKAGE__', pkg));
  return c;
}]);
const TILE = { $: { 'android:name': '.QuickTile', 'android:exported': 'true', 'android:label': 'CarmaCars', 'android:icon': '@drawable/notification_icon', 'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE' },
  'intent-filter': [{ action: [{ $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } }] }] };
const withWidgetStorage = (config) => withDangerousMod(withEntitlementsPlist(config, (c) => {
  for (const e of [c.modResults, c.ios?.entitlements]) if (e) delete e['com.apple.security.application-groups'];
  c.modResults['keychain-access-groups'] = [`${TEAM}.${c.ios.bundleIdentifier}`, WIDGET_GROUP];
  return c;
}), ['ios', (c) => {
  const root = c.modRequest.projectRoot;
  const lib = path.join(path.dirname(require.resolve('expo-widgets/package.json', { paths: [root] })), 'ios');
  neverEmpty(lib);
  barFollows(path.join(path.dirname(require.resolve('react-native-screens/package.json', { paths: [root] })), 'ios'));
  const file = path.join(lib, 'WidgetsStorage.swift');
  const now = fs.readFileSync(file, 'utf8');
  const names = (s) => [...new Set([...s.matchAll(/static (?:func|var) (\w+)/g)].map((m) => m[1]))].filter((n) => n !== 'query' && n !== 'write' && n !== 'read').sort().join();
  const ours = fs.readFileSync(path.join(__dirname, 'WidgetsStorage.swift'), 'utf8').replace('__KEYCHAIN_GROUP__', WIDGET_GROUP);
  // a new expo-widgets with other storage calls stops the build here instead of shipping widgets that show nothing
  if (names(now) !== names(ours)) throw new Error(`expo-widgets' WidgetsStorage.swift changed (${names(now)}): update plugins/WidgetsStorage.swift`);
  fs.writeFileSync(file, ours);
  const index = path.join(c.modRequest.platformProjectRoot, EXT, 'index.swift');
  fs.writeFileSync(index, withControl(fs.readFileSync(index, 'utf8')));
  const ent = path.join(c.modRequest.platformProjectRoot, EXT, `${EXT}.entitlements`);
  if (!fs.existsSync(ent)) throw new Error(`${ent} is missing: the widget would not see the app's data`);
  fs.writeFileSync(ent, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>keychain-access-groups</key><array><string>${WIDGET_GROUP}</string></array></dict></plist>
`);
  return c;
}]);

// R8 on the release build runs out of Gradle's default 2 GB heap (android-test run 25: Java heap space)
const withBigHeap = (config) => withGradleProperties(config, (c) => {
  const p = c.modResults.find((x) => x.type === 'property' && x.key === 'org.gradle.jvmargs');
  const v = '-Xmx6g -XX:MaxMetaspaceSize=1g -Dfile.encoding=UTF-8';
  if (p) p.value = v; else c.modResults.push({ type: 'property', key: 'org.gradle.jvmargs', value: v });
  return c;
});

const ONE_AUDIOSWITCH = "\n// with-carmacars: one AudioSwitch (LiveKit's fork)\nconfigurations.all { exclude group: 'com.twilio', module: 'audioswitch' }\n";
const withOneAudioSwitch = (config) => withAppBuildGradle(config, (c) => {
  if (!c.modResults.contents.includes('one AudioSwitch')) c.modResults.contents += ONE_AUDIOSWITCH;
  return c;
});

// REQ-844: Twilio's onCreate asks everyone, renters too, for the microphone, Bluetooth and notifications as the app opens,
// keeps every page visible over the lock screen and the screen always on. Here a call's own intent is handed on, and only a
// call shows over the lock screen; the microphone is asked for when a staff line starts or a call is made (sphone/voice.ts).
const CALL_ONLY = `  // with-carmacars: only a call
  private fun callIntent(i: Intent?) {
    val call = i?.action == "ACTION_PUSH_APP_TO_FOREGROUND" || i?.action == "ACTION_ACCEPT_CALL"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) { setShowWhenLocked(call); setTurnScreenOn(call) }
    if (call && i != null) voiceActivityProxy.onNewIntent(i)
  }
  override fun onResume() {
    super.onResume()
    val locked = (getSystemService(KEYGUARD_SERVICE) as android.app.KeyguardManager).isKeyguardLocked
    if (!locked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) { setShowWhenLocked(false); setTurnScreenOn(false) }
  }
`;
function callOnly(src) {
  if (src.includes('with-carmacars: only a call')) return src;
  const swap = (s, from, to) => { if (s.split(from).length !== 2) throw new Error(`Twilio's MainActivity changed (${from}): update callOnly in plugins/with-carmacars.js`); return s.replace(from, to); };
  if (/override\s+fun\s+onResume/.test(src)) throw new Error('MainActivity has an onResume already: update callOnly in plugins/with-carmacars.js');
  let s = swap(src, 'voiceActivityProxy.onCreate(savedInstanceState)', 'callIntent(intent)');
  s = swap(s, 'voiceActivityProxy.onNewIntent(intent)', 'callIntent(intent)');
  const end = s.lastIndexOf('}');
  return s.slice(0, end) + CALL_ONLY + s.slice(end);
}
const withCallOnly = (config) => withMainActivity(config, (c) => { c.modResults.contents = callOnly(c.modResults.contents); return c; });

module.exports = function withCarmaCars(config) {
  return withAndroidManifest(withCallOnly(withBigHeap(withOneAudioSwitch(withQuickTile(withWidgetStorage(config))))), (c) => {
    const manifest = c.modResults.manifest;
    const app = manifest.application?.[0];
    if (app) {
      app.$['android:allowBackup'] = 'false';
      app.$['android:usesCleartextTraffic'] = 'false';
      // expo-audio's background player is never used: its service would ask Google Play for a declaration and a video
      app.service = [...(app.service ?? []).filter((x) => !['.QuickTile', 'expo.modules.audio.service.AudioControlsService'].includes(x.$['android:name'])), TILE];
      // expo-notifications and React Native Firebase messaging both set the alert channel and colour: the app's own win
      manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
      const WIN = { 'com.google.firebase.messaging.default_notification_channel_id': 'android:value', 'com.google.firebase.messaging.default_notification_color': 'android:resource', 'com.google.firebase.messaging.default_notification_icon': 'android:resource' };
      for (const m of app['meta-data'] ?? []) { const w = WIN[m.$['android:name']]; if (w) m.$['tools:replace'] = w; }
    }
    const want = [['android.intent.action.DIAL', 'tel'], ['android.intent.action.SENDTO', 'smsto'], ['android.intent.action.SENDTO', 'mailto']];
    const queries = (manifest.queries ??= [{}]);
    const q = queries[0];
    q.intent = [...(q.intent ?? []), ...want.map(([action, scheme]) => ({ action: [{ $: { 'android:name': action } }], data: [{ $: { 'android:scheme': scheme } }] }))];
    return c;
  });
};
module.exports.neverEmpty = neverEmpty;
module.exports.barFollows = barFollows;
module.exports.withControl = withControl;
