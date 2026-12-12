import { useEffect, useState } from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useReducedMotion } from '@/ui/kit';
import type { ClientComp } from '../types';
import { textOut, useScope } from '@/ui/screen/css';

// components/portal-ui/AnimatedNumber.tsx: a figure that counts up once, from 0 to the value in 300 ms (ease out,
// power 4). The web starts it when the figure scrolls into view; the app starts it when it is drawn. With Reduce Motion,
// or a value of 0, it never moves.
export type NumberFormat = 'money' | 'cents' | 'int' | 'pct1' | 'x';
/** The site's money words (web/src/lib/format.ts money): integer cents, cents shown when not whole or asked for. */
function money(cents: number, withCents = false): string {
  const v = cents / 100;
  const show = withCents || cents % 100 !== 0;
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '−$' : '$') + s;
}
export function formatNumber(v: number, f: NumberFormat): string {
  switch (f) {
    case 'money': return money(Math.round(v));
    case 'cents': return money(Math.round(v), true);
    case 'pct1': return `${(Math.round(v * 10) / 10).toLocaleString('en-CA')}%`;
    case 'x': return `${(Math.round(v * 10) / 10).toLocaleString('en-CA', { minimumFractionDigits: 1 })}x`;
    default: return Math.round(v).toLocaleString('en-CA');
  }
}

export function Rolling({ value, format = 'int', testID, style }: { value: number; format?: NumberFormat; testID?: string; style?: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const final = formatNumber(value, format);
  // the figure while it counts; null at rest, when the final value shows
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (reduce || !value) { setText(null); return; }
    let raf = 0;
    const t0 = Date.now();
    const dur = 300;
    const step = () => {
      const p = Math.min(1, (Date.now() - t0) / dur);
      const eased = 1 - Math.pow(1 - p, 4);
      setText(p >= 1 ? null : formatNumber(value * eased, format));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, format, reduce]);
  return <Text testID={testID} style={[{ fontVariant: ['tabular-nums'] }, style]} accessibilityLabel={final}>{text ?? final}</Text>;
}

// the figure takes the size, weight and colour of the element it sits in (a stat tile's 24 pt value, Dec 12: it drew at
// the body size because nothing passed the scope's text style on)
export const AnimatedNumber: ClientComp<{ value: number; format?: NumberFormat; testId?: string }> = ({ p }) => {
  const { text } = useScope();
  return <Rolling value={Number(p.value) || 0} format={p.format} testID={p.testId} style={textOut(text)} />;
};
