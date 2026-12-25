'use client';
import { useState, useTransition } from 'react';
import { PICKUP_FROM_NOW } from '@/features/offers/pickup-passed';
import { scrollOption } from '@/lib/nav/same-page';
import { useRouter } from 'next/navigation';
import { vaAct } from '@/server/actions/va';
import { SourcedChoice, type Choice } from '@/features/sales/SourcedChoice';
import { PRICE_TAX_OPTIONS } from '@/features/sales/priceTax';
import { DateInput } from '@/components/DateInput';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { instantOfTorontoInput } from '@/lib/dates';

// A quote from a phone, email or WhatsApp lead (05-va.md section 5, /va/sales/quotes/new): the staff request
// form. It becomes a request (the database prices it and checks the car, the ages and the licence), then
// the offer is sent from the booking's review screen. Every assistant function (0058): a price may be typed with its
// reason (the rate sheet stays beside it for an Admin), and the choice "I sourced this client" or "Entered for CarmaCars"
// is required.
export function QuoteForm({ vehicles, noCredit = false }: { vehicles: Array<{ id: string; name: string }>; /** REQ-1299: only Sales earns credit: for everyone else "Entered for CarmaCars" is chosen already */ noCredit?: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<Choice>(noCredit ? 'for_carmacars' : '');
  return (
    <form className="adm-form" data-testid="quote-form" onSubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget); start(async () => {
      const iso = (k: string) => instantOfTorontoInput(String(fd.get(k) ?? ''));
      if (!choice) { setErr('Choose "I sourced this client" or "Entered for CarmaCars".'); return; }
      const price = String(fd.get('rental_charge') ?? '').replace(/[$,\s]/g, '');
      if (price && !String(fd.get('price_reason') ?? '').trim()) { setErr('Give the reason for the price you typed.'); return; }
      const r = await vaAct<{ booking_number: string }>('quote_create', {
        vehicle_id: fd.get('vehicle_id'), pickup_at: iso('pickup_at'), return_at: iso('return_at'), source: fd.get('source'),
        full_name: fd.get('full_name'), email: fd.get('email'), mobile: fd.get('mobile'), date_of_birth: fd.get('date_of_birth'), licence_class: fd.get('licence_class'),
        coverage_option: fd.get('coverage_option') ? Number(fd.get('coverage_option')) : null, note: fd.get('note'), sales_choice: choice,
        rental_charge_cents: price ? Math.round(Number(price) * 100) : null, price_tax: price ? String(fd.get('price_tax') ?? 'plus') : null,
        price_reason: String(fd.get('price_reason') ?? '').trim() || null });
      if (!r.ok) { setErr(r.message); return; }
      router.push(`/staff/bookings/${encodeURIComponent(r.data.booking_number)}?tab=review`, scrollOption(`/staff/bookings/${encodeURIComponent(r.data.booking_number)}?tab=review`));
    }); }}>
      <div className="field"><CarPicker id="q-car" name="vehicle_id" required defaultValue="" cars={vehicles.map((v) => ({ id: v.id, label: v.name }))} /></div>
      <div className="field"><label className="label" htmlFor="q-from">Pickup</label><DateInput className="input" id="q-from" name="pickup_at" type="datetime-local" required aria-describedby="q-from-hint" />
        <p className="hint" id="q-from-hint">{PICKUP_FROM_NOW}</p></div>
      <div className="field"><label className="label" htmlFor="q-to">Return</label><DateInput className="input" id="q-to" name="return_at" type="datetime-local" required /></div>
      <div className="field"><label className="label" htmlFor="q-src">Lead came by</label><select className="select" id="q-src" name="source" defaultValue="phone"><option value="phone">Phone</option><option value="email">Email</option><option value="whatsapp">WhatsApp</option></select></div>
      <div className="field"><label className="label" htmlFor="q-name">Full legal name</label><input className="input" id="q-name" name="full_name" required autoComplete="off" /></div>
      <div className="field"><label className="label" htmlFor="q-email">Email</label><input className="input" id="q-email" name="email" type="email" required autoComplete="off" /></div>
      <div className="field"><label className="label" htmlFor="q-mobile">Mobile</label><input className="input" id="q-mobile" name="mobile" type="tel" required autoComplete="off" /></div>
      <div className="field"><label className="label" htmlFor="q-dob">Date of birth</label><DateInput className="input" id="q-dob" name="date_of_birth" type="date" required /></div>
      <div className="field"><label className="label" htmlFor="q-class">Licence class</label><select className="select" id="q-class" name="licence_class" defaultValue="G"><option value="G">G</option><option value="G2">G2</option></select></div>
      <div className="field"><label className="label" htmlFor="q-cov">How damage to the car is covered</label><select className="select" id="q-cov" name="coverage_option" defaultValue=""><option value="">Not chosen yet</option><option value="1">Option 1: their own policy</option><option value="2">Option 2: their credit card</option><option value="3">Option 3: the Protection Plan</option></select></div>
      <div className="field"><label className="label" htmlFor="q-price">Rental charge typed by hand ($, optional)</label><input className="input" id="q-price" name="rental_charge" inputMode="decimal" autoComplete="off" aria-describedby="q-price-hint" data-testid="quote-price" />
        <p className="hint" id="q-price-hint">Empty: the rate sheet. A price far under the rate sheet is flagged for an Admin, not refused.</p></div>
      <div className="field"><label className="label" htmlFor="q-tax">Tax</label><select className="select" id="q-tax" name="price_tax" defaultValue="plus" data-testid="quote-price-tax">
        {PRICE_TAX_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div className="field"><label className="label" htmlFor="q-reason">Reason for the price</label><input className="input" id="q-reason" name="price_reason" autoComplete="off" data-testid="quote-price-reason" /></div>
      <div className="field adm-field--wide"><SourcedChoice id="q" value={choice} onChange={setChoice} /></div>
      <div className="field adm-field--wide"><label className="label" htmlFor="q-note">Note (places, extras, what they asked)</label><textarea className="input adm-textarea" id="q-note" name="note" rows={3} maxLength={1000} /></div>
      {err && <p className="alert alert--error" role="alert"><span>{err}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={pending} data-testid="quote-create">{pending ? 'Creating' : 'Create the request'}</button>
    </form>
  );
}
