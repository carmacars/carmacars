import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
import { useIsFocused, useNavigation, useRoute, type NativeStackHeaderItem } from 'expo-router';
import { HeaderHeightContext } from 'expo-router/build/react-navigation/elements/Header/HeaderHeightContext';
import { ScreenStack, ScreenStackHeaderLeftView, ScreenStackHeaderSearchBarView, ScreenStackItem, SearchBar, type SearchBarCommands, type SearchBarProps } from 'react-native-screens';
import { ScrollViewMarker } from 'react-native-screens/experimental';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { color } from '@/theme';
import { screenPlan } from '@/logic/bar-map';
import { useBar, type Bar } from '@/ui/bar-items';
import { forgetHead, headOf, setTone, useHead, type BarItem, type BarSearch, type Head } from '@/ui/head';
import { useRail, useWindow } from '@/ui/layout';
import { BarTop } from '@/ui/bar-top';

// REQ-1323 (the owner, Dec 25: "Use apple design rules for the headers"): on an iPhone and an iPad every bar is the system's
// own navigation bar (UINavigationBar through react-native-screens), as in Settings and Mail. The app draws nothing of it:
// - a tab has the system's large title, which goes into the bar by itself as the page scrolls; an opened page a small one;
// - the buttons are bar button items with SF Symbols, the rest in the system's "..." menu, and search is the system's field;
// - the material, the back button, the swipe back and the iPad's and iPhone Duo's sizes are the system's.
// Which buttons a screen has: logic/bar-map.ts. What they do: ui/bar-items.tsx.
export const SYSTEM_BAR: boolean = true;

// Liquid Glass (iOS 26) lights the bar itself; before it a clear bar needs its material named
const GLASS = parseInt(String(Platform.Version), 10) >= 26;
const LOGO = require('../../../../web/public/brand/carma-logo-white-1000w.png');
const LOGO_INK = require('../../../../web/public/brand/carma-logo-black-1000w.png');

type Sf = { type: 'sfSymbol'; name: string };
const sf = (i: BarItem): Sf | undefined => (i.sf ? { type: 'sfSymbol', name: i.sf } : undefined);
interface Action { type: 'action'; label: string; title: string; icon?: Sf; onPress: () => void; destructive?: boolean; disabled?: boolean; state?: 'on' }
interface Group { type: 'submenu'; label: string; title: string; icon?: Sf; inline?: boolean; displayInline?: boolean; items: Row[] }
type Row = Action | Group;
const count = (i: BarItem) => (i.badge ? `${i.label} (${i.badge})` : i.label);
const row = (i: BarItem): Row => (i.items ? { type: 'submenu', label: i.label, title: i.label, icon: sf(i), items: i.items.map(row) }
  : { type: 'action', label: count(i), title: count(i), icon: sf(i), onPress: () => i.onPress?.(), destructive: i.danger, disabled: i.disabled, state: i.on ? 'on' : undefined });
// `label` is the router's word for it and `title` the library's: a tab hands its bar to the library directly
const item = (i: BarItem) => {
  const same = { label: i.label, title: i.label, icon: sf(i), accessibilityLabel: count(i), disabled: i.disabled };
  return i.items ? { type: 'menu' as const, ...same, menu: { items: i.items.map(row) } }
    : { type: 'button' as const, ...same, onPress: () => i.onPress?.(), ...(i.badge ? { badge: { value: String(i.badge) } } : {}) };
};
const rights = (b: Bar) => {
  const groups = b.more.map((g): Row => ({ type: 'submenu', label: '', title: '', inline: true, displayInline: true, items: g.map(row) }));
  return [...b.main.map(item), ...(groups.length ? [{ type: 'menu' as const, label: 'More', title: 'More', icon: { type: 'sfSymbol', name: 'ellipsis' } as Sf, accessibilityLabel: 'More options', menu: { items: groups.length === 1 ? b.more[0]!.map(row) : groups } }] : [])];
};

/** The system's search field for a page's list; the words typed stay when the list loads again. */
function useField(f: BarSearch | null): SearchBarProps | null {
  const ref = useRef<SearchBarCommands>(null);
  const live = useRef(f); live.current = f;
  const placeholder = f?.placeholder;
  useEffect(() => { const v = live.current?.value; if (placeholder && v) { const t = setTimeout(() => ref.current?.setText(v), 300); return () => clearTimeout(t); } }, [placeholder]);
  return useMemo<SearchBarProps | null>(() => (placeholder === undefined ? null : {
    ref, placeholder, hideWhenScrolling: false, obscureBackground: false, autoCapitalize: 'none', placement: 'stacked',
    onChangeText: (e) => live.current?.onChange(e.nativeEvent.text),
    onSearchButtonPress: () => live.current?.onSubmit?.(),
    onCancelButtonPress: () => { live.current?.onChange(''); live.current?.onSubmit?.(); }
  }), [placeholder]);
}

