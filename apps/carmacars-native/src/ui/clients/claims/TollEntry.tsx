// Mirrors web/src/features/admin/TollEntry.tsx: log a toll, ticket or fine with its notice, and attach a notice later.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Appear, Button, Field, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { NOTICE_VOICE, VoiceFillAs } from '@/ui/speak';
import type { ClientComp } from '../types';
import { Pick, Status, Switch, pickPics, type Pic, type Say, useCall } from './_ui';
import { instantOfTorontoInput } from './web';

const KIND: Array<[string, string]> = [['toll_invoice', 'Toll'], ['ticket', 'Ticket'], ['camera_offence', 'Camera offence'], ['parking', 'Parking'], ['fine', 'Fine'], ['tow', 'Tow'], ['impound', 'Impound']];
type V = { kind: string; authority: string; notice_number: string; plate: string; transponder: string; day: string; time: string; time_unknown: boolean; amount: string; place: string; due_on: string; received_on: string; note: string };
const EMPTY: V = { kind: 'ticket', authority: '', notice_number: '', plate: '', transponder: '', day: '', time: '', time_unknown: false, amount: '', place: '', due_on: '', received_on: '', note: '' };

export const TollEntry: ClientComp = ({ ctx }) => {
  const { busy, call, fn } = useCall();
  const [v, setV] = useState<V>(EMPTY);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [pic, setPic] = useState<Pic | null>(null);
  const [say, setSay] = useState<Say>(null);
  const set = (k: keyof V) => (x: string) => setV((s) => ({ ...s, [k]: x }));
  const text = (k: keyof V, label: string, o: { required?: boolean; multiline?: boolean } = {}) => <Field label={label} value={String(v[k])} onChangeText={set(k)} error={errs[k]} multiline={o.multiline} testID={`toll-log-${k}`} />;
  const submit = async () => {
    const e: Record<string, string> = {};
    const need = (k: string, x: string) => { if (!x.trim()) e[k] = 'Required.'; };
    need('authority', v.authority); need('amount', v.amount);
    const when = v.day ? instantOfTorontoInput(`${v.day}T${v.time || '10:00'}`) : null;
    if (!v.day) e.occurred_at = 'Required.'; else if (!when) e.occurred_at = 'Enter a date and time.';
    const n = Number(v.amount.replace(/[$,\s]/g, ''));
    if (v.amount.trim() && !Number.isFinite(n)) e.amount = 'Enter an amount.';
    setErrs(e);
    if (Object.keys(e).length) return;
    setSay(null);
    const nul = (s: string) => (s.trim() ? s.trim() : null);
    const out: Record<string, unknown> = { kind: v.kind, authority: v.authority.trim(), notice_number: nul(v.notice_number), plate: nul(v.plate), transponder: nul(v.transponder), occurred_at: when, time_unknown: v.time_unknown,
      amount_cents: Math.round(n * 100), place: nul(v.place), due_on: nul(v.due_on), received_on: nul(v.received_on), note: nul(v.note) };
    if (pic) {
      const up = await fn<{ id: string }>('claims.uploadAdminDocument', { file: pic, kind: 'toll_ticket_notice', title: `Notice ${v.notice_number}`.trim() });
      if (!up.ok) { setSay({ ok: false, text: up.message }); return; }
      out.document_id = up.data.id;
    }
    const r = await call<{ id: string }>('admin', 'toll_log', { row: out });
    if (!r.ok) { setSay({ ok: false, text: r.message }); return; }
    ctx.open(`/admin/tolls/${r.data.id}`);
  };
  return (
    <Appear><View testID="toll-log-form">
      <VoiceFillAs testID="toll-voice" as={NOTICE_VOICE} onApply={(h) => setV((s) => ({ ...s, kind: h.kind ?? s.kind, authority: h.authority ?? s.authority, notice_number: h.notice_number ?? s.notice_number, plate: h.plate ?? s.plate,
        ...(h.day ? { day: h.day, time: h.time ?? '', time_unknown: !h.time } : {}), amount: h.amount === null ? s.amount : h.amount.toFixed(2), place: h.place ?? s.place, due_on: h.due_on ?? s.due_on, received_on: h.received_on ?? s.received_on, note: [s.note, h.text].filter(Boolean).join('\n') }))} />
      <Pick label="Kind" value={v.kind} options={KIND} onChange={set('kind')} testID="toll-log-kind" />
      {text('authority', 'Issued by')}{text('notice_number', 'Notice number')}{text('plate', 'Plate')}{text('transponder', 'or transponder')}
      <WhenField label="When it happened" mode="date" value={v.day} onChange={set('day')} error={errs.occurred_at} testID="toll-log-day" />
      <WhenField label="Time" mode="time" value={v.time} onChange={set('time')} testID="toll-log-time" />
      <Switch label="Time not stated (date only)" on={v.time_unknown} onChange={(x) => setV((s) => ({ ...s, time_unknown: x }))} />
      {text('amount', 'Amount ($)')}{text('place', 'Place')}
      <WhenField label="Due date" mode="date" value={v.due_on} onChange={set('due_on')} testID="toll-log-due_on" />
      <WhenField label="Received" mode="date" value={v.received_on} onChange={set('received_on')} testID="toll-log-received_on" />
      {text('note', 'Note', { multiline: true })}
      <Text style={[type.label, { marginBottom: space.xs }]}>The notice (PDF, JPEG or PNG, under 15 MB)</Text>
      <Button variant="outline" label={pic ? `Photo chosen: ${pic.name}` : 'Choose a photo of the notice'} testID="toll-log-file" onPress={async () => setPic((await pickPics({}))[0] ?? pic)} />
      <Small style={{ marginVertical: space.xs }}>Kept with the notice; it is the proof the renter or owner is sent.</Small>
      <Status s={say} />
      <Button label={busy ? 'Saving' : 'Save and match'} busy={busy} disabled={busy} onPress={() => void submit()} testID="toll-log-submit" />
    </View></Appear>
  );
};

/** Attach the notice to a toll or ticket logged without it. */
export const TollAttach: ClientComp<{ tollId: string }> = ({ p, ctx }) => {
  const { busy, call, fn } = useCall();
  const [say, setSay] = useState<Say>(null);
  const go = async () => {
    const f = (await pickPics({}))[0]; if (!f) return;
    setSay(null);
    const up = await fn<{ id: string }>('claims.uploadAdminDocument', { file: f, kind: 'toll_ticket_notice', title: f.name });
    if (!up.ok) { setSay({ ok: false, text: up.message }); return; }
    const r = await call('ops', 'toll_document', { toll: p.tollId, document: up.data.id });
    if (!r.ok) setSay({ ok: false, text: r.message }); else ctx.reload();
  };
  return (
    <View>
      <Text style={[type.label, { marginBottom: space.xs }]}>Attach the notice</Text>
      <Button variant="outline" label={busy ? 'Saving' : 'Choose a photo'} disabled={busy} onPress={() => void go()} testID="toll-attach" />
      <Status s={say} />
    </View>
  );
};
