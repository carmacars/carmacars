'use client';
import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from '@/components/Link';
import { Field } from '@/features/forms/Field';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { DateInput } from '@/components/DateInput';
import { VinScan } from '@/features/vin/VinScan';
import { Turnstile } from '@/features/forms/Turnstile';
import { useForm } from '@/features/forms/useForm';
import { partnerInviteSchema, type ActionResult } from '@/features/forms/schemas';
import { useAct } from '@/features/portal/useAct';
import { claimPartnerInvite, partnerAgreementFile, partnerAvailability, partnerBlock, partnerCarAdd, partnerCarsImport, partnerFileRemove, partnerPolicy, partnerPrice, partnerPriceWithdraw, partnerUnblock, partnerVinList } from '@/server/actions/partner-portal';
import { PARTNER_PORTAL } from './rules';

// REQ-989 (6433): the partner portal's forms. One file for the web; the app has its own screens on the same routes.
const Alert = ({ r }: { r: ActionResult<unknown> | null | undefined }) =>
  r && !r.ok ? <p className="alert alert--error" role="alert"><span>{r.message}</span></p> : null;
const input = (id: string, name: string, label: string, o: { type?: string; optional?: boolean; hint?: string; dv?: string; mode?: 'decimal' | 'numeric'; error?: string } = {}) => (
  <Field id={id} label={label} optional={o.optional} hint={o.hint} error={o.error}>
    {o.type === 'date' ? <DateInput type="date" className="input" id={id} name={name} defaultValue={o.dv} />
      : <input className="input" id={id} name={name} type={o.type ?? 'text'} defaultValue={o.dv} inputMode={o.mode} aria-invalid={!!o.error || undefined} />}
  </Field>
);

/** Sends a form and keeps what was typed when it is refused (a form's own action empties every field); a sent form is emptied. */
function useSendForm<T>(action: (prev: unknown, fd: FormData) => Promise<ActionResult<T>>, keep = false) {
  const { pending, res, run, err } = useAct<T>();
  const submit = (ev: FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const form = ev.currentTarget; const fd = new FormData(form);
    run(() => action(null, fd), (r) => { if (!r.ok) requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); else if (!keep) form.reset(); });
  };
  return { state: res, submit, pending, err };
}

/** The invite page form: the company, the person and how to reach them. A sign-in invitation is then emailed. */
export function InviteClaimForm({ token, business, email, lead, bad }: { token: string; business: string | null; email: string | null; lead?: string; bad?: string }) {
  const { state, run, pending, errors: e, clear } = useForm(partnerInviteSchema, claimPartnerInvite.bind(null, token));
  if (state?.ok) {
    const to = (state.data as { email: string }).email;
    return <div className="stack" tabIndex={-1} ref={(el) => el?.focus()} data-testid="partner-invite-done"><p className="d3">You are registered.</p>
      <p>We emailed a sign-in link to {to}. Open it to set your password and reach your partner portal.</p></div>;
  }
  // after registering, the page reads the link as used: the words above stay, this form holds them
  if (bad) return <p className="muted" data-testid="partner-invite-bad">{bad}</p>;
  const f = (name: string, label: string, type = 'text', dv?: string, auto?: string, optional = false) => (
    <Field float id={`pi-${name}`} label={label} optional={optional} error={e[name]}>
      <input className="input" placeholder=" " id={`pi-${name}`} name={name} type={type} defaultValue={dv} autoComplete={auto} aria-invalid={!!e[name] || undefined} onInput={() => clear(name)} />
    </Field>
  );
  return (
    <form className="stack-lg" onSubmit={run} noValidate data-testid="partner-invite-claim">
      {lead && <p className="muted" data-testid="partner-invite-lead">{lead}</p>}
      {state && !state.ok && state.code !== 'invalid' && <p className="alert alert--error" role="alert"><span>{state.message}</span></p>}
      {f('business_name', 'Company name', 'text', business ?? '', 'organization', !!business)}
      <div className="field-row">{f('contact_name', 'Your name', 'text', '', 'name')}{f('phone', 'Phone', 'tel', '', 'tel')}</div>
      {f('email', 'Email for signing in', 'email', email ?? '', 'email')}
      <Turnstile action="partner_invite" />
      <button className="btn btn--primary btn--lg" type="submit" disabled={pending} data-testid="partner-invite-claim-submit">{pending ? 'Registering' : 'Register'}</button>
    </form>
  );
}

