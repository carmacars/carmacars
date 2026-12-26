'use client';
import { newestFirst } from '@/lib/sort';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { offersDo, offersRead } from '@/server/actions/offers';
import { cents } from '@/features/offers/model';
import type { Fees } from './BookingFees';
import { BalanceActions } from './BalanceActions';
import { Info } from '@/features/forms/Info';
import { lineHelp } from '@/features/offers/help';
import { AddressInput } from '@/features/forms/AddressInput';
import { TypedInput } from '@/components/DateInput';
import { instantOfTorontoInput, torontoInputOf } from '@/lib/dates';
import { ShortNoticeWaiver } from '@/features/sales/ShortNoticeWaiver';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { ManualCar } from '@/features/offers/ManualCar';
import { feeEditPayload, mayWaiveHere } from './fee-remove';

// Edit a booking that is confirmed, on trip, returned or (an Admin) closed, directly (migration 0132): the pickup and the
// return (extend or shorten), the car, the rental charge, each fee, the kilometres, the deposit and the note, in one form.
// The totals are repriced, the edit is recorded with who, when and why, and the renter is told what changed or not
// (a silent correction). The database decides who may and refuses with the reason.
export interface EditForm {
  booking_number: string; status: string; refusal: string | null; admin: boolean;
  now: { pickup_at: string; return_at: string; vehicle_id: string; vehicle: string; billable_days: number; rental_charge_cents: number; km_allowance_per_day: number; deposit_cents: number; notes: string | null; total_cents: number; custom_price: boolean; pickup_place?: string | null; return_place?: string | null };
  cars: Array<{ id: string; name: string; plate: string | null; car_code: string | null }>;
  edits: Array<{ at: string; by: string | null; status: string; reason: string | null; told_renter: boolean; changes: Array<{ label: string; field: string }>; total_before_cents: number; total_after_cents: number }>;
}
// r50: the boxes show and read Toronto time on the server and in any browser (no hydration mismatch, no shifted hours abroad)
const local = (iso: string) => torontoInputOf(iso);
const at = (v: string) => new Date(instantOfTorontoInput(v) ?? v);
const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });

/** the co-owner doc 2 edit 33: what the edit would do, from the rolled-back run (booking_edit_preview, 6585) */
interface Shape { pickup_at: string; return_at: string; billable_days: number; rental_charge_cents: number; deposit_cents: number; total_cents: number }
interface Preview { preview: true; before: Shape; after: Shape; result: { changed?: boolean; note?: string; open_cents?: number } }

/** REQ-1456: the extension already open on this booking, so nobody makes a second one here. */
export interface OpenExtension { seq: number; status: string; new_return_at: string; /** the booking's section this person answers or collects it in */ section?: { key: string; label: string } | null }
const openExtensionWords = (e: OpenExtension): string => (e.status === 'requested'
  ? `The renter already asked to extend to ${when(e.new_return_at)} and waits for an answer.`
  : `An extension to ${when(e.new_return_at)} is already waiting for the renter's payment.`);

