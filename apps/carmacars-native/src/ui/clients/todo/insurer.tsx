import { useState } from 'react';
import { View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Check, Field, P } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { Act } from '../common/act';
import type { ClientComp } from '../types';
import { Buttons, Kicker, Msg, Sheet, today, useCall, Why } from './parts';

// Insurer confirmed (migration 0078; web features/admin/InsurerConfirm.tsx): the car goes on the fleet insurance policy
// from the date of the insurer's written confirmation. One car (Act) or several (one insurer email).
const WHAT = 'From this date the car is on the fleet policy: it can be handed over, its Enrollment Date is this date and the owner gets the enrollment notice. Its paperwork stays on its checklist.';

export const InsurerConfirm: ClientComp<{ vehicleId: string; name: string; refresh?: string[]; label?: string; variant?: 'primary' | 'ghost'; testId?: string }> = ({ p, ctx }) => {
  const { vehicleId, name, refresh = [], label = 'Mark insured', variant = 'primary', testId = 'insurer-confirm' } = p;
  return (
    <Act ctx={ctx} p={{ ops: true, action: 'insurer_confirm', payload: { vehicle_id: vehicleId }, label, variant, title: `Insurer confirmed: ${name}`, confirm: WHAT,
      submitLabel: 'Insurer confirmed', refresh: ['/admin', ...refresh], testId, done: 'On the fleet policy.',
      fields: [{ name: 'on', label: 'Date the insurer confirmed it', type: 'date', required: true, value: today() },
        { name: 'note', label: 'Reference (optional)', type: 'text', hint: 'The insurer’s email subject or policy change number, for the record.' }] }} />
  );
};

export const InsurerBulk: ClientComp<{ cars: Array<{ vehicle_id: string; name: string; plate: string | null }>; refresh?: string[] }> = ({ p, ctx }) => {
  const cars = p.cars ?? [];
  const refresh = p.refresh ?? [];
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState<string[]>(() => cars.map((c) => c.vehicle_id));
  const [on, setOn] = useState(today);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const { pending, run } = useCall();
  const submit = async () => {
    setMsg(null);
    const r = await run((act) => act<{ count: number; failed: Array<{ name: string; error: string }> }>('fn', 'todo.guided', { action: 'insurer_confirm_bulk', p: { vehicle_ids: ticked, on, note: note || null }, refresh }));
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    if (r.data.failed.length) { setMsg({ ok: false, text: `${r.data.count} marked insured. Not marked: ${r.data.failed.map((f) => `${f.name} (${f.error})`).join('; ')}` }); ctx.reload(); return; }
    setOpen(false);
    ctx.reload();
  };
  return (
    <>
      <Button label="Mark several insured" hint="Opens a pop-up" onPress={() => { setMsg(null); setOpen(true); }} testID="insurer-bulk" />
      <Sheet open={open} onClose={() => setOpen(false)} title="Insurer confirmed: several cars" testID="insurer-bulk-dialog">
        <P style={type.small}>{WHAT} Untick a car the insurer did not name.</P>
        <Kicker>Cars the insurer confirmed ({ticked.length} of {cars.length})</Kicker>
        {cars.map((c) => <Check key={c.vehicle_id} label={`${c.name}${c.plate ? ` (${c.plate})` : ''}`} on={ticked.includes(c.vehicle_id)} testID={`insurer-bulk-car-${c.vehicle_id}`}
          onChange={(v) => setTicked((s) => (v ? [...s, c.vehicle_id] : s.filter((x) => x !== c.vehicle_id)))} />)}
        <View style={{ height: space.md }} />
        <WhenField label="Date the insurer confirmed them" mode="date" value={on} onChange={setOn} />
        <Field label="Reference (optional)" value={note} onChangeText={setNote} />
        <Msg msg={msg} />
        <Buttons>
          <Button label={pending ? 'Working' : `Insurer confirmed ${ticked.length} car${ticked.length === 1 ? '' : 's'}`} busy={pending} disabled={ticked.length === 0} onPress={() => void submit()} testID="insurer-bulk-submit" />
          <Button label="Cancel" variant="outline" onPress={() => setOpen(false)} />
        </Buttons>
        <Why why={ticked.length === 0 ? 'Tick at least one car the insurer confirmed first' : null} />
      </Sheet>
    </>
  );
};