/** One car (plate or VIN, year, make, model, colour, prices). */
export function CarAddForm() {
  const { state, submit, pending, err } = useSendForm(partnerCarAdd);
  const vin = useRef<HTMLInputElement>(null);
  if (state?.ok) return <div className="stack" data-testid="partner-car-added"><p className="d4">{state.data.name} is added.</p><p className="muted">We review it, add the photos with you and tell you when it is listed.</p>
    <p className="row"><button type="button" className="btn btn--ghost btn--sm" onClick={() => window.location.reload()}>Add another car</button><Link prefetch={false} className="btn btn--quiet btn--sm" href="/owner/partner">Back to your cars</Link></p></div>;
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-car-add">
      <Alert r={state} />
      <div className="field-row">{input('pc-plate', 'plate', 'Plate', { optional: true, error: err('plate') })}
        {/* REQ-194: the VIN by camera or photo, as on every VIN field */}
        <Field id="pc-vin" label="VIN" optional info="vin"><input ref={vin} className="input vin-input" id="pc-vin" name="vin" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={24} />
          <VinScan prefix="pc" compact onVin={(v) => { if (vin.current) vin.current.value = v; }} /></Field></div>
      <div className="field-row">{input('pc-year', 'year', 'Year', { mode: 'numeric', error: err('year') })}{input('pc-make', 'make', 'Make', { error: err('make') })}{input('pc-model', 'model', 'Model', { error: err('model') })}</div>
      {input('pc-colour', 'colour', 'Colour', { optional: true })}
      <div className="field-row">{input('pc-daily', 'daily', 'Your price a day ($)', { mode: 'decimal', error: err('daily') })}{input('pc-3', 'three_day', 'A day for 3 days or more ($)', { optional: true, mode: 'decimal', error: err('three_day') })}{input('pc-7', 'weekly', 'A day for a week or more ($)', { optional: true, mode: 'decimal', error: err('weekly') })}</div>
      <Field id="pc-note" label="Anything we should know" optional><textarea className="textarea" id="pc-note" name="note" /></Field>
      <div className="row"><button className="btn btn--primary" type="submit" disabled={pending}>{pending ? 'Adding' : PARTNER_PORTAL.addCar}</button></div>
    </form>
  );
}

/** A spreadsheet of cars; each row's result is listed. */
export function CsvImportForm() {
  const { state, submit, pending } = useSendForm(partnerCarsImport);
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-cars-import">
      <p className="small muted">{PARTNER_PORTAL.csvHelp}</p>
      <Alert r={state} />
      <Field id="pc-file" label="CSV file"><input className="input" id="pc-file" name="file" type="file" accept=".csv,text/csv" /></Field>
      <div className="row"><button className="btn btn--ghost" type="submit" disabled={pending}>{pending ? 'Reading' : 'Add the cars from the file'}</button></div>
      {state?.ok && <div className="stack-sm" data-testid="partner-cars-import-result"><p role="status">{state.data.added} added{state.data.rows.some((r) => !r.ok) ? `, ${state.data.rows.filter((r) => !r.ok).length} not added` : ''}.</p>
        <ul className="adm-list">{state.data.rows.filter((r) => !r.ok).map((r) => <li key={r.row}>Row {r.row}: {r.error}</li>)}</ul></div>}
    </form>
  );
}

/** Ask for a new price on one car; withdraw a pending request. */
export function PriceForm({ vehicleId, pendingId }: { vehicleId: string; pendingId?: string | null }) {
  const router = useRouter();
  const { pending, res, run, err } = useAct();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ daily: '', three_day: '', weekly: '', note: '' });
  if (pendingId) return <button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => run(() => partnerPriceWithdraw(pendingId), (r) => r.ok && router.refresh())}>Withdraw the request</button>;
  if (!open) return <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(true)} data-testid="partner-price-open">Ask for a new price</button>;
  const set = (k: keyof typeof v) => (ev: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: ev.target.value });
  return (
    <form className="stack-sm" onSubmit={(ev) => { ev.preventDefault(); run(() => partnerPrice(vehicleId, v), (r) => { if (r.ok) { setOpen(false); router.refresh(); } }); }} data-testid="partner-price-form">
      <Alert r={res} />
      <div className="field-row">
        <Field id={`pp-d-${vehicleId}`} label="A day ($)" error={err('daily')}><input className="input" id={`pp-d-${vehicleId}`} inputMode="decimal" aria-invalid={!!err('daily') || undefined} value={v.daily} onChange={set('daily')} /></Field>
        <Field id={`pp-3-${vehicleId}`} label="3 days or more ($)" optional error={err('three_day')}><input className="input" id={`pp-3-${vehicleId}`} inputMode="decimal" aria-invalid={!!err('three_day') || undefined} value={v.three_day} onChange={set('three_day')} /></Field>
        <Field id={`pp-7-${vehicleId}`} label="A week or more ($)" optional error={err('weekly')}><input className="input" id={`pp-7-${vehicleId}`} inputMode="decimal" aria-invalid={!!err('weekly') || undefined} value={v.weekly} onChange={set('weekly')} /></Field>
      </div>
      <Field id={`pp-n-${vehicleId}`} label="Why" optional><input className="input" id={`pp-n-${vehicleId}`} value={v.note} onChange={set('note')} /></Field>
      <p className="small muted">{PARTNER_PORTAL.priceNote}</p>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Sending' : 'Send to CarmaCars'}</button>
        <button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(false)}>Cancel</button></div>
    </form>
  );
}

