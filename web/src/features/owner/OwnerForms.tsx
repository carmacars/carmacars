'use client';
import { ProblemMsg } from '@/components/ui/Alerts';
import { useState } from 'react';
import { AddressFields } from '@/features/forms/AddressFields';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { useAct } from '@/features/portal/useAct';
import { addOwnerPlate, adminSavePayoutAccount, bookOwnCar, giveExitNotice, requestBuyout, saveOwnerProfile, submitPayoutAccount, type OwnerProfileInput, type PayoutInput } from '@/server/actions/owner';
import { TypedInput } from '@/components/DateInput';
import { InfoTip } from '@/components/InfoTip';
import { PAYOUT_FORM } from '@/features/app-words/owner-money';
import { MISSING_DETAILS, OWNER_PROFILE } from '@/features/app-words/owner-account';

// Small owner forms: exit notice, payout details, contact details, booking my own car.
function Input({ id, label, value, set, err, hint, info, ...props }: { id: string; label: string; value: string; set: (v: string) => void; err?: string; hint?: string; info?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  return (
    <div className={`field${err ? ' has-error' : ''}`}>
      {info ? <span className="label-line"><label className="label" htmlFor={id}>{label}</label><InfoTip k={info} topic={label.replace(/\s*\(.*$/, '')} testId={`info-${id}`} /></span> : <label className="label" htmlFor={id}>{label}</label>}
      <TypedInput className="input" id={id} value={value} onChange={(e) => set(e.target.value)} aria-invalid={!!err || undefined} aria-describedby={[hint ? `${id}-hint` : '', `${id}-err`].filter(Boolean).join(' ')} {...props} />
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
      <p className="error" role="alert" id={`${id}-err`}>{err ?? ''}</p>
    </div>
  );
}
// the browser's clock is the owner's: a datetime-local value becomes an instant here, not on the server
const iso = (s: string) => { const d = new Date(s); return s && !isNaN(d.getTime()) ? d.toISOString() : ''; };

/** REQ-172 (5322): the exit terms in force (Program settings), from ops_read owner_buyouts. */
export interface ExitTerms { exit_notice_months: number; free_retransfer_months: number; buyout_premium_bps: number;
  /** REQ-178 (5322): this owner's notice: 2 months on the new agreement, 30 days until they accept it, a fleet lease car its lease notice */
  exit_notice?: { basis: 'fleet_lease' | 'new_agreement' | 'old_agreement'; text: string; ends_on: string } }
const noticeText = (t: ExitTerms) => t.exit_notice?.text ?? monthsText(t.exit_notice_months);
const monthsText = (n: number) => `${n} month${n === 1 ? '' : 's'}`;

export function ExitNoticeForm({ vehicleId, terms }: { vehicleId: string; terms: ExitTerms }) {
  const router = useRouter();
  const a = useAct<{ exit_date: string; retransfer_fees_paid_by: string }>();
  const [reason, setReason] = useState('');
  const [to, setTo] = useState('');
  const [ok, setOk] = useState(false);
  const [open, setOpen] = useState(false);
  if (!open) return (
    <div className="stack">
      <p /* density-allow: exit and buyout terms the owner must read */ className="small">{noticeText(terms)}&apos; notice, on this vehicle only. The Exit Date is the end of the notice or, if later, the end of a rental in progress. Under {monthsText(terms.free_retransfer_months)} on our fleet policy you pay the transfer-back registry fees; after {monthsText(terms.free_retransfer_months)} we do. The final month&apos;s Insurance Fee comes from your prepaid last month; any unused part is refunded.</p>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)}>Give notice</button>
    </div>
  );
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => giveExitNotice(vehicleId, reason, to, ok), (r) => { if (r.ok) router.refresh(); }); }} aria-label="Give exit notice">
      <Input id="ow-exit-reason" label="Reason (optional)" value={reason} set={setReason} />
      <Input id="ow-exit-to" label="Return the registration to" value={to} set={setTo} hint="Leave empty for you. Or a person's name and address." />
      <div className={`field${a.err('confirm') ? ' has-error' : ''}`}><label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} aria-describedby="ow-exit-c-err" /><span>I give {noticeText(terms)}&apos; notice to take this vehicle out of the program. My other vehicles are not affected.</span></label><p className="error" role="alert" id="ow-exit-c-err">{a.err('confirm') ?? ''}</p></div>
      <ProblemMsg res={a.res} hideWithFieldErrors />
      {a.res?.ok && <p className="alert alert--ok" role="status"><span>Notice received. Exit Date {a.res.data.exit_date}.</span></p>}
      <button className="btn btn--primary" type="submit" disabled={a.pending}>{a.pending ? 'Sending' : 'Give notice'}</button>
    </form>
  );
}

