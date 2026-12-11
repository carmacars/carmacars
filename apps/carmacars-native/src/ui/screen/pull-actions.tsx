import type React from 'react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { PULL, pullDistance, stageOf, trayIndex, turnOf, type Stage } from '@/logic/pull';
import { color, font, motion, radius, shadow, space, TOUCH, type } from '@/theme';
import { useReducedMotion } from '@/ui/kit';

// REQ-845 (Abbas, Dec 7: "1 gesture, 10 different responses") and the r50 branded pull to refresh, one shared component
// for every list of the app (build once, REQ-791): To do, Bookings, Leads, Chats, Cars, My bookings. Each list passes its
// own actions. Pull down from the very top:
// - a short pull on a list with a search field opens the search and focuses it;
// - past the first line a release refreshes, with a haptic tick (the website's red ring mark, spinning while it loads);
// - pulled further and held, a tray of the list's actions (search, new, the Now filter) slides in; a release over one runs it.
// Nothing happens when the list is scrolled away from the top. With Reduce Motion the mark and the tray appear without
// travel. VoiceOver and TalkBack get every action as a named action of the list (no gesture needed).
export interface PullAction { key: string; label: string; glyph: string; onPress: () => void }
export interface PullSearch { value: string; onChange: (v: string) => void; placeholder?: string; onSubmit?: () => void }

const haptic = (k: 'tick' | 'go' | 'tray') => {
  if (Platform.OS === 'web') return;
  if (k === 'tick') void Haptics.selectionAsync().catch(() => undefined);
  else void Haptics.impactAsync(k === 'go' ? Haptics.ImpactFeedbackStyle.Light : Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
};

export function PullActions({ children, onRefresh, refreshing = false, search, actions = [], footer, header, padded = true, testID }: {
  children: ReactNode; onRefresh?: () => void; refreshing?: boolean; search?: PullSearch; actions?: PullAction[]; footer?: ReactNode;
  /** stays above the list and does not move with the pull (a page head with its tabs) */ header?: ReactNode; padded?: boolean; testID?: string;
}) {
  const reduce = useReducedMotion();
  const [dist, setDist] = useState(0);
  const [held, setHeld] = useState(false);
  const [hover, setHover] = useState(-1);
  const [searchOpen, setSearchOpen] = useState(!!search?.value);
  const [width, setWidth] = useState(0);
  const top = useRef(true);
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
    if (stage === 'refresh' && onRefresh) { haptic('go'); onRefresh(); return; }
    if (stage === 'search' && search) setSearchOpen(true);
  };
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => top.current && !refreshingRef.current && g.dy > 8 && g.dy > Math.abs(g.dx) * 1.5,
    onPanResponderMove: (e, g) => {
      const d = pullDistance(g.dy);
      const prev = st.current;
      const opts = { hasSearch: !!searchRef.current, hasTray: hasTrayRef.current, held: prev.held };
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

  const shown = refreshing ? PULL.rest : dist;
  const ready = dist >= PULL.trigger;
  const a11y = [...(onRefresh ? [{ name: 'refresh', label: 'Refresh' }] : []), ...(search ? [{ name: 'search', label: 'Search' }] : []), ...actions.map((a) => ({ name: `a:${a.key}`, label: a.label }))];
  const label = held ? (actions[hover]?.label ?? 'Slide to an action') : ready ? 'Release to refresh' : dist >= PULL.search && search ? 'Release to search' : '';
  useEffect(() => { if (refreshing) AccessibilityInfo.announceForAccessibility?.('Refreshing'); }, [refreshing]);

  return (
    <SafeAreaView style={s.screen} edges={['left', 'right', 'bottom']} testID={testID} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {header}
      <View style={{ flex: 1 }} {...pan.panHandlers}
        accessibilityActions={a11y}
        onAccessibilityAction={(e) => {
          const n = e.nativeEvent.actionName;
          if (n === 'refresh') onRefresh?.(); else if (n === 'search') setSearchOpen(true);
          else actions.find((a) => `a:${a.key}` === n)?.onPress();
        }}>
        <ScrollView contentContainerStyle={[padded && s.pad, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled" bounces={false} overScrollMode="never"
          scrollEventThrottle={16} onScroll={(e) => { top.current = e.nativeEvent.contentOffset.y <= 0; }} testID={testID ? `${testID}-list` : undefined}>
          {search && searchOpen ? (
            <View style={s.searchRow}>
              <TextInput ref={input} value={search.value} onChangeText={search.onChange} placeholder={search.placeholder ?? 'Search'} placeholderTextColor={color.muted}
                returnKeyType="search" onSubmitEditing={search.onSubmit} accessibilityLabel={search.placeholder ?? 'Search'} style={s.search} testID="pull-search" clearButtonMode="while-editing" />
              <Pressable accessibilityRole="button" accessibilityLabel="Close search" hitSlop={8} onPress={() => { search.onChange(''); setSearchOpen(false); }} style={s.searchClose}>
                <Text style={type.label}>Cancel</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={dist > 0 && !reduce ? { transform: [{ translateY: Math.round(dist * 0.35) }] } : undefined}>{children}</View>
        </ScrollView>

        {/* the mark: a white round button-sized ring that comes down and turns red as the pull is ready, then spins */}
        <View pointerEvents="none" style={[s.markWrap, { opacity: shown > 0 ? 1 : 0, transform: [{ translateY: reduce ? (shown > 0 ? PULL.rest - PULL.size : -PULL.size) : Math.round(Math.min(shown, PULL.trigger + 8) - PULL.size) }] }]} testID="ptr">
          <View style={[s.mark, shadow]}>
            <Animated.View style={[s.dot, (ready || refreshing) && !refreshing ? { borderColor: color.red, borderRightColor: 'transparent' } : null,
              { transform: [{ rotate: refreshing ? spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) : `${turnOf(dist)}deg` }] }]} />
          </View>
          {label ? <Text style={s.hint} accessibilityLiveRegion="polite">{label}</Text> : null}
        </View>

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
      {footer ? <View style={s.footer}>{footer}</View> : null}
    </SafeAreaView>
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
  tray: { position: 'absolute', top: PULL.size + space.xl, left: space.lg, right: space.lg, flexDirection: 'row', gap: space.sm, zIndex: 6,
    backgroundColor: color.white, borderRadius: radius.lg, padding: space.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, ...shadow },
  trayItem: { flex: 1, minHeight: TOUCH + 16, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  glyph: { fontSize: 20, color: color.ink },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.md },
  search: { flex: 1, minHeight: TOUCH, borderRadius: radius.pill, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.lg, fontFamily: font.text, fontSize: 16, color: color.ink },
  searchClose: { minHeight: TOUCH, justifyContent: 'center', paddingHorizontal: space.xs }
});
