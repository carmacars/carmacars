import type React from 'react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject, type ReactElement, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SafeAreaView } from '@/ui/safe';
import { useRoute } from 'expo-router';
import { useInTabs, useLayout } from '@/ui/layout';
import { cssWidthFor } from '@/ui/screen/css';
import { BigTitle } from '@/ui/bar';
import { BigTitleCtx, HeadOff, headOf, InPage, scrollHead, setHead, UnderBig, useBarSearch } from '@/ui/head';
import { useBarTop } from '@/ui/bar-top';
import { PageScroll, SYSTEM_BAR } from '@/ui/system-bar';
import { useDrawing } from '@/ui/inputs';
import { Image } from 'expo-image';
import { useApp } from '@/app-state';
import * as Haptics from 'expo-haptics';
import { PULL, pullDistance, stageOf, trayIndex, turnOf, type Stage } from '@/logic/pull';
import { color, font, motion, radius, shadow, space, TOUCH, type } from '@/theme';
import { GROUPED_BG, GroupedProvider, useReducedMotion } from '@/ui/kit';
import { AnchorCtx, type Anchors } from './anchors';
import { PullHold, type Hold } from '@/ui/modal';
import { BAND, carWidth, gutterAt, nextCar, type PullCar } from '@/shared';

// REQ-1002: the car of the last pull, so the next pull shows the next car of the fleet (on every list of the app)
let lastCar = -1;

// REQ-845 (the owner, Dec 7: "1 gesture, 10 different responses") and the r50 branded pull to refresh, one shared component
// for every list of the app (build once, REQ-791): To do, Bookings, Leads, Chats, Cars, My bookings. Each list passes its
// own actions. Pull down from the very top:
// - a short pull on a list with a search field opens the search and focuses it;
// - past the first line a release refreshes, with a haptic tick (the website's red ring mark, spinning while it loads);
// - pulled further and held, a tray of the list's actions (search, new, the Now filter) slides in; a release over one runs it.
// Nothing happens when the list is scrolled away from the top. With Reduce Motion the mark and the tray appear without
// travel. Branded (spec, Dec 7: "nicer and more appealing pull down to refresh"): a real car's side cutout (the art of the
// car cards' drive-off) drives in from the left with the pull, idles while the list loads, then drives off to the right;
// with Reduce Motion, or before any cutout is made, the website's red ring instead. REQ-1002 (Dec 12): the whole page slides
// down and a red band with a road opens above it; the car drives on that road, never over the page, and every pull shows
// the next car of the fleet (web/src/features/pull-refresh/cars.ts, the same rules as the website). VoiceOver and TalkBack get every action as a named action of the list (no gesture needed).
export interface ListProps { onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => void; scrollEventThrottle: number; bounces: false; overScrollMode: 'never'; /** `glide`: spread on a FlatList */ contentInsetAdjustmentBehavior?: 'automatic'; contentInset?: { bottom: number }; renderScrollComponent?: (p: ScrollViewProps) => ReactElement }
export interface PullAction { key: string; label: string; glyph: string; onPress: () => void }
export interface PullSearch { value: string; onChange: (v: string) => void; placeholder?: string; onSubmit?: () => void }