/** The clock and the bar's own words are white on a page's dark top until it has scrolled away. */
function useDark(h: Head): boolean {
  const on = h.dark > 0 && !h.past;
  const focused = useIsFocused();
  useEffect(() => { if (focused) setTone(on ? 'light' : 'dark'); }, [focused, on]);
  return on;
}
/** The page's own scroll view: the bar is told which one it is (plugins/with-carmacars.js), as it does not find it by itself
 *  under a tab, and a large title it does not know the list of stays standing over it. */
export function PageScroll({ on = true, children }: { on?: boolean; children: ReactNode }) {
  const dark = useContext(DarkTop);
  return on ? <ScrollViewMarker style={{ flex: 1 }} scrollEdgeEffects={edges(dark)}><>{children}</></ScrollViewMarker> : <>{children}</>;
}
// over a page's dark top the system's veil under the bar is grey: none there. The scroll view's own word counts over its screen's
const DarkTop = createContext(false);
// and soft everywhere else: over a dark photo the system's own pick on an opened iPhone Duo was a grey bar with a hard edge
const edges = (dark: boolean) => ({ top: dark ? 'hidden' : 'soft', bottom: 'automatic', left: 'automatic', right: 'automatic' } as const);
const Page = ({ h, top, dark, children }: { h: Head; top: number; dark: boolean; children: ReactNode }) => (
  <BarTop.Provider value={top}><DarkTop.Provider value={dark}><View style={{ flex: 1, backgroundColor: h.bg, paddingTop: h.under ? 0 : top }}>{children}{GLASS && h.under && !dark ? <Wash h={h} max={top} /> : null}</View></DarkTop.Provider></BarTop.Provider>
);
/** The page's own colour under the bar, fading out below it. The system's soft edge takes the colour of what scrolls under it:
 *  behind a dark car photo the clock and the page's name were black on black (an owner's Cars, Dec 25). On the page's own
 *  colour it cannot be seen. */
function Wash({ h, max }: { h: Head; max: number }) {
  // beside the iPhone Duo's strip nothing is kept free above the bar, and its bar stands 21 points lower than that says
  const small = Math.max(useSafeAreaInsets().top + 54, useRail() ? 76 : 0); const tint = h.bg;
  const at = (bar: number) => ({ position: 'absolute', top: 0, left: 0, right: 0, height: Math.min(max || bar, bar) + 12, backgroundImage: `linear-gradient(to bottom, ${tint}f0 0%, ${tint}cc 70%, ${tint}00 100%)` } as const);
  // the search field stands in the bar only once the large title above it has gone: at rest that part would fade the title itself
  const come = h.y.interpolate({ inputRange: [44, 64], outputRange: [0, 1], extrapolate: 'clamp' });
  return (
    // a gradient of the view itself: a drawn one (Svg) kept its first width, and washed the left half of an opened iPhone Duo
    <View pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill}>
      <View style={at(small)} />
      {h.field ? <Animated.View style={[at(small + 50), { opacity: come }]} /> : null}
    </View>);
}

