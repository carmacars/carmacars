import { useContext, useEffect, useState } from 'react';
import { Animated, Platform, Pressable, ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { router, useIsFocused, useRoute } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color, font, lift, radius, textSize } from '@/theme';
import { useBar } from '@/ui/bar-items';
import { Icon } from '@/ui/icons';
import { Modal } from '@/ui/modal';
import { SYSTEM_BAR } from '@/ui/system-bar';
import { useLayout } from '@/ui/layout';
import { BIG_EDGE, BigTitleCtx, forgetHead, headOf, HeadOff, setHead, setTone, useHead, type BarItem } from '@/ui/head';

// REQ-1323: Android's bar (and the web preview's): the app bar of Material, as an iPhone has the system's own
// (ui/system-bar.ios.tsx). The same buttons from the same list (ui/bar-items.tsx), as plain icons with the rest behind the
// three dots; the title at the left, and a tab's large title on the page. Where a page starts dark (Home, a car, the public
// pages) the bar is that dark top's until it has scrolled away.
const LOGO = require('../../../../web/public/brand/carma-logo-white-1000w.png');
const LOGO_INK = require('../../../../web/public/brand/carma-logo-black-1000w.png');
const ANDROID = Platform.OS === 'android';
export const BAR = ANDROID ? 60 : 50;

/** A plain button of the bar: its icon, or its words where it has none. */
function BarButton({ item, dark, back = false, testID }: { item: BarItem; dark: boolean; /** a dark round behind it, over a photo */ back?: boolean; testID?: string }) {
  const [open, setOpen] = useState(false);
  const tint = item.disabled ? color.mark : dark ? color.white : color.ink;
  return (<>
    <Pressable accessibilityRole="button" accessibilityLabel={item.badge ? `${item.label} (${item.badge})` : item.label} accessibilityState={{ disabled: !!item.disabled, ...(item.items ? { expanded: open } : {}) }} disabled={item.disabled}
      onPress={item.items ? () => setOpen(true) : item.onPress} hitSlop={2} testID={testID} android_ripple={{ color: color.press, borderless: true, radius: 22 }} style={({ pressed }) => [s.btn, dark && back && s.round, !ANDROID && pressed && { opacity: 0.5 }]}>
      {item.icon ? <Icon name={item.icon} size={24} tint={tint} stroke={1.9} /> : <Text maxFontSizeMultiplier={1.2} style={[s.btnT, { color: tint }]}>{item.label}</Text>}
      {item.badge ? <View style={s.badge}><Text allowFontScaling={false} style={s.badgeT}>{item.badge > 99 ? '99+' : item.badge}</Text></View> : null}
    </Pressable>
    {item.items ? <Menu open={open} groups={[item.items]} onClose={() => setOpen(false)} /> : null}
  </>);
}
/** The menu that opens under a button of the bar, at the right as Android's own does. */
function Menu({ open, groups, onClose }: { open: boolean; groups: BarItem[][]; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const [inside, setInside] = useState<BarItem | null>(null);
  const close = () => { setInside(null); onClose(); };
  const shown = inside?.items ? [inside.items] : groups;
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close the menu" />
      <View style={[s.menu, { top: insets.top + 8, right: insets.right + 8 }]} accessibilityRole="menu" testID="bar-menu">
        <ScrollView bounces={false}>
          {shown.map((g, n) => <View key={n} style={n ? s.group : null}>{g.map((i, k) => (
            <Pressable key={`${i.label}${k}`} accessibilityRole="menuitem" accessibilityState={{ disabled: !!i.disabled, selected: !!i.on }} disabled={i.disabled} android_ripple={{ color: color.hair }}
              onPress={() => { if (i.items) { setInside(i); return; } close(); i.onPress?.(); }} style={({ pressed }) => [s.menuRow, !ANDROID && pressed && { backgroundColor: color.grouped }]}>
              <View style={{ width: 24 }}>{i.icon ? <Icon name={i.on ? 'tick' : i.icon} size={22} tint={i.danger ? color.red : color.ink} stroke={1.8} /> : i.on ? <Icon name="tick" size={22} tint={color.ink} /> : null}</View>
              <Text style={[s.menuT, i.danger && { color: color.red }, i.disabled && { color: color.mark }]}>{i.badge ? `${i.label} (${i.badge})` : i.label}</Text>
              {i.items ? <Icon name="next" size={16} tint={color.mark} /> : null}
            </Pressable>))}</View>)}
        </ScrollView>
      </View>
    </Modal>
  );
}

