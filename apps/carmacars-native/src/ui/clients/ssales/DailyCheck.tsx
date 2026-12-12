import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Button, Card, Field } from '@/ui/kit';
import type { ClientComp, ClientProps } from '../types';
import { Msg, Radio, useVa } from './parts';

// web features/va/DailyCheck.tsx: the opening or closing check, each line OK or Problem with a note; system lines
// arrive pre-answered. Any Problem goes to an Admin.
interface Item { n: number; label: string; system: boolean | null; detail: string | null }
type A = { result: 'ok' | 'problem' | ''; note: string };
type P = { kind: 'opening' | 'closing'; date: string; items: Item[]; saved: Record<string, { result: string; note?: string }> | null };

function Check({ p: { kind, date, items, saved }, ctx }: ClientProps<P>) {
  const va = useVa();
  const [a, setA] = useState<Record<number, A>>(() => Object.fromEntries(items.map((i) => {
    const s = saved?.[String(i.n)];
    return [i.n, { result: (s?.result as A['result']) ?? (i.system === true ? 'ok' : i.system === false ? 'problem' : ''), note: s?.note ?? (i.system === false && i.detail ? i.detail : '') }];
  })));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [missing, setMissing] = useState<number[]>([]);
  const [pending, setPending] = useState(false);
  const set = (n: number, p: Partial<A>) => setA((x) => ({ ...x, [n]: { ...x[n]!, ...p } }));
  const save = async () => {
    // the web form's required note: a Problem line needs its note before the form sends
    const empty = items.filter((i) => a[i.n]?.result === 'problem' && !a[i.n]?.note.trim()).map((i) => i.n);
    setMissing(empty);
    if (empty.length) return;
    setPending(true);
    const r = await va<{ problems: number }>('daily_check_save', { kind, date, items: Object.fromEntries(Object.entries(a).map(([n, v]) => [n, { result: v.result, note: v.note.trim() || null }])) });
    setPending(false);
    setMsg(r.ok ? { ok: true, text: r.data.problems ? `Saved. ${r.data.problems} problem(s) sent to an Admin.` : 'Saved. All clear.' } : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  };
  return (
    <View testID={`check-${kind}`} style={{ gap: space.sm }}>
      {items.map((i) => {
        const problem = a[i.n]?.result === 'problem';
        return (
          <Card key={i.n} style={problem ? { borderColor: color.red } : undefined}>
            <Text style={type.label}>{i.n}. {i.label}</Text>
            {i.detail ? <Text style={type.small}>{i.system === null ? '' : 'Found: '}{i.detail}</Text> : null}
            <View accessibilityRole="radiogroup" accessibilityLabel={`Line ${i.n}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {(['ok', 'problem'] as const).map((r) => <View key={r} style={{ minWidth: 120 }}><Radio label={r === 'ok' ? 'OK' : 'Problem'} on={a[i.n]?.result === r} onPress={() => set(i.n, { result: r })} /></View>)}
            </View>
            {problem ? <Field label="What is the problem" value={a[i.n]?.note ?? ''} onChangeText={(t) => set(i.n, { note: t })}
              error={missing.includes(i.n) && !a[i.n]?.note.trim() ? 'Please fill out this field.' : null} /> : null}
          </Card>
        );
      })}
      {msg ? <Msg {...msg} /> : null}
      <Button testID={`check-save-${kind}`} label={pending ? 'Saving' : `Save the ${kind} check`} busy={pending} onPress={() => void save()} />
    </View>
  );
}
export const DailyCheck: ClientComp<P> = (props) => <Check {...props} />;
