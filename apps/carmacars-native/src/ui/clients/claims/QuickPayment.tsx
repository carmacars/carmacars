// Mirrors web/src/features/finance/QuickPayment.tsx (REQ-587, REQ-976): a payment received, any time. The date it came, how, who paid,
// who received it, a receipt, and the bookings it pays (split, or none: it waits in Unmatched payments). The database warns, and
// records only after Record anyway.
import { useState } from 'react';
import { View } from 'react-native';
import { space } from '@/theme';
import { Appear, Button, Card, Field, H2, Notice, P, Row, Small } from '@/ui/kit';
import { ActField } from '../common/act';
import type { ClientComp } from '../types';
import { cents, payload, paymentWhy, type Part, type Paid } from '@/logic/payment-in';
import { Pick, Status, Why, pickDoc, pickPics, useCall, type Pic, type Say } from './_ui';
import { money, torontoToday } from './web';

const FOR: Array<[string, string]> = [['both', 'Rental and fees'], ['rental', 'Rental'], ['fees', 'Fees'], ['deposit', 'Security deposit'], ['later', 'A later charge']];
const HOW: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['other', 'Another way'], ['card', 'Card or Airwallex']];
const EMPTY: Part = { booking: '', covers: 'both', amount: '' };
type Answer = { needs_confirm?: boolean; warnings?: Array<{ text: string }>; recorded?: Array<{ booking: string }>; waiting?: Array<{ booking: string }>; left_cents?: number };

