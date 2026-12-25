'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { FdIcon } from '@/features/field/icons';
import { FieldReport } from '@/features/field/FieldReport';
import { SPEND_KINDS, toCents } from './model';
import { Msg, PhotoPick, sendWork, useRun } from './Steps';

import { WhyDisabled } from '@/components/WhyDisabled';
import { CarPicker } from '@/features/car-picker/CarPicker';
// The one Add button of the field portal (r35 part X): money spent, a service record, photos of a car, a problem with a car.
// Money spent goes to Finance to approve and pay back (a To do while the receipt is missing); a service record goes on the
// car, makes its expense line and tells Fleet and Finance (0930).
type Car = { id: string; name: string };
type Booking = { id: string; number: string; vehicle: string };
const ITEMS: Array<[string, string]> = [['oil_filter', 'Oil and filter'], ['tire_rotation', 'Tire rotation'], ['brake_inspection', 'Brake inspection'], ['brake_pads_rotors', 'Brake pads and rotors'],
  ['tires', 'New tires'], ['battery', 'Battery'], ['wipers', 'Wiper blades'], ['alignment', 'Wheel alignment'], ['fluids', 'Fluids']];
const noSubscribe = () => () => {};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function AddButton({ cars, bookings, reportCars, preps = {}, startOpen = null }: { cars: Car[]; bookings: Booking[]; reportCars: Array<{ id: string; name: string; job: string }>;
  /** the onboarding prep of a car today: its money is linked to it */ preps?: Record<string, string>;
  startOpen?: 'menu' | 'money' | 'service' | 'photos' | 'problem' | null }) {
  // opened from a link (?add=problem): after the page has loaded in the browser, so the server page and the browser's first
  // render are the same (the sheet rendered by the server made React error #418 on /staff/field?add=problem, CI 46106974148)
  const [what, setWhat] = useState<null | 'menu' | 'money' | 'service' | 'photos' | 'problem'>(startOpen);
  // REQ-1239: Create > Upload a receipt tapped on this same page only changes the address, so the sheet follows it (it opened
  // nothing before); closing takes ?add= off the address, so the next tap opens it again
  const router = useRouter(), path = usePathname();
  const [asked, setAsked] = useState(startOpen);
  if (asked !== startOpen) { setAsked(startOpen); if (startOpen) setWhat(startOpen); }
  const close = () => { setWhat(null); if (startOpen) router.replace(path, { scroll: false }); };
  const loaded = useSyncExternalStore(noSubscribe, () => true, () => false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (what && loaded) panel.current?.querySelector<HTMLElement>('button, input, select')?.focus(); }, [what, loaded]);
  useEffect(() => {
    if (!what) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setWhat(null); if (startOpen) router.replace(path, { scroll: false }); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [what, startOpen, router, path]);
  const title = { menu: 'Add', money: 'Money spent', service: 'Service record', photos: 'Photos of a car', problem: 'A problem with a car' };
  return (
    <>
      <button type="button" className="fp-fab" onClick={() => setWhat('menu')} aria-haspopup="dialog" data-testid="add-button" data-guide="field-add"><FdIcon name="plus" />Add</button>
      {what && loaded && <div className="fp-sheet" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
        <div className="fp-sheet__panel" role="dialog" aria-modal="true" aria-labelledby="fp-add-h" ref={panel} data-testid="add-sheet" data-guide="field-add-sheet">
          <div className="fp-sheet__head">
            {what !== 'menu' ? <button type="button" className="fp-sheet__x" onClick={() => setWhat('menu')} aria-label="Back"><FdIcon name="back" /></button> : <span />}
            <h2 id="fp-add-h">{title[what]}</h2>
            <button type="button" className="fp-sheet__x" onClick={close} aria-label="Close"><FdIcon name="cross" /></button>
          </div>
          {what === 'menu' && <ul className="fp-choices">
            <li><button type="button" onClick={() => setWhat('money')} data-testid="add-money" data-guide="add-money"><FdIcon name="receipt" /><b>Money spent</b><span>Gas, a wash, parts, parking. With the receipt photo.</span></button></li>
            <li><button type="button" onClick={() => setWhat('service')} data-testid="add-service"><FdIcon name="wrench" /><b>Service record</b><span>A service or repair done on a car, with the invoice.</span></button></li>
            <li><button type="button" onClick={() => setWhat('photos')} data-testid="add-photos"><FdIcon name="camera" /><b>Photos of a car</b><span>Anything Fleet should see, with a note.</span></button></li>
            <li><button type="button" onClick={() => setWhat('problem')} data-testid="add-problem"><FdIcon name="alert" /><b>A problem with a car</b><span>Damage, a warning light, a ticket, lost property.</span></button></li>
          </ul>}
          {what === 'money' && <MoneyForm cars={cars} bookings={bookings} preps={preps} done={close} />}
          {what === 'service' && <ServiceForm cars={cars} preps={preps} done={close} />}
          {what === 'photos' && <PhotoForm cars={cars} done={close} />}
          {what === 'problem' && (reportCars.length ? <FieldReport vehicles={reportCars} /> : <p className="small">A problem is reported on a car of one of your jobs. You have none in the last days: call the office.</p>)}
        </div>
      </div>}
    </>
  );
}