/** Block days on one of the partner's cars. */
export function BlockForm({ cars }: { cars: Array<{ id: string; name: string }> }) {
  const router = useRouter();
  const { pending, res, run } = useAct();
  const [v, setV] = useState({ vehicle_id: cars[0]?.id ?? '', starts_on: '', ends_on: '', note: '' });
  if (!cars.length) return <p className="muted">No approved car yet.</p>;
  return (
    <form className="stack-sm" onSubmit={(ev) => { ev.preventDefault(); run(() => partnerBlock(v), (r) => { if (r.ok) { setV({ ...v, starts_on: '', ends_on: '', note: '' }); router.refresh(); } }); }} data-testid="partner-block-form">
      <Alert r={res} />
      <CarPicker plain id="pb-car" label="Car" cars={cars.map((c) => ({ id: c.id, label: c.name }))} value={v.vehicle_id} onChange={(id) => setV({ ...v, vehicle_id: id })} placeholder="Choose the car" required />
      <div className="field-row">
        <Field id="pb-from" label="First day"><DateInput type="date" className="input" id="pb-from" value={v.starts_on} onChange={(e) => setV({ ...v, starts_on: e.target.value })} /></Field>
        <Field id="pb-to" label="Last day"><DateInput type="date" className="input" id="pb-to" value={v.ends_on} onChange={(e) => setV({ ...v, ends_on: e.target.value })} /></Field>
      </div>
      <Field id="pb-note" label="Why" optional><input className="input" id="pb-note" value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      <p className="small muted">{PARTNER_PORTAL.blockNote}</p>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Blocking' : 'Block these days'}</button></div>
    </form>
  );
}

export function UnblockButton({ id }: { id: string }) {
  const router = useRouter();
  const { pending, res, run } = useAct();
  return <span className="row"><Alert r={res} /><button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => run(() => partnerUnblock(id), (r) => r.ok && router.refresh())}>Free these days</button></span>;
}

/** A policy with its certificate: for every car, or for one car. */
export function PolicyForm({ cars }: { cars: Array<{ id: string; name: string }> }) {
  const { state, submit, pending, err } = useSendForm(partnerPolicy);
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-policy-form">
      <Alert r={state} />
      {state?.ok && <p className="alert alert--success" role="status"><span>Sent. We verify it and tell you.</span></p>}
      <CarPicker plain id="po-car" label="Covers" name="vehicle_id" cars={cars.map((c) => ({ id: c.id, label: c.name }))} placeholder="Every car of mine" />
      <div className="field-row">{input('po-ins', 'insurer', 'Insurer')}{input('po-num', 'policy_number', 'Policy number')}</div>
      {input('po-holder', 'holder', 'Policy holder')}
      <div className="field-row">{input('po-from', 'starts_on', 'Starts', { type: 'date', optional: true })}{input('po-to', 'ends_on', 'Ends', { type: 'date' })}</div>
      {input('po-cov', 'coverage', 'What it covers', { optional: true })}
      <div className="field-row">{input('po-lim', 'liability_limit', 'Liability limit ($)', { optional: true, mode: 'decimal', error: err('liability_limit') })}{input('po-ded', 'deductible', 'Deductible ($)', { optional: true, mode: 'decimal', error: err('deductible') })}</div>
      <label className="check"><input type="checkbox" name="covers_renters" /> <span>It covers our renters as drivers</span></label>
      <Field id="po-cert" label="Certificate (PDF, JPEG or PNG)"><input className="input" id="po-cert" name="certificate" type="file" accept="application/pdf,image/jpeg,image/png" /></Field>
      <p className="small muted">{PARTNER_PORTAL.policyNote}</p>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Sending' : 'Send the policy'}</button></div>
    </form>
  );
}

