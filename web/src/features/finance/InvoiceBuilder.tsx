'use client';
import { WhyDisabled } from '@/components/WhyDisabled';
import { scrollOption } from '@/lib/nav/same-page';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { moneyDo, moneyRead } from '@/server/actions/money-edits';
import { money } from '@/lib/format';
import { DateInput } from '@/components/DateInput';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { billTo, depositCents, depositNote, linePayload, moveLine, totals, type DepositOff, type DraftLine } from '@/features/partner-invoices/model';
import { InvoicePaper } from '@/features/partner-invoices/InvoicePaper';
import { INVOICE_VOICE, VoiceFillAs } from '@/features/dictation/VoiceFill';
import { putLines } from '@/features/dictation/extract-forms';

// REQ-978 (the co-owner doc 2 edit 25): an invoice to anyone, no booking needed. Who it is for, the lines (description, quantity,
// price, HST), the due date, the notes and an optional booking, car or claim. Saved as a draft; Send numbers it (INV-) and
// emails it; Get the link numbers it for sharing by text or as a PDF. The line arithmetic is the partner invoices' (0547).
export interface GeneralInvoiceIn {
  id?: string; to_name?: string | null; to_email?: string | null; to_phone?: string | null; to_address?: string | null; booking_number?: string | null; claim_number?: string | null;
  company_claim_number?: string | null; owner_id?: string | null; vehicle_id?: string | null; due_on?: string | null; notes?: string | null; deposit_cents?: number | null; lines?: Array<{ description: string; quantity: number; unit_cents: number; hst: boolean }>;
}
const d = (c: number | null | undefined) => (c ? (c / 100).toFixed(2) : '');
const blank = (): DraftLine => ({ description: '', quantity: '1', unit: '', percent: '', base: '', hst: true });

