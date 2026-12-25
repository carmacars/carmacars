import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { radius, space, type } from '@/theme';
import { Button, Card, Notice } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Head, Label, Select, Small, useCall, useRun } from './parts';
import { SORT_ANGLES, angleLabel, compareRows, missingLine } from './rules';

// REQ-1371: check-in beside check-out for each angle, the app's side of web features/handover/HandoverCompare.tsx. A photo
// filed wrong is moved with its own list; "Look for new damage" only suggests: nothing is recorded or charged by it.
interface Photo { path: string; src: string | null; angle?: string | null; shot: string }
type P = { number: string; before: Photo[]; after: Photo[]; refresh: string };
const MOVE: Array<[string, string]> = [['', 'Move'], ...SORT_ANGLES.map((a): [string, string] => [a, a === 'other' ? 'Other' : angleLabel(a)])];

export const HandoverCompare: ClientComp<P> = ({ p, ctx }) => {
  const rows = compareRows(p.before, p.after);
  const [found, setFound] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState('');
  const [pending, run] = useRun();
  const { fn } = useCall();
  if (!rows.length) return null;
  const move = (path: string, angle: string) => { if (angle) run(async () => {
    const r = await fn<{ ok: boolean }>('booking.moveHandoverPhoto', { number: p.number, path, angle, refresh: p.refresh });
    const ok = r.ok && r.data.ok;
    setRefused(ok ? '' : r.ok ? 'Not moved: your role cannot change this report.' : 'Not moved. Try again in a moment.');
    if (ok) ctx.reload();
  }); };
  const look = (angle: string, a: string, b: string) => run(async () => {
    const r = await fn<{ ok: boolean; found?: string[] }>('booking.checkNewDamage', { number: p.number, before: a, after: b });
    const got = r.ok && r.data.ok ? r.data.found ?? [] : null;
    setFound((f) => ({ ...f, [angle]: !got ? 'Could not check. Compare by eye.' : got.length ? `Possible new damage, look closely: ${got.join('; ')}.` : 'Nothing new seen. Compare by eye too.' }));
  });
  const side = (list: Photo[], label: string) => (
    <View style={{ flex: 1, gap: space.xs }}>
      <Label>{label}</Label>
      {list.length === 0 && <Small>No photo</Small>}
      {list.map((x) => (
        <View key={x.path}>
          {x.src ? <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${label}, ${angleLabel(x.angle)}: open`} onPress={() => void Linking.openURL(x.src!).catch(() => null)}>
            <Image source={{ uri: x.src }} style={{ width: '100%', aspectRatio: 3 / 2, borderRadius: radius.sm }} contentFit="cover" /></Pressable> : null}
          <Select label="Angle" value="" options={MOVE} disabled={pending} onChange={(v) => move(x.path, v)} />
        </View>))}
    </View>);
  const missing = [['Check-in', missingLine(p.before)], ['Check-out', missingLine(p.after)]].filter((x) => x[1]);
  return (
    <Card testID="report-compare">
      <Head title="Compare by angle" />
      {refused ? <Notice tone="warn">{refused}</Notice> : null}
      {missing.map(([k, v]) => <Small key={k} testID="compare-missing">{`${k}: ${v}`}</Small>)}
      {rows.map((r) => (
        <View key={r.angle} testID={`compare-${r.angle}`} style={{ gap: space.sm, marginTop: space.md }}>
          <Text style={type.label}>{r.label}</Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>{side(r.before, 'Check-in')}{side(r.after, 'Check-out')}</View>
          {r.angle !== 'other' && r.before[0] && r.after[0] && <Button variant="ghost" label="Look for new damage" disabled={pending} onPress={() => look(r.angle, r.before[0]!.path, r.after[0]!.path)} />}
          {found[r.angle] ? <Small>{found[r.angle]}</Small> : null}
        </View>))}
    </Card>
  );
};
