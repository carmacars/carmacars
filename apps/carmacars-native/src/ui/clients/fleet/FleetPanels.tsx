// Mirrors web/src/features/field-portal/FleetPanels.tsx (WorkListsPanel, PrepPanel).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from './act';
import { color, space, type } from '@/theme';
import { Button, Card, Check, Field, H2, Line } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp } from '../types';
import { PREP_ITEMS, clockText } from './web';
import { Small, Disclose, Select, Say, todayToronto, usd } from './parts';
import { CarPick } from '../common/car-pick';
import { CarList } from '../common/car-filter';

interface WorkLists { day: string; people: Array<{ id: string; name: string; shift: { starts_at: string; ends_at: string } | null; clocked_in: boolean; must: number; done: number;
  cards: Array<{ key: string; type: string; leg: string | null; at: string | null; vehicle: string; booking: string | null; done: boolean }>; left_open: Array<{ label: string; reason: string; at: string }> }> }
interface PrepList { tasks: Array<{ id: string; vehicle_id: string; vehicle_name: string; staff_id: string; staff_name: string; day: string; status: string; note: string | null;
  items: Array<{ code: string; label: string; done: boolean }>; done_count: number; total: number; spent_cents: number }>;
  cars: Array<{ id: string; name: string }> | null; people: Array<{ id: string; name: string; admin: boolean }>; tracker: boolean }
const WORDS: Record<string, string> = { pickup: 'Pickup', return: 'Return', prep: 'Prep' };

export const WorkListsPanel: ClientComp<{ w: WorkLists }> = ({ p }) => {
  const w = p.w;
  return (
    <Card testID="field-work-lists" style={{ marginBottom: space.md }}>
      <H2>Field work today: each person&apos;s list</H2>
      {w.people.length === 0 ? <Small>Nobody holds a shift or has work today.</Small> : w.people.map((x) => (
        <View key={x.id}>
          <Line />
          <Text style={type.body}><Text style={{ fontWeight: '700' }}>{x.name}</Text> · {x.shift ? `${clockText(x.shift.starts_at)} to ${clockText(x.shift.ends_at)}` : 'no shift'}{x.clocked_in ? ' · clocked in' : ''} · <Text style={{ fontWeight: '700' }}>{x.done} of {x.must} done</Text></Text>
          {x.cards.length > 0 ? <Small>{x.cards.map((c) => `${c.done ? 'Done' : 'Open'}: ${WORDS[c.leg ?? c.type] ?? c.type} ${c.at ? clockText(c.at) : ''} ${c.vehicle}${c.booking ? ` ${c.booking}` : ''}`).join(' · ')}</Small> : null}
          {x.left_open.length > 0 ? <Small style={{ color: color.red }}>Left open at clock out: {x.left_open.map((o) => `${o.label} (${o.reason})`).join('; ')}</Small> : null}
        </View>))}
    </Card>
  );
};

export const PrepPanel: ClientComp<{ p: PrepList; vehicle?: { id: string; name: string }; title?: string }> = ({ p: props, ctx }) => {
  const { p, vehicle, title = 'Onboarding prep' } = props;
  const act = useAct();
  const [car, setCar] = useState(vehicle?.id ?? p.cars?.[0]?.id ?? '');
  const [staff, setStaff] = useState(p.people[0]?.id ?? '');
  const [day, setDay] = useState(todayToronto());
  const [items, setItems] = useState<string[]>(['safety_certificate', 'cleaning', 'listing_photos']);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);
  const choices = PREP_ITEMS.filter(([c]) => c !== 'tracker' || p.tracker);
  const give = async () => {
    setMsg(null); setPending(true);
    const r = await act('fn', 'fleet.prepDo', { action: 'field_prep_assign', p: { vehicle: car, staff, day, items, note } });
    const d = r.ok ? (r.data as { ok: boolean; message?: string }) : { ok: false, message: r.message };
    setPending(false);
    setMsg(d.ok ? { ok: true, text: 'Given. It is on their Today on that day.' } : { ok: false, text: d.message ?? 'That did not work.' });
    if (d.ok) ctx.reload();
  };
  const cancel = async (id: string) => {
    setPending(true);
    const r = await act('fn', 'fleet.prepDo', { action: 'field_prep_cancel', p: { id } });
    const d = r.ok ? (r.data as { ok: boolean; message?: string }) : { ok: false, message: r.message };
    setPending(false);
    if (d.ok) ctx.reload(); else setMsg({ ok: false, text: d.message ?? 'That did not work.' });
  };
  const why = !car ? 'Choose the car first' : !staff ? 'Choose the staff member first' : !items.length ? 'Add at least one item first' : null;
  return (
    <Card testID="prep-panel" style={{ marginBottom: space.md }}>
      <H2>{title}</H2>
      {<CarList rows={p.tasks}>{(t) => (
        <View key={t.id} style={{ marginBottom: space.sm }}>
          <Small><Text style={{ fontWeight: '700' }}>{t.vehicle_name}</Text>: {t.staff_name}, {t.day}, {t.status === 'done' ? 'done' : `${t.done_count} of ${t.total} done`}{t.spent_cents ? `, ${usd(t.spent_cents)} spent` : ''}</Small>
          <Small>{t.items.map((i) => `${i.done ? 'Done' : 'To do'}: ${i.label}`).join(' · ')}</Small>
          {t.status === 'planned' ? <Button label="Take it off" variant="outline" disabled={pending} onPress={() => void cancel(t.id)} /> : null}
        </View>)}</CarList>}
      <Disclose title="Give onboarding prep to a field person">
        {!vehicle ? <CarPick label="Car" value={car} onChange={setCar} options={(p.cars ?? []).map((c) => [c.id, c.name])} /> : null}
        <Select label="Who" value={staff} onChange={setStaff} options={p.people.map((x) => [x.id, `${x.name}${x.admin ? ' (Admin)' : ''}`])} />
        <WhenField label="Day (one they hold a shift)" mode="date" value={day} onChange={setDay} />
        <Text style={type.label}>What to do</Text>
        {choices.map(([c, l]) => <Check key={c} label={l} on={items.includes(c)} onChange={(on) => setItems(on ? [...items, c] : items.filter((x) => x !== c))} />)}
        <Field label="Note (optional)" value={note} maxLength={500} onChangeText={setNote} />
        <Button label={pending ? 'Giving' : 'Give the prep'} busy={pending} disabled={!!why} onPress={() => void give()} testID="prep-give" />
        {why ? <Small>{why}</Small> : null}
      </Disclose>
      {msg ? <Say ok={msg.ok} text={msg.text} /> : null}
    </Card>
  );
};
