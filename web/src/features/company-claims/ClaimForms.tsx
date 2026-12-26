'use client';
import { scrollOption } from '@/lib/nav/same-page';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { sendEach } from '@/features/uploads/outbox';
import { claimItem, moneyDo } from '@/server/actions/money-edits';
import { DateInput } from '@/components/DateInput';
import { KINDS, STATUSES } from './lists';

// REQ-978 (the co-owner doc 2 edit 26): open or change a company claim, and add a line to it (an estimate, a repair invoice, a
// receipt, another cost, money recovered from the renter, the insurer or the owner, a photo, a note) with its file.
const ITEMS: Array<[string, string]> = [['estimate', 'Estimate'], ['invoice', 'Repair invoice (we paid)'], ['receipt', 'Receipt (we paid)'], ['cost', 'Other cost (we paid)'], ['recovery', 'Money recovered'], ['photo', 'Photo'], ['note', 'Note']];
const cents = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };
export interface ClaimIn { id?: string; claim_number?: string; vehicle_id?: string; occurred_on?: string; kind?: string; description?: string; status?: string; handler_id?: string | null;
  booking_number?: string | null; insurer_claim_number?: string | null; insurer_ref?: string | null; expected_recovery_cents?: number | null; recover_from?: string | null }

export function ClaimForm({ c, cars, staff, base }: { c?: ClaimIn; cars: Array<{ id: string; name: string }>; staff: Array<{ id: string; name: string }>; base: string }) {
  const router = useRouter();
  const [f, setF] = useState({ vehicle_id: c?.vehicle_id ?? '', occurred_on: c?.occurred_on ?? '', kind: c?.kind ?? 'repair', description: c?.description ?? '', status: c?.status ?? 'open',
    handler_id: c?.handler_id ?? '', booking: c?.booking_number ?? '', insurer_claim: c?.insurer_claim_number ?? '', insurer_ref: c?.insurer_ref ?? '',
    expected: c?.expected_recovery_cents ? (c.expected_recovery_cents / 100).toFixed(2) : '', recover_from: c?.recover_from ?? 'none' });
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = () => start(async () => {
    const r = await moneyDo<{ id: string; claim_number: string }>('company_claim_save', { id: c?.id, vehicle_id: f.vehicle_id, occurred_on: f.occurred_on, kind: f.kind, description: f.description, status: f.status,
      handler_id: f.handler_id || undefined, booking: f.booking, insurer_claim: f.insurer_claim, insurer_ref: f.insurer_ref, expected_recovery_cents: f.expected ? cents(f.expected) : null, recover_from: f.recover_from }, [base]);
    if (!r.ok) { setMsg(r.message); return; }
    setMsg(null); router.push(`${base}?claim=${r.data.claim_number}`, scrollOption(`${base}?claim=${r.data.claim_number}`)); router.refresh();
  });
  const sel = (k: keyof typeof f, label: string, opts: Array<[string, string]>) => (
    <div className="field adm-field"><label className="label" htmlFor={`cc-${k}`}>{label}</label><select className="select" id={`cc-${k}`} value={f[k]} onChange={(e) => set(k)(e.target.value)} data-testid={`cc-${k}`}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>);
  const inp = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field adm-field"><label className="label" htmlFor={`cc-${k}`}>{label}</label><input className="input" id={`cc-${k}`} value={f[k]} onChange={(e) => set(k)(e.target.value)} data-testid={`cc-${k}`} {...props} /></div>);
  return (
    <form className="stack adm-form" onSubmit={(e) => { e.preventDefault(); save(); }} data-testid="cc-form">
      <div className="adm-fields">
        {inp('booking', 'Booking (optional: fills the car and the renter)', { placeholder: 'CC-10000' })}
        {sel('vehicle_id', 'Car', [['', 'From the booking'], ...cars.map((x) => [x.id, x.name] as [string, string])])}
        <div className="field adm-field"><label className="label" htmlFor="cc-on">Date it happened</label><DateInput className="input" id="cc-on" type="date" value={f.occurred_on} onChange={(e) => set('occurred_on')(e.target.value)} /></div>
        {sel('kind', 'Type', KINDS)}
        {sel('status', 'Status', STATUSES)}
        {sel('handler_id', 'Handled by', [['', 'Me'], ...staff.map((x) => [x.id, x.name] as [string, string])])}
        {inp('insurer_claim', 'Insurer claim number (optional)')}
        {inp('insurer_ref', 'Insurer reference (optional)')}
        {inp('expected', 'Expect to recover ($)', { inputMode: 'decimal' })}
        {sel('recover_from', 'Recover from', [['none', 'Nobody'], ['renter', 'The renter'], ['insurer', 'The insurer'], ['owner', 'The owner'], ['several', 'Several']])}
      </div>
      <div className="field adm-field adm-field--wide"><label className="label" htmlFor="cc-desc">What happened</label><textarea className="input adm-textarea" id="cc-desc" value={f.description} onChange={(e) => set('description')(e.target.value)} data-testid="cc-description" /></div>
      {msg && <p className="alert alert--error" role="alert"><span>{msg}</span></p>}
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="cc-save">{pending ? 'Saving' : c?.id ? 'Save the claim' : 'Open the claim'}</button></div>
    </form>
  );
}

