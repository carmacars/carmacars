// Mirrors web/src/features/owner-billing/AddOwnerCar.tsx (AddOwnerCar).
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Field, H3, Notice, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, space, type } from '@/theme';
import { permitMissing } from '@/logic/owner-docs';
import type { ClientComp } from '../types';
import { dollars, dollarsText, FileField, moneyText, Pick, pctOf, Problem, Sheet, toCents, useAct, type PickedFile } from './lib';
import { AddressLookup } from './AddressInput';
import { PermitScan } from './PermitScan';
import type { PermitRead } from './_web';
import { inv, InvoiceChoice, type Inv } from './ApproveStep';
import { TIRE_SEASONS, tireSizeProblem } from '@/shared';
import { ColourSwatches, emptyVin, vinPayload, vinProblem, VinEntry, type VinValue } from './vin-entry';

// Add a car for an owner: Admin, customer service and fleet enter everything for the owner in one flow: the owner (found,
// or new), the car (VIN first), the documents, who sourced the owner, how the owner signs, and for an Admin the terms and
// first invoices (an assistant's go to an Admin as a proposal). Sales: a new owner only, no terms or invoices.
const LEASED_NOT_ADVISED = "Not advised. A leased car belongs to the lease company, and most leases forbid renting it out or changing its registration. The lease company may end the lease or take the car back. You can still go ahead the same way as a financed car: get the lease company's written permission first.";
type Owner = { id: string; legal_name: string; email: string | null; phone: string | null; cars?: number };
type Facts = { admin: boolean; today: string; hst_bps: number; insurance_fee_hst?: boolean; trackers_available: boolean; owner: (Owner & { has_account: boolean }) | null;
  terms: { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; first_last_cents: number; sources: Record<string, string> } | null;
  standard: { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number } | null };
const DOCS: Array<[string, string, string]> = [['ownership_permit', 'Ownership permit', 'Both sides. A photo or a PDF.'], ['owner_insurance_proof', 'Insurance slip', 'The current pink slip.'],
  ['finance_party_permission', 'Lender or lessor information', "The lender's permission or the loan or lease statement."]];
interface FleetChoice { regular_cents: number; troubled_cents: number }
type Done = { application_id: string; application_number: string; owner_id: string; vehicle_id: string; approved: boolean; note: string | null; docs: number };

