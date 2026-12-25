import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Animated, Image, Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { router, useIsFocused, useRoute } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font } from '@/theme';
import { Icon, type IconName } from '@/ui/icons';
import { useLayout } from '@/ui/layout';
import { BIG_EDGE, BigTitleCtx, forgetHead, headOf, HeadOff, setHead, setTone, useHead } from '@/ui/head';

// REQ-1323: the one bar of the app, on every tab and every pushed screen. It has the page's own colour, never a slab of
// black: a tab starts with its large title on the page, which goes up with the page while a small one fades into the bar
// over a hairline; a pushed screen has a back button, its title in the middle and its buttons at the right. Where a page
// starts dark (Home, a car, the public pages) the bar is that dark top's until it has scrolled away.
const LOGO = require('../../../../web/public/brand/carma-logo-white-1000w.png');
const LOGO_INK = require('../../../../web/public/brand/carma-logo-black-1000w.png');
const ANDROID = Platform.OS === 'android';
export const BAR = ANDROID ? 60 : 50;

/** The bar's button sits on a dark top. */
const OnDark = createContext(false);
const OnWhite = createContext(false);
/** A round button of the bar. */
export function BarButton({ icon, label, onPress, testID, expanded, role = 'button' }: { icon: IconName; label: string; onPress: () => void; testID?: string; expanded?: boolean; role?: 'button' | 'link' }) {
  const dark = useContext(OnDark); const white = useContext(OnWhite);
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityState={expanded === undefined ? undefined : { expanded }} onPress={onPress} hitSlop={4} testID={testID}
      style={({ pressed }) => [s.btn, dark ? s.btnDark : white ? s.btnGrey : s.btnLight, pressed && { opacity: 0.55 }]}>
      <Icon name={icon} size={21} tint={dark ? color.white : color.ink} stroke={2} />
    </Pressable>
  );
}

interface BarProps {
  route: { key: string; name: string };
  navigation: { canGoBack: () => boolean; goBack: () => void };
  options: { title?: string; presentation?: string; headerRight?: (p: { tintColor?: string; canGoBack: boolean }) => ReactNode };
  /** a tab: no way back */ tab?: boolean;
  /** the bar lies over the page's dark top (a car's photo) */ over?: boolean;
  /** the logo in place of a title (Home) */ logo?: boolean;
  /** the public pages' own buttons (search, chat, sign in) */ tools?: ReactNode;
}
export function AppBar({ route, navigation, options, tab = false, over = false, logo = false, tools }: BarProps) {
  const h = useHead(route.key);
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const sheet = options.presentation === 'modal' && Platform.OS === 'ios';
  const onDark = h.dark > 0 && !h.past;
  useEffect(() => { if (focused && !sheet) setTone(onDark ? 'light' : 'dark'); }, [focused, onDark, sheet]);
  useEffect(() => () => forgetHead(route.key), [route.key]);
  const [side, setSide] = useState({ l: 0, r: 0 });
  // what comes in as the large title, or the dark top, goes: the small title, the line, and over a dark top the bar's own colour
  const from = h.dark ? Math.max(1, h.dark - 48) : BIG_EDGE - 14; const to = h.dark ? Math.max(2, h.dark - 8) : BIG_EDGE + 6;
  const come = h.y.interpolate({ inputRange: [from, to], outputRange: [0, 1], extrapolate: 'clamp' });
  const line = h.big || h.dark ? come : h.y.interpolate({ inputRange: [0, 12], outputRange: [0, 1], extrapolate: 'clamp' });
  // over a photo the bar is clear; under the photo's end it is black with the title, until the dark part has gone too
  const under = h.photo ? h.y.interpolate({ inputRange: [Math.max(1, h.photo - insets.top - BAR - 36), Math.max(2, h.photo - insets.top - BAR)], outputRange: [0, 1], extrapolate: 'clamp' }) : null;
  const named = under ?? (h.big || h.dark ? come : 1);
  const title = options.title ?? '';
  const back = !tab && navigation.canGoBack();
  const right = options.headerRight?.({ tintColor: onDark ? color.white : color.ink, canGoBack: back });
  return (
    <OnDark.Provider value={onDark}><OnWhite.Provider value={h.bg === '#FFFFFF' || h.bg === color.white}>
      <View style={[{ paddingTop: sheet ? 8 : insets.top, paddingLeft: insets.left, paddingRight: insets.right }, h.dark ? over ? null : { backgroundColor: color.black } : { backgroundColor: h.bg }]} pointerEvents="box-none" testID="app-bar">
        {h.dark && under ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color.black, opacity: under }]} /> : null}
        {h.dark ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: h.bg, opacity: come }]} /> : null}
        <View style={s.row} pointerEvents="box-none">
          <View style={s.side} onLayout={(e) => { const l = e.nativeEvent.layout.width; setSide((x) => (x.l === l ? x : { ...x, l })); }}>
            {logo ? (
              <Pressable accessibilityRole="header" accessibilityLabel="CarmaCars" onPress={() => router.navigate('/')} style={s.logoBox} testID="site-logo">
                <Animated.Image source={LOGO_INK} style={[s.logo, { opacity: h.dark ? come : 1 }]} resizeMode="contain" />
                {h.dark ? <Animated.Image source={LOGO} style={[s.logo, StyleSheet.absoluteFill, { top: 10, opacity: h.y.interpolate({ inputRange: [from, to], outputRange: [1, 0], extrapolate: 'clamp' }) }]} resizeMode="contain" /> : null}
              </Pressable>
            ) : sheet ? <BarButton icon="close" label="Close" onPress={() => (navigation.canGoBack() ? navigation.goBack() : router.replace('/'))} testID="bar-close" />
              : back ? <BarButton icon="back" label="Back" onPress={() => navigation.goBack()} testID="bar-back" />
              // opened from a link with nothing behind it: the way Home where Back would be
              : !tab && route.name !== 'two-step' ? <BarButton icon="home" label="Home" onPress={() => router.replace('/')} testID="bar-home" /> : null}
          </View>
          {/* Android's title stands at the left, after the way back; an iPhone's in the middle */}
          {title && !logo ? (
            <Animated.View pointerEvents="none" style={[ANDROID ? { flex: 1, marginLeft: tab ? 0 : 6 } : [s.mid, { left: Math.max(side.l, side.r) + 16, right: Math.max(side.l, side.r) + 16 }], { opacity: named }]}
              accessibilityElementsHidden={(h.big || h.dark > 0) && !h.past} importantForAccessibility={(h.big || h.dark > 0) && !h.past ? 'no-hide-descendants' : 'auto'}>
              <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.25} style={[s.title, ANDROID ? { fontSize: 20, lineHeight: 26 } : { textAlign: 'center' }, onDark && { color: color.white }]} testID="bar-title">{title}</Text>
            </Animated.View>
          ) : null}
          {ANDROID && title && !logo ? null : <View style={{ flex: 1 }} pointerEvents="none" />}
          <View style={s.side} onLayout={(e) => { const r = e.nativeEvent.layout.width; setSide((x) => (x.r === r ? x : { ...x, r })); }}>
            {h.search && h.past ? <BarButton icon="search" label="Search this list" onPress={h.search} testID="bar-search" /> : null}
            {tools}
            {right}
          </View>
        </View>
        <Animated.View pointerEvents="none" style={[s.line, { opacity: line }]} />
      </View>
    </OnWhite.Provider></OnDark.Provider>
  );
}

