'use client';
import { useEffect, useId, useState } from 'react';
import { AddressLookup } from '@/features/forms/AddressFields';
import Link from '@/components/Link';
import { useAct } from '@/features/portal/useAct';
import { money } from '@/lib/format';
import { DateInput } from '@/components/DateInput';
import { ColourSwatches, VinEntry, emptyVin, vinPayload, vinProblem, type VinValue } from '@/features/vin/VinEntry';
import { addCarFacts, pickOwner, staffAddOwnerCar } from '@/server/actions/owner-billing';
import { InvoiceChoice, inv, type Inv } from './ApproveStep';
import { dollars, pctOf, toCents } from './shared';
import { PermitScan } from '@/features/vehicles/PermitScan';
import { LEASED_NOT_ADVISED } from '@/features/owner/apply-schema';
import type { PermitRead } from '@/features/vehicles/permit-read';
import { TypedInput } from '@/components/DateInput';

// Add a car for an owner (migration 0067): Admin, customer service and fleet enter everything for the owner in one
// flow: the owner (found, or new), the car (VIN first since 0082: decoded at once into one summary line, the class
// inferred, the colour in one tap; the copy is written right after), the documents, who sourced the owner, how the owner signs, and
// for an Admin the terms and first invoices (an assistant's go to an Admin as a proposal). The owner then gets one
// email to review, correct and sign (always in the owner portal, 0720). Sales (0340, `sales`): a new owner only, no terms or invoices (an
// Admin's), always sourced by them and always an application for an Admin.
type Owner = { id: string; legal_name: string; email: string | null; phone: string | null; cars?: number };
type Facts = { admin: boolean; today: string; hst_bps: number; insurance_fee_hst?: boolean; trackers_available: boolean; owner: (Owner & { has_account: boolean }) | null;
  terms: { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; first_last_cents: number; sources: Record<string, string> } | null;
  standard: { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number } | null };
const DOCS: Array<[string, string, string]> = [['ownership_permit', 'Ownership permit', 'Both sides. A photo or a PDF.'], ['owner_insurance_proof', 'Insurance slip', 'The current pink slip.'],
  ['finance_party_permission', 'Lender or lessor information', 'The lender\'s permission or the loan or lease statement.']];

/** 0640: the owner is on a fleet lease: each car's tier is required (set once), and no fee invoice is made. */
export interface FleetChoice { regular_cents: number; troubled_cents: number }