export function ClaimItemForm({ claim }: { claim: string }) {
  const router = useRouter();
  const [f, setF] = useState({ kind: 'estimate', amount: '', from_party: 'insurer', on_date: '', vendor: '', description: '' });
  const [file, setFile] = useState<File | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const money = !['photo', 'note'].includes(f.kind);
  const add = () => start(async () => {
    const fd = new FormData();
    // many photos at once go behind the person, one claim photo each
    if (f.kind === 'photo' && files.length > 1) {
      sendEach('claim-item', `claim:${claim}`, files, { item: JSON.stringify({ claim, kind: 'photo', amount_cents: null, from_party: null, on_date: f.on_date, vendor: '', description: f.description }) }, 'Claim photos');
      setMsg({ ok: true, text: `Sending ${files.length}: you can carry on.` }); setF((s) => ({ ...s, description: '' })); setFiles([]); setFile(null);
      return;
    }
    fd.append('item', JSON.stringify({ claim, kind: f.kind, amount_cents: money ? cents(f.amount) : null, from_party: f.kind === 'recovery' ? f.from_party : null, on_date: f.on_date, vendor: f.vendor, description: f.description }));
    if (file) fd.append('file', file);
    const r = await claimItem(fd);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'Added.' }); setF((s) => ({ ...s, amount: '', vendor: '', description: '' })); setFile(null);
    router.refresh();
  });
  return (
    <form className="stack adm-form" onSubmit={(e) => { e.preventDefault(); add(); }} data-testid="cc-item">
      <div className="adm-fields">
        <div className="field adm-field"><label className="label" htmlFor="ci-kind">Add</label><select className="select" id="ci-kind" value={f.kind} onChange={(e) => set('kind')(e.target.value)} data-testid="ci-kind">{ITEMS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        {money && <div className="field adm-field"><label className="label" htmlFor="ci-amount">Amount ($, with tax)</label><input className="input" id="ci-amount" inputMode="decimal" value={f.amount} onChange={(e) => set('amount')(e.target.value)} data-testid="ci-amount" /></div>}
        {f.kind === 'recovery' && <div className="field adm-field"><label className="label" htmlFor="ci-from">Recovered from</label><select className="select" id="ci-from" value={f.from_party} onChange={(e) => set('from_party')(e.target.value)}>
          <option value="renter">The renter</option><option value="insurer">The insurer</option><option value="owner">The owner</option><option value="other">Someone else</option></select></div>}
        <div className="field adm-field"><label className="label" htmlFor="ci-on">Date</label><DateInput className="input" id="ci-on" type="date" value={f.on_date} onChange={(e) => set('on_date')(e.target.value)} /></div>
        {money && f.kind !== 'recovery' && <div className="field adm-field"><label className="label" htmlFor="ci-vendor">Shop or vendor</label><input className="input" id="ci-vendor" value={f.vendor} onChange={(e) => set('vendor')(e.target.value)} /></div>}
        <div className="field adm-field adm-field--wide"><label className="label" htmlFor="ci-desc">{f.kind === 'note' ? 'Note' : 'Description (optional)'}</label><input className="input" id="ci-desc" value={f.description} onChange={(e) => set('description')(e.target.value)} /></div>
        <div className="field adm-field adm-field--wide"><label className="label" htmlFor="ci-file">File (photo or PDF{f.kind === 'photo' ? '' : ', optional'})</label><input className="input" id="ci-file" type="file" multiple={f.kind === 'photo'} accept="image/jpeg,image/png,application/pdf" onChange={(e) => { const all = [...(e.target.files ?? [])]; setFiles(all); setFile(all[0] ?? null); }} /></div>
      </div>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row"><button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="ci-add">{pending ? 'Adding' : 'Add to the claim'}</button></div>
    </form>
  );
}
