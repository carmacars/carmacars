'use client';
import { useState, useTransition } from 'react';
import Link from '@/components/Link';
import { offersDo } from '@/server/actions/offers';
import { money } from '@/lib/format';
import { WhyDisabled } from '@/components/WhyDisabled';

// REQ-587 (Dec 3): "easily document cash that has been received and to quickly input what its for, same with etransfers and
// card payments that are manual and to initial manual card payments". One short form on the Finance page: the booking, what
// it pays for, how it came, the amount, who recorded it (initials), then Record. It goes through the same record_booking_payment
// the booking's Money tab uses (same checks, receipts and audit), so it shows on the booking at once.
const FOR: Array<[string, string]> = [['both', 'Rental and fees'], ['rental', 'Rental'], ['fees', 'Fees'], ['deposit', 'Security deposit'], ['tip', 'Tip']];
const HOW: Array<[string, string]> = [['cash', 'Cash'], ['e_transfer', 'e-Transfer'], ['card', 'Card (typed in by hand)'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer']];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cents = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };

export function QuickPayment({ bookingBase, refresh }: { bookingBase: string; refresh: string }) {
  const [booking, setBooking] = useState('');
  const [covers, setCovers] = useState('both');
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [initials, setInitials] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; booking?: string } | null>(null);
  const [pending, start] = useTransition();
  const why = !booking.trim() ? 'Enter the booking number' : cents(amount) <= 0 ? 'Enter the amount' : initials.trim().length < 2 ? 'Enter your initials' : null;
  const go = () => start(async () => {
    const b = booking.trim().toUpperCase();
    const r = await offersDo('record_booking_payment', { booking: b, covers, method, amount_cents: cents(amount), reference: reference.trim(), received_on: today(),
      note: `${note.trim() ? `${note.trim()} ` : ''}[recorded by ${initials.trim().toUpperCase()}]` }, [refresh, `${bookingBase}/${b}`]);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Recorded ${money(cents(amount), { cents: true })} (${HOW.find((h) => h[0] === method)?.[1]}) on ${b}.`, booking: b });
    setAmount(''); setReference(''); setNote('');
  });
  return (
    <form className="pt-card ad-card ad-form" onSubmit={(e) => { e.preventDefault(); if (!why) go(); }} data-testid="quick-payment" aria-labelledby="qp-h">
      <h2 className="d4" id="qp-h">Record a payment received</h2>
      <p className="small muted">Cash, an e-Transfer, a cheque or a card typed in by hand. It goes on the booking at once, with your initials.</p>
      <div className="ad-fields">
        <div className="field ad-field"><label className="label" htmlFor="qp-b">Booking number</label><input className="input" id="qp-b" value={booking} onChange={(e) => setBooking(e.target.value)} placeholder="CC-10000" autoComplete="off" data-testid="qp-booking" /></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-f">What it is for</label>
          <select className="select" id="qp-f" value={covers} onChange={(e) => setCovers(e.target.value)} data-testid="qp-for">{FOR.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-m">How it came</label>
          <select className="select" id="qp-m" value={method} onChange={(e) => setMethod(e.target.value)} data-testid="qp-method">{HOW.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-a">Amount (dollars)</label><input className="input" id="qp-a" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" data-testid="qp-amount" /></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-r">Reference (optional)</label><input className="input" id="qp-r" value={reference} onChange={(e) => setReference(e.target.value)} data-testid="qp-reference" /></div>
        <div className="field ad-field"><label className="label" htmlFor="qp-i">Your initials</label><input className="input" id="qp-i" value={initials} maxLength={5} onChange={(e) => setInitials(e.target.value)} data-testid="qp-initials" /></div>
        <div className="field ad-field ad-field--wide"><label className="label" htmlFor="qp-n">Note (optional)</label><input className="input" id="qp-n" value={note} onChange={(e) => setNote(e.target.value)} data-testid="qp-note" /></div>
      </div>
      <div className="row">
        <button className="btn btn--primary btn--sm" type="submit" disabled={pending || !!why} aria-describedby="qp-why" data-testid="qp-go">{pending ? 'Recording' : 'Record the payment'}</button>
        <WhyDisabled id="qp-why" why={why} />
      </div>
      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="qp-result"><span>{msg.text}</span>
        {msg.ok && msg.booking && <> <Link prefetch={false} className="link" href={`${bookingBase}/${encodeURIComponent(msg.booking)}?tab=money`}>Open the booking</Link></>}</p>}
    </form>
  );
}
