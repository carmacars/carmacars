import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, font, radius, type } from '@/theme';
import { useOnDark } from '@/ui/screen/place';
import type { ClientComp } from '../types';
import { waitWords } from './rules';

// components/portal-ui/WaitTimer.tsx: how long something has waited, counting up live, against a target. Calm under
// the target, a warning in the last minute, red past it with the word "late" (colour is never the only signal). Text
// only, so Reduce Motion does not stop it; the bar is still.
export const WaitTimer: ClientComp<{ since: string; targetMin?: number; now: number; bar?: boolean; testId?: string; label?: string }> = ({ p }) => {
  const { since, targetMin, now, bar = false, testId, label = 'Waiting' } = p;
  const onDark = useOnDark();
  const start = Date.parse(since);
  const [t, setT] = useState(() => (typeof now === 'number' ? now : Date.now()));
  useEffect(() => {
    setT(Date.now());
    const i = setInterval(() => setT(Date.now()), 15_000);
    return () => clearInterval(i);
  }, []);
  const sec = Math.max(0, (t - start) / 1000);
  const target = targetMin ? targetMin * 60 : null;
  const state = target === null ? 'calm' : sec > target ? 'late' : sec > target - 60 ? 'soon' : 'calm';
  const shown = waitWords(sec / 60);
  const words = `${label} ${shown}${target !== null ? (state === 'late' ? `, past the ${targetMin}-minute target` : `, target ${targetMin} minutes`) : ''}`;
  const tone = onDark ? color.white : state === 'late' ? color.redPressed : state === 'soon' ? color.warn : color.ink;
  return (
    <View testID={testId} accessible accessibilityRole="timer" accessibilityLabel={words} style={s.box}>
      <View style={s.row}>
        <Text style={[s.clock, { color: tone }]}>{shown}</Text>
        {state === 'late' ? <Text style={s.tag}>late</Text> : null}
      </View>
      {bar && target !== null ? (
        <View style={s.bar}><View style={{ height: '100%', width: `${Math.min(1, sec / target) * 100}%`, backgroundColor: state === 'late' ? color.red : state === 'soon' ? color.warnLine : onDark ? color.white : color.black }} /></View>
      ) : null}
    </View>
  );
};

const s = StyleSheet.create({
  box: { alignSelf: 'flex-start', gap: 2, minWidth: 0, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  clock: { fontFamily: font.display, fontSize: type.small.fontSize, lineHeight: Math.round(type.small.fontSize * 1.1), fontVariant: ['tabular-nums'] },
  tag: { fontFamily: font.display, fontSize: 11, color: color.redPressed, backgroundColor: color.redSoft, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 1, overflow: 'hidden' },
  bar: { height: 3, minWidth: 56, alignSelf: 'stretch', borderRadius: radius.badge, backgroundColor: color.line, overflow: 'hidden' }
});