/** REQ-172 (5322): the owner asks CarmaCars to buy the car: the request starts the notice; the price is the Canadian Black
 *  Book value plus the Buyout Premium. A buyout is CarmaCars' choice; the answer comes by the end of the notice. */
export function BuyoutForm({ vehicleId, terms }: { vehicleId: string; terms: ExitTerms }) {
  const router = useRouter();
  const a = useAct<{ closes_by: string }>();
  const [note, setNote] = useState('');
  const [ok, setOk] = useState(false);
  const [open, setOpen] = useState(false);
  const pct = `${terms.buyout_premium_bps / 100}%`;
  if (!open) return (
    <div className="stack">
      <p /* density-allow: exit and buyout terms the owner must read */ className="small">Want us to buy this car? We can buy it for its Canadian Black Book value plus {pct}, plus any sales tax. Ask with {noticeText(terms)}&apos; notice; we answer by the end of it. Any lender or lease company is paid from the price first.</p>
      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="buyout-open">Ask us to buy it</button>
    </div>
  );
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => requestBuyout(vehicleId, note, ok), (r) => { if (r.ok) router.refresh(); }); }} aria-label="Ask us to buy this car">
      <Input id="ow-buy-note" label="Anything we should know (optional)" value={note} set={setNote} maxLength={500} />
      <div className={`field${a.err('confirm') ? ' has-error' : ''}`}><label className="check"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} aria-describedby="ow-buy-c-err" /><span>I offer to sell this car to CarmaCars for its Canadian Black Book value plus {pct}, with {noticeText(terms)}&apos; notice. The car keeps earning until then.</span></label><p className="error" role="alert" id="ow-buy-c-err">{a.err('confirm') ?? ''}</p></div>
      <ProblemMsg res={a.res} hideWithFieldErrors />
      <div className="row" style={{ gap: 'var(--s-2)', flexWrap: 'wrap' }}>
        <button className="btn btn--primary" type="submit" disabled={a.pending} data-testid="buyout-send">{a.pending ? 'Sending' : 'Send the request'}</button>
        <button className="btn btn--quiet" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

/** REQ-141 (5212): the plate, added once the car is registered (never asked at the application). */
export function OwnerPlateForm({ vehicleId }: { vehicleId: string }) {
  const router = useRouter();
  const a = useAct<{ plate: string }>();
  const [plate, setPlate] = useState('');
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => addOwnerPlate(vehicleId, plate), (r) => { if (r.ok) router.refresh(); }); }} aria-label="Add the plate" data-testid="owner-plate-form">
      <Input id="ow-plate" label="Plate" value={plate} set={(x) => setPlate(x.toUpperCase())} err={a.err('plate')} hint="As on the ownership permit, for example ABCD 123." autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={10} />
      <ProblemMsg res={a.res} hideWithFieldErrors />
      {a.res?.ok && <p className="alert alert--ok" role="status"><span>Plate {a.res.data.plate} added. Thank you.</span></p>}
      <button className="btn btn--primary" type="submit" disabled={a.pending} aria-busy={a.pending || undefined} data-testid="owner-plate-save">{a.pending ? 'Adding' : 'Add the plate'}</button>
    </form>
  );
}

