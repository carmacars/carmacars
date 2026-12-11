// Native drawing of the website's Milestones tracker (components/portal-ui/Milestones.tsx) and PickupCountdown
// (features/portal/PickupCountdown.tsx), as the demo portals use them.
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Row } from '@/ui/kit';

export interface Step { key: string; label: string; state: 'done' | 'now' | 'later'; hint?: string | null; yours?: boolean }

export function Steps({ steps, label, finish, testID }: { steps: Step[]; label: string; finish: string; testID: string }) {
  const done = steps.filter((s) => s.state === 'done').length;
  const cur = steps.find((s) => s.state === 'now');
  const text = cur ? `Step ${steps.indexOf(cur) + 1} of ${steps.length}: ${cur.label}` : done === steps.length ? finish : `${done} of ${steps.length} done`;
  const [open, setOpen] = useState<string | null>(cur?.key ?? null);
  return (
    <View testID={testID} accessibilityLabel={label}>
      <Row style={{ marginBottom: space.sm }}><Text style={[type.h3, { color: color.ink }]}>{done}<Text style={type.small}>/{steps.length}</Text></Text><Text style={[type.body, { flex: 1 }]}>{text}</Text></Row>
      {steps.map((s, i) => {
        const isOpen = open === s.key;
        return (
          <View key={s.key} testID={`${testID}-${s.key}`} accessibilityState={{ selected: s.state === 'now' }} style={{ flexDirection: 'row', gap: space.md }}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: s.state === 'done' ? color.black : color.white, borderWidth: 2, borderColor: s.state === 'now' ? color.red : s.state === 'done' ? color.black : color.line }}>
                <Text style={{ fontFamily: font.semi, fontSize: 12, color: s.state === 'done' ? color.white : s.state === 'now' ? color.red : color.quiet }}>{s.state === 'done' ? '✓' : String(i + 1)}</Text>
              </View>
              {i < steps.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 12, backgroundColor: s.state === 'done' ? color.black : color.line }} /> : null}
            </View>
            <View style={{ flex: 1, paddingBottom: space.md }}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={`${s.label}, ${s.state === 'later' ? 'later' : s.state}`} disabled={!s.hint} onPress={() => setOpen(isOpen ? null : s.key)} style={{ minHeight: 28, justifyContent: 'center' }}>
                <Text style={[type.body, { color: s.state === 'later' ? color.muted : color.ink, fontFamily: s.state === 'now' ? font.semi : font.text }]}>{s.label}{s.state === 'now' ? <Text style={[type.small, { color: color.red }]}>{s.yours ? '  Your turn' : '  Our turn'}</Text> : null}</Text>
              </Pressable>
              {isOpen && s.hint ? <Appear><Text style={type.small}>{s.hint}</Text></Appear> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
export function Countdown({ until, place, testID }: { until: string; place?: string | null; testID: string }) {
  const [left, setLeft] = useState(() => new Date(until).getTime() - Date.now());
  useEffect(() => {
    const at = new Date(until).getTime();
    const t = setInterval(() => setLeft(at - Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  const t = Math.max(0, Math.floor(left / 1000));
  const p = { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
  if (left <= 0) return <View testID={testID} style={{ padding: space.lg }}><Text style={type.h3}>It&apos;s pickup time</Text>{place ? <Text style={type.small}>{place}</Text> : null}</View>;
  const tiles: Array<[string, string]> = [[String(p.d), p.d === 1 ? 'day' : 'days'], [two(p.h), 'hours'], [two(p.m), 'min'], [two(p.s), 'sec']];
  return (
    <View testID={testID} accessibilityLabel={`Pickup in ${p.d} days ${p.h} hours ${p.m} minutes`} style={{ padding: space.lg, backgroundColor: color.field, borderRadius: 12, gap: space.sm }}>
      <Text style={type.label}>Pickup in</Text>
      <Row>{tiles.map(([v, w]) => <View key={w} style={{ flex: 1, alignItems: 'center', paddingVertical: space.sm, backgroundColor: color.white, borderRadius: 8 }}><Text style={[type.h2, { fontVariant: ['tabular-nums'], marginTop: 0, marginBottom: 0 }]}>{v}</Text><Text style={type.small}>{w}</Text></View>)}</Row>
      {place ? <Text style={type.small}>{place}</Text> : null}
    </View>
  );
}
