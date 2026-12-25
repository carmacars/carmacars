// Mirrors web/src/features/finance/QuickPayment.tsx: record a payment received on a booking (REQ-587).
import { useState } from 'react';
import { View } from 'react-native';
import { Appear, Button, Card, Field, H2, P, Small } from '@/ui/kit';
import type { ClientComp } from '../types';
import { Pick, Status, Why, useCall, type Say } from './_ui';
import { money, torontoToday } from './web';

const FOR: Array<[string, string]> = [['both', 'Rental and fees'], ['rental', 'Rental'], ['fees', 'Fees'], ['deposit', 'Security deposit'], ['tip', 'Tip']];
const HOW: Array<[string, string]> = [['cash', 'Cash'], ['e_transfer', 'e-Transfer'], ['card', 'Card (typed in by hand)'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer']];
const cents = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };

export const QuickPayment: ClientComp<{ bookingBase: string; refresh: string; booking?: string }> = ({ p, ctx }) => {
  const { busy, fn } = useCall();
  const [booking, setBooking] = useState(p.booking ?? '');
  const [covers, setCovers] = useState('both');
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [initials, setInitials] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<(NonNullable<Say> & { booking?: string }) | null>(null);
  const why = !booking.trim() ? 'Enter the booking number' : cents(amount) <= 0 ? 'Enter the amount' : initials.trim().length < 2 ? 'Enter your initials' : null;
  const go = async () => {
    const b = booking.trim().toUpperCase();
    const r = await fn('claims.recordBookingPayment', { p: { booking: b, covers, method, amount_cents: cents(amount), reference: reference.trim(), received_on: torontoToday(),
      note: `${note.trim() ? `${note.trim()} ` : ''}[recorded by ${initials.trim().toUpperCase()}]` } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Recorded ${money(cents(amount), { cents: true })} (${HOW.find((h) => h[0] === method)?.[1]}) on ${b}.`, booking: b });
    setAmount(''); setReference(''); setNote('');
    ctx.reload();
  };
  return (
    <Appear><Card testID="quick-payment">
      <H2>Record a payment received</H2>
      <P>Cash, an e-Transfer, a cheque or a card typed in by hand. It goes on the booking at once, with your initials.</P>
      <Field label="Booking number" value={booking} onChangeText={setBooking} placeholder="CC-10000" autoCapitalize="characters" autoCorrect={false} testID="qp-booking" />
      <Pick label="What it is for" value={covers} options={FOR} onChange={setCovers} testID="qp-for" />
      <Pick label="How it came" value={method} options={HOW} onChange={setMethod} testID="qp-method" />
      <Field label="Amount (dollars)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" testID="qp-amount" />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} testID="qp-reference" />
      <Field label="Your initials" value={initials} onChangeText={setInitials} maxLength={5} autoCapitalize="characters" testID="qp-initials" />
      <Field label="Note (optional)" value={note} onChangeText={setNote} testID="qp-note" />
      <Button label={busy ? 'Recording' : 'Record the payment'} busy={busy} disabled={busy || !!why} onPress={() => void go()} testID="qp-go" />
      <Why why={why} />
      {msg ? <View testID="qp-result"><Status s={msg} />
        {msg.ok && msg.booking ? <Button variant="outline" label="Open the booking" onPress={() => ctx.open(`${p.bookingBase}/${encodeURIComponent(msg.booking!)}?tab=money`)} /> : null}</View> : null}
    </Card></Appear>
  );
};
