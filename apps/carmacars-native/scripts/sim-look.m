// Loaded into the app on the Simulator (sim-look.sh, DYLD_INSERT_LIBRARIES): says what stands under the bar and tries one switch at
// a time. /tmp/look.cmd holds the step to do, /tmp/look.txt what was found. Never part of the app.
#import <UIKit/UIKit.h>
#import <objc/runtime.h>
static NSMutableString *out;
static void each(UIView *v, void (^f)(UIView *)) { f(v); for (UIView *c in [v.subviews copy]) each(c, f); }
static NSArray<UIWindow *> *windows(void) { NSMutableArray *a = [NSMutableArray array]; for (UIScene *s in UIApplication.sharedApplication.connectedScenes) if ([s isKindOfClass:UIWindowScene.class]) [a addObjectsFromArray:((UIWindowScene *)s).windows]; return a; }
static void all(void (^f)(UIView *)) { for (UIWindow *w in windows()) each(w, f); }
static BOOL named(UIView *v, NSString *p) { return [NSStringFromClass(v.class) rangeOfString:p options:NSCaseInsensitiveSearch].location != NSNotFound; }
static NSString *chain(UIView *v) { NSMutableArray *a = [NSMutableArray array]; for (UIView *s = v.superview; s; s = s.superview) [a addObject:NSStringFromClass(s.class)]; return [a componentsJoinedByString:@" < "]; }
static void say(void) {
  all(^(UIView *v) {
    CGRect r = [v convertRect:v.bounds toView:nil];
    if ([v isKindOfClass:UIScrollView.class]) { UIScrollView *s = (id)v; [out appendFormat:@"SCROLL %@ %p %@ hidden=%d style=%@ ui=%ld bg=%@\n", v.class, v, NSStringFromCGRect(r), s.topEdgeEffect.hidden, s.topEdgeEffect.style, (long)v.traitCollection.userInterfaceStyle, v.backgroundColor]; }
    if (named(v, @"Pocket") || named(v, @"EdgeEffect") || named(v, @"BarBackground")) [out appendFormat:@"VEIL %@ %p %@ hidden=%d alpha=%.2f ui=%ld bg=%@\n   in %@\n", v.class, v, NSStringFromCGRect(r), v.hidden, v.alpha, (long)v.traitCollection.userInterfaceStyle, v.backgroundColor, chain(v)];
    if ([v isKindOfClass:UINavigationBar.class]) { UINavigationBar *b = (id)v; [out appendFormat:@"BAR %p %@ ui=%ld standard=%@ edge=%@ item=%@\n", v, NSStringFromCGRect(r), (long)v.traitCollection.userInterfaceStyle, b.standardAppearance, b.scrollEdgeAppearance, b.topItem.standardAppearance]; }
    if (r.origin.y <= 0 && r.size.height > 20 && r.size.height < 260 && r.size.width > 300 && !v.hidden) [out appendFormat:@"TOP %@ %p %@ alpha=%.2f bg=%@\n", v.class, v, NSStringFromCGRect(r), v.alpha, v.backgroundColor];
  });
}
static void scrolls(void (^f)(UIScrollView *)) { all(^(UIView *v) { if ([v isKindOfClass:UIScrollView.class]) f((id)v); }); }
static void step(int n) {
  if (n == 1) say();
  if (n == 2) scrolls(^(UIScrollView *s) { s.topEdgeEffect.hidden = YES; });
  if (n == 3) scrolls(^(UIScrollView *s) { s.topEdgeEffect.hidden = NO; s.topEdgeEffect.style = UIScrollEdgeEffectStyle.softStyle; s.topEdgeEffect.hidden = YES; });
  if (n == 4) for (UIWindow *w in windows()) w.overrideUserInterfaceStyle = UIUserInterfaceStyleDark;
  if (n == 5) { for (UIWindow *w in windows()) w.overrideUserInterfaceStyle = UIUserInterfaceStyleUnspecified; scrolls(^(UIScrollView *s) { s.backgroundColor = UIColor.blackColor; }); }
  if (n == 6) all(^(UIView *v) { if (named(v, @"BarBackground")) v.hidden = YES; });
  if (n == 7) all(^(UIView *v) { if (named(v, @"Pocket") || named(v, @"EdgeEffect")) v.hidden = YES; });
  if (n == 8) all(^(UIView *v) { if ([v isKindOfClass:UINavigationBar.class]) v.hidden = YES; });
  if (n == 9) say();
}
__attribute__((constructor)) static void begin(void) {
  out = [NSMutableString string]; __block int last = 0;
  [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *t) {
    int n = [[NSString stringWithContentsOfFile:@"/tmp/look.cmd" encoding:NSUTF8StringEncoding error:nil] intValue];
    if (n == last) return; last = n; [out appendFormat:@"== %d\n", n];
    @try { step(n); } @catch (NSException *e) { [out appendFormat:@"%@\n", e]; }
    [out writeToFile:@"/tmp/look.txt" atomically:YES encoding:NSUTF8StringEncoding error:nil];
  }];
}