/** A tab: a system bar of its own over the tab's page. */
export function TabFrame({ title, logo = false, children }: { title: string; /** Home: the logo in place of a title */ logo?: boolean; children: ReactNode }) {
  const route = useRoute();
  const h = useHead(route.key);
  useEffect(() => () => forgetHead(route.key), [route.key]);
  const bar = useBar(route.key, `(tabs)/${route.name}`, true);
  const dark = useDark(h);
  const field = useField(h.field);
  const { width } = useWindow();
  const guess = useSafeAreaInsets().top + (logo ? 54 : 106);
  const [at, setAt] = useState({ width, h: guess });
  // the bar gets lower as the large title goes into it: the page's place is under the whole one
  const under = useRef(h.under); under.current = h.under;
  const onHeight = useCallback((e: { nativeEvent: { headerHeight: number } }) => {
    const n = e.nativeEvent.headerHeight;
    if (n > 0) headOf(route.key).bar = n;
    if (n > 0) setAt((o) => (o.width === width && (o.h === n || (under.current && n < o.h)) ? o : { width, h: n }));
  }, [width, route.key]);
  // should the system still not shrink its large title over a scrolled list, the bar takes the small one itself
  const [small, setSmall] = useState(false);
  const tall = useRef({ width, h: 0 }); if (tall.current.width !== width) tall.current = { width, h: 0 };
  useEffect(() => {
    const id = h.y.addListener(({ value }) => {
      tall.current.h = Math.max(tall.current.h, h.bar);
      if (!small && value > 100 && h.bar > tall.current.h - 6) setSmall(true); else if (small && value <= 54) setSmall(false);
    });
    return () => h.y.removeListener(id);
  }, [h, small]);
  const right = useMemo(() => rights(bar).reverse().map((i, index) => ({ ...i, index })), [bar]);
  const left = useMemo(() => bar.lead.map(item).map((i, index) => ({ ...i, index })), [bar]);
  const ink = dark ? color.white : color.ink;
  return (
    <ScreenStack style={{ flex: 1 }}>
      <ScreenStackItem screenId={route.key} style={StyleSheet.absoluteFill} activityState={2} contentStyle={{ backgroundColor: h.bg }} statusBarStyle={dark ? 'light' : 'dark'}
        onHeaderHeightChange={onHeight} scrollEdgeEffects={edges(dark)}
        headerConfig={{
          title: logo ? '' : title, largeTitle: !logo && !small, translucent: true, backgroundColor: 'transparent', largeTitleBackgroundColor: 'transparent', blurEffect: GLASS ? undefined : 'systemChromeMaterial',
          color: ink, experimental_userInterfaceStyle: dark ? 'dark' : 'light', headerRightBarButtonItems: right as never, headerLeftBarButtonItems: logo ? undefined : left as never,
          children: (<>
            {logo ? <ScreenStackHeaderLeftView hidesSharedBackground><Image source={dark ? LOGO : LOGO_INK} style={{ width: 132, height: 24 }} resizeMode="contain" accessible accessibilityRole="header" accessibilityLabel="CarmaCars" /></ScreenStackHeaderLeftView> : null}
            {field ? <ScreenStackHeaderSearchBarView><SearchBar {...field} /></ScreenStackHeaderSearchBarView> : null}
          </>)
        }}>
        <Page h={h} dark={dark} top={at.width === width ? at.h : guess}>{children}</Page>
      </ScreenStackItem>
    </ScreenStack>
  );
}

/** A screen opened over the tabs: the root stack draws its bar, this tells it what is in it. */
export function PushedFrame({ children }: { children: ReactNode }) {
  const route = useRoute();
  return route.name === '(tabs)' ? <>{children}</> : <Pushed>{children}</Pushed>;
}
const SHEETS = ['sign-in', 'two-step'];
function Pushed({ children }: { children: ReactNode }) {
  const route = useRoute();
  const nav = useNavigation();
  const h = useHead(route.key);
  useEffect(() => () => forgetHead(route.key), [route.key]);
  const bar = useBar(route.key, route.name, false);
  const sheet = SHEETS.includes(route.name);
  const dark = useDark(h) && !sheet;
  const field = useField(h.field);
  const top = useContext(HeaderHeightContext) ?? 0; h.bar = top;
  const back = nav.canGoBack();
  const home = !back && !sheet && !!screenPlan(route.name);
  useLayoutEffect(() => {
    // a sheet closes with the system's Close; a page opened from a link with nothing behind it has the way Home
    const close: BarItem | null = sheet && back ? { label: 'Close', sf: 'xmark', onPress: () => nav.goBack() } : home ? { label: 'Home', sf: 'house', onPress: () => nav.navigate('(tabs)' as never) } : null;
    nav.setOptions({
      scrollEdgeEffects: edges(dark), headerTintColor: dark ? color.white : color.ink, headerUserInterfaceStyle: dark ? 'dark' : 'light',
      // over a photo the bar has no title: the page says its name in large under it
      headerTitle: dark ? '' : undefined,
      unstable_headerRightItems: () => rights(bar) as NativeStackHeaderItem[],
      unstable_headerLeftItems: close ? () => [item(close)] as NativeStackHeaderItem[] : undefined,
      headerSearchBarOptions: field ?? undefined
    } as never);
  }, [nav, bar, dark, field, sheet, back, home]);
  return <Page h={h} dark={dark} top={top}>{children}</Page>;
}
/** The root stack's options for the system's bar. */
export const SYSTEM_HEADER = { headerTransparent: true, headerBlurEffect: GLASS ? undefined : 'systemChromeMaterial', headerBackButtonDisplayMode: 'minimal', headerTintColor: color.ink } as const;
