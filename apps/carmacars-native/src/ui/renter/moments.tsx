import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { Modal } from '@/ui/modal';
import { useApp } from '@/app-state';
import * as Haptics from 'expo-haptics';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { getFlag, setFlag } from '@/native';
import { color, motion, radius, space, type } from '@/theme';
import { Appear, useReducedMotion } from '@/ui/kit';

// The booking page's moments (the site's features/motion/moment.ts, queue 241 and r36): receipt (paid: a receipt prints
// out, then the check), confirmed (a check, confetti and the car keys, once per booking on this phone), route (trip
// complete: a route draws), vault (the deposit is back: the dial turns, then the check). Each scene 1.3 to 1.6 s over a
// dim scrim, every move 300 ms or less, transform and opacity only; with Reduce Motion only the haptic.
export type TripMomentKind = 'receipt' | 'confirmed' | 'route' | 'vault';
const MS: Record<TripMomentKind, number> = { confirmed: 1600, receipt: 1300, route: 1300, vault: 1300 };

const Check = () => (
  <Svg viewBox="0 0 64 64" width={72} height={72}><Circle cx={32} cy={32} r={29} fill={color.red} /><Path d="M19 33l9 9 18-20" fill="none" stroke={color.white} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" /></Svg>);
const Receipt = () => (
  <Svg viewBox="0 0 72 96" width={86} height={115}><Path d="M6 2h60v88l-7.5-6-7.5 6-7.5-6-7.5 6-7.5-6-7.5 6-7.5-6z" fill={color.white} /><Rect x={16} y={16} width={40} height={5} rx={2.5} fill={color.black} />
    <Rect x={16} y={30} width={30} height={4} rx={2} fill={color.line} /><Rect x={16} y={42} width={34} height={4} rx={2} fill={color.line} /><Rect x={16} y={54} width={24} height={4} rx={2} fill={color.line} /><Rect x={16} y={68} width={40} height={6} rx={3} fill={color.red} /></Svg>);
const Route = () => (
  <Svg viewBox="0 0 200 90" width={240} height={108}><Path d="M12 74C40 74 38 22 76 22s32 52 62 52 26-46 50-46" fill="none" stroke={color.white} strokeWidth={5} strokeLinecap="round" />
    <Circle cx={12} cy={74} r={7} fill={color.white} /><Circle cx={188} cy={28} r={9} fill={color.red} stroke={color.white} strokeWidth={3} /></Svg>);
const Keys = () => (
  <Svg viewBox="0 0 64 64" width={52} height={52}><Circle cx={20} cy={20} r={11} fill="none" stroke={color.white} strokeWidth={5} /><Path d="M28 28l24 24M44 44l5-5M50 50l5-5" stroke={color.white} strokeWidth={5} strokeLinecap="round" /><Rect x={34} y={6} width={22} height={14} rx={5} fill={color.red} /></Svg>);
const Dial = () => (
  <Svg viewBox="0 0 96 96" width={112} height={112}><Circle cx={48} cy={48} r={44} fill={color.ink} stroke={color.white} strokeWidth={4} />
    <G><Circle cx={48} cy={48} r={26} fill={color.body} stroke={color.line} strokeWidth={3} /><Path d="M48 24v10M48 62v10M24 48h10M62 48h10" stroke={color.white} strokeWidth={4} strokeLinecap="round" /><Path d="M48 48V30" stroke={color.red} strokeWidth={5} strokeLinecap="round" /></G>
    <Circle cx={48} cy={48} r={5} fill={color.white} /></Svg>);

/** The site's confetti: deterministic pieces (features/motion/moment.ts confettiPieces). */
const BITS = Array.from({ length: 24 }, (_, i) => ({ x: ((i * 37) % 100), delay: (i % 7) * 40, rot: (i * 53) % 360, hue: [color.red, color.white, color.line][i % 3]!, drift: ((i * 29) % 40) - 20 }));

// Nothing in it is touched, so on an iPhone it lies over the window and is no dialog: a dialog that opened while its page was
// still coming in, or as the phone was turned, left the app deaf to every touch (Simulator, Dec 25)
const Over = ({ onClose, children }: { onClose: () => void; children: ReactNode }) => (
  Platform.OS === 'ios' ? <FullWindowOverlay>{children}</FullWindowOverlay> : <Modal transparent visible animationType="none" onRequestClose={onClose}>{children}</Modal>
);

export function TripMoment({ kind, play }: { kind: TripMomentKind; play: boolean }) {
  const reduce = useReducedMotion();
  const { locked } = useApp();
  const [open, setOpen] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const t = useRef(new Animated.Value(0)).current;
  const was = useRef(false);
  useEffect(() => {
    if (!play || was.current) return;
    was.current = true;
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (reduce) return;
    setOpen(true); fade.setValue(0); t.setValue(0);
    const a = Animated.sequence([
      Animated.parallel([Animated.timing(fade, { toValue: 1, duration: motion.fast, useNativeDriver: true }), Animated.timing(t, { toValue: 1, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true })]),
      Animated.delay(MS[kind] - 600),
      Animated.timing(fade, { toValue: 0, duration: 300, useNativeDriver: true })]);
    a.start(() => setOpen(false));
    return () => a.stop();
  }, [play, reduce, kind, fade, t]);
  if (!open || locked) return null;
  const pop = { transform: [{ scale: t.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] };
  const rise = { transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] };
  const spin = { transform: [{ rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '270deg'] }) }] };
  return (
    <Over onClose={() => setOpen(false)}>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: fade }]} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={[StyleSheet.absoluteFill, { backgroundColor: color.black, opacity: 0.6 }]} />
        {kind === 'confirmed' ? BITS.map((b, i) => (
          <Animated.View key={i} style={{ position: 'absolute', top: 0, left: `${b.x}%`, width: 8, height: 14, borderRadius: 2, backgroundColor: b.hue,
            transform: [{ translateY: t.interpolate({ inputRange: [0, 1], outputRange: [-20, 420 + b.delay] }) }, { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, b.drift * 3] }) }, { rotate: `${b.rot}deg` }] }} />)) : null}
        {kind === 'receipt' ? <Animated.View style={rise}><Receipt /></Animated.View> : null}
        {kind === 'route' ? <Animated.View style={pop}><Route /></Animated.View> : null}
        {kind === 'vault' ? <Animated.View style={spin}><Dial /></Animated.View> : null}
        {kind !== 'route' ? <Animated.View style={[pop, { marginTop: space.md }]}><Check /></Animated.View> : null}
        {kind === 'confirmed' ? <Animated.View style={[rise, { marginTop: space.sm }]}><Keys /></Animated.View> : null}
      </Animated.View>
    </Over>
  );
}

/** Once per booking on this phone (the site keeps the same keys in the browser): true the first time only. */
export function useOnce(key: string, on: boolean): boolean {
  const [first, setFirst] = useState(false);
  useEffect(() => {
    if (!on) return;
    void (async () => { if (await getFlag(key)) return; await setFlag(key, '1'); setFirst(true); })();
  }, [key, on]);
  return first;
}

/** A panel that says what just happened (the site's .pt-ok with its burst heading). */
export function DonePanel({ title, text, testID }: { title: string; text: string; testID: string }) {
  return (
    <Appear><View testID={testID} accessibilityRole="summary" accessibilityLiveRegion="polite" style={{ backgroundColor: color.okSoft, borderRadius: radius.lg, padding: space.lg, marginBottom: space.md }}>
      <Text accessibilityRole="header" style={[type.h2, { color: color.ink }]}>{title}</Text>
      <Text style={[type.body, { marginTop: space.xs }]}>{text}</Text>
    </View></Appear>
  );
}

const s = StyleSheet.create({ scrim: { alignItems: 'center', justifyContent: 'center', padding: space.xl } });
