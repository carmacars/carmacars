import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { btn, color, motion } from '@/theme';
import { useReducedMotion } from '@/ui/motion';

// REQ-1427: the website's small moves (motion.css pop-in, drop-in, the sliding pill of the tabs, the working button's bar),
// one copy for the kit and the pages. On the native driver, 300 ms or less, and simply there with Reduce Motion.

const OUT = Easing.bezier(0.2, 0.7, 0.1, 1);
/** Runs from 0 to 1 when the part arrives. first: also when the page itself opens (else only for what appears later). */
function useArrive(spring: boolean) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const a = spring ? Animated.spring(v, { toValue: 1, speed: 22, bounciness: 10, useNativeDriver: true }) : Animated.timing(v, { toValue: 1, duration: motion.slow, easing: OUT, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [reduce, spring, v]);
  return v;
}
/** pop-in: a tick or a dot springs up from small. */
export function Pop({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useArrive(true);
  return <Animated.View style={[style, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }]}>{children}</Animated.View>;
}
/** drop-in: an error or a notice comes down into its place. */
export function DropIn({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const v = useArrive(false);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-5, 0] }) }] }]}>{children}</Animated.View>;
}
/** The white tick of a checked box. */
export const Tick = ({ size = 14, tint = color.white }: { size?: number; tint?: string }) => <Pop><Svg width={size} height={size} viewBox="0 0 16 16"><Path d="M3.5 8.5l3 3 6-7" fill="none" stroke={tint} strokeWidth={2.2} /></Svg></Pop>;

/** The pill behind the chosen part of a segmented control: it slides there. First child of a row of equal parts; pad and gap
 *  are the row's own. */
export function SlidePill({ at, of, pad = 0, gap = 0, style }: { at: number; of: number; pad?: number; gap?: number; style: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(at)).current; const placed = useRef(false);
  useEffect(() => {
    if (reduce || !placed.current) { x.setValue(at); placed.current = w > 0; return; }
    const a = Animated.spring(x, { toValue: at, speed: 22, bounciness: 5, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [at, reduce, w, x]);
  const one = (w - pad * 2 - gap * (of - 1)) / of;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && at >= 0 ? <Animated.View style={[{ position: 'absolute', left: pad, top: pad, bottom: pad, width: one }, style, { transform: [{ translateX: Animated.multiply(x, one + gap) }] }]} /> : null}
    </View>
  );
}

/** A working button: a 3 pt bar runs along its lower edge (motion-kit.css .btn[aria-busy]). */
export function WorkBar({ tint }: { tint: string }) {
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce || !w) return;
    const a = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1000, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [reduce, w, x]);
  return (
    <View style={StyleSheet.absoluteFill} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {reduce || !w ? null : <Animated.View style={{ position: 'absolute', left: 0, bottom: 0, width: w * 0.4, height: btn.ledge, backgroundColor: tint, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [-w * 0.4, w] }) }] }} />}
    </View>
  );
}

/** How far a list of steps is: the red bar fills to its place. */
export function FillBar({ share, style, fill }: { share: number; style: StyleProp<ViewStyle>; fill: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!w) return;
    if (reduce) { v.setValue(share); return; }
    const a = Animated.timing(v, { toValue: share, duration: motion.slow, delay: 120, easing: OUT, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [share, reduce, w, v]);
  return <View style={style} onLayout={(e) => setW(e.nativeEvent.layout.width)}>{w ? <Animated.View style={[fill, { width: w, transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-w, 0] }) }] }]} /> : null}</View>;
}