export function BookingEdit({ x, fees, start = null, openExtension = null }: { x: EditForm; fees: Fees | null; start?: 'edit' | 'extend' | null; openExtension?: OpenExtension | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(!!start && !x.refusal);
  // Extend shows only the new return; Show every field opens the whole form
  const [extendOnly, setExtendOnly] = useState(start === 'extend');
  const [pv, setPv] = useState<{ key: string; p: Preview } | null>(null);
  const [f, setF] = useState({ pickup_at: local(x.now.pickup_at), return_at: local(x.now.return_at), vehicle_id: x.now.vehicle_id, daily: '', rental: '', km: String(x.now.km_allowance_per_day), deposit: '', notes: x.now.notes ?? '', reason: '', pickup_place: x.now.pickup_place ?? '', return_place: x.now.return_place ?? '' });
  const [lines, setLines] = useState<Record<string, string>>({});
  // REQ-1243: a car typed in by hand (not in the fleet) joins the list and is chosen
  const [typedCars, setTypedCars] = useState<Array<{ id: string; label: string }>>([]);
  const [tell, setTell] = useState(false);
  // 2370: an extension may leave the short-notice upcharge out of its all-in price a day (with the reason)
  const [waive, setWaive] = useState(false);
  const [waiveReason, setWaiveReason] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  if (x.refusal && !x.edits.length) return null;
  // 1066: a new length with no price typed keeps the booked period's rate (the database does it; this is the preview)
  const newDays = Math.max(1, Math.ceil((at(f.return_at).getTime() - at(f.pickup_at).getTime()) / 86_400_000));
  const sameRate = Number.isFinite(newDays) && newDays !== x.now.billable_days && x.now.billable_days > 0 && cents(f.rental) === null
    ? { days: newDays, cents: Math.round(x.now.rental_charge_cents * newDays / x.now.billable_days) } : null;
  const shortNotice = fees?.lines.find((l) => l.key === 'lead_time' && l.amount_cents > 0) ?? null;
  const extending = at(f.return_at).getTime() > new Date(x.now.return_at).getTime();
  const waiveHere = mayWaiveHere(!!shortNotice, extending, x.admin);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const build = () => {
    // a half-typed date is no date: said, never thrown while the form draws
    if (Number.isNaN(at(f.pickup_at).getTime()) || Number.isNaN(at(f.return_at).getTime())) return { error: 'Enter the pickup and the return as a date and a time.' };
    const changes: Record<string, unknown> = {};
    if (f.pickup_at !== local(x.now.pickup_at)) changes.pickup_at = at(f.pickup_at).toISOString();
    if (f.return_at !== local(x.now.return_at)) changes.return_at = at(f.return_at).toISOString();
    if (f.vehicle_id !== x.now.vehicle_id) changes.vehicle_id = f.vehicle_id;
    // REQ-1243: the daily rate is editable like a fee; the rental charge follows (7351). One of the two, not both.
    if (cents(f.daily) !== null && cents(f.rental) !== null) return { error: 'Type the daily rate or the rental charge for the whole trip, not both.' };
    if (cents(f.daily) !== null) changes.daily_rate_cents = cents(f.daily);
    if (cents(f.rental) !== null) changes.rental_charge_cents = cents(f.rental);
    if (f.km !== String(x.now.km_allowance_per_day) && f.km.trim()) changes.km_allowance_per_day = Number(f.km);
    if (x.admin && cents(f.deposit) !== null) changes.deposit_cents = cents(f.deposit);
    if (f.notes !== (x.now.notes ?? '')) changes.notes = f.notes;
    if (f.pickup_place !== (x.now.pickup_place ?? '')) changes.pickup_place = f.pickup_place;
    if (f.return_place !== (x.now.return_place ?? '')) changes.return_place = f.return_place;
    const typed = Object.fromEntries(Object.entries(lines).filter(([, v]) => cents(v) !== null).map(([k, v]) => [k, cents(v) as number]));
    // REQ-1146: 0 removes a fee (with the reason); an Admin's waiver takes the short-notice line off on any edit
    const w = feeEditPayload({ lines: typed, reason: f.reason, admin: x.admin, extending, shortNotice: !!shortNotice, waive, waiveReason });
    if ('error' in w) return { error: w.error };
    const { lines: fl, reason, ...waiver } = w;
    if (!Object.keys(changes).length && !Object.keys(fl).length) return { error: 'Nothing changed yet: change a date, the car, a price or a fee.' };
    const p = { booking: x.booking_number, changes, lines: fl, reason: reason || undefined, ...waiver };
    return { p, key: JSON.stringify(p) };
  };
  const built = open ? build() : null;
  const fresh = !!(pv && built && 'key' in built && pv.key === built.key);
  // first press: the effect before and after (nothing saved); second press, on the same values: saved
  const check = () => run(async () => {
    setMsg(null);
    const c = build();
    if ('error' in c) { setMsg({ ok: false, text: c.error! }); return; }
    const r = await offersRead<Preview>('booking_edit_preview', c.p);
    if (!r.ok) { setPv(null); setMsg({ ok: false, text: r.message }); return; }
    setPv({ key: c.key, p: r.data });
  });
  const save = () => run(async () => {
    setMsg(null);
    const c = build();
    if ('error' in c) { setMsg({ ok: false, text: c.error! }); return; }
    const r = await offersDo<{ changed: boolean; note: string; total_before_cents: number; total_cents: number; open_cents: number }>('booking_staff_edit', { ...c.p, tell_renter: tell });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setPv(null);
    setMsg({ ok: true, text: `Saved. Total ${fmt(r.data.total_before_cents)} to ${fmt(r.data.total_cents)}.${r.data.open_cents > 0 ? ` ${fmt(r.data.open_cents)} to collect (Money tab).` : ''}${tell ? ' The renter has an email with what changed.' : ''}` });
    setOpen(false); setLines({}); setF((s) => ({ ...s, daily: '', rental: '', deposit: '', reason: '' })); router.refresh();
  });
  const text = (k: keyof typeof f, label: string, o: { type?: string; hint?: string; inputMode?: 'decimal' | 'numeric' } = {}) => (
    <div className="field adm-field"><label className="label" htmlFor={`be-${k}`}>{label}</label>
      <TypedInput className="input" id={`be-${k}`} type={o.type ?? 'text'} inputMode={o.inputMode} value={f[k]} onChange={set(k)} data-testid={`be-${k}`} />{o.hint && <p className="hint">{o.hint}</p>}</div>);
  return (
    <section className="pt-card adm-card stack" aria-labelledby="be-h" data-testid="booking-edit">
      <div className="pt-card__head"><h2 className="d4" id="be-h">{extendOnly ? 'Extend the booking' : 'Edit the booking'}</h2>
        {!x.refusal && !open && <button className="btn btn--primary btn--sm" type="button" onClick={() => setOpen(true)} data-testid="be-open">Edit</button>}</div>
      {x.refusal ? <p className="small muted">{x.refusal}.</p> : !open && <p className="small muted">Dates (extend or shorten), car, rental charge, fees, kilometres{x.admin ? ', deposit' : ''} and the note, even on trip{x.admin ? ' or closed' : ''}. Each edit is recorded.</p>}
      {open && <div className="stack">
        {openExtension && <p className="alert alert--warn" role="status" data-testid="be-open-extension"><span>{openExtensionWords(openExtension)} {openExtension.section ? <a className="link" href={`?tab=${openExtension.section.key}`}>Finish it under {openExtension.section.label}</a> : 'Finish that one'} instead of extending here as well.</span></p>}
        <div className="adm-fields">
          {!extendOnly && text('pickup_at', 'Pickup', { type: 'datetime-local' })}
          {text('return_at', 'Return', { type: 'datetime-local', hint: `Now ${x.now.billable_days} days. A new length keeps the rate of the booked period, and each per-trip fee (like the Protection Plan) scales with it.` })}
          {shortNotice && waiveHere && <ShortNoticeWaiver idPrefix="be" on={waive} reason={waiveReason} onChange={(on, r) => { setWaive(on); setWaiveReason(r); }}
            amount={{ amount_cents: shortNotice.amount_cents, description: shortNotice.label }} fmt={(c) => fmt(c)} />}
          {sameRate && <p className="alert alert--info small" role="status" data-testid="be-same-rate"><span>Same rate as the booked period: about {sameRate.days} days, rental about {fmt(sameRate.cents)} ({fmt(Math.round(x.now.rental_charge_cents / Math.max(1, x.now.billable_days)))} a day). Per-trip fees scale the same way. Type a rental charge to set another price.</span></p>}
          {!extendOnly && <><div className="field adm-field adm-field--wide"><CarPicker id="be-vehicle_id" testId="be-vehicle_id" value={f.vehicle_id} onChange={(v) => set('vehicle_id')({ target: { value: v } })} cars={[...typedCars, ...x.cars.map((c) => ({ id: c.id, label: `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''}` }))]} />
            <ManualCar onAdded={(id, label) => { setTypedCars((l) => [{ id, label: `${label} (not in the fleet)` }, ...l]); set('vehicle_id')({ target: { value: id } }); }} />
            {f.vehicle_id !== x.now.vehicle_id && x.status === 'on_rent' && <p className="hint">A swap during the trip: the car it leaves goes to Out of service until Fleet checks it.</p>}</div>
          {(['pickup_place', 'return_place'] as const).map((k) => <div className="field adm-field" key={k}><label className="label" htmlFor={`be-${k}`}>{k === 'pickup_place' ? 'Pickup place or address' : 'Return place or address'}</label>
            <AddressInput id={`be-${k}`} name={k} value={{ label: f[k], placeId: '' }} onChange={(v) => setF((s) => ({ ...s, [k]: v.label }))} testId={`be-${k}`} /></div>)}
          {text('daily', `Daily rate ($ a day, before fees and tax; now about ${fmt(Math.round(x.now.rental_charge_cents / Math.max(1, x.now.billable_days)))}; the rental charge follows)`, { inputMode: 'decimal' })}
          {text('rental', `Rental charge for the whole trip, before fees and tax ($, now ${fmt(x.now.rental_charge_cents)}; empty: keep, or reprice for new dates)`, { inputMode: 'decimal' })}
          {text('km', 'Kilometres a day', { inputMode: 'numeric' })}
          {x.admin && text('deposit', `Deposit ($, now ${fmt(x.now.deposit_cents)})`, { inputMode: 'decimal' })}
          {(fees?.lines ?? []).map((l) => (
            <div key={l.key} className="field adm-field"><label className="label" htmlFor={`be-fee-${l.key}`}>{l.label} ($ for the trip, now {fmt(l.amount_cents)})<Info text={lineHelp(l.key.startsWith('addon:') ? 'addon' : l.key)} /></label>
              <input className="input" id={`be-fee-${l.key}`} inputMode="decimal" value={lines[l.key] ?? ''} onChange={(e) => setLines((s) => ({ ...s, [l.key]: e.target.value }))} data-testid={`be-fee-${l.key}`} /></div>))}
          <div className="field adm-field adm-field--wide"><label className="label" htmlFor="be-notes">Note on the booking</label>
            <textarea className="input adm-textarea" id="be-notes" value={f.notes} onChange={set('notes')} data-testid="be-notes" /></div></>}
          {text('reason', 'Why (kept with the edit; needed to remove a fee: type 0)')}
        </div>
        <label className="check" htmlFor="be-tell"><input id="be-tell" type="checkbox" role="switch" className="switch" checked={tell} onChange={(e) => setTell(e.target.checked)} data-testid="be-tell" /> <span>Email the renter what changed (leave it off for a silent correction)</span></label>
        <p className="small muted">To have the renter accept and sign before the change applies, use Propose a change on the Changes tab instead.</p>
        {pv && fresh && <div className="alert alert--info" role="status" data-testid="be-preview"><span>
          <b>Before and after, not saved yet.</b>{' '}
          {pv.p.before.return_at !== pv.p.after.return_at || pv.p.before.pickup_at !== pv.p.after.pickup_at ? `Dates: ${when(pv.p.before.pickup_at)} to ${when(pv.p.before.return_at)} becomes ${when(pv.p.after.pickup_at)} to ${when(pv.p.after.return_at)} (${pv.p.before.billable_days} to ${pv.p.after.billable_days} days). ` : ''}
          Rental {fmt(pv.p.before.rental_charge_cents)} to {fmt(pv.p.after.rental_charge_cents)}. Total with fees and tax {fmt(pv.p.before.total_cents)} to {fmt(pv.p.after.total_cents)} ({pv.p.after.total_cents >= pv.p.before.total_cents ? '+' : '-'}{fmt(Math.abs(pv.p.after.total_cents - pv.p.before.total_cents))}).
          {pv.p.before.deposit_cents !== pv.p.after.deposit_cents ? ` Deposit ${fmt(pv.p.before.deposit_cents)} to ${fmt(pv.p.after.deposit_cents)}.` : ` Deposit stays ${fmt(pv.p.after.deposit_cents)}.`}
          {(pv.p.result.open_cents ?? 0) > 0 ? ` ${fmt(pv.p.result.open_cents)} would be left to collect: after saving, send the payment link here.` : ''}
          {pv.p.result.changed === false && pv.p.result.note ? ` ${pv.p.result.note}` : ''}</span></div>}
        <div className="row">{fresh
          ? <button key="save" className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={save} data-testid="be-save">{pending ? 'Saving' : 'Save the changes'}</button>
          : <button key="check" className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={check} data-testid="be-check">{pending ? 'Working it out' : 'Show the effect'}</button>}
          {extendOnly && <button className="btn btn--ghost btn--sm" type="button" onClick={() => setExtendOnly(false)} data-testid="be-all-fields">Show every field</button>}
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => { setOpen(false); setPv(null); }}>Cancel</button></div>
      </div>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="be-msg"><span>{msg.text}</span></p>}
      {msg?.ok && fees?.parts && <BalanceActions booking={x.booking_number} open={fees.parts.balance} rental={fees.parts.rental} fees={fees.parts.fees} card={fees.card} reach={fees.renter_reach} why={f.reason || 'the changes to your booking'} />}
      {x.edits.length > 0 && <details data-testid="be-edits"><summary className="link small">Edits ({x.edits.length})</summary>
        <ul className="stack small">{newestFirst(x.edits, 'at').map((e, i) => <li key={i}>{when(e.at)}{e.by ? `, ${e.by}` : ''}: {e.changes.map((c) => c.label).join(', ')}; total {fmt(e.total_before_cents)} to {fmt(e.total_after_cents)}{e.reason ? ` (${e.reason})` : ''}{e.told_renter ? ', renter told' : ', not sent to the renter'}</li>)}</ul></details>}
    </section>
  );
}