interface BarProps {
  route: { key: string; name: string };
  navigation: { canGoBack: () => boolean; goBack: () => void };
  options: { title?: string; presentation?: string };
  /** a tab: no way back */ tab?: boolean;
  /** the bar lies over the page's dark top (a car's photo) */ over?: boolean;
  /** the logo in place of a title (Home) */ logo?: boolean;
}
export function AppBar({ route, navigation, options, tab = false, over = false, logo = false }: BarProps) {
  const h = useHead(route.key);
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const sheet = options.presentation === 'modal' && Platform.OS === 'ios';
  const onDark = h.dark > 0 && !h.past;
  const bar = useBar(route.key, tab ? `(tabs)/${route.name}` : route.name, tab);
  const [more, setMore] = useState(false);
  // the words of a button with no icon are never taken for the title's place
  const shown = [...(h.search && h.past ? [{ label: 'Search this list', icon: 'search', onPress: h.search } as BarItem] : []), ...bar.main];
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
  return (
    <>
      <View style={[{ paddingTop: sheet ? 8 : insets.top, paddingLeft: insets.left, paddingRight: insets.right }, h.dark ? over ? null : { backgroundColor: color.black } : { backgroundColor: h.bg }]} pointerEvents="box-none" testID="app-bar">
        {h.dark && under ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: color.black, opacity: under }]} /> : null}
        {h.dark ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: h.bg, opacity: come }]} /> : null}
        <View style={s.row} pointerEvents="box-none">
          <View style={s.side} onLayout={(e) => { const l = e.nativeEvent.layout.width; setSide((x) => (x.l === l ? x : { ...x, l })); }}>
            {logo ? (
              <Pressable accessibilityRole="header" accessibilityLabel="CarmaCars" onPress={() => router.navigate('/')} style={s.logoBox} testID="site-logo">
                <Animated.Image source={LOGO_INK} style={[s.logo, { opacity: h.dark ? come : 1 }]} resizeMode="contain" />
                {h.dark ? <Animated.Image source={LOGO} style={[s.logo, StyleSheet.absoluteFill, { top: 10, left: 10, opacity: h.y.interpolate({ inputRange: [from, to], outputRange: [1, 0], extrapolate: 'clamp' }) }]} resizeMode="contain" /> : null}
              </Pressable>
            ) : sheet ? <BarButton back={over} dark={onDark} item={{ icon: 'close', label: 'Close', onPress: () => (navigation.canGoBack() ? navigation.goBack() : router.replace('/')) }} testID="bar-close" />
              : back ? <BarButton back={over} dark={onDark} item={{ icon: 'back', label: 'Back', onPress: () => navigation.goBack() }} testID="bar-back" />
              // opened from a link with nothing behind it: the way Home where Back would be
              : !tab && route.name !== 'two-step' ? <BarButton back={over} dark={onDark} item={{ icon: 'home', label: 'Home', onPress: () => router.replace('/') }} testID="bar-home" />
                : bar.lead.map((i) => <BarButton key={i.label} back={over} dark={onDark} item={i} testID="bar-lead" />)}
          </View>
          {/* Android's title stands at the left, after the way back; an iPhone's in the middle */}
          {title && !logo ? (
            <Animated.View pointerEvents="none" style={[ANDROID ? { flex: 1, marginLeft: tab && !bar.lead.length ? 10 : 6 } : [s.mid, { left: Math.max(side.l, side.r) + 16, right: Math.max(side.l, side.r) + 16 }], { opacity: named }]}
              accessibilityElementsHidden={(h.big || h.dark > 0) && !h.past} importantForAccessibility={(h.big || h.dark > 0) && !h.past ? 'no-hide-descendants' : 'auto'}>
              <Text accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.25} style={[s.title, ANDROID ? { fontSize: textSize.title, lineHeight: 26 } : { textAlign: 'center' }, onDark && { color: color.white }]} testID="bar-title">{title}</Text>
            </Animated.View>
          ) : null}
          {ANDROID && title && !logo ? null : <View style={{ flex: 1 }} pointerEvents="none" />}
          <View style={s.side} onLayout={(e) => { const r = e.nativeEvent.layout.width; setSide((x) => (x.r === r ? x : { ...x, r })); }}>
            {shown.map((i) => <BarButton key={i.label} back={over} dark={onDark} item={i} testID={`bar-${i.icon ?? 'text'}`} />)}
            {bar.more.length ? <BarButton back={over} dark={onDark} item={{ icon: 'dots', label: 'More', onPress: () => setMore(true) }} testID="bar-more" /> : null}
            <Menu open={more} groups={bar.more} onClose={() => setMore(false)} />
          </View>
        </View>
        <Animated.View pointerEvents="none" style={[s.line, { opacity: line }]} />
      </View>
    </>
  );
}