export function AddOwnerCar({ initial, base, sales = false, fleet = null }: { initial: Facts; base: '/admin' | '/staff'; sales?: boolean; fleet?: FleetChoice | null }) {
  const a = useAct<{ application_id: string; application_number: string; owner_id: string; vehicle_id: string; approved: boolean; note: string | null; docs: number }>();
  const uid = `ac-${useId().replace(/[^\w-]/g, '')}`;
  const [facts, setFacts] = useState<Facts>(initial);
  const [owner, setOwner] = useState<Owner | null>(initial.owner);
  const [isNew, setIsNew] = useState(!initial.owner);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Owner[]>([]);
  const [o, setO] = useState<Record<string, string>>({ owner_type: 'individual', province: 'ON' });
  const [v, setV] = useState<Record<string, string>>({ title_status: 'owned_outright', management_mode: 'managed' });
  const [car, setCar] = useState<VinValue>(emptyVin());
  const [sourced, setSourced] = useState(sales);
  const signing = 'email' as const; // 0720: the owner always signs in the owner portal (no paper)
  const [tier, setTier] = useState<'' | 'regular' | 'troubled'>('');
  const [delivered, setDelivered] = useState(initial.today);
  // 0710: who a supplier's car is registered to now: the forms to fill follow (the lease, and the transfer into his corporation)
  const [transfer, setTransfer] = useState<{ registered_to: string; name: string; address: string; date: string }>({ registered_to: 'corporation', name: '', address: '', date: initial.today });
  // 0640: an owner on the fleet lease; 0710: a new owner on the fleet supplier route (a corporation)
  const isFleetRoute = isNew && o.owner_type === 'corporation' && o.route === 'fleet_supplier';
  const isFleet = (!!fleet && !isNew && owner?.id === initial.owner?.id) || isFleetRoute;
  const t0 = initial.terms ?? (initial.standard ? { ...initial.standard, first_last_cents: initial.standard.insurance_fee_cents * 2, sources: {} } : null);
  const [terms, setTerms] = useState<Record<string, string>>({ ins: dollars(t0?.insurance_fee_cents), trk: dollars(t0?.tracker_fee_cents), share: pctOf(t0?.revenue_share_bps), inst: dollars(t0?.install_fee_cents), fl: dollars(t0?.first_last_cents) });
  const [fl, setFl] = useState<Inv>(inv(initial.today, true, dollars(t0?.first_last_cents), initial.admin ? 'draft' : 'send'));
  const [reg, setReg] = useState<Inv>({ ...inv(initial.today, false, ''), title: 'Registration fee' });
  const [files, setFiles] = useState<Record<string, File | null>>({});
  const [problem, setProblem] = useState<string | null>(null);
  // 0290: the fields filled from the permit photo, marked until a person changes them; the photo attached as the permit
  const [fromPermit, setFromPermit] = useState<Set<string>>(new Set());
  const [permitPhoto, setPermitPhoto] = useState(false);
  const permitRead = (r: PermitRead, photo: File) => {
    const filled = new Set<string>();
    if (r.vin) { filled.add('vin'); setCar({ ...emptyVin(), class: car.class, classSource: car.classSource, mode: 'vin', vin: r.vin, colour: r.colour ?? car.colour }); }
    else if (r.plate) setCar({ ...emptyVin(), mode: 'plate', plate: r.plate, colour: r.colour ?? car.colour, edits: r.year ? { year: String(r.year) } : {} });
    else if (r.colour) setCar({ ...car, colour: r.colour });
    const n = { ...v };
    if (r.vin && r.plate) { n.plate = r.plate; filled.add('plate'); }
    if (r.permit_number) { n.permit_number = r.permit_number; filled.add('permit_number'); }
    if (r.sticker_expires_on) { n.sticker_expires_on = r.sticker_expires_on; filled.add('sticker_expires_on'); }
    setV(n);
    setFromPermit(filled);
    if (!files.ownership_permit || permitPhoto) { setFiles({ ...files, ownership_permit: photo }); setPermitPhoto(true); }
  };

  // a different owner: their negotiated terms (or their other cars') become the defaults
  useEffect(() => {
    if (!owner) return;
    void addCarFacts(owner.id, v.management_mode).then((r) => {
      if (!r.ok) return;
      const f = r.data as unknown as Facts;
      setFacts(f);
      if (f.terms) {
        setTerms({ ins: dollars(f.terms.insurance_fee_cents), trk: dollars(f.terms.tracker_fee_cents), share: pctOf(f.terms.revenue_share_bps), inst: dollars(f.terms.install_fee_cents), fl: dollars(f.terms.first_last_cents) });
        setFl((x) => ({ ...x, amount: dollars(f.terms!.first_last_cents) }));
      }
    });
  }, [owner, v.management_mode]);
  const search = async () => { const r = await pickOwner(q); if (r.ok) setHits(r.data); };
  const f = (k: string, label: string, opts: { req?: boolean; type?: string; mode?: 'decimal' | 'numeric' | 'email' | 'tel'; obj?: 'o' | 'v'; hint?: string } = {}) => {
    const obj = opts.obj ?? 'v'; const val = obj === 'o' ? o : v; const set = obj === 'o' ? setO : setV;
    return (
      <div className={`field${a.err(k) ? ' has-error' : ''}${obj === 'v' && fromPermit.has(k) ? ' is-from-permit' : ''}`}><label className="label" htmlFor={`${uid}-${k}`}>{label}{opts.req ? '' : ' (optional)'}</label>
        <TypedInput className="input" id={`${uid}-${k}`} type={opts.type ?? 'text'} inputMode={opts.mode === 'email' || opts.mode === 'tel' ? opts.mode : opts.mode} value={val[k] ?? ''}
          onChange={(e) => { set({ ...val, [k]: e.target.value }); if (fromPermit.has(k)) setFromPermit((x) => { const n = new Set(x); n.delete(k); return n; }); }} data-testid={`addcar-${k}`} aria-describedby={`${uid}-${k}-e${opts.hint ? ` ${uid}-${k}-h` : ''}`} />
        {opts.hint && <p className="hint" id={`${uid}-${k}-h`}>{opts.hint}</p>}
        <p className="error" role="alert" id={`${uid}-${k}-e`}>{a.err(k) ?? ''}</p></div>);
  };
  const km = (x?: string) => Number(String(x ?? '').replace(/[\s,]/g, ''));
  const submit = () => {
    setProblem(null);
    if (!isNew && !owner) { setProblem('Find the owner, or choose New owner.'); return; }
    const carProblem = vinProblem(car);
    if (carProblem) { setProblem(carProblem); return; }
    // REQ-551 (Dec 2): the odometer and the next oil change are required (a draft with only the year, make and model may wait)
    if (car.mode !== 'none' && !(km(v.odometer_km) >= 1)) { setProblem('Enter the kilometres on the odometer.'); return; }
    if (car.mode !== 'none' && !(km(v.next_oil_change_km) >= 1 && km(v.next_oil_change_km) <= 2_000_000)) { setProblem('Enter the km at which the next oil change is due.'); return; }
    // REQ-1186: a car with a VIN or plate is added with its registration (it goes to the fleet insurer)
    if (car.mode !== 'none' && !files.ownership_permit) { setProblem('Upload the ownership permit (the registration): read it with the camera, or choose the file under Documents.'); return; }
    if (car.mode === 'vin' && car.facts?.taken) { setProblem(`This VIN is already in the fleet: ${car.facts.taken.name}.`); return; }
    const n = { ins: toCents(terms.ins!), trk: toCents(terms.trk!), inst: toCents(terms.inst!), fl: toCents(terms.fl!), share: Math.round(Number(terms.share) * 100) };
    if (!sales && [n.ins, n.trk, n.inst, n.fl, n.share].some((x) => !Number.isFinite(x) || x < 0)) { setProblem('Enter every amount of the terms in dollars and cents.'); return; }
    const invoices: Array<Record<string, unknown>> = [];
    const pay = (x: Inv) => (x.action === 'paid' ? { payment: { method: x.method, received_on: x.on_date, reference: x.reference || undefined, amount_cents: x.paid ? toCents(x.paid) : undefined, note: x.method === 'other' ? x.reference : undefined } } : {});
    // the first and last month (0077): the Admin's choice; "No invoice" is a choice too; unticked, nothing is invoiced
    if (fl.on) invoices.push(fl.action === 'none' ? { type: 'first_last', action: 'none' } : { type: 'first_last', amount_cents: toCents(fl.amount), action: fl.action, ...pay(fl) });
    if (!sales && reg.on) {
      if (!(toCents(reg.amount) > 0)) { setProblem('Enter the registration fee.'); return; }
      invoices.push({ type: 'registration', amount_cents: toCents(reg.amount), hst: reg.hst, action: reg.action, title: 'Registration fee', ...pay(reg) });
    }
    if (isFleet && !tier) { setProblem('Choose the car\'s tier: Regular or Troubled. It is set once and does not change.'); return; }
    if (isFleet && transfer.registered_to !== 'corporation' && (!transfer.name.trim() || !transfer.address.trim() || !transfer.date)) { setProblem('Enter the name and address on the ownership now, and the transfer or sale date.'); return; }
    if (isFleet) invoices.length = 0; // the supplier pays no fees
    const sign = signing; // 0710, 0720: every owner signs in the owner portal only
    const payload = {
      ...(isFleet ? { fleet: { tier, delivered_on: delivered, transfer: transfer.registered_to === 'corporation' ? { registered_to: 'corporation' } : transfer } } : {}),
      owner_id: isNew ? undefined : owner!.id,
      owner: isNew ? { ...o, ...(isFleetRoute ? { route: 'fleet_supplier' } : { route: undefined }), email: (o.email ?? '').trim().toLowerCase(), first_name: (o.legal_name ?? '').trim().split(/\s+/)[0] } : undefined,
      vehicle: { ...v, ...vinPayload(car), plate: car.mode === 'plate' ? car.plate.toUpperCase().replace(/\s/g, '') : v.plate || undefined,
        odometer_km: v.odometer_km ? km(v.odometer_km) : undefined, next_oil_change_km: v.next_oil_change_km ? km(v.next_oil_change_km) : undefined, title_brand_clear: true },
      sourced: sales || sourced, signing: sign,
      ...(sales ? { as_sales: true } : isFleet ? { plan: { invoices: [] } } : { plan: { terms: { management_mode: v.management_mode, insurance_fee_cents: n.ins, tracker_fee_cents: n.trk, revenue_share_bps: n.share, install_fee_cents: n.inst, first_last_cents: n.fl }, invoices } })
    };
    const fd = new FormData();
    fd.set('payload', JSON.stringify(payload));
    for (const [k, file] of Object.entries(files)) if (file) fd.set(`doc_${k}`, file);
    a.run(() => staffAddOwnerCar(fd));
  };
  if (a.res?.ok) {
    const r = a.res.data;
    return (
      <div className="stack" data-testid="addcar-done">
        <p className="alert alert--ok" role="status"><span className="alert__title">{r.approved ? 'The car is set up' : 'Sent to an Admin to approve'}</span>
          <span>Application {r.application_number}{r.docs ? `, ${r.docs} document${r.docs === 1 ? '' : 's'} filed` : ''}. {r.approved ? (r.note ?? '') : 'An Admin checks the terms and first invoices you entered, then approves; the owner gets one email then.'}</span></p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 'var(--s-2)' }}>
          {base === '/admin' && <><Link prefetch={false} className="btn btn--primary btn--sm" href={`/admin/applications/${r.application_id}`}>Open the application</Link>
            <Link prefetch={false} className="btn btn--ghost btn--sm" href={`/admin/owners/${r.owner_id}`}>Open the owner</Link></>}
          {sales ? <Link prefetch={false} className="btn btn--primary btn--sm" href="/staff/my-sales" data-testid="addcar-my-sales">Back to My sales</Link>
            : <Link prefetch={false} className="btn btn--ghost btn--sm" href={`${base}/owners/add-car?owner=${r.owner_id}`} data-testid="addcar-another">Add another car for this owner</Link>}
        </div>
      </div>
    );
  }
  return (
    <form className="stack-lg" noValidate aria-label="Add a car for an owner" data-testid="addcar" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <section className="pt-card stack" aria-labelledby={`${uid}-o`}><h2 className="d4" id={`${uid}-o`}>1. The owner</h2>
        {owner && !isNew ? (
          <p data-testid="addcar-owner"><b>{owner.legal_name}</b>{owner.email ? ` · ${owner.email}` : ''}{owner.phone ? ` · ${owner.phone}` : ''} <button type="button" className="btn btn--quiet btn--sm" onClick={() => { setOwner(null); setHits([]); }}>Change</button></p>
        ) : (<>
          {!sales && <div className="row" role="radiogroup" aria-label="Owner" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
            <label className="check" htmlFor={`${uid}-find`}><input type="radio" id={`${uid}-find`} checked={!isNew} onChange={() => setIsNew(false)} /><span>An owner on file</span></label>
            <label className="check" htmlFor={`${uid}-new`}><input type="radio" id={`${uid}-new`} checked={isNew} onChange={() => setIsNew(true)} data-testid="addcar-new-owner" /><span>New owner</span></label>
          </div>}
          {!isNew ? (
            <div className="stack">
              <div className="row" style={{ gap: 'var(--s-2)' }}><label className="vh" htmlFor={`${uid}-q`}>Name, email or phone</label>
                <input className="input" id={`${uid}-q`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, email or phone" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} data-testid="addcar-search" />
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => void search()}>Find</button></div>
              {hits.length > 0 && <ul className="adm-list" data-testid="addcar-hits">{hits.map((h) => <li key={h.id}><button type="button" className="link" onClick={() => setOwner(h)}>{h.legal_name}</button><span className="small">{[h.email, h.phone, `${h.cars ?? 0} car${h.cars === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</span></li>)}</ul>}
            </div>
          ) : (
            <div className="adm-fields ob-terms">
              <div className="field"><label className="label" htmlFor={`${uid}-ot`}>Owner type</label>
                <select className="select" id={`${uid}-ot`} value={o.owner_type} onChange={(e) => setO({ ...o, owner_type: e.target.value, ...(e.target.value === 'individual' ? { route: '' } : {}) })}><option value="individual">An individual</option><option value="corporation">A corporation</option></select></div>
              {o.owner_type === 'corporation' && <div className="field"><label className="label" htmlFor={`${uid}-rt`}>Route</label>
                <select className="select" id={`${uid}-rt`} value={o.route ?? ''} onChange={(e) => setO({ ...o, route: e.target.value })} data-testid="addcar-route"><option value="">Enrol the cars (the standard terms)</option><option value="fleet_supplier">Fleet supplier: leases the cars to CarmaCars</option></select>
                {isFleetRoute && <p className="hint">The default lease terms and Upkeep Table are set at once (Program settings). No fees; each car&apos;s ServiceOntario forms are filled in at once; he signs in the owner portal only.</p>}</div>}
              {f('legal_name', 'Full legal name', { req: true, obj: 'o' })}
              {o.owner_type === 'corporation' && f('corporation_name', 'Corporation name', { req: true, obj: 'o' })}
              {f('email', 'Email', { req: signing === 'email', obj: 'o', mode: 'email', type: 'email', hint: 'The set-up email goes here, with the invitation to choose a password.' })}
              {f('phone', 'Phone', { req: true, obj: 'o', mode: 'tel', type: 'tel' })}
              <AddressLookup idp={`${uid}-oaddr`} onParts={(p) => setO((x) => ({ ...x, ...(p.street ? { address_line1: p.street } : {}), ...(p.unit ? { address_line2: p.unit } : {}), ...(p.city ? { city: p.city } : {}), ...(p.province ? { province: p.province } : {}), ...(p.postal_code ? { postal_code: p.postal_code } : {}) }))} />
              {f('address_line1', 'Street address', { obj: 'o' })}{f('city', 'City', { obj: 'o' })}{f('postal_code', 'Postal code', { obj: 'o' })}
            </div>)}
        </>)}
      </section>

      <section className="pt-card stack" aria-labelledby={`${uid}-c`}><h2 className="d4" id={`${uid}-c`}>2. The car</h2>
        <PermitScan prefix="addcar-permit" onRead={permitRead} />
        <VinEntry value={car} onChange={setCar} prefix="addcar" allowNone carHref={base === '/admin' ? (id) => `/admin/vehicles/${id}` : undefined} err={a.err('vin')} />
        <ColourSwatches value={car.colour} onChange={(c) => setCar((x) => ({ ...x, colour: c }))} prefix="addcar" legend="Colour (optional)"
          hint="Not in the VIN. Leave it empty and it is read from the cover photo once there is one." />
        <div className="adm-fields ob-terms">
          {car.mode === 'vin' && f('plate', 'Plate')}{f('odometer_km', 'Odometer (km)', { mode: 'numeric', req: car.mode !== 'none' })}{f('next_oil_change_km', 'Next oil change due (km)', { mode: 'numeric', req: car.mode !== 'none', hint: 'On the oil change sticker on the windshield.' })}{f('current_insurer', 'Current insurer')}
          {f('tire_size', 'Tire size', { hint: 'As printed on the tire side, for example 225/45R17.' })}
          <div className="field"><label className="label" htmlFor={`${uid}-tire-season`}>Tires on the car now</label>
            <select className="select" id={`${uid}-tire-season`} value={v.tire_season ?? ''} onChange={(e) => setV({ ...v, tire_season: e.target.value })} data-testid="addcar-tire_season">
              <option value="">Not sure yet</option><option value="summer">Summer tires</option><option value="winter">Winter tires</option><option value="all_season">All-season tires</option><option value="all_weather">All-weather (snowflake) tires</option></select></div>
          {f('permit_number', 'Ontario permit number')}{f('sticker_expires_on', 'Plate sticker expires', { type: 'date', hint: 'Fleet gets a task 30 and 7 days before.' })}
          {!isFleet && <>
          <div className="field"><label className="label" htmlFor={`${uid}-ts`}>It is</label>
            <select className="select" id={`${uid}-ts`} value={v.title_status} onChange={(e) => setV({ ...v, title_status: e.target.value })} data-testid="addcar-title_status"><option value="owned_outright">Owned outright</option><option value="financed">Financed</option><option value="leased">Leased</option></select></div>
          {v.title_status !== 'owned_outright' && f('finance_party_name', v.title_status === 'leased' ? 'Lease company' : 'Lender', { req: true })}
          {v.title_status === 'leased' && <div className="ow-warn" role="note" data-testid="addcar-leased-warning"><b>Leased car</b><span>{LEASED_NOT_ADVISED}</span></div>}
          <div className="field"><label className="label" htmlFor={`${uid}-mm`}>How it is rented</label>
            <select className="select" id={`${uid}-mm`} value={v.management_mode} onChange={(e) => setV({ ...v, management_mode: e.target.value })}><option value="managed">Managed</option><option value="self_managed">Self-Managed</option><option value="turo_only">Turo-Only</option></select></div>
          </>}
        </div>
        <div className="field"><label className="label" htmlFor={`${uid}-notes`}>Notes (optional)</label>
          <textarea className="input adm-textarea" rows={3} id={`${uid}-notes`} maxLength={4000} value={v.notes ?? ''} onChange={(e) => setV({ ...v, notes: e.target.value })} data-testid="addcar-notes" />
          <p className="hint">For staff: what the owner said, what is still to come. Shown on the car page.</p></div>
        <p className="small muted">Photos are optional: the listing shows sample photos until real ones are added on the car&apos;s listing.</p>
        <fieldset className="stack"><legend className="label">Documents</legend>
          {DOCS.filter(([k]) => (k !== 'finance_party_permission' || v.title_status !== 'owned_outright') && (!isFleet || k === 'ownership_permit')).map(([k, l, h]) => (
            <div key={k} className={`field${a.err(`doc_${k}`) ? ' has-error' : ''}`}><label className="label" htmlFor={`${uid}-d-${k}`}>{l}{k === 'ownership_permit' ? '' : ' (optional)'}</label>
              <input className="input" type="file" id={`${uid}-d-${k}`} accept="application/pdf,image/jpeg,image/png" onChange={(e) => { setFiles({ ...files, [k]: e.target.files?.[0] ?? null }); if (k === 'ownership_permit') setPermitPhoto(false); }} data-testid={`addcar-doc-${k}`} aria-describedby={`${uid}-d-${k}-h`} />
              <p className="hint" id={`${uid}-d-${k}-h`}>{k === 'ownership_permit' && permitPhoto ? <b data-testid="addcar-permit-attached">The permit photo you read is attached. Choose a file to replace it.</b> : h}</p><p className="error" role="alert">{a.err(`doc_${k}`) ?? ''}</p></div>))}
        </fieldset>
      </section>

      {!sales && !isFleet && <section className="pt-card stack" aria-labelledby={`${uid}-t`}><h2 className="d4" id={`${uid}-t`}>3. Terms and first invoice</h2>
        {!facts.admin && <p className="small muted">On the standard terms the website approves the car and sends the invoice once the owner signs. Anything else goes to an Admin.</p>}
        {v.management_mode !== 'turo_only' && (<>
          <div className="adm-fields ob-terms">
            {([['ins', 'Insurance Fee a month ($)'], ['trk', 'Tracker Fee a month ($)'], ['share', 'Management fee (Revenue Share, %)'], ['inst', 'Install Fee ($)'], ['fl', 'First and last month amount ($)']] as Array<[string, string]>).map(([k, l]) => (
              <div key={k} className="field"><label className="label" htmlFor={`${uid}-t-${k}`}>{l}</label>
                <input className="input" id={`${uid}-t-${k}`} inputMode="decimal" value={terms[k] ?? ''} data-testid={`addcar-terms-${k}`}
                  onChange={(e) => { const val = e.target.value; const nt = { ...terms, [k]: val }; if (k === 'ins' && terms.fl === dollars(toCents(terms.ins!) * 2)) nt.fl = dollars(toCents(val) * 2); setTerms(nt); if (k === 'fl' || nt.fl !== terms.fl) setFl({ ...fl, amount: nt.fl! }); }} /></div>))}
          </div>
          {owner && facts.terms && <p className="small muted">Filled in from {Object.values(facts.terms.sources).includes('owner') ? 'this owner\'s terms' : Object.values(facts.terms.sources).includes('other_car') ? 'this owner\'s other car' : 'the standard grid'}.</p>}
          <InvoiceChoice uid={`${uid}-fl`} label="First and last month" v={fl} hstBps={facts.hst_bps} testId="addcar-inv-first-last" allowNone noHst={!facts.insurance_fee_hst} set={(x) => { setFl(x); if (x.action !== 'none') setTerms({ ...terms, fl: x.amount }); }} />
          <InvoiceChoice uid={`${uid}-rg`} label="Registration fee" v={reg} hstBps={facts.hst_bps} testId="addcar-inv-registration" noHst={!facts.insurance_fee_hst} set={setReg} />
          {fl.on && facts.insurance_fee_hst && <p className="small muted">First and last total with HST: {money(toCents(fl.amount) + Math.round(toCents(fl.amount) * facts.hst_bps / 10000), { cents: true })}.</p>}
        </>)}
      </section>}

      {isFleet && <section className="pt-card stack" aria-labelledby={`${uid}-fl`} data-testid="addcar-fleet"><h2 className="d4" id={`${uid}-fl`}>Fleet lease: the car&apos;s tier</h2>
        <p className="small">This owner leases cars to CarmaCars. The tier is required and set once: it does not change later. The supplier pays no fees, so no invoice is made for this car.{facts.admin ? '' : ' An Admin approves the car; it goes on the lease then.'}</p>
        <div className="row" role="radiogroup" aria-label="Tier" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <label className="check" htmlFor={`${uid}-t-r`}><input type="radio" id={`${uid}-t-r`} checked={tier === 'regular'} onChange={() => setTier('regular')} data-testid="addcar-tier-regular" /><span>Regular{fleet ? `, ${money(fleet.regular_cents)} a month` : ''}</span></label>
          <label className="check" htmlFor={`${uid}-t-t`}><input type="radio" id={`${uid}-t-t`} checked={tier === 'troubled'} onChange={() => setTier('troubled')} data-testid="addcar-tier-troubled" /><span>Troubled (needs work){fleet ? `, ${money(fleet.troubled_cents)} a month` : ''}</span></label>
        </div>
        <div className="field"><label className="label" htmlFor={`${uid}-reg`}>Registered to now</label>
          <select className="select" id={`${uid}-reg`} value={transfer.registered_to} onChange={(e) => setTransfer({ ...transfer, registered_to: e.target.value })} data-testid="addcar-registered-to">
            <option value="corporation">The supplier&apos;s corporation (the lease forms only)</option><option value="officer">An officer personally (moving it into the corporation)</option><option value="seller">A seller (the corporation is buying it)</option></select>
          <p className="hint">The ServiceOntario forms the car needs are filled in at once.</p></div>
        {transfer.registered_to !== 'corporation' && <div className="adm-fields ob-terms">
          <div className="field"><label className="label" htmlFor={`${uid}-tn`}>Name on the ownership now</label><input className="input" id={`${uid}-tn`} value={transfer.name} onChange={(e) => setTransfer({ ...transfer, name: e.target.value })} data-testid="addcar-transfer-name" /></div>
          <div className="field"><label className="label" htmlFor={`${uid}-ta`}>Address on the ownership</label><input className="input" id={`${uid}-ta`} value={transfer.address} onChange={(e) => setTransfer({ ...transfer, address: e.target.value })} data-testid="addcar-transfer-address" /></div>
          <div className="field"><label className="label" htmlFor={`${uid}-td`}>{transfer.registered_to === 'seller' ? 'Sale date' : 'Transfer date'}</label><DateInput className="input" id={`${uid}-td`} type="date" value={transfer.date} onChange={(e) => setTransfer({ ...transfer, date: e.target.value })} data-testid="addcar-transfer-date" /></div>
        </div>}
        <label className="field"><span className="field__label">Delivered on</span><DateInput className="input" type="date" value={delivered} onChange={(e) => setDelivered(e.target.value)} data-testid="addcar-delivered" /></label>
      </section>}

      <section className="pt-card stack" aria-labelledby={`${uid}-s`}><h2 className="d4" id={`${uid}-s`}>{sales ? '3. Signing' : '4. Who sourced the owner, and signing'}</h2>
        {sales ? <p className="small" data-testid="addcar-sourced-you">Sourced by you. Only an Admin can change it.</p> : <div className="row" role="radiogroup" aria-label="Who sourced the owner" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <label className="check" htmlFor={`${uid}-src-c`}><input type="radio" id={`${uid}-src-c`} checked={!sourced} onChange={() => setSourced(false)} /><span>Entered for CarmaCars</span></label>
          <label className="check" htmlFor={`${uid}-src-me`}><input type="radio" id={`${uid}-src-me`} checked={sourced} onChange={() => setSourced(true)} data-testid="addcar-sourced" /><span>I sourced this owner</span></label>
        </div>}
        <div className="row" role="radiogroup" aria-label="How the owner signs" style={{ gap: 'var(--s-3)', flexWrap: 'wrap' }}>
          <label className="check" htmlFor={`${uid}-sg-e`}><input type="radio" id={`${uid}-sg-e`} checked readOnly /><span>Email the owner to review and sign (one email)</span></label>
          <span className="small muted" data-testid="addcar-portal-only">{isFleet ? 'A fleet supplier' : 'The owner'} signs in the owner portal only (the e-signature with its audit trail).</span>
        </div>
      </section>
      {problem && <p className="alert alert--error" role="alert"><span>{problem}</span></p>}
      {a.res && !a.res.ok && <p className="alert alert--error" role="alert" data-testid="addcar-error"><span>{a.res.message}</span></p>}
      <div className="row"><button className="btn btn--primary" type="submit" disabled={a.pending} data-testid="addcar-submit">{a.pending ? 'Saving' : facts.admin ? 'Add the car and set it up' : 'Add the car and send to an Admin'}</button></div>
    </form>
  );
}
