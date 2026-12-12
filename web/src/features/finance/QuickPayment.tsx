'use client';
import { useState, useTransition } from 'react';
import Link from '@/components/Link';
import { recordPayment } from '@/server/actions/money-edits';
import { money } from '@/lib/format';
import { DateInput } from '@/components/DateInput';
import { WhyDisabled } from '@/components/WhyDisabled';

// REQ-587 (Dec 3) and REQ-976 (Mahad doc 2 edit 19, Dec 11): record a payment on the fly. The amount, the date it came,
// how (e-Transfer, cash, cheque, bank transfer, other), who received it, the payer, a note and a photo of the receipt; then
// the bookings it pays (one payment split across bookings, or none: it waits in Unmatched payments). The database warns
// on more than owed, on a payment that looks recorded already and on a closed booking, and records only after Record anyway.
// A card or Airwallex payment records itself; one taken outside the site is linked on the booking (Record card payment) or
// from Unmatched payments.
const FOR: Array<[string, string]> = [['both', 'Rental and fees'], ['rental', 'Rental'], ['fees', 'Fees'], ['deposit', 'Security deposit'], ['later', 'A later charge']];
const HOW: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['other', 'Another way'], ['card', 'Card or Airwallex']];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cents = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };
type Part = { booking: string; covers: string; amount: string };
type Warning = { code: string; text: string };
export interface Person { id: string; name: string }