/** A tab's large title, the first thing on its page; an iPhone's bar has the title itself, so there only its line stands here (screen/pull-actions.tsx draws it; a page with a list of its own puts
 *  it in the list's head). `sub` is the one line under it. */
export function BigTitle({ title, sub, gutter, style }: { title?: string; sub?: string | null; /** the page's own side space, when it is not the frame's */ gutter?: number; style?: ViewStyle }) {
  const own = useContext(BigTitleCtx);
  const off = useContext(HeadOff);
  const l = useLayout();
  const head = headOf(useRoute().key);
  const text = title ?? own;
  useEffect(() => { if (!own || off) return; setHead(head, { big: true }); return () => setHead(head, { big: false }); }, [own, off, head]);
  if (!text || (SYSTEM_BAR && !sub)) return null;
  return (
    <View style={[{ paddingHorizontal: gutter ?? (l.tablet ? l.gutter : 16), width: '100%', maxWidth: l.tablet ? l.frame : undefined, alignSelf: 'center' }, style]} testID="big-title">
      {SYSTEM_BAR ? null : <Text accessibilityRole="header" maxFontSizeMultiplier={1.4} style={s.big}>{text}</Text>}
      {sub ? <Text style={s.sub}>{sub}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: BAR, paddingHorizontal: 6 },
  side: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  // white on a car's photo with a white sign in it could not be read (the car page on Android)
  round: { backgroundColor: color.scrim, borderRadius: radius.pill },
  mid: { position: 'absolute', top: 0, bottom: 0, justifyContent: 'center' },
  title: { fontFamily: font.display, fontSize: textSize.lead, lineHeight: 22, letterSpacing: -0.2, color: color.ink },
  line: { position: 'absolute', left: 0, right: 0, bottom: 0, height: StyleSheet.hairlineWidth, backgroundColor: color.barLine },
  btn: { minWidth: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  btnT: { fontFamily: font.semi, fontSize: textSize.body, lineHeight: 22, paddingHorizontal: 6 },
  badge: { position: 'absolute', top: 3, right: 2, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4, backgroundColor: color.red, alignItems: 'center', justifyContent: 'center' },
  badgeT: { fontFamily: font.semi, fontSize: textSize.cap, lineHeight: 14, color: color.white },
  menu: { position: 'absolute', minWidth: 232, maxWidth: 320, maxHeight: '80%', borderRadius: radius.lg, backgroundColor: color.white, paddingVertical: 6, elevation: 8, boxShadow: lift.menu } as ViewStyle,
  menuRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16 },
  menuT: { flex: 1, fontFamily: font.text, fontSize: textSize.body, lineHeight: 21, color: color.ink },
  group: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.onDarkStrong, marginTop: 6, paddingTop: 6 },
  logoBox: { height: 44, justifyContent: 'center', paddingHorizontal: 10 },
  logo: { width: 132, height: 24 },
  big: { fontFamily: font.displayHeavy, fontSize: textSize.large, lineHeight: 41, letterSpacing: -0.8, color: color.ink },
  sub: { fontFamily: font.medium, fontSize: textSize.lead, lineHeight: 22, color: color.groupedText, marginTop: 1 }
});
