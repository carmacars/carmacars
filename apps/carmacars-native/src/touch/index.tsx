import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Animated, Dimensions, Pressable as Plain, StyleSheet, type GestureResponderEvent, type StyleProp, type SwitchProps, type ViewStyle } from 'react-native';
import { color, lift, motion, radius } from '@/theme';
import { useReducedMotion } from '@/ui/motion';

// REQ-1427 (the owner, Dec 26: "the app is missing some of our design components with the animations and button clicks"): how
// everything that can be pressed answers a finger, and the on/off switch, as on the website (motion.css, motion-kit.css).
// src/rn.js gives both to every screen in place of React Native's own, so a new screen has them without asking.

/** React Native's own Pressable, for a part that moves by itself (the kit's Button and Card, a car card). */
export const PlainPressable = Plain;
const Moving = Animated.createAnimatedComponent(Plain);

/** How far a press sinks a part, by what it is and how big it is drawn; 1: it does not move. */
export function pressDepth(role: string | undefined, w: number, h: number, screen: { width: number; height: number }, raised: boolean): number {
  if (!w || !h || h > screen.height * 0.45) return 1; // the dim behind a sheet, a photo that fills the screen
  if (role === 'radio' || role === 'checkbox' || role === 'switch') return w > 160 ? 0.99 : 0.95; // .option, .chip
  if (role === 'tab') return 0.96; // .seg label
  if (w <= 64 && h <= 64) return 0.92; // .icon-btn, .cal__day
  if (h <= 44 && w <= 180) return 0.95; // .chip
  if (w > screen.width * 0.7) return raised ? 0.985 : 1; // a card sinks; a row of a list only changes colour
  return h <= 64 ? 0.97 : 0.985; // .btn, a tile
}
type Box = { getBoundingClientRect?: () => { width: number; height: number } };

/** Every Pressable of the app. With Reduce Motion nothing moves; a row with no pressed look of its own still dims. */
export function Pressable({ style, onPressIn, onPressOut, ...p }: ComponentProps<typeof Plain>) {
  const reduce = useReducedMotion();
  const scale = useRef<Animated.Value | null>(null); scale.current ??= new Animated.Value(1);
  const [pressed, setPressed] = useState(false);
  const own = typeof style === 'function';
  const flat = StyleSheet.flatten((own ? style({ pressed }) : style) as StyleProp<ViewStyle>) ?? {};
  const to = (v: number) => Animated.spring(scale.current!, { toValue: v, speed: v < 1 ? 50 : 24, bounciness: v < 1 ? 0 : 6, useNativeDriver: true }).start();
  const down = (e: GestureResponderEvent) => {
    if (own) setPressed(true);
    const box = (e.currentTarget as unknown as Box | null)?.getBoundingClientRect?.();
    const depth = box ? pressDepth(p.role ?? p.accessibilityRole, box.width, box.height, Dimensions.get('window'), !!(flat.borderRadius || flat.boxShadow || flat.borderWidth)) : 1;
    if (depth === 1 && !own && box && box.height < Dimensions.get('window').height * 0.45) setPressed(true);
    if (depth < 1 && !reduce && p.onPress) to(depth);
    onPressIn?.(e);
  };
  const up = (e: GestureResponderEvent) => { setPressed(false); if (!reduce) to(1); onPressOut?.(e); };
  const was = Array.isArray(flat.transform) ? flat.transform : [];
  return <Moving {...p} onPressIn={down} onPressOut={up} style={[flat, pressed && !own && p.onPress ? { opacity: 0.6 } : null, { transform: [...was, { scale: scale.current }] as never }]} />;
}

/** The website's on/off switch (motion-kit.css input.switch): 44 by 26, red when on; the knob stretches under the finger and
 *  springs across. It takes React Native's Switch's own props. */
export function Switch({ value = false, onValueChange, disabled, trackColor, style, thumbColor: _thumb, onChange: _change, ios_backgroundColor: _ios, ref: _ref, ...p }: SwitchProps & { ref?: unknown }) {
  const reduce = useReducedMotion();
  const at = useRef(new Animated.Value(value ? 1 : 0)).current, wide = useRef(new Animated.Value(20)).current;
  // in the off place the slot keeps the knob at its left, in the on place at its right: it stretches towards the middle
  useEffect(() => {
    if (reduce) { at.setValue(value ? 1 : 0); return; }
    const a = Animated.spring(at, { toValue: value ? 1 : 0, speed: 20, bounciness: 8, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [value, reduce, at]);
  const stretch = (w: number) => { if (!reduce) Animated.timing(wide, { toValue: w, duration: motion.fast, useNativeDriver: false }).start(); };
  const on = typeof trackColor?.true === 'string' ? trackColor.true : color.red;
  return (
    <Plain accessibilityRole="switch" accessibilityState={{ checked: value, disabled: !!disabled }} hitSlop={{ top: 11, bottom: 11, left: 6, right: 6 }} {...p} disabled={disabled || !onValueChange}
      onPress={() => { void onValueChange?.(!value); }} onPressIn={() => stretch(26)} onPressOut={() => stretch(20)}
      style={[s.track, disabled && { opacity: 0.55 }, style]}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: on, borderRadius: radius.pill, opacity: at.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]} />
      <Animated.View style={[s.slot, { alignItems: value ? 'flex-end' : 'flex-start', left: value ? -15 : 3, transform: [{ translateX: at.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] }]}>
        <Animated.View style={[s.knob, { width: wide }]} />
      </Animated.View>
    </Plain>
  );
}

const s = StyleSheet.create({
  track: { width: 44, height: 26, borderRadius: radius.pill, backgroundColor: color.quiet, overflow: 'hidden' },
  slot: { position: 'absolute', top: 3, width: 38, height: 20 },
  knob: { height: 20, borderRadius: radius.pill, backgroundColor: color.white, boxShadow: lift.knob } as ViewStyle
});
