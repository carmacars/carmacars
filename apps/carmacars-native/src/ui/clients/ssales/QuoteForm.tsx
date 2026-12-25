import { useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Field } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp, ClientProps } from '../types';
import { Msg, Pick, Radio, useVa } from './parts';
import { CarPick } from '../common/car-pick';
import { PICKUP_FROM_NOW } from '../booking/rules';

// web features/va/QuoteForm.tsx: a quote from a phone, email or WhatsApp lead. It becomes a request (the database prices
// it and checks the car, the ages and the licence); the offer is then sent from the booking's review screen.
type P = { vehicles: Array<{ id: string; name: string }>; minNotice: number; noCredit?: boolean };
type Choice = '' | 'sourced' | 'for_carmacars';
// web features/sales/priceTax.ts PRICE_TAX_OPTIONS (copied: two pairs)
const PRICE_TAX_OPTIONS: Array<['plus' | 'included', string]> = [['plus', 'Plus tax'], ['included', 'Tax included']];
const FILL = 'Please fill out this field.';
const PICK = 'Please select an item in the list.';
/** A wall-clock day and time on this phone, as the web's datetime-local becomes an instant. */
const at = (day: string, time: string) => { const [y, m, d] = day.split('-').map(Number); const [h, mi] = time.split(':').map(Number); return new Date(y!, m! - 1, d!, h, mi).toISOString(); };

/** web features/sales/SourcedChoice.tsx (migration 0058), as used here. */
function SourcedChoice({ value, onChange }: { value: Choice; onChange: (v: Choice) => void }) {
  return (
    <View testID="q-choice" accessibilityRole="radiogroup" accessibilityLabel="Who found this client?" style={{ marginBottom: space.md }}>
      <Text style={[type.label, { marginBottom: space.xs }]}>Who found this client?</Text>
      <Text testID="choice-support-note" style={[type.small, { marginBottom: space.xs }]}>Customer service, Fleet and Finance staff earn no sales credit or commission, whichever you choose here. Your help is credited on the booking and on your scorecard.</Text>
      <Radio testID="choice-sourced" label="I sourced this client" sub="You found this renter yourself. You earn your commission when the rental is completed and paid in full, after an Admin approves it." on={value === 'sourced'} onPress={() => onChange('sourced')} />
      <Radio testID="choice-for_carmacars" label="Entered for CarmaCars" sub="The renter came to CarmaCars (the website, the phone line, a walk-in, a partner). No commission." on={value === 'for_carmacars'} onPress={() => onChange('for_carmacars')} />
    </View>
  );
}