export function InvoiceBuilder({ inv, base, cars = [], preset = {} }: { inv?: GeneralInvoiceIn; base: string; cars?: Array<{ id: string; name: string }>; preset?: Pick<GeneralInvoiceIn, 'to_name' | 'to_email' | 'to_phone' | 'to_address'> & { booking?: string; claim?: string; vehicle_id?: string; owner_id?: string } }) {
  const router = useRouter();
  const [f, setF] = useState({ to_name: inv?.to_name ?? preset.to_name ?? '', to_email: inv?.to_email ?? preset.to_email ?? '', to_phone: inv?.to_phone ?? preset.to_phone ?? '', to_address: inv?.to_address ?? preset.to_address ?? '',
    booking: inv?.booking_number ?? preset.booking ?? '', claim: inv?.company_claim_number ?? preset.claim ?? '', vehicle_id: inv?.vehicle_id ?? preset.vehicle_id ?? '', due_on: inv?.due_on ?? '', notes: inv?.notes ?? '' });
  const [lines, setLines] = useState<DraftLine[]>(() => inv?.lines?.length ? inv.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unit: d(l.unit_cents), percent: '', base: '', hst: l.hst })) : [blank()]);
  // REQ-1528: the booking's held deposit, taken off when the invoice is sent. A draft only plans it
  const [off, setOff] = useState(d(inv?.deposit_cents));
  const [dep, setDep] = useState<DepositOff | null>(null);
  // the draft made by the first press: a second press (after a refusal to send) changes it, never makes another invoice
  const [id, setId] = useState(inv?.id);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string) => setF((s) => (k === 'to_name' ? billTo(s, preset, v) : { ...s, [k]: v }));
  const setLine = (i: number, p: Partial<DraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const t = totals(lines);
  const offCents = depositCents(off, f.booking);
  const booking = f.booking.trim();
  useEffect(() => {
    let live = true;
    const h = setTimeout(async () => {
      const r = booking ? await moneyRead<DepositOff>('invoices', { deposit_for: booking, invoice: id ?? '' }) : null;
      if (live) setDep(r?.ok ? r.data : null);
    }, 300);
    return () => { live = false; clearTimeout(h); };
  }, [booking, id]);
  const save = (send: '' | 'email' | 'link') => start(async () => {
    setMsg(null);
    const r = await moneyDo<{ id: string }>('invoice_save', { id, ...f, deposit_cents: offCents, owner_id: inv?.owner_id ?? preset.owner_id ?? '', lines: lines.map((l) => { const x = linePayload(l); return { description: x.description, quantity: x.quantity, unit_cents: x.unit_cents, hst: x.hst }; }) }, [base]);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setId(r.data.id);
    if (send) {
      const s = await moneyDo<{ invoice_number: string }>('invoice_send', { id: r.data.id, email: send === 'email' }, [base]);
      if (!s.ok) { setMsg({ ok: false, text: `Saved as a draft, not sent: ${s.message}` }); return; }
    }
    { const to = `${base}${base.includes('?') ? '&' : '?'}invoice=${r.data.id}`; router.push(to, scrollOption(to)); }
    router.refresh();
  });
  const input = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field adm-field"><label className="label" htmlFor={`gi-${k}`}>{label}</label><input className="input" id={`gi-${k}`} value={f[k]} onChange={(e) => set(k)(e.target.value)} data-testid={`gi-${k}`} {...props} /></div>);
  return (
    <div className="inv-split">
    <form className="stack adm-form" data-testid="gi-builder" onSubmit={(e) => { e.preventDefault(); save(''); }}>
      <VoiceFillAs testId="gi-voice" as={INVOICE_VOICE} onApply={(v) => {
        setF((s) => ({ ...s, to_name: v.name ?? s.to_name, to_email: v.email ?? s.to_email, to_phone: v.phone ?? s.to_phone, booking: v.booking ?? s.booking, claim: v.claim ?? s.claim, due_on: v.due_on ?? s.due_on }));
        setLines((ls) => putLines(ls, v.lines, (l) => ({ ...blank(), ...l })));
      }} />
      <div className="adm-fields">
        {input('to_name', 'Who it is for (name or company)', { required: true })}
        {input('to_email', 'Email (to send it)', { type: 'email', autoComplete: 'off' })}
        {input('to_phone', 'Phone (optional)', { autoComplete: 'off' })}
        {input('to_address', 'Address on the invoice (optional)', { autoComplete: 'off' })}
        {input('booking', 'Booking number (optional)', { placeholder: 'CC-10000' })}
        {input('claim', 'Claim number (optional)', { placeholder: 'CLM-1001' })}
        {cars.length > 0 && <div className="field adm-field adm-field--wide"><CarPicker id="gi-car" label="Car (optional)" placeholder="None, or from the booking" cars={cars.map((c) => ({ id: c.id, label: c.name }))} value={f.vehicle_id} onChange={(v) => set('vehicle_id')(v)} /></div>}
        <div className="field adm-field"><label className="label" htmlFor="gi-due">Due (empty: set when sent)</label><DateInput className="input" id="gi-due" type="date" value={f.due_on} onChange={(e) => set('due_on')(e.target.value)} /></div>
      </div>
      <fieldset className="stack"><legend className="label">Lines</legend>
        {lines.map((l, i) => (
          <div key={i} className="adm-fields" data-testid={`gi-line-${i}`}>
            <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`gi-l${i}-d`}>Description</label><input className="input" id={`gi-l${i}-d`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} data-testid={`gi-l${i}-desc`} /></div>
            <div className="field adm-field"><label className="label" htmlFor={`gi-l${i}-q`}>Quantity</label><input className="input" id={`gi-l${i}-q`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></div>
            <div className="field adm-field"><label className="label" htmlFor={`gi-l${i}-u`}>Price ($)</label><input className="input" id={`gi-l${i}-u`} inputMode="decimal" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} data-testid={`gi-l${i}-price`} /></div>
            <label className="check" htmlFor={`gi-l${i}-h`}><input id={`gi-l${i}-h`} type="checkbox" role="switch" className="switch" checked={l.hst} onChange={(e) => setLine(i, { hst: e.target.checked })} /> <span>HST 13%</span></label>
            {lines.length > 1 && <div className="row">
              <button className="btn btn--quiet btn--sm" type="button" disabled={i === 0} onClick={() => setLines((ls) => moveLine(ls, i, -1))} aria-label={`Move line ${i + 1} up`}>Up</button>
              <button className="btn btn--quiet btn--sm" type="button" disabled={i === lines.length - 1} onClick={() => setLines((ls) => moveLine(ls, i, 1))} aria-label={`Move line ${i + 1} down`}>Down</button>
              <button className="btn btn--quiet btn--sm" type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Remove</button></div>}
          </div>))}
        <button className="btn btn--ghost btn--sm" type="button" onClick={() => setLines((ls) => [...ls, blank()])}>Add a line</button>
      </fieldset>
      <div className="field adm-field"><label className="label" htmlFor="gi-notes">Note on the invoice</label><textarea className="input adm-textarea" id="gi-notes" value={f.notes} onChange={(e) => set('notes')(e.target.value)} /></div>
      {(!!dep?.available_cents || offCents > 0) && <div className="field adm-field"><label className="label" htmlFor="gi-deposit">Take off the deposit ($)</label>
        <div className="row"><input className="input" id="gi-deposit" inputMode="decimal" value={off} onChange={(e) => setOff(e.target.value)} placeholder="0.00" data-testid="gi-deposit" aria-describedby="gi-deposit-note" />
          <button className="btn btn--ghost btn--sm" type="button" onClick={() => setOff(d(Math.min(dep?.available_cents ?? 0, t.total)))} disabled={!dep?.available_cents || !t.total} data-testid="gi-deposit-all" aria-describedby="why-gi-deposit">Use all of it</button>
          <WhyDisabled id="why-gi-deposit" why={!t.total && 'Add a line with a price first.'} /></div></div>}
      {booking && dep && depositNote(dep, t.total, offCents) && <p className="small muted" id="gi-deposit-note" data-testid="gi-deposit-note">{depositNote(dep, t.total, offCents)}</p>}
      <p data-testid="gi-totals">Before HST {money(t.subtotal, { cents: true })} · HST {money(t.hst, { cents: true })} · <b>Total {money(t.total, { cents: true })}</b>{offCents > 0 && <> · Deposit -{money(offCents, { cents: true })} · <b>Left to pay {money(Math.max(0, t.total - offCents), { cents: true })}</b></>}</p>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <div className="row">
        <button className="btn btn--ghost" type="submit" disabled={pending}>{pending ? 'Saving' : 'Save the draft'}</button>
        <button className="btn btn--ghost" type="button" disabled={pending} onClick={() => save('link')} data-testid="gi-link">Save and get the link</button>
        <button className="btn btn--primary" type="button" disabled={pending || !f.to_email.trim()} onClick={() => save('email')} data-testid="gi-send" aria-describedby="why-gi-send">Save and send by email</button>
        <WhyDisabled id="why-gi-send" why={!f.to_email.trim() && 'Add their email to send it.'} />
      </div>
    </form>
    <InvoicePaper testId="gi-paper" from="CarmaCars" billTo={[f.to_name, f.to_address]} dueOn={f.due_on || null} lines={lines} notes={f.notes} depositCents={offCents}
      refs={[['Booking', f.booking], ['Claim', f.claim]]} />
    </div>
  );
}
