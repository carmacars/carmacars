import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { color, font, radius, shadow, space, type } from '@/theme';
import { Appear } from '@/ui/kit';
import type { ClientComp } from '../types';
import { infoText } from './rules';

// components/InfoTip.tsx: the "i" beside a field. A tap opens its sentence under the label, a second tap closes it.
// `text`, or `k`, a key of the website's catalogue (features/info/text.ts).
/** `children`: the field's label, drawn before the "i" so the open sentence takes the full width under both. */
/** `float`: the "i" sits at the top right of a field and its sentence opens over the field, as the website's popover. */
export function Tip({ text, k, topic, label, testID, children, float }: { text?: string; k?: string; topic?: string; label?: string; testID?: string; children?: ReactNode; float?: boolean }) {
  const body = text ?? (k ? infoText(k) : undefined);
  const [open, setOpen] = useState(false);
  if (!body) return children ? <>{children}</> : null;
  const name = label ?? (topic ? `About ${topic}` : 'What is this?');
  return (
    <View style={float ? s.float : children ? s.wide : s.alone}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      {children}
      <Pressable accessibilityRole="button" accessibilityLabel={name} accessibilityState={{ expanded: open }} onPress={() => setOpen((o) => !o)} testID={testID} style={s.tap}>
        <View style={s.btn}><Text style={s.i}>i</Text></View>
      </Pressable>
      </View>
      {open ? <Appear style={[s.tip, float && s.over]}><Text accessibilityLiveRegion="polite" style={[type.small, { color: color.ink }]}>{body}</Text></Appear> : null}
    </View>
  );
}

export const InfoTip: ClientComp<{ text?: string; k?: string; topic?: string; label?: string; testId?: string }> = ({ p }) => <Tip text={p.text} k={p.k} topic={p.topic} label={p.label} testID={p.testId} />;

const s = StyleSheet.create({
  // REQ-1039: a 44 pt tap area (Apple's smallest) around the 22 pt dot, over its neighbours so the line keeps its height
  tap: { width: 44, height: 44, margin: -11, alignItems: 'center', justifyContent: 'center' },
  btn: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.muted, alignItems: 'center', justifyContent: 'center' },
  i: { fontFamily: font.semi, fontSize: 13, lineHeight: 16, color: color.muted },
  wide: { flexShrink: 1, minWidth: 0 },
  alone: { alignSelf: 'flex-start', maxWidth: '100%', flexShrink: 1, minWidth: 0 },
  float: { position: 'absolute', top: 0, right: 0, zIndex: 2, alignItems: 'flex-end' },
  over: { width: 280, ...shadow },
  tip: { marginTop: space.xs, padding: space.md, borderRadius: radius.md, backgroundColor: color.field, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line }
});
