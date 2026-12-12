import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { COLOR, LOGO_PATHS, LOGO_VIEWBOX } from '@/shared';
import { useReducedMotion } from '@/ui/motion';

// The home hero's logo as the site draws it (portable/motion/line-draw.tsx, 1.5 s, once a session): here it is uncovered
// from left to right along its letters, once per app launch; with Reduce Motion it shows at once.
let played = false;
const [, , VW, VH] = LOGO_VIEWBOX.split(' ').map(Number) as [number, number, number, number];

export function LogoDraw({ width, label }: { width: number; label: string }) {
  const reduce = useReducedMotion();
  const [first] = useState(() => !played && !reduce);
  const x = useRef(new Animated.Value(0)).current;
  const h = (width * VH) / VW;
  useEffect(() => {
    played = true;
    if (!first) return;
    const a = Animated.timing(x, { toValue: 1, duration: 1500, delay: 200, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [first, x]);
  return (
    <View style={{ width, height: h, overflow: 'hidden' }} accessible accessibilityRole="image" accessibilityLabel={label}>
      <Svg width={width} height={h} viewBox={LOGO_VIEWBOX}>
        {LOGO_PATHS.map((p, i) => <Path key={i} d={p.d} fill={p.fill} fillRule="evenodd" />)}
      </Svg>
      {first ? <Animated.View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width, backgroundColor: COLOR.black, transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, width] }) }] }} /> : null}
    </View>
  );
}