/** The owner's own form, or with ownerId the Admin owner page's (REQ-1262): one form, two doors. */
export function PayoutForm({ ownerId }: { ownerId?: string } = {}) {
  const router = useRouter();
  const a = useAct();
  const [p, setP] = useState<PayoutInput>({ method: 'bank_transfer', account_holder: '', institution_no: '', transit_no: '', account_no: '', e_transfer_email: '' });
  const set = (k: keyof PayoutInput) => (v: string) => setP({ ...p, [k]: v });
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => (ownerId ? adminSavePayoutAccount(ownerId, p) : submitPayoutAccount(p)), (r) => { if (r.ok) { setP({ ...p, account_no: '' }); router.refresh(); } }); }} aria-label={PAYOUT_FORM.label}>
      <div className="seg" role="radiogroup" aria-label={PAYOUT_FORM.how}>
        <label><input type="radio" name="pm" checked={p.method === 'bank_transfer'} onChange={() => setP({ ...p, method: 'bank_transfer' })} />{PAYOUT_FORM.bank}</label>
        <label><input type="radio" name="pm" checked={p.method === 'e_transfer'} onChange={() => setP({ ...p, method: 'e_transfer' })} />{PAYOUT_FORM.etransfer}</label>
      </div>
      {p.method === 'bank_transfer' ? (
        <>
          <Input id="ow-po-holder" label={PAYOUT_FORM.holder} value={p.account_holder ?? ''} set={set('account_holder')} autoComplete="name" />
          <div className="field-row">
            <Input id="ow-po-inst" label={PAYOUT_FORM.institution} value={p.institution_no ?? ''} set={set('institution_no')} err={a.err('institution_no')} inputMode="numeric" maxLength={3} />
            <Input id="ow-po-transit" label={PAYOUT_FORM.transit} value={p.transit_no ?? ''} set={set('transit_no')} err={a.err('transit_no')} inputMode="numeric" maxLength={5} />
          </div>
          <Input id="ow-po-acct" label={PAYOUT_FORM.account} value={p.account_no ?? ''} set={set('account_no')} err={a.err('account_no')} inputMode="numeric" autoComplete="off" hint={PAYOUT_FORM.accountHint} />
        </>
      ) : <Input id="ow-po-email" label={PAYOUT_FORM.email} value={p.e_transfer_email ?? ''} set={set('e_transfer_email')} err={a.err('e_transfer_email')} type="email" autoComplete="email" />}
      <p className="small muted">{p.method === 'e_transfer' ? PAYOUT_FORM.securityEtransfer : PAYOUT_FORM.security}</p>
      <ProblemMsg res={a.res} hideWithFieldErrors />
      {a.res?.ok && <p className="alert alert--ok" role="status"><span className="alert__title">{PAYOUT_FORM.receivedTitle}</span><span>{p.method === 'e_transfer' ? PAYOUT_FORM.receivedEtransfer : PAYOUT_FORM.received}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={a.pending}>{a.pending ? PAYOUT_FORM.saving : PAYOUT_FORM.submit}</button>
    </form>
  );
}

export function OwnerProfileForm({ initial, missing = [] }: { initial: OwnerProfileInput; missing?: string[] }) {
  const router = useRouter();
  const a = useAct();
  const [v, setV] = useState<OwnerProfileInput>(initial);
  const f = (k: keyof OwnerProfileInput, label: string, props: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value'> & { info?: string } = {}) => <Input id={`ow-pr-${k}`} label={label} value={v[k] ?? ''} set={(x) => setV({ ...v, [k]: x })} err={a.err(k)} {...props} />;
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => saveOwnerProfile(v), (r) => { if (r.ok) router.refresh(); }); }} aria-label={OWNER_PROFILE.contactTitle}>
      {f('email', OWNER_PROFILE.email, { type: 'email', autoComplete: 'email' })}
      {f('phone', OWNER_PROFILE.phone, { type: 'tel', autoComplete: 'tel' })}
      <AddressFields idp="ow-pr" value={v as unknown as Record<string, unknown>} onChange={(p) => setV((x) => ({ ...x, ...p }))} keys={{ street: 'address_line1', unit: 'address_line2', city: 'city', province: 'province', postal_code: 'postal_code' }}
        errors={{ address_line1: a.err('address_line1'), city: a.err('city'), province: a.err('province'), postal_code: a.err('postal_code') }} />
      {f('hst_number', OWNER_PROFILE.hst, { placeholder: OWNER_PROFILE.hstPlaceholder, info: 'hst_number' })}
      {missing.length > 0 && <div className="stack" data-testid="owner-missing-details"><p className="pt-note">{OWNER_PROFILE.missing(missing)}</p>
        {missing.filter((m) => MISSING_DETAILS[m]).map((m) => { const k = MISSING_DETAILS[m]!; return <div key={k}>{f(k, m, k === 'date_of_birth' ? { type: 'date', autoComplete: 'bday' } : { autoComplete: 'off' })}</div>; })}
        {missing.some((m) => MISSING_DETAILS[m]) && <p className="small muted">{OWNER_PROFILE.missingOnce}</p>}</div>}
      <ProblemMsg res={a.res} hideWithFieldErrors />
      {a.res?.ok && <p className="alert alert--ok" role="status"><span>{OWNER_PROFILE.saved}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={a.pending}>{a.pending ? OWNER_PROFILE.saving : OWNER_PROFILE.save}</button>
    </form>
  );
}

