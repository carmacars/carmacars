'use client';
import './insurance.css';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { TypedInput } from '@/components/DateInput';
import { instantOfTorontoInput } from '@/lib/dates';
import { draftClose, draftSave } from '@/server/actions/supply';
import { insuranceDo, insuranceParse } from '@/server/actions/insurance';
import { PARSED_LABEL, type Parsed } from './model';
import { CarPicker } from '@/features/car-picker/CarPicker';

type Car = { id: string; name: string; plate: string | null; retired: boolean };
/** 7262 (REQ-1207): the insurer's claims phone and its saved adjusters fill the form when it is picked */
type Insurer = { id: string; name: string; claims_phone?: string | null; adjusters?: Array<{ id: string; name: string | null; email: string | null; phone: string | null }> };
/** The short form's fields, all text as typed: saved as the draft (rental_drafts, data.form = 'insurer'). */
export type InsF = Partial<Record<'renter_name' | 'renter_phone' | 'renter_email' | 'insurer_id' | 'insurer_name' | 'claim_number' | 'adjuster_name' | 'adjuster_email' | 'adjuster_phone'
  | 'pickup_at' | 'return_at' | 'car_mode' | 'vehicle_id' | 'car_year' | 'car_make' | 'car_model' | 'car_plate' | 'daily_rate' | 'total' | 'rate_typed' | 'authorized_days' | 'pays' | 'bypass' | 'notes'
  /** REQ-1206/1207 (7261, 7262) */
  | 'authorized_vehicle' | 'insurer_phone' | 'at_fault' | 'rental_budget'
  /** REQ-994: the request or offer this rental replaces (it closes on Add, the renter told nothing about it) */
  | 'from_booking', string>>;
export interface InsDraft { id: string; data: { form?: string; f?: InsF } }

const money = (s: string | undefined) => { const n = Number(String(s ?? '').replace(/[$,\s]/g, '')); return s && Number.isFinite(n) ? Math.round(n * 100) : undefined; };
const NEW = '__new__';
/** Whole days between two Toronto date-times as typed, a started day counting as a day (as the database counts them). */
function rentalDaysOf(from?: string, to?: string): number {
  const a = instantOfTorontoInput(from); const b = instantOfTorontoInput(to);
  if (!a || !b) return 0;
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return ms > 0 ? Math.max(1, Math.ceil(ms / 86_400_000)) : 0;
}
/** The other figure: a rate typed gives the total (rate times days), a total typed gives the rate (total over days, to the cent). */
function fillOther(typed: string, days: number, want: 'rate' | 'total'): string {
  const c = money(typed);
  if (c === undefined || !days) return '';
  return ((want === 'total' ? c * days : Math.round(c / days)) / 100).toFixed(2);
}