function Quote({ p: { vehicles, noCredit }, ctx }: ClientProps<P>) {
  const va = useVa();
  const [f, setF] = useState({ vehicle_id: '', from_day: '', from_time: '', to_day: '', to_time: '', source: 'phone', full_name: '', email: '', mobile: '', date_of_birth: '',
    licence_class: 'G', coverage_option: '', rental_charge: '', price_tax: 'plus', price_reason: '', note: '' });
  const [tried, setTried] = useState(false);
  const [choice, setChoice] = useState<Choice>(noCredit ? 'for_carmacars' : '');
  const [err, setErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const need = (k: keyof typeof f, m = FILL) => (tried && !f[k].trim() ? m : null);
  const create = async () => {
    // the web form's required fields stop the send before anything else
    setTried(true);
    if (!f.vehicle_id || !f.from_day || !f.from_time || !f.to_day || !f.to_time || !f.full_name.trim() || !f.email.trim() || !f.mobile.trim() || !f.date_of_birth) return;
    if (!choice) { setErr('Choose "I sourced this client" or "Entered for CarmaCars".'); return; }
    const price = f.rental_charge.replace(/[$,\s]/g, '');
    if (price && !f.price_reason.trim()) { setErr('Give the reason for the price you typed.'); return; }
    setPending(true);
    const r = await va<{ booking_number: string }>('quote_create', {
      vehicle_id: f.vehicle_id, pickup_at: at(f.from_day, f.from_time), return_at: at(f.to_day, f.to_time), source: f.source,
      full_name: f.full_name, email: f.email, mobile: f.mobile, date_of_birth: f.date_of_birth, licence_class: f.licence_class,
      coverage_option: f.coverage_option ? Number(f.coverage_option) : null, note: f.note, sales_choice: choice,
      rental_charge_cents: price ? Math.round(Number(price) * 100) : null, price_tax: price ? f.price_tax : null,
      price_reason: f.price_reason.trim() || null });
    setPending(false);
    if (!r.ok) { setErr(r.message); return; }
    ctx.open(`/staff/bookings/${encodeURIComponent(r.data.booking_number)}?tab=review`);
  };
  return (
    <View testID="quote-form">
      <CarPick label="Car" value={f.vehicle_id} placeholder="Choose the car" options={vehicles.map((v) => [v.id, v.name] as [string, string])} onChange={set('vehicle_id')} error={need('vehicle_id', PICK)} />
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <WhenField label="Pickup" mode="date" value={f.from_day} onChange={set('from_day')} error={need('from_day')} />
        <WhenField label="Time" mode="time" value={f.from_time} onChange={set('from_time')} error={need('from_time')} />
      </View>
      <Text style={[type.small, { marginTop: -space.sm, marginBottom: space.md }]}>{PICKUP_FROM_NOW}</Text>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <WhenField label="Return" mode="date" value={f.to_day} onChange={set('to_day')} min={f.from_day || undefined} error={need('to_day')} />
        <WhenField label="Time" mode="time" value={f.to_time} onChange={set('to_time')} error={need('to_time')} />
      </View>
      <Pick label="Lead came by" value={f.source} options={[['phone', 'Phone'], ['email', 'Email'], ['whatsapp', 'WhatsApp']]} onChange={set('source')} />
      <Field label="Full legal name" value={f.full_name} onChangeText={set('full_name')} autoComplete="off" error={need('full_name')} />
      <Field label="Email" value={f.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="off" error={need('email')} />
      <Field label="Mobile" value={f.mobile} onChangeText={set('mobile')} keyboardType="phone-pad" autoComplete="off" error={need('mobile')} />
      <WhenField label="Date of birth" mode="date" value={f.date_of_birth} onChange={set('date_of_birth')} error={need('date_of_birth')} />
      <Pick label="Licence class" value={f.licence_class} options={[['G', 'G'], ['G2', 'G2']]} onChange={set('licence_class')} />
      <Pick label="How damage to the car is covered" value={f.coverage_option} options={[['', 'Not chosen yet'], ['1', 'Option 1: their own policy'], ['2', 'Option 2: their credit card'], ['3', 'Option 3: the Protection Plan']]} onChange={set('coverage_option')} />
      <Field testID="quote-price" label="Rental charge typed by hand ($, optional)" value={f.rental_charge} onChangeText={set('rental_charge')} keyboardType="decimal-pad" autoComplete="off"
        help="Empty: the rate sheet. A price far under the rate sheet is flagged for an Admin, not refused." />
      <Pick testID="quote-price-tax" label="Tax" value={f.price_tax} options={PRICE_TAX_OPTIONS} onChange={set('price_tax')} />
      <Field testID="quote-price-reason" label="Reason for the price" value={f.price_reason} onChangeText={set('price_reason')} autoComplete="off" />
      <SourcedChoice value={choice} onChange={setChoice} />
      <Field label="Note (places, extras, what they asked)" value={f.note} onChangeText={set('note')} multiline numberOfLines={3} maxLength={1000} />
      {err ? <Msg ok={false} text={err} /> : null}
      <Button testID="quote-create" label={pending ? 'Creating' : 'Create the request'} busy={pending} onPress={() => void create()} style={{ marginTop: space.sm }} />
    </View>
  );
}
export const QuoteForm: ClientComp<P> = (props) => <Quote {...props} />;