export const AddOwnerCar: ClientComp<{ initial: Facts; base: '/admin' | '/staff'; sales?: boolean; fleet?: FleetChoice | null }> = ({ p, ctx }) => {
  const { initial, base, fleet = null } = p;
  const sales = p.sales ?? false;
  const a = useAct<Done>();
  const look = useAct<unknown>();
  const [facts, setFacts] = useState<Facts>(initial);
  const [owner, setOwner] = useState<Owner | null>(initial.owner);
  const [isNew, setIsNew] = useState(!initial.owner);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Owner[]>([]);
  const [o, setO] = useState<Record<string, string>>({ owner_type: 'individual', province: 'ON' });
  const [v, setV] = useState<Record<string, string>>({ title_status: 'owned_outright', management_mode: 'managed' });
  const [car, setCar] = useState<VinValue>(emptyVin());
  const [sourced, setSourced] = useState(sales);
  const [tier, setTier] = useState<'' | 'regular' | 'troubled'>('');
  const [delivered, setDelivered] = useState(initial.today);
  const [transfer, setTransfer] = useState<{ registered_to: string; name: string; address: string; date: string }>({ registered_to: 'corporation', name: '', address: '', date: initial.today });
  const isFleetRoute = isNew && o.owner_type === 'corporation' && o.route === 'fleet_supplier';
  const isFleet = (!!fleet && !isNew && owner?.id === initial.owner?.id) || isFleetRoute;
  const t0 = initial.terms ?? (initial.standard ? { ...initial.standard, first_last_cents: initial.standard.insurance_fee_cents * 2, sources: {} } : null);
  const [terms, setTerms] = useState<Record<string, string>>({ ins: dollars(t0?.insurance_fee_cents), trk: dollars(t0?.tracker_fee_cents), share: pctOf(t0?.revenue_share_bps), inst: dollars(t0?.install_fee_cents), fl: dollars(t0?.first_last_cents) });
  const [fl, setFl] = useState<Inv>(inv(initial.today, true, dollars(t0?.first_last_cents), 'draft'));
  const [reg, setReg] = useState<Inv>({ ...inv(initial.today, false, ''), title: 'Registration fee' });
  const [files, setFiles] = useState<Record<string, PickedFile | null>>({});
  const [problem, setProblem] = useState<string | null>(null);
  // a different owner: their negotiated terms (or their other cars') become the defaults
  useEffect(() => {
    if (!owner) return;
    void look.fn('addCarFacts', { ownerId: owner.id, mode: v.management_mode }, (r) => {
      if (!r.ok) return;
      const f = r.data as unknown as Facts;
      setFacts(f);
      if (f.terms) {
        setTerms({ ins: dollars(f.terms.insurance_fee_cents), trk: dollars(f.terms.tracker_fee_cents), share: pctOf(f.terms.revenue_share_bps), inst: dollars(f.terms.install_fee_cents), fl: dollars(f.terms.first_last_cents) });
        setFl((x) => ({ ...x, amount: dollars(f.terms!.first_last_cents) }));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, v.management_mode]);
  const [permitPhoto, setPermitPhoto] = useState(false);
  const permitRead = (r: PermitRead, photo: PickedFile) => {
    if (r.vin) setCar({ ...emptyVin(), class: car.class, classSource: car.classSource, mode: 'vin', vin: r.vin, colour: r.colour ?? car.colour });
    else if (r.plate) setCar({ ...emptyVin(), mode: 'plate', plate: r.plate, colour: r.colour ?? car.colour, edits: r.year ? { year: String(r.year) } : {} });
    else if (r.colour) setCar({ ...car, colour: r.colour });
    const n = { ...v };
    if (r.vin && r.plate) n.plate = r.plate;
    if (r.permit_number) n.permit_number = r.permit_number;
    if (r.sticker_expires_on) n.sticker_expires_on = r.sticker_expires_on;
    setV(n);
    if (!files.ownership_permit || permitPhoto) { setFiles({ ...files, ownership_permit: photo }); setPermitPhoto(true); }
  };
  const search = () => void look.fn('pickOwner', { q }, (r) => { if (r.ok) setHits(r.data as unknown as Owner[]); });
  const field = (k: string, label: string, opts: { req?: boolean; mode?: 'decimal-pad' | 'number-pad' | 'email-address' | 'phone-pad'; obj?: 'o' | 'v'; hint?: string } = {}) => {
    const obj = opts.obj ?? 'v'; const val = obj === 'o' ? o : v; const set = obj === 'o' ? setO : setV;
    return <Field key={k} label={`${label}${opts.req ? '' : ' (optional)'}`} value={val[k] ?? ''} keyboardType={opts.mode} autoCapitalize={opts.mode === 'email-address' ? 'none' : undefined}
      onChangeText={(t) => set({ ...val, [k]: t })} error={a.err(k)} help={opts.hint} testID={`addcar-${k}`} />;
  };
  const km = (x?: string) => Number(String(x ?? '').replace(/[\s,]/g, ''));
  const submit = () => {
    setProblem(null);
    if (!isNew && !owner) { setProblem('Find the owner, or choose New owner.'); return; }
    const carProblem = vinProblem(car);
    if (carProblem) { setProblem(carProblem); return; }
    // the odometer and the next oil change are required (a draft with only the year, make and model may wait)
    if (car.mode !== 'none' && !(km(v.odometer_km) >= 1)) { setProblem('Enter the kilometres on the odometer.'); return; }
    if (car.mode !== 'none' && !(km(v.next_oil_change_km) >= 1 && km(v.next_oil_change_km) <= 2_000_000)) { setProblem('Enter the km at which the next oil change is due.'); return; }
    const permitProblem = permitMissing(car.mode, !!files.ownership_permit);
    if (permitProblem) { setProblem(permitProblem); return; }
    if (tireSizeProblem(v.tire_size)) { setProblem(tireSizeProblem(v.tire_size)!); return; }
    if (car.mode === 'vin' && car.facts?.taken) { setProblem(`This VIN is already in the fleet: ${car.facts.taken.name}.`); return; }
    const n = { ins: toCents(terms.ins!), trk: toCents(terms.trk!), inst: toCents(terms.inst!), fl: toCents(terms.fl!), share: Math.round(Number(terms.share) * 100) };
    if (!sales && [n.ins, n.trk, n.inst, n.fl, n.share].some((x) => !Number.isFinite(x) || x < 0)) { setProblem('Enter every amount of the terms in dollars and cents.'); return; }
    const invoices: Array<Record<string, unknown>> = [];
    const pay = (x: Inv) => (x.action === 'paid' ? { payment: { method: x.method, received_on: x.on_date, reference: x.reference || undefined, amount_cents: x.paid ? toCents(x.paid) : undefined, note: x.method === 'other' ? x.reference : undefined } } : {});
    if (fl.on) invoices.push(fl.action === 'none' ? { type: 'first_last', action: 'none' } : { type: 'first_last', amount_cents: toCents(fl.amount), action: fl.action, ...pay(fl) });
    if (!sales && reg.on) {
      if (!(toCents(reg.amount) > 0)) { setProblem('Enter the registration fee.'); return; }
      invoices.push({ type: 'registration', amount_cents: toCents(reg.amount), hst: reg.hst, action: reg.action, title: 'Registration fee', ...pay(reg) });
    }
    if (isFleet && !tier) { setProblem("Choose the car's tier: Regular or Troubled. It is set once and does not change."); return; }
    if (isFleet && transfer.registered_to !== 'corporation' && (!transfer.name.trim() || !transfer.address.trim() || !transfer.date)) { setProblem('Enter the name and address on the ownership now, and the transfer or sale date.'); return; }
    if (isFleet) invoices.length = 0; // the supplier pays no fees
    const payload = {
      ...(isFleet ? { fleet: { tier, delivered_on: delivered, transfer: transfer.registered_to === 'corporation' ? { registered_to: 'corporation' } : transfer } } : {}),
      owner_id: isNew ? undefined : owner!.id,
      owner: isNew ? { ...o, ...(isFleetRoute ? { route: 'fleet_supplier' } : { route: undefined }), email: (o.email ?? '').trim().toLowerCase(), first_name: (o.legal_name ?? '').trim().split(/\s+/)[0] } : undefined,
      vehicle: { ...v, ...vinPayload(car), plate: car.mode === 'plate' ? car.plate.toUpperCase().replace(/\s/g, '') : v.plate || undefined,
        odometer_km: v.odometer_km ? km(v.odometer_km) : undefined, next_oil_change_km: v.next_oil_change_km ? km(v.next_oil_change_km) : undefined, title_brand_clear: true },
      sourced: sales || sourced, signing: 'email',
      ...(sales ? { as_sales: true } : isFleet ? { plan: { invoices: [] } } : { plan: { terms: { management_mode: v.management_mode, insurance_fee_cents: n.ins, tracker_fee_cents: n.trk, revenue_share_bps: n.share, install_fee_cents: n.inst, first_last_cents: n.fl }, invoices } })
    };
    const picked: Record<string, PickedFile | null> = {};
    for (const [k, f] of Object.entries(files)) if (f) picked[`doc_${k}`] = f;
    void a.fn('staffAddOwnerCar', { fields: { payload: JSON.stringify(payload) }, files: picked });
  };
  if (a.res?.ok) {
    const r = a.res.data;
    return (
      <View testID="addcar-done" style={{ gap: space.sm }}>
        <Notice tone="ok" title={r.approved ? 'The car is set up' : 'Sent to an Admin to approve'}>{`Application ${r.application_number}${r.docs ? `, ${r.docs} document${r.docs === 1 ? '' : 's'} filed` : ''}. ${r.approved ? (r.note ?? '') : 'An Admin checks the terms and first invoices you entered, then approves; the owner gets one email then.'}`}</Notice>
        {base === '/admin' ? <Button label="Open the application" onPress={() => ctx.open(`/admin/applications/${r.application_id}`)} /> : null}
        {base === '/admin' ? <Button variant="outline" label="Open the owner" onPress={() => ctx.open(`/admin/owners/${r.owner_id}`)} /> : null}
        {sales ? <Button label="Back to My sales" onPress={() => ctx.open('/staff/my-sales')} testID="addcar-my-sales" />
          : <Button variant="outline" label="Add another car for this owner" onPress={() => ctx.open(`${base}/owners/add-car?owner=${r.owner_id}`)} testID="addcar-another" />}
      </View>
    );
  }
  const termFields: Array<[string, string]> = [['ins', 'Insurance Fee a month ($)'], ['trk', 'Tracker Fee a month ($)'], ['share', 'Management fee (Revenue Share, %)'], ['inst', 'Install Fee ($)'], ['fl', 'First and last month amount ($)']];
  return (
    <View testID="addcar" style={{ gap: space.lg }}>
      <Sheet>
        <H3>1. The owner</H3>
        {owner && !isNew ? (
          <View testID="addcar-owner" style={{ gap: space.xs }}>
            <Text style={[type.body, { color: color.ink }]}><Text style={{ fontWeight: '700' }}>{owner.legal_name}</Text>{owner.email ? ` · ${owner.email}` : ''}{owner.phone ? ` · ${owner.phone}` : ''}</Text>
            <Button variant="outline" label="Change" onPress={() => { setOwner(null); setHits([]); }} />
          </View>
        ) : (<>
          {!sales ? <Pick label="Owner" value={isNew ? 'new' : 'find'} onChange={(x) => setIsNew(x === 'new')} options={[['find', 'An owner on file'], ['new', 'New owner']]} testID="addcar-new-owner" /> : null}
          {!isNew ? (
            <View style={{ gap: space.sm }}>
              <Field label="Name, email or phone" value={q} onChangeText={setQ} placeholder="Name, email or phone" returnKeyType="search" onSubmitEditing={search} testID="addcar-search" />
              <Button variant="outline" label="Find" onPress={search} />
              {hits.length > 0 ? <View testID="addcar-hits" style={{ gap: space.xs }}>{hits.map((h) => (
                <View key={h.id}>
                  <Button variant="outline" label={h.legal_name} onPress={() => setOwner(h)} />
                  <Small>{[h.email, h.phone, `${h.cars ?? 0} car${h.cars === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</Small>
                </View>))}</View> : null}
            </View>
          ) : (
            <View style={{ gap: space.xs }}>
              <Pick label="Owner type" value={o.owner_type!} onChange={(x) => setO({ ...o, owner_type: x, ...(x === 'individual' ? { route: '' } : {}) })} options={[['individual', 'An individual'], ['corporation', 'A corporation']]} />
              {o.owner_type === 'corporation' ? <Pick label="Route" value={o.route ?? ''} onChange={(x) => setO({ ...o, route: x })} options={[['', 'Enrol the cars (the standard terms)'], ['fleet_supplier', 'Fleet supplier: leases the cars to CarmaCars']]} testID="addcar-route"
                help={isFleetRoute ? "The default lease terms and Upkeep Table are set at once (Program settings). No fees; each car's ServiceOntario forms are filled in at once; he signs in the owner portal only." : undefined} /> : null}
              {field('legal_name', 'Full legal name', { req: true, obj: 'o' })}
              {o.owner_type === 'corporation' ? field('corporation_name', 'Corporation name', { req: true, obj: 'o' }) : null}
              {field('email', 'Email', { req: true, obj: 'o', mode: 'email-address', hint: 'The set-up email goes here, with the invitation to choose a password.' })}
              {field('phone', 'Phone', { req: true, obj: 'o', mode: 'phone-pad' })}
              <AddressLookup idp="addcar-oaddr" onParts={(pp) => setO((x) => ({ ...x, ...(pp.street ? { address_line1: pp.street } : {}), ...(pp.unit ? { address_line2: pp.unit } : {}), ...(pp.city ? { city: pp.city } : {}), ...(pp.province ? { province: pp.province } : {}), ...(pp.postal_code ? { postal_code: pp.postal_code } : {}) }))} />
              {field('address_line1', 'Street address', { obj: 'o' })}{field('address_line2', 'Unit', { obj: 'o' })}{field('city', 'City', { obj: 'o' })}{field('postal_code', 'Postal code', { obj: 'o' })}
            </View>)}
        </>)}
      </Sheet>

      <Sheet>
        <H3>2. The car</H3>
        <PermitScan prefix="addcar-permit" onRead={permitRead} />
        <VinEntry value={car} onChange={setCar} prefix="addcar" allowNone err={a.err('vin')} onOpenCar={base === '/admin' ? (id) => ctx.open(`/admin/vehicles/${id}`) : undefined} />
        <ColourSwatches value={car.colour} onChange={(c) => setCar((x) => ({ ...x, colour: c }))} prefix="addcar" legend="Colour (optional)" hint="Not in the VIN. Leave it empty and it is read from the cover photo once there is one." />
        {car.mode === 'vin' ? field('plate', 'Plate') : null}
        {field('odometer_km', 'Odometer (km)', { mode: 'number-pad', req: car.mode !== 'none' })}
        {field('next_oil_change_km', 'Next oil change due (km)', { mode: 'number-pad', req: car.mode !== 'none', hint: 'On the oil change sticker on the windshield.' })}
        {/* REQ-892 (6415, 7151): the tires on the car now, asked when it is added */}
        {field('tire_size', 'Tire size', { hint: 'On the side of the tire, for example 225/45R17.' })}
        <Pick label="Tires on the car now" value={v.tire_season ?? ''} onChange={(x) => setV({ ...v, tire_season: x })} options={[['', 'Not sure yet'], ...TIRE_SEASONS.map(([k, l]) => [k, l] as [string, string])]} testID="addcar-tire-season" />
        {field('current_insurer', 'Current insurer')}
        {field('permit_number', 'Ontario permit number')}
        <WhenField label="Plate sticker expires (optional)" mode="date" value={v.sticker_expires_on ?? ''} onChange={(x) => setV({ ...v, sticker_expires_on: x })} testID="addcar-sticker_expires_on" />
        <Small>Fleet gets a task 30 and 7 days before.</Small>
        {!isFleet ? <>
          <Pick label="It is" value={v.title_status!} onChange={(x) => setV({ ...v, title_status: x })} options={[['owned_outright', 'Owned outright'], ['financed', 'Financed'], ['leased', 'Leased']]} testID="addcar-title_status" />
          {v.title_status !== 'owned_outright' ? field('finance_party_name', v.title_status === 'leased' ? 'Lease company' : 'Lender', { req: true }) : null}
          {v.title_status === 'leased' ? <View testID="addcar-leased-warning"><Notice tone="warn" title="Leased car">{LEASED_NOT_ADVISED}</Notice></View> : null}
          <Pick label="How it is rented" value={v.management_mode!} onChange={(x) => setV({ ...v, management_mode: x })} options={[['managed', 'Managed'], ['self_managed', 'Self-Managed'], ['turo_only', 'Turo-Only']]} />
        </> : null}
        <Field label="Notes (optional)" value={v.notes ?? ''} onChangeText={(t) => setV({ ...v, notes: t })} multiline maxLength={4000} testID="addcar-notes" help="For staff: what the owner said, what is still to come. Shown on the car page." />
        <Small>Photos are optional: the listing shows sample photos until real ones are added on the car's listing.</Small>
        <Text style={type.label}>Documents</Text>
        {DOCS.filter(([k]) => (k !== 'finance_party_permission' || v.title_status !== 'owned_outright') && (!isFleet || k === 'ownership_permit')).map(([k, l, h]) => (
          <FileField key={k} label={k === 'ownership_permit' ? l : `${l} (optional)`} hint={k === 'ownership_permit' && permitPhoto ? 'The permit photo you read is attached. Choose a file to replace it.' : h} pdf="both" value={files[k] ?? null}
            onChange={(f) => { setFiles({ ...files, [k]: f }); if (k === 'ownership_permit') setPermitPhoto(false); }} error={a.err(`doc_${k}`)} testID={`addcar-doc-${k}`} />))}
      </Sheet>

      {!sales && !isFleet ? <Sheet>
        <H3>3. Terms and first invoice</H3>
        {!facts.admin ? <Small>An Admin checks these and approves; they are your proposal.</Small> : null}
        {v.management_mode !== 'turo_only' ? <>
          {termFields.map(([k, l]) => (
            <Field key={k} label={l} value={terms[k] ?? ''} keyboardType="decimal-pad" testID={`addcar-terms-${k}`}
              onChangeText={(val) => { const nt = { ...terms, [k]: val }; if (k === 'ins' && terms.fl === dollars(toCents(terms.ins!) * 2)) nt.fl = dollars(toCents(val) * 2); setTerms(nt); if (k === 'fl' || nt.fl !== terms.fl) setFl({ ...fl, amount: nt.fl! }); }} />))}
          {owner && facts.terms ? <Small>{`Filled in from ${Object.values(facts.terms.sources).includes('owner') ? "this owner's terms" : Object.values(facts.terms.sources).includes('other_car') ? "this owner's other car" : 'the standard grid'}.`}</Small> : null}
          <InvoiceChoice label="First and last month" v={fl} hstBps={facts.hst_bps} testId="addcar-inv-first-last" allowNone noHst={!facts.insurance_fee_hst} set={(x) => { setFl(x); if (x.action !== 'none') setTerms({ ...terms, fl: x.amount }); }} />
          <InvoiceChoice label="Registration fee" v={reg} hstBps={facts.hst_bps} testId="addcar-inv-registration" noHst={!facts.insurance_fee_hst} set={setReg} />
          {fl.on && facts.insurance_fee_hst ? <Small>{`First and last total with HST: ${dollarsText(toCents(fl.amount) + Math.round(toCents(fl.amount) * facts.hst_bps / 10000))}.`}</Small> : null}
        </> : null}
      </Sheet> : null}

      {isFleet ? <Sheet testID="addcar-fleet">
        <H3>Fleet lease: the car's tier</H3>
        <Small>{`This owner leases cars to CarmaCars. The tier is required and set once: it does not change later. The supplier pays no fees, so no invoice is made for this car.${facts.admin ? '' : ' An Admin approves the car; it goes on the lease then.'}`}</Small>
        <Pick label="Tier" value={tier} onChange={(x) => setTier(x as 'regular' | 'troubled')} options={[['regular', `Regular${fleet ? `, ${moneyText(fleet.regular_cents)} a month` : ''}`], ['troubled', `Troubled (needs work)${fleet ? `, ${moneyText(fleet.troubled_cents)} a month` : ''}`]]} testID="addcar-tier" />
        <Pick label="Registered to now" value={transfer.registered_to} onChange={(x) => setTransfer({ ...transfer, registered_to: x })} testID="addcar-registered-to"
          options={[['corporation', "The supplier's corporation (the lease forms only)"], ['officer', 'An officer personally (moving it into the corporation)'], ['seller', 'A seller (the corporation is buying it)']]} help="The ServiceOntario forms the car needs are filled in at once." />
        {transfer.registered_to !== 'corporation' ? <>
          <Field label="Name on the ownership now" value={transfer.name} onChangeText={(t) => setTransfer({ ...transfer, name: t })} testID="addcar-transfer-name" />
          <Field label="Address on the ownership" value={transfer.address} onChangeText={(t) => setTransfer({ ...transfer, address: t })} testID="addcar-transfer-address" />
          <WhenField label={transfer.registered_to === 'seller' ? 'Sale date' : 'Transfer date'} mode="date" value={transfer.date} onChange={(x) => setTransfer({ ...transfer, date: x })} testID="addcar-transfer-date" />
        </> : null}
        <WhenField label="Delivered on" mode="date" value={delivered} onChange={setDelivered} testID="addcar-delivered" />
      </Sheet> : null}

      <Sheet>
        <H3>{sales ? '3. Signing' : '4. Who sourced the owner, and signing'}</H3>
        {sales ? <View testID="addcar-sourced-you"><Small>Sourced by you. Only an Admin can change it.</Small></View>
          : <Pick label="Who sourced the owner" value={sourced ? 'me' : 'company'} onChange={(x) => setSourced(x === 'me')} options={[['company', 'Entered for CarmaCars'], ['me', 'I sourced this owner']]} testID="addcar-sourced" />}
        <Pick label="How the owner signs" value="email" onChange={() => undefined} options={[['email', 'Email the owner to review and sign (one email)']]} />
        <View testID="addcar-portal-only"><Small>{`${isFleet ? 'A fleet supplier' : 'The owner'} signs in the owner portal only (the e-signature with its audit trail).`}</Small></View>
      </Sheet>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      {a.res && !a.res.ok ? <View testID="addcar-error"><Problem res={a.res} /></View> : null}
      <Appear><Button label={a.pending ? 'Saving' : facts.admin ? 'Add the car and set it up' : 'Add the car and send to an Admin'} busy={a.pending} onPress={submit} testID="addcar-submit" /></Appear>
    </View>
  );
};