// Insurance replacements, Add (5120): only the renter's name, the insurer and claim, and the dates are needed. The car is
// one of the fleet or typed in. Paste text reads an adjuster's email or a claim notice into the fields, for the person to
// check first. Saved as a draft as it is typed (it never vanishes: Unfinished rentals, and a discarded draft can be restored).
// REQ-994: seed fills it from a request or an offer being switched (from_booking), which closes when the rental is added.
export function NewInsuranceRental({ cars, insurers, base, draft, seed = null }: { cars: Car[]; insurers: Insurer[]; base: '/admin' | '/staff'; draft: InsDraft | null; seed?: InsF | null }) {
  const router = useRouter();
  const [f, setF] = useState<InsF>(() => ({ car_mode: 'fleet', pays: 'insurer', ...(seed ?? {}), ...(draft?.data.f ?? {}) }));
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [text, setText] = useState('');
  const [found, setFound] = useState<{ found: Parsed; ai: boolean } | null>(null);
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const idRef = useRef<string | null>(draft?.id ?? null);
  const first = useRef(JSON.stringify(f));
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const set = (k: keyof InsF) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const outside = f.car_mode === 'outside';
  const ins = insurers.find((i) => i.id === f.insurer_id);
  // REQ-1207: picking the insurer fills its claims phone; picking a saved adjuster fills the email and phone
  const pickInsurer = (e: { target: { value: string } }) => { const i = insurers.find((x) => x.id === e.target.value);
    setF((x) => ({ ...x, insurer_id: e.target.value, ...(i?.claims_phone && !x.insurer_phone ? { insurer_phone: i.claims_phone } : {}) })); };
  const pickAdjuster = (e: { target: { value: string } }) => { const v = e.target.value; const a = ins?.adjusters?.find((x) => x.name === v || x.email === v);
    setF((x) => ({ ...x, adjuster_name: a?.name ?? v, ...(a ? { adjuster_email: a.email ?? x.adjuster_email, adjuster_phone: a.phone ?? x.adjuster_phone } : {}) })); };
  // off the calendar and owner notices: always for a car not in the fleet; a choice for a fleet car (off by default)
  const bypass = outside || f.bypass === 'yes';
  // REQ-604: the rate a day or the total for the rental; the one typed fills the other over the days of the dates
  const days = rentalDaysOf(f.pickup_at, f.return_at);
  const setRate = (e: { target: { value: string } }) => setF((x) => ({ ...x, rate_typed: 'rate', daily_rate: e.target.value, total: fillOther(e.target.value, days, 'total') }));
  const setTotal = (e: { target: { value: string } }) => setF((x) => ({ ...x, rate_typed: 'total', total: e.target.value, daily_rate: fillOther(e.target.value, days, 'rate') }));

  // the draft, saved 1.5 s after the last change, one save at a time, each with the latest id
  const save = () => {
    const title = [f.renter_name, f.claim_number ? `claim ${f.claim_number}` : null].filter(Boolean).join(', ') || 'Insurance replacement';
    const data = { form: 'insurer', f };
    const run = queue.current.then(async () => {
      const r = await draftSave({ id: idRef.current, kind: 'rental', data, title });
      if (r.ok) { idRef.current = r.data.id; setDraftId(r.data.id); setSavedAt(r.data.updated_at); }
      return r;
    });
    queue.current = run.catch(() => undefined);
    return run;
  };
  const key = JSON.stringify(f);
  useEffect(() => {
    if (key === first.current) return;
    if (!(f.renter_name ?? '').trim() && !(f.claim_number ?? '').trim()) return;
    const t = setTimeout(() => { void save(); }, 1500);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const read = () => start(async () => {
    setErr(null);
    const r = await insuranceParse(text, insurers.map((i) => i.name));
    if (!r.ok) { setErr(r.message); return; }
    setFound(r.data);
  });
  const use = () => {
    if (!found) return;
    const p = found.found;
    const ins = p.insurer_name ? insurers.find((i) => i.name.toLowerCase() === p.insurer_name!.toLowerCase()) : undefined;
    setF((x) => ({ ...x,
      ...(p.renter_name ? { renter_name: p.renter_name } : {}), ...(p.renter_phone ? { renter_phone: p.renter_phone } : {}), ...(p.renter_email ? { renter_email: p.renter_email } : {}),
      ...(p.claim_number ? { claim_number: p.claim_number } : {}),
      ...(ins ? { insurer_id: ins.id, insurer_name: '' } : p.insurer_name ? { insurer_id: NEW, insurer_name: p.insurer_name } : {}),
      ...(p.adjuster_name ? { adjuster_name: p.adjuster_name } : {}), ...(p.adjuster_email ? { adjuster_email: p.adjuster_email } : {}), ...(p.adjuster_phone ? { adjuster_phone: p.adjuster_phone } : {}),
      ...(p.pickup_date ? { pickup_at: `${p.pickup_date}T10:00` } : {}), ...(p.return_date ? { return_at: `${p.return_date}T10:00` } : {}),
      ...(p.authorized_days ? { authorized_days: String(p.authorized_days) } : {}), ...(p.daily_rate_cents ? { daily_rate: (p.daily_rate_cents / 100).toFixed(2) } : {}),
      ...(p.car_make ? { car_mode: 'outside', car_year: p.car_year ? String(p.car_year) : x.car_year, car_make: p.car_make, car_model: p.car_model ?? x.car_model, car_plate: p.car_plate ?? x.car_plate } : {}) }));
    setFound(null);
    setText('');
  };

  const submit = () => start(async () => {
    setErr(null);
    const from = instantOfTorontoInput(f.pickup_at); const to = instantOfTorontoInput(f.return_at);
    if (!(f.renter_name ?? '').trim()) { setErr('Type the renter\'s name.'); return; }
    if (!f.insurer_id || (f.insurer_id === NEW && !(f.insurer_name ?? '').trim())) { setErr('Choose the insurer, or Not listed and type its name.'); return; }
    if (!(f.claim_number ?? '').trim()) { setErr('Type the claim number.'); return; }
    if (!from || !to) { setErr('Give the pickup and the return.'); return; }
    if (!outside && !f.vehicle_id) { setErr('Choose the car, or Not in the fleet and type it.'); return; }
    if (outside && !(f.car_year && f.car_make && f.car_model)) { setErr('The car not in the fleet: its year, make and model (the plate when known).'); return; }
    const r = await insuranceDo<{ booking_number: string }>('insurer_rental_create', {
      renter_name: f.renter_name, renter_phone: f.renter_phone || undefined, renter_email: f.renter_email || undefined,
      ...(f.insurer_id === NEW ? { insurer_name: f.insurer_name } : { insurer_id: f.insurer_id }), claim_number: f.claim_number,
      adjuster_name: f.adjuster_name || undefined, adjuster_email: f.adjuster_email || undefined, adjuster_phone: f.adjuster_phone || undefined,
      pickup_at: from, return_at: to, authorized_vehicle: f.authorized_vehicle || undefined, insurer_phone: f.insurer_phone || undefined, at_fault: f.at_fault || undefined,
      rental_budget_cents: money(f.rental_budget),
      ...(outside ? { car: { year: Number(f.car_year), make: f.car_make, model: f.car_model, plate: f.car_plate || undefined } } : { vehicle_id: f.vehicle_id }),
      ...(f.rate_typed === 'total' ? { total_cents: money(f.total) } : { daily_rate_cents: money(f.daily_rate) }), authorized_days: f.authorized_days ? Number(f.authorized_days) : undefined, pays: f.pays, bypass, notes: f.notes || undefined,
      ...(f.from_booking ? { from_booking: f.from_booking } : {}), ...(idRef.current ? { draft_id: idRef.current } : {}) });
    if (!r.ok) { setErr(r.message); return; }
    router.push(`${base}/insurance-replacements/${encodeURIComponent(r.data.booking_number)}?added=1`);
  });
  const discard = () => start(async () => {
    if (!draftId) return;
    if (!window.confirm('Discard this unfinished rental? You can restore it from its link afterwards.')) return;
    await draftClose(draftId, 'discarded');
    router.push(`${base}/insurance-replacements/new`);
    router.refresh();
  });

  const field = (k: keyof InsF, label: string, o: { type?: string; req?: boolean; inputMode?: 'numeric' | 'decimal' | 'tel' | 'email'; hint?: string; wide?: boolean } = {}) => (
    <label className={`ins-field${o.wide ? ' ins-grid--wide' : ''}`} key={k}>
      <span>{label}{o.req ? <span className="ins-req" aria-hidden="true"> *</span> : null}</span>
      <TypedInput className="input" type={o.type ?? 'text'} inputMode={o.inputMode} value={f[k] ?? ''} onChange={set(k)} required={o.req} data-testid={`ins-${k}`} />
      {o.hint ? <span className="small muted">{o.hint}</span> : null}
    </label>);

  return (
    <div className="stack" data-testid="ins-form">
      {f.from_booking && <p className="alert alert--warn" role="note" data-testid="ins-switch-note"><span>Switching {f.from_booking}: the renter, car and dates come from it. When you add the rental, {f.from_booking} closes and the renter gets nothing about it; they get the new rental&apos;s agreement to sign. Nothing goes to the insurer.</span></p>}
      <section className="pt-card stack" aria-labelledby="ins-paste-h">
        <h2 className="d4" id="ins-paste-h">Paste text</h2>
        <div className="ins-paste">
          <label className="ins-field"><span>The adjuster&apos;s email or the claim notice</span>
            <textarea className="input" value={text} onChange={(e) => setText(e.target.value)} data-testid="ins-paste" placeholder="Paste it here: the fields fill themselves after you check them." /></label>
          <div className="ins-actions"><button className="btn btn--ghost btn--sm" type="button" onClick={read} disabled={pending || text.trim().length < 10} title={text.trim().length < 10 ? 'Paste the adjuster\'s email or the claim notice first' : undefined} data-testid="ins-read">Read it</button></div>
          {found && (
            <div className="ins-found" role="status" data-testid="ins-found">
              {Object.keys(found.found).length ? <>
                <p className="small"><b>Found{found.ai ? ' (some by AI)' : ''}.</b> Check each value, then use them. Nothing is saved until you add the rental.</p>
                <dl>{(Object.entries(found.found) as Array<[keyof Parsed, unknown]>).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{PARSED_LABEL[k]}</dt>
                  <dd>{k === 'daily_rate_cents' ? `$${(Number(v) / 100).toFixed(2)}` : String(v)}</dd></div>)}</dl>
                <div className="ins-actions"><button className="btn btn--primary btn--sm" type="button" onClick={use} data-testid="ins-use">Use these</button>
                  <button className="btn btn--quiet btn--sm" type="button" onClick={() => setFound(null)}>Not now</button></div>
              </> : <p className="small">Nothing recognisable was found. Type the fields below.</p>}
            </div>)}
        </div>
      </section>

      <section className="pt-card stack" aria-labelledby="ins-claim-h">
        <h2 className="d4" id="ins-claim-h">Renter and claim</h2>
        <div className="ins-grid">
          {field('renter_name', 'Renter\'s name', { req: true })}
          {field('renter_phone', 'Renter\'s phone', { type: 'tel', inputMode: 'tel' })}
          {field('renter_email', 'Renter\'s email', { type: 'email', inputMode: 'email', hint: 'Optional: without one, the renter gets no email.' })}
          <label className="ins-field"><span>Insurer<span className="ins-req" aria-hidden="true"> *</span></span>
            <select className="input" value={f.insurer_id ?? ''} onChange={pickInsurer} data-testid="ins-insurer_id" required>
              <option value="">Choose</option>{insurers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}<option value={NEW}>Not listed (type it)</option></select></label>
          {f.insurer_id === NEW && field('insurer_name', 'The insurer\'s name', { req: true })}
          {field('claim_number', 'Claim number', { req: true })}
          {field('insurer_phone', 'The insurer\'s claims phone', { type: 'tel', inputMode: 'tel', hint: 'Saved for this insurer\'s next claims.' })}
          <label className="ins-field"><span>Adjuster</span>
            <input className="input" list="ins-adjusters" value={f.adjuster_name ?? ''} onChange={pickAdjuster} data-testid="ins-adjuster_name" />
            <datalist id="ins-adjusters">{(ins?.adjusters ?? []).map((a) => <option key={a.id} value={a.name ?? a.email ?? ''}>{[a.email, a.phone].filter(Boolean).join(', ')}</option>)}</datalist></label>
          {field('adjuster_email', 'Adjuster\'s email', { type: 'email', inputMode: 'email' })}
          {field('adjuster_phone', 'Adjuster\'s phone (with the extension)', { type: 'tel', inputMode: 'tel' })}
          <label className="ins-field"><span>The renter at fault</span>
            <select className="input" value={f.at_fault ?? ''} onChange={set('at_fault')} data-testid="ins-at_fault">
              <option value="">Not recorded</option><option value="yes">At fault</option><option value="no">Not at fault</option><option value="unknown">Not known yet</option></select></label>
        </div>
      </section>

      <section className="pt-card stack" aria-labelledby="ins-car-h">
        <h2 className="d4" id="ins-car-h">Car and dates</h2>
        <div className="ins-grid">
          {field('pickup_at', 'Pickup', { type: 'datetime-local', req: true })}
          {field('return_at', 'Return', { type: 'datetime-local', req: true, hint: 'As authorized: extend it later from the rental.' })}
        </div>
        <fieldset className="ins-seg" aria-label="The car">
          <label className="ins-line__tax"><input type="radio" name="ins-car" checked={!outside} onChange={() => setF((x) => ({ ...x, car_mode: 'fleet' }))} data-testid="ins-car-fleet" /> A car of the fleet</label>
          <label className="ins-line__tax"><input type="radio" name="ins-car" checked={outside} onChange={() => setF((x) => ({ ...x, car_mode: 'outside' }))} data-testid="ins-car-outside" /> Not in the fleet (type it)</label>
        </fieldset>
        <div className="ins-grid">
          {!outside ? <div className="ins-field"><CarPicker label="Car *" testId="ins-vehicle_id" value={f.vehicle_id ?? ''} onChange={(v) => set('vehicle_id')({ target: { value: v } })} placeholder="Choose" cars={cars.filter((c) => !c.retired).map((c) => ({ id: c.id, label: `${c.name}${c.plate ? ` (${c.plate})` : ''}` }))} /></div>
            : <>{field('car_year', 'Year', { inputMode: 'numeric', req: true })}{field('car_make', 'Make', { req: true })}{field('car_model', 'Model', { req: true })}{field('car_plate', 'Plate', { hint: 'Optional: add it later from the rental.' })}</>}
          <label className="ins-field"><span>The insurer pays a day ($)</span>
            <TypedInput className="input" inputMode="decimal" value={f.daily_rate ?? ''} onChange={setRate} data-testid="ins-daily_rate" />
            <span className="small muted">{outside ? 'Or type the total. Empty: type the invoice lines later.' : 'Or type the total. Empty: the insurer\'s rate sheet.'}</span></label>
          <label className="ins-field"><span>Or the total for the rental ($)</span>
            <TypedInput className="input" inputMode="decimal" value={f.total ?? ''} onChange={setTotal} data-testid="ins-total" />
            <span className="small muted">{days ? `${days} day${days === 1 ? '' : 's'} from the dates.` : 'Give the dates first.'}</span></label>
          {field('authorized_days', 'Days authorized', { inputMode: 'numeric' })}
          {field('authorized_vehicle', 'Vehicle the insurer authorized', { hint: 'Empty: the car driven. The insurer\'s paperwork names this one; the owner of the car driven is paid.' })}
          {field('rental_budget', 'The policy\'s rental budget ($)', { inputMode: 'decimal' })}
          <label className="ins-field"><span>The insurer pays</span>
            <select className="input" value={f.pays ?? 'insurer'} onChange={set('pays')} data-testid="ins-pays">
              <option value="insurer">The rental and the fees</option><option value="split">The rental only</option></select></label>
        </div>
        <label className="ins-line__tax" data-testid="ins-bypass-label">
          <input type="checkbox" role="switch" className="switch" checked={bypass} disabled={outside} onChange={(e) => setF((x) => ({ ...x, bypass: e.target.checked ? 'yes' : 'no' }))} data-testid="ins-bypass" />
          Off the calendar and owner notices{outside ? ': always, for a car not in the fleet' : ''}</label>
        {field('notes', 'Notes', { wide: true })}
      </section>

      {err && <p className="alert alert--error" role="alert" data-testid="ins-error"><span>{err}</span></p>}
      <div className="ins-actions">
        <button className="btn btn--primary" type="button" onClick={submit} disabled={pending} data-testid="ins-submit">{f.from_booking ? 'Switch and add the rental' : 'Add the rental'}</button>
        <button className="btn btn--ghost btn--sm" type="button" onClick={() => start(async () => { await save(); })} disabled={pending} data-testid="ins-save-draft">Save draft</button>
        {draftId && <button className="btn btn--quiet btn--sm" type="button" onClick={discard} disabled={pending} data-testid="ins-discard">Discard</button>}
        <span className="small muted" role="status" aria-live="polite" data-testid="ins-draft-status">{savedAt ? `Saved as a draft at ${new Date(savedAt).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}.` : 'Saved as a draft as you type.'}</span>
      </div>
    </div>
  );
}