export function OwnBookingForm({ vehicles, initial }: { vehicles: Array<{ id: string; name: string }>; initial?: string }) {
  const a = useAct<{ bookingNumber: string }>();
  const [v, setV] = useState({ vehicle: initial && vehicles.some((x) => x.id === initial) ? initial : vehicles[0]?.id ?? '', pickup: '', ret: '', note: '' });
  // r48 FE (3195): Who's driving? Me, or someone else (a family member or friend), and the owner's responsibility
  const [who, setWho] = useState<'self' | 'other'>('self');
  const [drv, setDrv] = useState({ full_name: '', email: '', mobile: '', date_of_birth: '' });
  const [ack, setAck] = useState(false);
  if (!vehicles.length) return <p className="small muted">You can book your own car once it is enrolled.</p>;
  return (
    <form className="stack" noValidate onSubmit={(e) => { e.preventDefault(); a.run(() => bookOwnCar(v.vehicle, iso(v.pickup), iso(v.ret), v.note, who, who === 'other' ? drv : undefined, ack)); }} aria-label="Book my own car">
      <div className="field"><label className="label" htmlFor="ow-ob-v">Vehicle</label><select className="select" id="ow-ob-v" value={v.vehicle} onChange={(e) => setV({ ...v, vehicle: e.target.value })}>{vehicles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
      <div className="field-row">
        <Input id="ow-ob-from" label="Pickup" type="datetime-local" value={v.pickup} set={(x) => setV({ ...v, pickup: x })} err={a.err('pickup')} />
        <Input id="ow-ob-to" label="Return" type="datetime-local" value={v.ret} set={(x) => setV({ ...v, ret: x })} err={a.err('ret')} />
      </div>
      <fieldset className="fd-choices" data-testid="own-who"><legend className="label">Who&apos;s driving?</legend>
        <label className="check"><input type="radio" name="ow-ob-who" checked={who === 'self'} onChange={() => setWho('self')} /> <span>Me</span></label>
        <label className="check"><input type="radio" name="ow-ob-who" checked={who === 'other'} onChange={() => setWho('other')} data-testid="own-who-other" /> <span>Someone else (a family member or friend)</span></label>
      </fieldset>
      {who === 'other' && <div className="stack" data-testid="own-driver">
        <Input id="ow-ob-dn" label="Their full name (as on their licence)" value={drv.full_name} set={(x) => setDrv({ ...drv, full_name: x })} err={a.err('driver')} />
        <div className="field-row">
          <Input id="ow-ob-de" label="Their email" type="email" value={drv.email} set={(x) => setDrv({ ...drv, email: x })} />
          <Input id="ow-ob-dp" label="Their phone" type="tel" value={drv.mobile} set={(x) => setDrv({ ...drv, mobile: x })} />
        </div>
        <Input id="ow-ob-dd" label="Their date of birth" type="date" value={drv.date_of_birth} set={(x) => setDrv({ ...drv, date_of_birth: x })} />
        <p className="small muted">They are the main driver: they get their own link to add their licence and a selfie and to sign the rental agreement. The main driver needs an Ontario licence.</p>
      </div>}
      <Input id="ow-ob-note" label="Note (optional)" value={v.note} set={(x) => setV({ ...v, note: x })} />
      <label className="check"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="own-ack" />
        <span>I am responsible for this booking: the deductible ($2,500) and any damage, tickets, tolls and fees during it are billed to me{who === 'other' ? ', even though someone else drives' : ''}.</span></label>
      {a.err('ack') && <p className="error" role="alert">{a.err('ack')}</p>}
      <p className="small muted">No price and no deposit. A renter&apos;s confirmed booking comes first. 30 days at most. {who === 'other' ? 'You and the driver each sign the rental agreement before pickup.' : 'You sign the rental agreement before pickup.'}</p>
      <ProblemMsg res={a.res} hideWithFieldErrors />
      {a.res?.ok && <p className="alert alert--ok" role="status"><span className="alert__title">Requested</span><span>{a.res.data.bookingNumber ? <>Booking {a.res.data.bookingNumber}. Follow it in <Link href="/account">your trips</Link>.</> : 'We confirm it shortly.'}</span></p>}
      <button className="btn btn--primary" type="submit" disabled={a.pending}>{a.pending ? 'Sending' : 'Book my car'}</button>
    </form>
  );
}
