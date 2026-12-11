// Mirrors web/src/features/partner-invoices/RecordPayment.tsx (RecordPayment).
import { useState } from 'react';
import { Text } from 'react-native';
import { Appear, Button, Field, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color } from '@/theme';
import type { ClientComp } from '../types';
import { FileField, Pick, Sheet, useAct, type PickedFile } from './lib';

// Money a partner sent for an invoice: how, how much, when, the cheque number or e-Transfer reference, and a photo of the
// cheque if wanted (sent through the website's own /api/staff/partner-invoice, then its path goes with the payment).
const METHODS: Array<[string, string]> = [['cheque', 'Cheque'], ['e_transfer', 'e-Transfer'], ['cash', 'Cash']];

export const RecordPayment: ClientComp<{ id: string; balanceCents: number; refresh: string[] }> = ({ p, ctx }) => {
  const a = useAct<unknown>();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ method: 'cheque', amount: (p.balanceCents / 100).toFixed(2), received_on: '', reference: '', note: '' });
  const [photo, setPhoto] = useState<PickedFile | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = async () => {
    setMsg(null);
    const cents = Math.round(Number(f.amount.replace(/[$,\s]/g, '')) * 100);
    if (!Number.isFinite(cents) || cents <= 0) { setMsg({ ok: false, text: 'Enter the amount received.' }); return; }
    let photo_path: string | null = null;
    if (photo) {
      const up = await a.fn('chequePhoto', { id: p.id, file: photo });
      const path = up.ok ? (up.data as { path?: string }).path : undefined;
      if (!up.ok || !path) { setMsg({ ok: false, text: (!up.ok && up.message) || 'The cheque photo could not be uploaded.' }); return; }
      photo_path = path;
    }
    void a.fn('partnerInvoice', { action: 'partner_invoice_pay', p: { id: p.id, method: f.method, amount_cents: cents, received_on: f.received_on || null, reference: f.reference, note: f.note, photo_path }, paths: p.refresh }, (r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      setMsg({ ok: true, text: 'Recorded.' }); setOpen(false); setPhoto(null); ctx.reload();
    });
  };
  if (!open) return <><Button label="Record money received" onPress={() => setOpen(true)} testID="pi-pay" />{msg?.ok ? <Small>{msg.text}</Small> : null}</>;
  return (
    <Appear><Sheet testID="pi-pay-form">
      <Pick label="How" value={f.method} onChange={set('method')} options={METHODS} />
      <Field label="Amount ($)" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" testID="pi-pay-amount" />
      <WhenField label="Received on (empty: today)" mode="date" value={f.received_on} onChange={set('received_on')} />
      <Field label="Cheque number or e-Transfer reference" value={f.reference} onChangeText={set('reference')} />
      <FileField label="Photo of the cheque (optional)" value={photo} onChange={setPhoto} testID="pi-pay-photo" />
      <Field label="Note" value={f.note} onChangeText={set('note')} />
      {msg && !msg.ok ? <Text accessibilityRole="alert" style={{ color: color.red }}>{msg.text}</Text> : null}
      <Row><Button label={a.pending ? 'Saving' : 'Record'} busy={a.pending} onPress={() => void save()} testID="pi-pay-submit" /><Button variant="ghost" label="Cancel" onPress={() => setOpen(false)} /></Row>
    </Sheet></Appear>
  );
};
