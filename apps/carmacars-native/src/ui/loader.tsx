import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions, View, type DimensionValue } from 'react-native';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { SvgXml } from 'react-native-svg';
import { COLOR, LAUNCH, LOADER, MARK_SVG } from '@/shared';
import { useReducedMotion } from '@/ui/motion';

// REQ-1039 (Abbas Dec 12: "Website has way better loading screen and animations than app. They should be the same"):
// the website's loader (web/src/components/loader/BrandLoader.tsx) and launch screen (features/app-shell/LaunchScreen.tsx)
// drawn natively from the same numbers (tokens.ts LOADER, LAUNCH; check-app.mjs keeps them equal to the site's CSS).
// The mark is the brand kit's square mark (design/mark.ts = public/favicon.svg). With Reduce Motion nothing moves.

const ease = Easing.bezier(0.4, 0, 0.2, 1);
function useLoop(ms: number, off: boolean, easing = ease) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (off) { v.setValue(0.5); return; }
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [ms, off, v, easing]);
  return v;
}

/** The CarmaCars mark pulsing gently with a red ring, as on the site (sm 18, md 32, lg 56). */
export function BrandLoader({ size = 'md', label = 'Loading' }: { size?: keyof typeof LOADER.size; label?: string }) {
  const px = LOADER.size[size];
  const reduce = useReducedMotion();
  const t = useLoop(LOADER.pulseMs, reduce);
  const ringT = useLoop(LOADER.pulseMs, reduce, Easing.bezier(0.2, 0.7, 0.1, 1));
  const scale = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [LOADER.pulse[0], LOADER.pulse[1], LOADER.pulse[0]] });
  const opacity = t.interpolate({ inputRange: [0, 0.5, 1], outputRange: [LOADER.pulseOpacity[0], LOADER.pulseOpacity[1], LOADER.pulseOpacity[0]] });
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }} style={{ width: px, height: px }} testID="brand-loader">
      {reduce ? null : <Animated.View pointerEvents="none" style={[s.ring, { borderRadius: px * 0.28, opacity: ringT.interpolate({ inputRange: [0, 1], outputRange: [LOADER.ringOpacity, 0] }),
        transform: [{ scale: ringT.interpolate({ inputRange: [0, 1], outputRange: [LOADER.ring[0], LOADER.ring[1]] }) }] }]} />}
      <Animated.View style={{ width: px, height: px, opacity: reduce ? 1 : opacity, transform: [{ scale: reduce ? 1 : scale }] }}>
        <SvgXml xml={MARK_SVG} width={px} height={px} />
      </Animated.View>
    </View>
  );
}

/** One shimmering placeholder block (a line of text, a photo, a card), the site's .bl-sh: a light band sweeps across. */
export function Shimmer({ w = '100%', h = 14, r = 6, dark = false }: { w?: DimensionValue; h?: number; r?: number; dark?: boolean }) {
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const t = useLoop(LOADER.shimmerMs, reduce || !width, Easing.linear);
  const shine = dark ? LOADER.darkShine : LOADER.shine;
  return (
    <View style={{ width: w, height: h, borderRadius: r, overflow: 'hidden', backgroundColor: COLOR[dark ? LOADER.darkBase : LOADER.base] }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {reduce || !width ? null : (
        <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ translateX: t.interpolate({ inputRange: [0, 1], outputRange: [-width, width] }) }] }]}>
          <Svg width="100%" height="100%" preserveAspectRatio="none" viewBox="0 0 100 10">
            <Defs><LinearGradient id="sh" x1="0" y1="0" x2="1" y2="0.18">
              <Stop offset="0.2" stopColor="#FFFFFF" stopOpacity={0} /><Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={shine} /><Stop offset="0.8" stopColor="#FFFFFF" stopOpacity={0} />
            </LinearGradient></Defs>
            <Rect x="0" y="0" width="100" height="10" fill="url(#sh)" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}

/** The site's launch screen of the installed app: the mark turns like a key on the brand gradient and fades, once a
 *  launch (1.15 s in all). Shown right after the phone's own splash, skipped with Reduce Motion. */
export function LaunchScreen() {
  const reduce = useReducedMotion();
  const { width: W, height: H } = useWindowDimensions();
  const [on, setOn] = useState(true);
  const turn = useRef(new Animated.Value(0)).current, fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduce) { setOn(false); return; }
    const a = Animated.timing(turn, { toValue: 1, duration: LAUNCH.turnMs, delay: LAUNCH.delayMs, easing: Easing.bezier(0.2, 0.7, 0.1, 1), useNativeDriver: true });
    const b = Animated.timing(fade, { toValue: 0, duration: LAUNCH.fadeMs, delay: LAUNCH.outAtMs, easing: ease, useNativeDriver: true });
    a.start(); b.start(({ finished }) => { if (finished) setOn(false); });
    const done = setTimeout(() => setOn(false), LAUNCH.endMs + 200);
    return () => { a.stop(); b.stop(); clearTimeout(done); };
  }, [reduce, turn, fade]);
  if (!on) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.launch, { opacity: fade }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="launch-screen">
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
        {/* radial-gradient(120% 90% at 50% 100%, red-700 0%, grey-950 45%, black 100%) */}
        <Defs><RadialGradient id="lg" gradientUnits="userSpaceOnUse" cx={W / 2} cy={H} rx={W * 1.2} ry={H * 0.9} fx={W / 2} fy={H}>
          <Stop offset="0" stopColor={COLOR['red-700']} /><Stop offset="0.45" stopColor={COLOR['grey-950']} /><Stop offset="1" stopColor={COLOR.black} />
        </RadialGradient></Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#lg)" />
      </Svg>
      <Animated.View style={{ opacity: turn.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
        transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: [`${LAUNCH.fromDeg}deg`, '0deg'] }) }, { scale: turn.interpolate({ inputRange: [0, 1], outputRange: [LAUNCH.fromScale, 1] }) }] }}>
        <SvgXml xml={MARK_SVG} width={LAUNCH.mark} height={LAUNCH.mark} />
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  ring: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderWidth: 2, borderColor: COLOR['red-600'] },
  launch: { zIndex: 200, alignItems: 'center', justifyContent: 'center', backgroundColor: COLOR.black }
});
