// Mirrors web/src/features/sales/AvailabilityForm.tsx
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from '../act';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { Appear, Button, Card, Chip, Row, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { MsgNotice, Muted, type Msg } from './_ui';

// A remote Sales rep's availability blocks for this week or next (migration 0174, va_do sales_availability_save), Toronto
// time. Days already past keep their blocks; the database checks the week, the times and overlaps.
interface WeekBlocks { start: string; end: string; label: string; peak_hours: number; hours: number; blocks: Array<{ id: string; day: string; from: string; to: string }> }
type Row3 = { day: string; from: string; to: string };
const DAY = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(`${iso}T12:00:00Z`));
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

export const AvailabilityForm: ClientComp<{ week: WeekBlocks; next: WeekBlocks; today: string }> = ({ p, ctx }) => {
  const act = useAct();
  const [which, setWhich] = useState<'this' | 'next'>('this');
  const w = which === 'this' ? p.week : p.next;
  const days = Array.from({ length: 7 }, (_, i) => addDays(w.start, i)).filter((x) => x >= p.today);
  const fromWeek = (x: WeekBlocks): Row3[] => x.blocks.filter((b) => b.day >= p.today).map((b) => ({ day: b.day, from: b.from, to: b.to === '24:00' ? '23:59' : b.to }));
  const [rows, setRows] = useState<Row3[]>(fromWeek(p.week));
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, setPending] = useState(false);
  const pick = (k: 'this' | 'next') => { setWhich(k); setRows(fromWeek(k === 'this' ? p.week : p.next)); setMsg(null); };
  const set = (i: number, patch: Partial<Row3>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    setPending(true);
    const r = await act<{ peak_hours: number }>('fn', 'marketing.vaAct', { action: 'sales_availability_save', p: { week: w.start, blocks: rows.map((x) => ({ day: x.day, from: x.from, to: x.to === '23:59' ? '24:00' : x.to })) }, refresh: ['/staff'] });
    setPending(false);
    if (r.ok) { setMsg({ ok: true, text: `Saved: ${r.data.peak_hours} peak hours that week.` }); ctx.reload(); } else setMsg({ ok: false, text: r.message });
  };
  return (
    <View testID="availability" style={{ gap: space.sm }}>
      <Text accessibilityRole="header" style={type.h3}>My availability</Text>
      <Wrap>
        <Chip label={p.week.label} on={which === 'this'} onPress={() => pick('this')} />
        <Chip label={p.next.label} on={which === 'next'} onPress={() => pick('next')} testID="availability-next" />
      </Wrap>
      <Muted>{w.peak_hours} peak hours scheduled ({w.hours} hours in all). Add the blocks you will be on chats, texts and calls, Toronto time.</Muted>
      {rows.length === 0 ? <Small>No blocks yet for this week.</Small> : null}
      {rows.map((r, i) => (
        <Appear key={i}><Card testID={`availability-row-${i}`}>
          <Text style={[type.label, { marginBottom: space.xs }]}>Day</Text>
          <Wrap style={{ marginBottom: space.md }}>{days.map((x) => <Chip key={x} label={DAY(x)} on={x === r.day} onPress={() => set(i, { day: x })} />)}</Wrap>
          <Row><WhenField label="From" mode="time" value={r.from} onChange={(x) => set(i, { from: x })} /><WhenField label="To" mode="time" value={r.to} onChange={(x) => set(i, { to: x })} /></Row>
          <View style={{ alignItems: 'flex-start' }}><Button label="Remove" variant="outline" hint={`Remove the block on ${DAY(r.day)}`} onPress={() => setRows((x) => x.filter((_, j) => j !== i))} /></View>
        </Card></Appear>))}
      <Row>
        <Button label="Add a block" variant="outline" disabled={days.length === 0} testID="availability-add"
          onPress={() => setRows((x) => [...x, { day: days.find((d) => [4, 5, 6, 0].includes(new Date(`${d}T12:00:00Z`).getUTCDay())) ?? days[0]!, from: '12:00', to: '18:00' }])} />
        <Button label={pending ? 'Saving' : 'Save the week'} busy={pending} onPress={() => void save()} testID="availability-save" />
      </Row>
      {days.length === 0 ? <Small>No day is left in this week: use the next week</Small> : null}
      <MsgNotice m={msg} />
    </View>
  );
};
