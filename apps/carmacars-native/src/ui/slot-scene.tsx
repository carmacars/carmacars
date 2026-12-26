import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { color } from '@/theme';
import type { AppScene } from '@/shared';
import { useReducedMotion } from '@/ui/motion';
import { useWindow } from '@/ui/layout';

// REQ-1039 (the owner, Dec 12: "why aren't cutouts visible on home page stuff on app but they are on the site"): the site's
// SlotCars on the phone. The section's plate (its photo without the sample car), and the fleet's own cars cut out where the
// sample car stood: the hero and delivery show their cars in turn (6 s a car, a 1 s fade, as hero-keyframes.ts), the owner
// band is the parade, every car with a cutout in one slow line driving nose first. With Reduce Motion: the first car, still.
// The server builds the scene (web/src/lib/slot-cars.ts appScene), so the cars, spots and timing are the site's.
/** REQ-1425: the scene as a low band, for a page's top or a card (REQ-1144: a whole plate is far too tall on a phone): the
 *  website's own plate and floor, cropped to the car, which stands large in the middle. */
export function SceneBand({ sc, alt }: { sc: AppScene; alt?: string | null }) {
  const page = useWindow().width; const [own, setW] = useState(0); const w = own || page;
  const reduce = useReducedMotion();
  const parade = sc.mode === 'parade'; const first = sc.spots[0];
  if (!first) return null;
  const zoom = parade ? 1.15 : Math.min(1.35, Math.max(1, 0.84 / (first.width / 100)));
  const W = w * zoom; const H = W * (sc.height / sc.width);
  const middle = ((first.left + first.width / 2) / 100) * W;
  const left = parade ? 0 : Math.min(0, Math.max(w - W, w / 2 - middle));
  const tall = Math.max(...sc.spots.flatMap((s) => s.cars.map((c) => carH(c, (s.width / 100) * W))), 40);
  const floor = Math.min(28, (first.bottom / 100) * H);
  return (
    <View style={{ width: '100%', height: Math.round(tall + floor + w * 0.13), overflow: 'hidden' }} onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      accessible accessibilityRole="image" accessibilityLabel={alt ?? undefined}>
      <View style={{ position: 'absolute', left, bottom: floor - (first.bottom / 100) * H, width: W, height: H }}>
        <Image source={{ uri: sc.plate }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} accessibilityIgnoresInvertColors />
        {sc.spots.map((spot, k) => parade ? <Parade key={k} spot={spot} w={W} h={H} dir={sc.dir} step={sc.step} still={reduce} /> : <Turns key={k} spot={spot} w={W} h={H} step={sc.step} fade={sc.fade} still={reduce} />)}
      </View>
      {/* the band's sky comes out of the page's black, with no edge */}
      <Svg style={{ position: 'absolute', left: 0, right: 0, top: 0 }} width="100%" height={Math.round(w * 0.12)} pointerEvents="none"><Defs><LinearGradient id="band-sky" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={color.black} /><Stop offset="1" stopColor={color.black} stopOpacity={0} /></LinearGradient></Defs><Rect width="100%" height="100%" fill="url(#band-sky)" /></Svg>
    </View>
  );
}

type Spot = AppScene['spots'][number];
const carH = (c: Spot['cars'][number], width: number) => width * (c.height / c.width);

/** One spot showing its cars in turn: each fades in, holds, and fades out as the next fades in (heroKeyframes). */
function Turns({ spot, w, h, step, fade, still }: { spot: Spot; w: number; h: number; step: number; fade: number; still: boolean }) {
  const n = spot.cars.length; const cw = (spot.width / 100) * w;
  const clock = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still || n < 2) return;
    const loop = Animated.loop(Animated.timing(clock, { toValue: n * step, duration: n * step * 1000, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [clock, n, step, still]);
  const cycle = n * step;
  const opacity = (k: number) => {
    if (n < 2 || still) return k === 0 ? 1 : 0;
    // car k is in from k*step to (k+1)*step, fading in over `fade` before it; the first car fades in at the cycle's end
    const t0 = k * step;
    const inputs = k === 0 ? [0, step, step + fade, cycle - fade, cycle] : [0, t0 - fade, t0, t0 + step, Math.min(cycle, t0 + step + fade), cycle];
    const vals = k === 0 ? [1, 1, 0, 0, 1] : [0, 0, 1, 1, 0, 0];
    for (let i = 1; i < inputs.length; i++) if (inputs[i]! <= inputs[i - 1]!) inputs[i] = inputs[i - 1]! + 1e-3; // strictly rising
    return clock.interpolate({ inputRange: inputs, outputRange: vals });
  };
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: (spot.left / 100) * w, width: cw, bottom: (spot.bottom / 100) * h, height: Math.max(...spot.cars.map((c) => carH(c, cw))) }}>
      {spot.cars.map((c, k) => (
        <Animated.View key={c.url} style={[StyleSheet.absoluteFill, { justifyContent: 'flex-end', opacity: opacity(k) }]}>
          <Image source={{ uri: c.url }} style={{ width: cw, height: carH(c, cw), transform: c.mirror ? [{ scaleX: -1 }] : [] }} contentFit="contain" />
        </Animated.View>))}
    </View>
  );
}

/** Every car in one line on the spot's ground line, each a spot's length, driving slowly nose first without end (the
 *  site's .slot-cars__parade: the line twice over, moving one line's length per loop). */
function Parade({ spot, w, h, dir, step, still }: { spot: Spot; w: number; h: number; dir: -1 | 1; step: number; still: boolean }) {
  const n = spot.cars.length; const cw = (spot.width / 100) * w; const line = n * cw;
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: n * step * 1000, easing: Easing.linear, useNativeDriver: true }));
    loop.start(); return () => loop.stop();
  }, [x, n, step, still]);
  const tx = x.interpolate({ inputRange: [0, 1], outputRange: dir < 0 ? [0, -line] : [-line, 0] });
  const tall = Math.max(...spot.cars.map((c) => carH(c, cw * 0.94)));
  return (
    <Animated.View pointerEvents="none" style={{ position: 'absolute', left: 0, bottom: (spot.bottom / 100) * h, width: line * 2, height: tall, flexDirection: 'row', alignItems: 'flex-end', transform: [{ translateX: tx }] }}>
      {[...spot.cars, ...spot.cars].map((c, k) => (
        <View key={`${k}-${c.url}`} style={{ width: cw, alignItems: 'center' }}>
          <Image source={{ uri: c.url }} style={{ width: cw * 0.94, height: carH(c, cw * 0.94), transform: c.mirror ? [{ scaleX: -1 }] : [] }} contentFit="contain" />
        </View>))}
    </Animated.View>
  );
}