export const QuickPayment: ClientComp<{ bookingBase: string; refresh: string; staff?: Array<{ id: string; name: string }> | null; me?: string | null; booking?: string | null }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const me = p.me ?? '';
  const [f, setF] = useState<Paid>({ amount: '', received_on: torontoToday(), method: 'e_transfer', reference: '', payer: '', received_by: me, note: '' });
  const [parts, setParts] = useState<Part[]>([{ ...EMPTY, booking: p.booking ?? '' }]);
  const [proof, setProof] = useState<Pic | null>(null);
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [msg, setMsg] = useState<(NonNullable<Say> & { booking?: string }) | null>(null);
  const set = (k: keyof Paid) => (v: string) => { setF((s) => ({ ...s, [k]: v })); setWarnings(null); };
  const setPart = (i: number, x: Partial<Part>) => { setParts((ps) => ps.map((y, j) => (j === i ? { ...y, ...x } : y))); setWarnings(null); };
  const why = paymentWhy(f, parts);
  const add = (x: Pic | null | string | undefined) => { if (typeof x === 'string') setMsg({ ok: false, text: x }); else if (x) { setProof(x); setMsg(null); setWarnings(null); } };
  const go = async (confirm: boolean) => {
    setMsg(null);
    const r = await fn<Answer>('claims.recordPayment', { payment: payload(f, parts, confirm), ...(proof ? { proof: { name: proof.name, type: proof.type, b64: proof.b64 } } : {}) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    const d = r.data ?? {};
    if (d.needs_confirm) { setWarnings((d.warnings ?? []).map((w) => w.text)); return; }
    const done = (d.recorded ?? []).map((x) => x.booking); const waiting = (d.waiting ?? []).map((x) => x.booking); const left = Number(d.left_cents ?? 0);
    setWarnings(null);
    setMsg({ ok: true, booking: done[0], text: `Recorded ${money(cents(f.amount), { cents: true })}${done.length ? ` on ${done.join(', ')}` : ''}.${left > 0 ? ` ${money(left, { cents: true })} waits in Unmatched payments.` : ''}${waiting.length ? ` ${waiting.join(', ')} is closed: an Admin has a To do to revive it.` : ''}` });
    setF((s) => ({ ...s, amount: '', reference: '', payer: '', note: '' })); setParts([EMPTY]); setProof(null);
    ctx.reload();
  };
  const staff: Array<[string, string]> = (p.staff ?? []).map((s) => [s.id, s.id === me ? `${s.name} (me)` : s.name]);
  return (
    <Appear><Card testID="quick-payment">
      <H2>Record a payment received</H2>
      <P>Any payment, any time. Leave the booking empty to match it later.</P>
      <Field label="Amount received (dollars)" value={f.amount} onChangeText={set('amount')} keyboardType="decimal-pad" placeholder="0.00" testID="qp-amount" />
      <ActField f={{ name: 'qp-date', label: 'Date received', type: 'date', required: true }} value={f.received_on} set={(v) => set('received_on')(String(v))} />
      <Pick label="How it came" value={f.method} options={HOW} onChange={set('method')} testID="qp-method" />
      {f.method === 'card' ? <View testID="qp-card"><Notice>A card or Airwallex payment records itself on its booking. One taken outside the site: open the booking, Money, Record card payment, or link it from Unmatched payments.</Notice></View> : <>
        <Field label={f.method === 'cheque' ? 'Cheque number' : f.method === 'e_transfer' ? 'e-Transfer reference' : 'Reference (optional)'} value={f.reference} onChangeText={set('reference')} testID="qp-reference" />
        <Field label="Who paid (name on the transfer)" value={f.payer} onChangeText={set('payer')} autoCorrect={false} testID="qp-payer" />
        {staff.length ? <Pick label="Who received it" value={f.received_by} options={staff} onChange={set('received_by')} testID="qp-received-by" /> : null}
        <Field label={f.method === 'other' ? 'Note (how it was paid)' : 'Note (optional)'} value={f.note} onChangeText={set('note')} testID="qp-note" />
        <Small>{proof ? `Receipt: ${proof.name}` : 'Receipt or screenshot (optional)'}</Small>
        <Row style={{ flexWrap: 'wrap', gap: space.sm }}>
          <Button size="sm" variant="outline" label="Choose a photo" disabled={busy} testID="qp-proof" onPress={async () => add((await pickPics())[0])} />
          <Button size="sm" variant="outline" label="Take a photo" disabled={busy} onPress={async () => add((await pickPics({ camera: true }))[0])} />
          <Button size="sm" variant="outline" label="PDF" disabled={busy} onPress={async () => add(await pickDoc(['application/pdf']))} />
          {proof ? <Button size="sm" variant="ghost" label="Remove the receipt" disabled={busy} onPress={() => setProof(null)} /> : null}
        </Row>
        {parts.map((x, i) => (
          <View key={i} testID={`qp-part-${i}`} style={{ marginTop: space.md }}>
            <Field label={i ? 'Another booking number' : 'Booking number (empty: match it later)'} value={x.booking} onChangeText={(v) => setPart(i, { booking: v })} placeholder="CC-10000" autoCapitalize="characters" autoCorrect={false} testID={i ? `qp-booking-${i}` : 'qp-booking'} />
            <Pick label="What it is for" value={x.covers} options={FOR} onChange={(v) => setPart(i, { covers: v })} testID={i ? `qp-for-${i}` : 'qp-for'} />
            {parts.length > 1 ? <>
              <Field label="Amount on this booking" value={x.amount} onChangeText={(v) => setPart(i, { amount: v })} keyboardType="decimal-pad" testID={`qp-part-amount-${i}`} />
              <Button size="sm" variant="ghost" label="Remove this booking" onPress={() => { setParts((ps) => ps.filter((_, j) => j !== i)); setWarnings(null); }} />
            </> : null}
          </View>))}
        <Button size="sm" variant="outline" label="Split across another booking" onPress={() => { setParts((ps) => [...ps, EMPTY]); setWarnings(null); }} testID="qp-split" />
      </>}
      {warnings ? <View testID="qp-warnings" style={{ marginTop: space.md }}>
        <Notice tone="warn">{`Check before recording. ${warnings.join(' ')}`}</Notice>
        <Button label={busy ? 'Recording' : 'Record anyway'} busy={busy} disabled={busy || !!why} onPress={() => void go(true)} testID="qp-confirm" />
        <Button variant="outline" label="Change it" onPress={() => setWarnings(null)} />
      </View> : <View style={{ marginTop: space.md }}>
        <Button label={busy ? 'Recording' : 'Record the payment'} busy={busy} disabled={busy || !!why} onPress={() => void go(false)} testID="qp-go" />
        <Why why={why} />
      </View>}
      {msg ? <View testID="qp-result"><Status s={msg} />
        {msg.ok && msg.booking ? <Button variant="outline" label="Open the booking" onPress={() => ctx.open(`${p.bookingBase}/${encodeURIComponent(msg.booking!)}?tab=money`)} /> : null}</View> : null}
      <Button size="sm" variant="ghost" label="Unmatched payments" onPress={() => ctx.open(`${p.refresh}?tab=unmatched`)} />
    </Card></Appear>
  );
};