/** A tab's large title, the first thing on its page (screen/pull-actions.tsx draws it; a page with a list of its own puts
 *  it in the list's head). `sub` is the one line under it. */
export function BigTitle({ title, sub, gutter, style }: { title?: string; sub?: string | null; /** the page's own side space, when it is not the frame's */ gutter?: number; style?: ViewStyle }) {
  const own = useContext(BigTitleCtx);
  const off = useContext(HeadOff);
  const l = useLayout();
  const head = headOf(useRoute().key);
  const text = title ?? own;
  useEffect(() => { if (!own || off) return; setHead(head, { big: true }); return () => setHead(head, { big: false }); }, [own, off, head]);
  if (!text) return null;
  return (
    <View style={[{ paddingHorizontal: gutter ?? (l.tablet ? l.gutter : 16), width: '100%', maxWidth: l.tablet ? l.frame : undefined, alignSelf: 'center' }, style]} testID="big-title">
      <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={s.big}>{text}</Text>
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: BAR, paddingHorizontal: 12 },
  side: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mid: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  title: { fontFamily: font.display, fontSize: 17, lineHeight: 22, letterSpacing: -0.2, color: color.ink },
  line: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(0,0,0,0.22)' },
  btn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  btnLight: { backgroundColor: color.white, boxShadow: '0px 1px 2px rgba(0,0,0,0.06), 0px 4px 12px rgba(0,0,0,0.06)' } as ViewStyle,
  btnGrey: { backgroundColor: '#F2F2F7' },
  btnDark: { backgroundColor: 'rgba(60,60,66,0.72)' },
  logoBox: { height: 44, justifyContent: 'center', paddingHorizontal: 4 },
  logo: { width: 132, height: 24 },
  big: { fontFamily: font.displayHeavy, fontSize: 34, lineHeight: 41, letterSpacing: -0.8, color: color.ink },
  sub: { fontFamily: font.medium, fontSize: 17, lineHeight: 22, color: '#6E6E73', marginTop: 1 }
});