export function QuickPayment({ bookingBase, refresh, staff, me, booking: preset }: { bookingBase: string; refresh: string; staff: Person[]; me: string; booking?: string }) {
  const [f, setF] = useState({ amount: '', received_on: today(), method: 'e_transfer', reference: '', payer: '', received_by: me, note: '' });
  const [parts, setParts] = useState<Part[]>([{ booking: preset ?? '', covers: 'both', amount: '' }]);
  const [proof, setProof] = useState<File | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; bookings?: string[] } | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof f) => (v: string) => { setF((s) => ({ ...s, [k]: v })); setWarnings(null); };
  const setPart = (i: number, p: Partial<Part>) => { setParts((ps) => ps.map((x, j) => (j === i ? { ...x, ...p } : x))); setWarnings(null); };
  const total = cents(f.amount);
  const used = parts.filter((p) => p.booking.trim()).map((p) => ({ booking: p.booking.trim().toUpperCase(), covers: p.covers, amount_cents: cents(p.amount) || (parts.length === 1 ? total : 0) }));
  const card = f.method === 'card';
  const why = card ? 'A card or Airwallex payment records itself: see below' : total <= 0 ? 'Enter the amount received' : used.some((p) => p.amount_cents <= 0) ? 'Enter the amount for each booking'
    : used.reduce((t, p) => t + p.amount_cents, 0) > total ? 'The bookings add up to more than the payment' : null;
  const go = (confirm: boolean) => start(async () => {
    setMsg(null);
    const fd = new FormData();
    fd.append('payment', JSON.stringify({ amount_cents: total, received_on: f.received_on, method: f.method, reference: f.reference.trim(), payer_name: f.payer.trim(),
      received_by: f.received_by, note: f.note.trim(), parts: used, confirm }));
    if (proof) fd.append('proof', proof);
    const r = await recordPayment(fd);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    if (r.data.needs_confirm) { setWarnings(r.data.warnings as Warning[]); return; }
    const waiting = (r.data.waiting as Array<{ booking: string }> | undefined) ?? [];
    const done = (r.data.recorded as Array<{ booking: string }> | undefined) ?? [];
    setWarnings(null);
    setMsg({ ok: true, bookings: done.map((d) => d.booking),
      text: `Recorded ${money(total, { cents: true })}${done.length ? ` on ${done.map((d) => d.booking).join(', ')}` : ''}.${Number(r.data.left_cents) > 0 ? ` ${money(Number(r.data.left_cents), { cents: true })} waits in Unmatched payments.` : ''}${waiting.length ? ` ${waiting.map((w) => w.booking).join(', ')} is closed: an Admin has a To do to revive it.` : ''}` });
    setF((s) => ({ ...s, amount: '', reference: '', payer: '', note: '' })); setParts([{ booking: '', covers: 'both', amount: '' }]); setProof(null);
  });
  const field = (k: keyof typeof f, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, id = `qp-${k}`) => (
    <div className="field ad-field"><label className="label" htmlFor={id}>{label}</label><input className="input" id={id} value={f[k]} onChange={(e) => set(k)(e.target.value)} {...props} /></div>);
  return (
    <form className="pt-card ad-card ad-form" onSubmit={(e) => { e.preventDefault(); if (!why) go(false); }} data-testid="quick-payment" aria-labelledby="qp-h">
      <h2 className="d4" id="qp-h">Record a payment received</h2>
      <p className="small muted">Any payment, any time: before a booking is paid, late, on an expired offer, or cash. Split it across bookings, or leave the booking empty and match it later from Unmatched payments.</p>
      <div className="ad-fields">
        {field('amount', 'Amount received (dollars)', { inputMode: 'decimal', placeholder: '0.00', 'data-testid': 'qp-amount' } as React.InputHTMLAttributes<HTMLInputElement>, 'qp-a')}
        <div className="field ad-field"><label className="label" htmlFor="qp-d">Date received</label><DateInput className="input" id="qp-d" type="date" value={f.received_on} onChange={(e) => set('received_on')(e.target.value)} data-testid="qp-date" /></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-m">How it came</label>
          <select className="select" id="qp-m" value={f.method} onChange={(e) => set('method')(e.target.value)} data-testid="qp-method">{HOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {field('reference', f.method === 'cheque' ? 'Cheque number' : f.method === 'e_transfer' ? 'e-Transfer reference' : 'Reference (optional)', { 'data-testid': 'qp-reference' } as React.InputHTMLAttributes<HTMLInputElement>, 'qp-r')}
        {field('payer', 'Who paid (name on the transfer)', { autoComplete: 'off', 'data-testid': 'qp-payer' } as React.InputHTMLAttributes<HTMLInputElement>)}
        <div className="field ad-field"><label className="label" htmlFor="qp-i">Who received it</label>
          <select className="select" id="qp-i" value={f.received_by} onChange={(e) => set('received_by')(e.target.value)} data-testid="qp-received-by">
            {staff.map((s) => <option key={s.id} value={s.id}>{s.id === me ? `${s.name} (me)` : s.name}</option>)}</select></div>
        <div className="field ad-field ad-field--wide"><label className="label" htmlFor="qp-n">Note{f.method === 'other' ? ' (how it was paid)' : ' (optional)'}</label><input className="input" id="qp-n" value={f.note} onChange={(e) => set('note')(e.target.value)} data-testid="qp-note" /></div>
        <div className="field ad-field ad-field--wide"><label className="label" htmlFor="qp-p">Receipt or screenshot (optional, photo or PDF)</label>
          <input className="input" id="qp-p" type="file" accept="image/jpeg,image/png,application/pdf" onChange={(e) => setProof(e.target.files?.[0] ?? null)} data-testid="qp-proof" /></div>
      </div>
      {card ? <p className="alert alert--info" role="status" data-testid="qp-card"><span>A card or Airwallex payment records itself on its booking. One taken outside the site (the Airwallex dashboard or a link): open the booking, Money, Record card payment, or link it from Unmatched payments.</span></p> : (
        <fieldset className="stack"><legend className="label">Bookings it pays (empty: match it later)</legend>
          {parts.map((p, i) => (
            <div className="ad-fields" key={i} data-testid={`qp-part-${i}`}>
              <div className="field ad-field"><label className="label" htmlFor={i ? `qp-b${i}` : 'qp-b'}>Booking number</label><input className="input" id={i ? `qp-b${i}` : 'qp-b'} value={p.booking} onChange={(e) => setPart(i, { booking: e.target.value })} placeholder="CC-10000" autoComplete="off" data-testid={i ? `qp-booking-${i}` : 'qp-booking'} /></div>
              <div className="field ad-field"><label className="label" htmlFor={`qp-f${i}`}>What it is for</label>
                <select className="select" id={`qp-f${i}`} value={p.covers} onChange={(e) => setPart(i, { covers: e.target.value })} data-testid={i ? `qp-for-${i}` : 'qp-for'}>{FOR.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
              {parts.length > 1 && <div className="field ad-field"><label className="label" htmlFor={`qp-pa${i}`}>Amount on this booking</label><input className="input" id={`qp-pa${i}`} inputMode="decimal" value={p.amount} onChange={(e) => setPart(i, { amount: e.target.value })} data-testid={`qp-part-amount-${i}`} /></div>}
              {parts.length > 1 && <button className="btn btn--quiet btn--sm" type="button" onClick={() => setParts((ps) => ps.filter((_, j) => j !== i))}>Remove</button>}
            </div>))}
          <div className="row"><button className="btn btn--ghost btn--sm" type="button" onClick={() => setParts((ps) => [...ps, { booking: '', covers: 'both', amount: '' }])} data-testid="qp-split">Split across another booking</button></div>
        </fieldset>)}
      {warnings && <div className="alert alert--warn" role="alert" data-testid="qp-warnings"><div className="stack"><b>Check before recording</b><ul>{warnings.map((w, i) => <li key={i}>{w.text}</li>)}</ul>
        <div className="row"><button className="btn btn--primary btn--sm" type="button" disabled={pending} onClick={() => go(true)} data-testid="qp-confirm">Record anyway</button>
          <button className="btn btn--quiet btn--sm" type="button" onClick={() => setWarnings(null)}>Change it</button></div></div></div>}
      {!warnings && <div className="row">
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending || !!why} aria-describedby="qp-why" data-testid="qp-go">{pending ? 'Recording' : 'Record the payment'}</button>
        <WhyDisabled id="qp-why" why={why} />
      </div>}
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="qp-result"><span>{msg.text}</span>
        {msg.ok && msg.bookings?.[0] && <> <Link prefetch={false} className="link" href={`${bookingBase}/${encodeURIComponent(msg.bookings[0])}?tab=money`}>Open the booking</Link></>}</p>}
      <p className="small"><Link prefetch={false} className="link" href={`${refresh}?tab=unmatched`}>Unmatched payments</Link></p>
    </form>
  );
}