function CarSelect({ id, cars, value, set, optional }: { id: string; cars: Car[]; value: string; set: (v: string) => void; optional?: boolean }) {
  return <CarPicker id={id} label={optional ? 'Car (if it was for a car)' : 'Car'} value={value} onChange={set} placeholder={optional ? 'No car' : 'Choose the car'} cars={cars.map((c) => ({ id: c.id, label: c.name }))} />;
}

/** r50 (3720): whose money paid for it, always chosen (nothing assumed): own money is paid back to the person. One tick
 *  per line, full width, so neither label is squeezed on a phone. */
function WhoseMoney({ id, value, set, error }: { id: string; value: 'own' | 'company' | null; set: (v: 'own' | 'company') => void; error?: boolean }) {
  return (
    <fieldset className={`stack field${error ? ' has-error' : ''}`} data-testid={`${id}-whose`} data-guide={`${id}-whose`}>
      <legend className="label">Whose money?</legend>
      {([['own', 'My own money (pay me back)'], ['company', 'Company card/cash']] as const).map(([v, l]) => (
        <label key={v} className={`fp-tick${value === v ? ' is-on' : ''}`}>
          <input type="radio" name={`${id}-whose`} value={v} checked={value === v} onChange={() => set(v)} aria-describedby={error ? `${id}-whose-err` : undefined} data-testid={`${id}-whose-${v}`} />{l}
        </label>))}
      {error && <p className="error" role="alert" id={`${id}-whose-err`}>Choose whose money it was.</p>}
    </fieldset>
  );
}