const BAND_MAX = PULL.max + 160;
const haptic = (k: 'tick' | 'go' | 'tray') => {
  if (Platform.OS === 'web') return;
  if (k === 'tick') void Haptics.selectionAsync().catch(() => undefined);
  else void Haptics.impactAsync(k === 'go' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
};

/** The scroll view of a `glide` list. A FlatList puts its rows and its ref on the one element renderScrollComponent returns:
 *  that must be the scroll view itself, or its rows land in what stands around it and the list does not scroll. */
function GlideScroll({ shift, children, ...q }: ScrollViewProps & { shift: Animated.Value }) {
  const drawing = useDrawing();
  return <PageScroll><ScrollView {...q} scrollEnabled={!drawing}><Animated.View style={{ transform: [{ translateY: shift }] }}>{children}</Animated.View></ScrollView></PageScroll>;
}

export function PullActions({ children, onRefresh, refreshing: loading = false, search, actions = [], footer, header, padded = true, testID, jump, grouped = false, contentStyle, rawFooter = false, flush = false, still = false, scrollApi, onScrollTick, glide = false, dark = 0, photo = 0, tint, list }: {
  children: ReactNode; onRefresh?: () => void; refreshing?: boolean; search?: PullSearch; actions?: PullAction[]; footer?: ReactNode;
  /** the grouped screen look of Screen's grouped (the renter's trips), kept when the list takes the pull-down (REQ-845) */ grouped?: boolean;
  /** stays above the list and does not move with the pull (a page head with its tabs) */ header?: ReactNode; padded?: boolean; testID?: string;
  /** REQ-864: set to a function that scrolls to a part of the page (#id); it returns false when the page has no such part */
  /** a conversation: it renews itself, and dragging down in it only reads back up */ still?: boolean;
  jump?: MutableRefObject<((id: string) => boolean) | null>;
  /** REQ-1251 (Screen of the kit rides on this): the content's own padding, a footer that brings its own box, the scroll
   *  position for useScrollTo, and a tick on every scroll (the scroll reveal) */
  /** a list or scroll view of the screen's own (a FlatList, a ScrollView with a ref): it gets the scroll props and sits where the page's scroll view would */ list?: (p: ListProps) => ReactNode;
  /** how far down the page's dark top reaches (ui/bar.tsx lies over it) */ dark?: number; /** where its photo ends */ photo?: number; /** the page's own colour when it is not the screen's */ tint?: string;
  /** a `list` that runs on under the iPhone's bar and takes its large title along (a FlatList with one head) */ glide?: boolean;
  contentStyle?: StyleProp<ViewStyle>; rawFooter?: boolean; /** the bar under the list pads the home bar itself (a conversation), so the bar's white runs to the edge */ flush?: boolean; scrollApi?: MutableRefObject<((y: number) => void) | null>; onScrollTick?: () => void;
}) {
  const drawing = useDrawing();
  const reduce = useReducedMotion();
  // only a refresh the person pulled for shows the car or the mark (Dec 12: a page reloading after an action or a live
  // update drove the car across the page "on its own")
  const pulled = useRef(false);
  if (!loading && pulled.current === true) pulled.current = false;
  const refreshing = loading && pulled.current;
  const pullRefresh = () => { pulled.current = true; onRefresh?.(); };
  const config = useApp().config;
  const fleet = useMemo<PullCar[]>(() => config?.movers?.length ? config.movers : config?.mover ? [config.mover] : [], [config?.movers, config?.mover]);
  const [carAt, setCarAt] = useState(() => (lastCar >= 0 && lastCar < fleet.length ? lastCar : nextCar(fleet.length, -1)));
  const mover = fleet[carAt] ?? fleet[0] ?? null;
  const drive = !reduce && !!mover;
  const nextPull = () => { if (fleet.length > 1) { lastCar = nextCar(fleet.length, carAt); setCarAt(lastCar); } };
  const inTabs = useInTabs();
  // a pushed page runs on under the home bar, with room for it after its last line
  const insets = useSafeAreaInsets(); const low = insets.bottom; const runs = !inTabs && !flush && !footer && !list;
  // so do a list and the bar under a page: nothing stops in a straight line above an empty band (the iPhone Duo has no tab bar there)
  const lists = !inTabs && !flush && !footer && !!list && Platform.OS === 'ios'; const foots = !inTabs && !flush && !!footer;
  // the page's bar (ui/bar.tsx) follows this scroll view: its colour, its search, and the large title it starts with
  const inner = useContext(HeadOff);
  const big = useContext(BigTitleCtx);
  // the site's own page keeps its gutter in steps of the width (css.ts): its large title stands at the same edge
  const { width: winW, tablet } = useLayout();
  const head = headOf(useRoute().key);
  // REQ-1323: under the iPhone's own bar the page starts at the screen's edge and the system keeps it clear of the bar, so
  // its first place is not 0 but the bar's height above it. A page under a fixed head or with a dark top starts at 0.
  const under = SYSTEM_BAR && !inner && !header && !dark && (!list || glide);
  const barTop = useBarTop();
  const { width: turned } = useLayout();
  const rest = useRef(0); const restFor = useRef(-1);
  if (restFor.current !== turned) { restFor.current = turned; rest.current = under ? -(insets.top + 32) : 0; }
  // a list that stands still under a finger drawn down is at its top, whatever its place says: the iPad's bar with a search
  // field is not as high as the system tells it. Only near the top: further down the finger may be on a map or a list inside
  const moved = useRef(false); const place = useRef<number | null>(null);
  const stuck = (dy: number) => { if (!under || moved.current || dy < 40 || place.current === null || place.current - rest.current > 160) return false; rest.current = place.current; top.current = true; return true; };
  const stuckRef = useRef(stuck); stuckRef.current = stuck;
  const onY = (raw: number) => {
    moved.current = true; place.current = raw;
    // at the bar's lower edge the page is at its top, also when the bar was higher a moment ago (its title or search went away)
    if (under && (raw < rest.current || (head.bar > 0 && raw <= 2 - head.bar))) rest.current = raw;
    const y = under ? raw - rest.current : raw;
    top.current = y <= 1; if (!inner) scrollHead(head, y); onScrollTick?.();
  };
  /** to a place on the page, clear of the small bar; 0 is the very top */
  const goTo = (y: number, animated: boolean) => scroller.current?.scrollTo({ y: !under ? Math.max(0, y) : y <= 0 ? -barTop : y - insets.top - 54, animated });
  const box = StyleSheet.flatten([contentStyle]) as ViewStyle | undefined;
  const pad = Number(box?.paddingHorizontal ?? box?.padding ?? (contentStyle || !padded ? 0 : space.lg)); const padTop = Number(box?.paddingVertical ?? box?.padding ?? (contentStyle || !padded ? 0 : space.lg));
  const bg = tint ?? (grouped ? GROUPED_BG : color.white);
  useLayoutEffect(() => { if (!inner) setHead(head, { bg, dark, photo, under: under || (SYSTEM_BAR && dark > 0), search: search && !SYSTEM_BAR ? () => openSearch.current() : null }); }, [inner, head, bg, dark, photo, under, !!search]); // eslint-disable-line react-hooks/exhaustive-deps
  useBarSearch(SYSTEM_BAR && !inner && search ? { placeholder: search.placeholder ?? 'Search', value: search.value, onChange: search.onChange, onSubmit: search.onSubmit } : null);
  const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const content = useRef<React.ComponentRef<typeof View>>(null);
  if (scrollApi) scrollApi.current = (y: number) => goTo(y, true);
  const parts = useRef(new Map<string, { v: React.ComponentRef<typeof View>; slide?: () => void }>());
  const anchors = useMemo<Anchors>(() => ({ set(id, v, slide) { if (v) parts.current.set(id, { v, slide }); else parts.current.delete(id); } }), []);
  if (jump) jump.current = (id: string) => {
    const part = parts.current.get(id);
    if (!part || !content.current) return false;
    part.slide?.();
    part.v.measureLayout(content.current, (_x: number, y: number) => goTo(Math.max(1, y - space.md), !reduce), () => {});
    return true;
  };
  // every cutout, loaded before the first pull
  useEffect(() => { if (fleet.length) void Image.prefetch(fleet.map((c) => c.url)).catch(() => undefined); }, [fleet]);
  const [dist, setDist] = useState(0);
  const [held, setHeld] = useState(false);
  const [hover, setHover] = useState(-1);
  const [searchOpen, setSearchOpen] = useState(!!search?.value && !SYSTEM_BAR);
  const openSearch = useRef<() => void>(() => undefined);
  openSearch.current = () => { scroller.current?.scrollTo({ y: 0, animated: !reduce }); setSearchOpen(true); setTimeout(() => input.current?.focus(), 350); };
  const [width, setWidth] = useState(0);
  const top = useRef(true);
  // where the list was when the finger came down: a drag that starts further down the page and reaches the top only scrolls
  const from = useRef(true);
  const hold = useRef<Hold>({ open: 0, touch: false });
  const stillRef = useRef(still); stillRef.current = still;
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const st = useRef({ dist: 0, held: false, hover: -1, stage: 'none' as Stage });
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const spin = useRef(new Animated.Value(0)).current;
  const tray = useRef(new Animated.Value(0)).current;
  const hasTray = actions.length > 0;

  // the busy mark spins at a steady speed while the list reloads (slower with Reduce Motion, as on the site)
  useEffect(() => {
    if (!refreshing) { spin.stopAnimation(); spin.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration: reduce ? 1600 : 700, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [refreshing, reduce, spin]);
  // the car: idles (a small bob) while loading, then drives off to the right and the list settles
  const bob = useRef(new Animated.Value(0)).current;
  const road = useRef(new Animated.Value(0)).current;
  const off = useRef(new Animated.Value(0)).current;
  const [leaving, setLeaving] = useState(false);
  const was = useRef(refreshing);
  useEffect(() => {
    if (!drive) return;
    if (refreshing) {
      off.setValue(0);
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 180, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 180, easing: Easing.inOut(Easing.quad), useNativeDriver: true })]));
      const roll = Animated.loop(Animated.timing(road, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: true }));
      loop.start(); roll.start();
      was.current = true;
      return () => { loop.stop(); roll.stop(); road.setValue(0); };
    }
    if (was.current) {
      was.current = false;
      setLeaving(true);
      Animated.timing(off, { toValue: 1, duration: PULL.leaveMs, easing: Easing.in(Easing.cubic), useNativeDriver: true }).start(() => { setLeaving(false); off.setValue(0); });
    }
  }, [refreshing, drive, bob, off, road]);
  // the page moves down with the pull and, while the car idles and drives off, keeps a band free above it: the car
  // plays in that band, never over the page (Dec 12)
  const shift = useRef(new Animated.Value(0)).current;
  const band = reduce ? 0 : refreshing || leaving ? (drive ? BAND.busy : PULL.rest) : 0;
  const pullShift = reduce ? 0 : dist;
  useEffect(() => {
    if (dist > 0) { shift.setValue(pullShift); return; }
    Animated.timing(shift, { toValue: band, duration: reduce ? 0 : motion.fast, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [dist, pullShift, band, reduce, shift]);
  useEffect(() => {
    Animated.timing(tray, { toValue: held ? 1 : 0, duration: reduce ? 0 : motion.fast, useNativeDriver: true }).start();
  }, [held, reduce, tray]);
  useEffect(() => { if (searchOpen) setTimeout(() => input.current?.focus(), 50); }, [searchOpen]);
  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);

  const reset = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
    st.current = { dist: 0, held: false, hover: -1, stage: 'none' };
    setDist(0); setHeld(false); setHover(-1);
  };
  const release = () => {
    const { stage, hover: h } = st.current;
    reset();
    if (stage === 'tray') { const a = actions[h]; if (a) { haptic('go'); a.onPress(); } return; }
    if (stage === 'refresh' && onRefresh) { haptic('go'); pullRefresh(); return; }
    if (stage === 'search' && search && !SYSTEM_BAR) setSearchOpen(true);
  };
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => ((from.current && top.current) || stuckRef.current(g.dy)) && !stillRef.current && !hold.current.open && !hold.current.touch && !refreshingRef.current && g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5,
    onPanResponderMove: (e, g) => {
      const d = pullDistance(g.dy);
      const prev = st.current;
      if (prev.dist === 0 && d > 0) nextPullRef.current();
      const opts = { hasSearch: !!searchRef.current && !SYSTEM_BAR, hasTray: hasTrayRef.current, held: prev.held };
      if (d >= PULL.trigger && prev.dist < PULL.trigger) haptic('tick');
      if (hasTrayRef.current && d >= PULL.tray && !holdTimer.current && !prev.held) {
        holdTimer.current = setTimeout(() => { st.current.held = true; setHeld(true); haptic('tray'); }, PULL.holdMs);
      }
      if (d < PULL.tray && holdTimer.current && !prev.held) { clearTimeout(holdTimer.current); holdTimer.current = null; }
      const hv = prev.held ? trayIndex(e.nativeEvent.pageX, widthRef.current, actionsRef.current.length) : -1;
      if (hv !== prev.hover && hv >= 0) haptic('tick');
      st.current = { dist: d, held: prev.held, hover: hv, stage: stageOf(d, opts) };
      setDist(d); setHover(hv);
    },
    onPanResponderRelease: () => releaseRef.current(),
    onPanResponderTerminate: () => resetRef.current(),
    onPanResponderTerminationRequest: () => false
  })).current;
  // the responder is made once; it reads the latest props through these
  const refreshingRef = useRef(refreshing); refreshingRef.current = refreshing;
  const searchRef = useRef(search); searchRef.current = search;
  const hasTrayRef = useRef(hasTray); hasTrayRef.current = hasTray;
  const actionsRef = useRef(actions); actionsRef.current = actions;
  const widthRef = useRef(width); widthRef.current = width;
  const releaseRef = useRef(release); releaseRef.current = release;
  const resetRef = useRef(reset); resetRef.current = reset;
  const nextPullRef = useRef(nextPull); nextPullRef.current = nextPull;

  const shown = refreshing ? PULL.rest : dist;
  const ready = dist >= PULL.trigger;
  const a11y = [...(onRefresh ? [{ name: 'refresh', label: 'Refresh' }] : []), ...(search && !SYSTEM_BAR ? [{ name: 'search', label: 'Search' }] : []), ...actions.map((a) => ({ name: `a:${a.key}`, label: a.label }))];
  const label = held ? (actions[hover]?.label ?? 'Slide to an action') : ready ? 'Release to refresh' : dist >= PULL.search && search && !SYSTEM_BAR ? 'Release to search' : '';
  useEffect(() => { if (refreshing) AccessibilityInfo.announceForAccessibility?.('Refreshing'); }, [refreshing]);

  return (
    <GroupedProvider value={grouped}><InPage.Provider value={true}>
    <SafeAreaView style={[s.screen, { backgroundColor: bg }]} edges={photo ? [] : inTabs || flush || runs || lists || foots ? ['left', 'right'] : ['left', 'right', 'bottom']} testID={testID} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {header}
      <PullHold.Provider value={hold}><View style={{ flex: 1, overflow: 'hidden' }} {...pan.panHandlers} onTouchStartCapture={() => { from.current = top.current; moved.current = false; hold.current.touch = false; }}
        accessibilityActions={a11y}
        onAccessibilityAction={(e) => {
          const n = e.nativeEvent.actionName;
          if (n === 'refresh') pullRefresh(); else if (n === 'search') setSearchOpen(true);
          else actions.find((a) => `a:${a.key}` === n)?.onPress();
        }}>
        {/* moved as a whole, a list under the iPhone's bar would lose its place there: its content moves inside it instead */}
        {list ? <Animated.View collapsable={false} style={{ flex: 1, transform: under ? undefined : [{ translateY: shift }] }}>{list({ onScroll: (e) => { onY(e.nativeEvent.contentOffset.y); }, scrollEventThrottle: 16, bounces: false, overScrollMode: 'never',
          ...(under ? { contentInsetAdjustmentBehavior: 'automatic' as const, renderScrollComponent: (q: ScrollViewProps) => <GlideScroll {...q} shift={shift} /> } : lists ? { contentInset: { bottom: low } } : {}) })}</Animated.View> : <PageScroll on={!inner}><ScrollView ref={scroller} scrollEnabled={!drawing} contentContainerStyle={[contentStyle ?? (padded && s.pad), { flexGrow: 1 }, runs && low > 0 && !under && { paddingBottom: low + Number(box?.paddingBottom ?? box?.padding ?? (contentStyle || !padded ? 0 : space.xxl)) }]} keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never" contentInsetAdjustmentBehavior={under ? 'automatic' : 'never'}
          scrollEventThrottle={16} onScroll={(e) => { onY(e.nativeEvent.contentOffset.y); }} testID={testID ? `${testID}-list` : undefined}>
          {big ? <Animated.View style={{ transform: [{ translateY: shift }] }}><BigTitle gutter={padded || !tablet ? undefined : gutterAt(cssWidthFor(winW))} style={{ marginHorizontal: -pad, width: 'auto', alignSelf: 'stretch', marginTop: 2 - padTop, marginBottom: padTop ? 12 : 0 }} /></Animated.View> : null}
          {search && searchOpen ? (
            <View style={s.searchRow}>
              <TextInput ref={input} value={search.value} onChangeText={search.onChange} placeholder={search.placeholder ?? 'Search'} placeholderTextColor={color.muted}
                returnKeyType="search" onSubmitEditing={search.onSubmit} accessibilityLabel={search.placeholder ?? 'Search'} style={s.search} testID="pull-search" clearButtonMode="while-editing" />
              <Pressable accessibilityRole="button" accessibilityLabel="Close search" hitSlop={8} onPress={() => { search.onChange(''); setSearchOpen(false); }} style={s.searchClose}>
                <Text style={type.label}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
          <Animated.View ref={content} collapsable={false} style={{ flexGrow: 1, transform: [{ translateY: shift }] }}><AnchorCtx.Provider value={anchors}><HeadOff.Provider value={true}><UnderBig.Provider value={!!big}><BigTitleCtx.Provider value={null}>{children}</BigTitleCtx.Provider></UnderBig.Provider></HeadOff.Provider></AnchorCtx.Provider></Animated.View>
        </ScrollView></PageScroll>}

        {/* what the pull opens starts at the bar's lower edge, and is cut off there */}
        <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top: under || (SYSTEM_BAR && dark > 0) ? barTop : 0, overflow: 'hidden' }]}>
        {/* REQ-1002: the red band the page slides down from; the road and the car ride at its bottom edge */}
        {!reduce ? (
          <Animated.View pointerEvents="none" testID="ptr-band" style={[s.band, { transform: [{ translateY: shift.interpolate({ inputRange: [0, 1], outputRange: [-BAND_MAX, 1 - BAND_MAX] }) }] }]}>
            {label ? <Text style={s.bandHint} accessibilityLiveRegion="polite">{label}</Text> : null}
            <View style={s.roadWrap}>
              <Animated.View style={[s.road, { transform: [{ translateX: road.interpolate({ inputRange: [0, 1], outputRange: [0, -(BAND.dash + BAND.gap)] }) }] }]}>
                {Array.from({ length: Math.ceil((width || 400) / (BAND.dash + BAND.gap)) + 2 }, (_, i) => <View key={i} style={s.dash} />)}
              </Animated.View>
            </View>
            {drive && mover && width > 0 ? (() => {
              const h = BAND.car; const w = carWidth(mover, h);
              const centre = (width - w) / 2;
              const shownCar = refreshing || leaving ? 1 : Math.min(1, dist / PULL.trigger);
              const x = -w + (centre + w) * shownCar;
              return (
                <Animated.View testID="ptr-car" style={[s.car, { width: w, height: h,
                  transform: [{ translateX: leaving ? off.interpolate({ inputRange: [0, 1], outputRange: [centre, width + 8] }) : x },
                    { translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [0, -1.5] }) }, { scaleX: mover.facing === 'left' ? -1 : 1 }] }]}>
                  <Image source={{ uri: mover.url }} style={{ width: w, height: h }} contentFit="contain" accessibilityIgnoresInvertColors />
                </Animated.View>
              );
            })() : null}
          </Animated.View>
        ) : null}

        {/* the mark (Reduce Motion, or no car made yet): a white round ring that turns red as the pull is ready, then spins */}
        <View pointerEvents="none" style={[s.markWrap, { opacity: shown > 0 && !drive && !held ? 1 : 0, transform: [{ translateY: reduce ? (shown > 0 ? PULL.rest - PULL.size : -PULL.size) : Math.round((refreshing ? PULL.rest : Math.min(dist, PULL.max)) - PULL.size - BAND.road / 2) }] }]} testID="ptr">
          <View style={[s.mark, shadow]}>
            <Animated.View style={[s.dot, (ready || refreshing) && !refreshing ? { borderColor: color.red, borderRightColor: 'transparent' } : null,
              { transform: [{ rotate: refreshing ? spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) : `${turnOf(dist)}deg` }] }]} />
          </View>
        </View>
        {label && reduce ? <Text pointerEvents="none" style={[s.hint, s.hintAt, { top: Math.min(shown, PULL.trigger + 8) + 2, opacity: shown > 0 ? 1 : 0 }]} accessibilityLiveRegion="polite">{label}</Text> : null}

        {/* the tray of the list's actions: pulled past the second line and held */}
        {hasTray ? (
          <Animated.View pointerEvents={held ? 'auto' : 'none'} style={[s.tray, { opacity: tray, transform: [{ translateY: tray.interpolate({ inputRange: [0, 1], outputRange: [reduce ? 0 : -12, 0] }) }] }]} testID="pull-tray">
            {actions.map((a, i) => (
              <Pressable key={a.key} accessibilityRole="button" accessibilityLabel={a.label} onPress={() => { reset(); a.onPress(); }}
                style={[s.trayItem, hover === i && { backgroundColor: color.black }]} testID={`pull-${a.key}`}>
                <Text style={[s.glyph, hover === i && { color: color.white }]}>{a.glyph}</Text>
                <Text style={[type.label, { textAlign: 'center' }, hover === i && { color: color.white }]} numberOfLines={1}>{a.label}</Text>
              </Pressable>
            ))}
          </Animated.View>
        ) : null}
        </View>
      </View></PullHold.Provider>
      {footer ? <View style={foots && { backgroundColor: color.white, paddingBottom: low }}>{rawFooter ? footer : <View style={s.footer}>{footer}</View>}</View> : null}
    </SafeAreaView>
    </InPage.Provider></GroupedProvider>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.white },
  pad: { padding: space.lg, paddingBottom: space.xxl },
  footer: { padding: space.lg, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.white },
  markWrap: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', zIndex: 5 },
  mark: { width: PULL.size, height: PULL.size, borderRadius: PULL.size / 2, backgroundColor: color.white, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 20, height: 20, borderRadius: 10, borderWidth: 2.5, borderColor: color.line, borderTopColor: color.red },
  hint: { marginTop: space.xs, fontFamily: font.semi, fontSize: 12, color: color.muted },
  hintAt: { position: 'absolute', left: 0, right: 0, textAlign: 'center', zIndex: 5 },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: BAND_MAX, backgroundColor: color.red, zIndex: 4, overflow: 'hidden' },
  bandHint: { position: 'absolute', left: 0, right: 0, bottom: BAND.road + BAND.car + 8, textAlign: 'center', fontFamily: font.semi, fontSize: 12, color: 'rgba(255,255,255,0.85)' },
  roadWrap: { position: 'absolute', left: 0, right: 0, bottom: 10, height: 2, overflow: 'hidden', opacity: 0.55 },
  road: { flexDirection: 'row', gap: BAND.gap },
  dash: { width: BAND.dash, height: 2, backgroundColor: color.white },
  car: { position: 'absolute', left: 0, bottom: BAND.road },
  tray: { position: 'absolute', top: PULL.size + space.xl, left: space.lg, right: space.lg, flexDirection: 'row', gap: space.sm, zIndex: 6,
    backgroundColor: color.white, borderRadius: radius.lg, padding: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, ...shadow },
  trayItem: { flex: 1, minHeight: TOUCH + 16, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  glyph: { fontSize: 20, color: color.ink },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  search: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.lg, fontFamily: font.text, fontSize: 16, color: color.ink },
  searchClose: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.xs }
});