export const AVAILABILITY_WAYS: Array<[string, string, string]> = [
  ['calendar', 'An online calendar', 'Send us the calendar link'],
  ['spreadsheet', 'A spreadsheet', 'Send us the sheet link'],
  ['fleet_software', 'Fleet or rental software', 'Name the software'],
  ['phone', 'We keep it in our heads: call or text us', 'The number to call or text'],
  ['email', 'We answer by email', 'The email to ask'],
  ['none', 'We do not track it', '']];
export const availabilityWords = (m: string | null | undefined) => AVAILABILITY_WAYS.find((w) => w[0] === m)?.[1] ?? 'Not told yet';

/** REQ-1236: one way to keep track of availability, and where to find it. */
export function AvailabilityWayForm({ method, detail }: { method: string | null; detail: string | null }) {
  const { state, submit, pending } = useSendForm(partnerAvailability, true);
  const [m, setM] = useState(method ?? 'calendar');
  const hint = AVAILABILITY_WAYS.find((w) => w[0] === m)?.[2] ?? '';
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-availability-way">
      <Alert r={state} />
      {state?.ok && <p className="alert alert--success" role="status"><span>Saved.</span></p>}
      <Field id="pw-method" label="How do you keep track of which cars are free?"><select className="select" id="pw-method" name="method" value={m} onChange={(e) => setM(e.target.value)}>
        {AVAILABILITY_WAYS.map((w) => <option key={w[0]} value={w[0]}>{w[1]}</option>)}</select></Field>
      {m !== 'none' && input('pw-detail', 'detail', hint, { dv: detail ?? '', optional: m === 'phone' || m === 'email' })}
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Saving' : 'Save'}</button></div>
    </form>
  );
}

/** REQ-1236: a rental agreement file. */
export function AgreementFileForm() {
  const { state, submit, pending } = useSendForm(partnerAgreementFile);
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-agreement-file">
      <Alert r={state} />
      {state?.ok && <p className="alert alert--success" role="status"><span>Sent. Thank you.</span></p>}
      {input('pa-title', 'title', 'Name of the agreement', { optional: true })}
      <Field id="pa-file" label="File (PDF, JPEG or PNG)"><input className="input" id="pa-file" name="file" type="file" accept="application/pdf,image/jpeg,image/png" /></Field>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Sending' : 'Send the agreement'}</button></div>
    </form>
  );
}

/** REQ-1236: the VIN list, pasted or as a CSV or text file. A new list replaces the old one. */
export function VinListForm() {
  const { state, submit, pending } = useSendForm(partnerVinList);
  return (
    <form className="stack" onSubmit={submit} noValidate data-testid="partner-vin-list">
      <Alert r={state} />
      {state?.ok && <p className="alert alert--success" role="status"><span>{state.data.saved} VIN{state.data.saved === 1 ? '' : 's'} saved. This is now your list.</span></p>}
      {state?.ok && state.data.skipped.length > 0 && <p className="alert alert--warn" role="note" data-testid="partner-vin-skipped"><span>Not a VIN, left out: {state.data.skipped.slice(0, 5).join(', ')}{state.data.skipped.length > 5 ? ` and ${state.data.skipped.length - 5} more` : ''}.</span></p>}
      <Field id="pv-vins" label="VINs, one for each car" optional><textarea className="textarea" id="pv-vins" name="vins" rows={4} /></Field>
      <Field id="pv-file" label="Or a CSV or text file" optional><input className="input" id="pv-file" name="file" type="file" accept=".csv,.txt,text/csv,text/plain" /></Field>
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending}>{pending ? 'Saving' : 'Save the list'}</button></div>
    </form>
  );
}

export function FileRemoveButton({ id }: { id: string }) {
  const router = useRouter();
  const { pending, res, run } = useAct();
  return <span className="row"><Alert r={res} /><button type="button" className="btn btn--quiet btn--sm" disabled={pending} onClick={() => run(() => partnerFileRemove(id), (r) => r.ok && router.refresh())}>Remove</button></span>;
}