function MoneyForm({ cars, bookings, preps, done }: { cars: Car[]; bookings: Booking[]; preps: Record<string, string>; done: () => void }) {
  const [kind, setKind] = useState('gas');
  const [desc, setDesc] = useState('');
  const [amount, setAmount] = useState('');
  const [hst, setHst] = useState('');
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [booking, setBooking] = useState('');
  const [paid, setPaid] = useState<'own' | 'company' | null>(null);
  const [paidErr, setPaidErr] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const { pending, msg, run, setMsg } = useRun();
  const carBookings = bookings.filter((b) => b.vehicle === car);
  const save = () => {
    const a = toCents(amount);
    if (!a) { setMsg({ ok: false, text: 'Enter the amount, for example 45.00.' }); return; }
    if (!paid) { setPaidErr(true); setMsg({ ok: false, text: 'Choose whose money it was: your own (paid back to you) or the company card or cash.' }); return; }
    run(() => sendWork('spend_add', { kind, description: desc || SPEND_KINDS.find((k) => k[0] === kind)?.[1], amount_cents: a, hst_cents: toCents(hst) ?? 0, vehicle: car || null,
      booking: booking || null, paid_with: paid, spent_on: today(), prep: preps[car] ?? null }, file), `Sent to Finance.${paid === 'own' ? ' Once approved, it is paid back with your pay.' : ''}${file ? '' : ' Add the receipt photo soon: it is on your To do.'}`, () => setTimeout(done, 900));
  };
  return (
    <div className="fp-form" data-testid="money-form" data-guide="money-form" data-sent={msg?.ok ? 'yes' : 'no'}>
      <div className="field"><label className="label" htmlFor="m-kind">What for</label>
        <select id="m-kind" data-guide="money-kind" className="select" value={kind} onChange={(e) => setKind(e.target.value)}>{SPEND_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <div className="field"><label className="label" htmlFor="m-desc">What you bought</label>
        <input id="m-desc" className="input" value={desc} maxLength={300} onChange={(e) => setDesc(e.target.value)} placeholder="For example: a full tank" /></div>
      <div className="fp-row2">
        <div className="field"><label className="label" htmlFor="m-amt">Amount before tax ($)</label><input id="m-amt" data-guide="money-amount" className="input fd-num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="field"><label className="label" htmlFor="m-hst">HST ($, if any)</label><input id="m-hst" className="input fd-num" inputMode="decimal" value={hst} onChange={(e) => setHst(e.target.value)} /></div>
      </div>
      <CarSelect id="m-car" cars={cars} value={car} set={(v) => { setCar(v); setBooking(''); }} optional />
      {carBookings.length > 0 && <div className="field"><label className="label" htmlFor="m-bk">Booking (if it was for a rental)</label>
        <select id="m-bk" className="select" value={booking} onChange={(e) => setBooking(e.target.value)}><option value="">No booking</option>{carBookings.map((b) => <option key={b.id} value={b.id}>{b.number}</option>)}</select></div>}
      <WhoseMoney id="money" value={paid} set={(v) => { setPaid(v); setPaidErr(false); }} error={paidErr} />
      <PhotoPick file={file} set={setFile} label="Photo of the receipt" pdf testId="money-receipt" />
      <button type="button" className="btn btn--primary fd-wide" disabled={pending} onClick={save} data-testid="money-save" data-guide="money-save">{pending ? 'Sending' : 'Send to Finance'}</button>
      <Msg m={msg} />
    </div>
  );
}

function ServiceForm({ cars, preps, done }: { cars: Car[]; preps: Record<string, string>; done: () => void }) {
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [items, setItems] = useState<string[]>([]);
  const [what, setWhat] = useState('');
  const [shop, setShop] = useState('');
  const [km, setKm] = useState('');
  const [cost, setCost] = useState('');
  const [hst, setHst] = useState('');
  const [paid, setPaid] = useState<'own' | 'company' | null>(null);
  const [paidErr, setPaidErr] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const { pending, msg, run, setMsg } = useRun();
  return (
    <div className="fp-form" data-testid="service-form">
      <CarSelect id="s-car" cars={cars} value={car} set={setCar} />
      <fieldset className="stack"><legend className="label">What was done (tick what applies; any other repair: say it below)</legend>
        {ITEMS.map(([v, l]) => <label key={v} className={`fp-tick${items.includes(v) ? ' is-on' : ''}`}><input type="checkbox" checked={items.includes(v)} onChange={(e) => setItems(e.target.checked ? [...items, v] : items.filter((x) => x !== v))} />{l}</label>)}</fieldset>
      <div className="field"><label className="label" htmlFor="s-what">In your words</label><input id="s-what" className="input" value={what} maxLength={300} onChange={(e) => setWhat(e.target.value)} placeholder="For example: oil change, front pads" /></div>
      <div className="field"><label className="label" htmlFor="s-shop">Where</label><input id="s-shop" className="input" value={shop} maxLength={200} onChange={(e) => setShop(e.target.value)} placeholder="The shop's name and street" /></div>
      <div className="field"><label className="label" htmlFor="s-km">Odometer (km)</label><input id="s-km" className="input fd-num" inputMode="numeric" value={km} onChange={(e) => setKm(e.target.value.replace(/\D/g, ''))} /></div>
      <div className="fp-row2">
        <div className="field"><label className="label" htmlFor="s-cost">Cost before tax ($)</label><input id="s-cost" className="input fd-num" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
        <div className="field"><label className="label" htmlFor="s-hst">HST ($)</label><input id="s-hst" className="input fd-num" inputMode="decimal" value={hst} onChange={(e) => setHst(e.target.value)} /></div>
      </div>
      {(toCents(cost) ?? 0) > 0 && <WhoseMoney id="service" value={paid} set={(v) => { setPaid(v); setPaidErr(false); }} error={paidErr} />}
      <PhotoPick file={file} set={setFile} label="Photo of the invoice" pdf testId="service-invoice" />
      <><button type="button" className="btn btn--primary fd-wide" disabled={pending || !car} data-testid="service-save"
        onClick={() => { if ((toCents(cost) ?? 0) > 0 && !paid) { setPaidErr(true); setMsg({ ok: false, text: 'Choose whose money paid for it.' }); return; } run(() => sendWork('service_add', { vehicle: car, items, what: what || ITEMS.filter(([v]) => items.includes(v)).map(([, l]) => l).join(', '), shop, odometer_km: km ? Number(km) : null,
          cost_cents: toCents(cost) ?? 0, hst_cents: toCents(hst) ?? 0, paid_with: paid ?? 'company', prep: preps[car] ?? null }, file), 'Recorded on the car. Fleet and Finance are told.', () => setTimeout(done, 900)); }} aria-describedby="why-addbutton-130">{pending ? 'Saving' : 'Record the service'}</button><WhyDisabled id="why-addbutton-130" why={((!car)) ? 'Choose the car first' : null} /></>
      <Msg m={msg} />
    </div>
  );
}

function PhotoForm({ cars, done }: { cars: Car[]; done: () => void }) {
  const [car, setCar] = useState(cars[0]?.id ?? '');
  const [note, setNote] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const { pending, msg, run } = useRun();
  return (
    <div className="fp-form">
      <CarSelect id="p-car" cars={cars} value={car} set={setCar} />
      <PhotoPick file={file} set={setFile} />
      <div className="field"><label className="label" htmlFor="p-note">Note</label><input id="p-note" className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="What it shows" /></div>
      <><button type="button" className="btn btn--primary fd-wide" disabled={pending || !file || !car} onClick={() => run(() => sendWork('car_photo', { vehicle: car, note }, file), 'Saved on the car.', () => setTimeout(done, 900))} aria-describedby="why-addbutton-148">{pending ? 'Saving' : 'Save the photo'}</button><WhyDisabled id="why-addbutton-148" why={((!file) || (!car)) ? (!file) ? 'Choose the file first' : 'Choose the car first' : null} /></>
      <Msg m={msg} />
    </div>
  );
}
