'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hasCardBox, loadCardJs, type CardJs } from '@/lib/card-js';
import { scrollOption } from '@/lib/nav/same-page';
import { useRouter } from 'next/navigation';
import { fakeConfirmCard, finalizePayment, startPayment, type StartedPayment } from '@/server/actions/portal';
import { money } from '@/lib/format';
import { noticeIfStale } from '@/lib/client-error/recover';
import { PAY_FORM } from '@/features/app-words/owner-money';
import { reportClientError } from '@/lib/client-error/report';
import { coverageNetworkNotice, coverageNetworkProblem, networkFromNumber } from '@/features/coverage/card';

import { WhyDisabled } from '@/components/WhyDisabled';
// The pay step (02 section 6). The card form is the processor's card form in its own frame (the card
// number never touches our pages); locally the fake adapter stands in with the usual test card numbers.
// The card is authorized here; the server confirms the booking and only then captures.

export function PayForm({ number, amountCents, depositCents, coverageOption = null, debitOk = false }: { number: string; amountCents: number; depositCents: number; coverageOption?: number | null;
  /** 0093 and 0230: this booking takes a debit card (a car marked no credit card needed, an Admin's override or the site-wide setting) */ debitOk?: boolean }) {
  const router = useRouter();
  const [p, setP] = useState<StartedPayment | null>(null);
  const [fatal, setFatal] = useState<{ code: string; message: string } | null>(null);
  const [name, setName] = useState('');
  const [card, setCard] = useState({ number: '', exp: '', cvc: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'wait' | 'pushed'; text: string; coverage?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<{ js: CardJs; elements: unknown } | null>(null);
  const mount = useRef<HTMLDivElement>(null);

  // the payment and its card box; asked again when the box has timed out (REQ-1309), as CardPayForm does
  const open = useCallback(async (live: () => boolean): Promise<StartedPayment | null> => {
    const r = await startPayment(number);
    if (!live()) return null;
    if (!r.ok) {
      // REQ-1271: the exact reason a Pay is refused goes to the error log (a driver's name never does)
      // (REQ-1514: somebody else paid first is an answer, not a fault)
      if (!r.message.startsWith('Someone else confirmed')) reportClientError(new Error(`pay refused: ${r.code}: ${r.code === 'unsigned' ? '' : r.message.slice(0, 160)}`));
      setFatal({ code: r.code, message: r.message }); return null;
    }
    setP(r.data);
    if (hasCardBox(r.data.provider) && mount.current) {
      // REQ-741: Airwallex's Drop-in (it opens in a dialog on Pay)
      const js = (await loadCardJs(r.data.provider)) as unknown as CardJs;
      const elements = js.elements({ clientSecret: r.data.clientSecret });
      elements.create('payment').mount(mount.current);
      box.current = { js, elements };
    }
    return r.data;
  }, [number]);
  const notLoaded = (e: unknown) => {
    // REQ-1271: the request that starts the payment was lost, or the card script did not load: say which
    reportClientError(new Error(`pay form did not load: ${e instanceof Error ? e.message : String(e)}`));
    setFatal({ code: 'error', message: 'The payment form did not load. Reload the page.' });
  };

  useEffect(() => {
    let live = true;
    open(() => live).catch((e) => { if (!noticeIfStale(e) && live) notLoaded(e); });
    return () => { live = false; };
  }, [open, coverageOption]);

  const finish = async (intentId: string) => {
    setMsg({ kind: 'wait', text: 'Card approved. We are finalizing your booking.' });
    const r = await finalizePayment(number, intentId);
    // REQ-1475: our own step failed after the card was approved: the button stays off, so nobody pays twice
    if (!r.ok) { reportClientError(new Error(`pay not confirmed: ${r.code}: ${r.message.slice(0, 160)}`)); setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed }); return; }
    if (r.data.ok) { router.push(`/account/bookings/${encodeURIComponent(number)}?paid=1`, scrollOption(`/account/bookings/${encodeURIComponent(number)}?paid=1`)); return; }
    const text = (r.data as { message: string }).message;
    const reason = r.data.ok ? '' : r.data.reason;
    setMsg({ kind: ['vehicle_taken', 'not_awaiting_payment', 'vehicle_not_bookable', 'offer_changed'].includes(reason) ? 'pushed' : 'error', text, coverage: reason === 'card_not_credit_coverage' || reason === 'card_network_mismatch' });
    setBusy(false);
  };

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    const fe: Record<string, string> = {};
    if (!name.trim()) fe.name = 'Enter the name on the card.';
    // r48 (2912): a name that differs from the renter's never blocks paying; staff check it after (Check the name on the card)
    if (p.provider === 'fake') {
      if (card.number.replace(/\D/g, '').length < 13) fe.number = 'Enter the card number.';
      if (!/^\d{2}\s*\/\s*\d{2}$/.test(card.exp)) fe.exp = 'Use MM / YY.';
      if (!/^\d{3,4}$/.test(card.cvc)) fe.cvc = 'Enter the 3 or 4 digits.';
    }
    // release 42: credit card coverage pays on the covering card; a card of another network is stopped before it is charged
    if (p.coverageNetwork && p.provider === 'fake') {
      const bad = coverageNetworkProblem(p.coverageNetwork.brand, networkFromNumber(card.number), p.coverageNetwork.label);
      if (bad) fe.number = bad;
    }
    setErrors(fe);
    if (Object.keys(fe).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    setBusy(true); setMsg(null);
    // REQ-1475: set just before finish(): only an approved card may say "do not pay again"
    let approved = false;
    try {
      if (p.provider === 'fake') {
        const c = await fakeConfirmCard(number, p.intentId, { number: card.number, name, exp: card.exp });
        if (!c.ok) { setMsg({ kind: 'error', text: c.message }); setBusy(false); return; }
        if (c.data.status !== 'requires_capture') { setMsg({ kind: 'error', text: c.data.error ?? 'Your card was declined.' }); setBusy(false); return; }
        approved = true;
        await finish(p.intentId);
      } else if (box.current) {
        const ask = () => box.current!.js.confirmPayment({ elements: box.current!.elements, redirect: 'if_required', confirmParams: { payment_method_data: { billing_details: { name } }, return_url: `${location.origin}/account/bookings/${encodeURIComponent(number)}/checkout` } });
        let at = p, r = await ask();
        if (r.error?.code === 'lapsed') {
          const again = await open(() => true).catch((err) => { notLoaded(err); return null; });
          if (!again) { setBusy(false); return; }
          // the price changed while the page was open: the button shows the new amount first
          if (again.amountCents !== p.amountCents) { setMsg({ kind: 'error', text: `The amount is now ${money(again.amountCents)}. Nothing was charged. Press Pay to go on.` }); setBusy(false); return; }
          at = again; r = await ask();
        }
        if (r.error) { setMsg({ kind: 'error', text: r.error.message ?? 'Your card was declined.' }); setBusy(false); return; }
        approved = true;
        await finish(r.paymentIntent?.id ?? at.intentId);
      }
    } catch (err) {
      reportClientError(new Error(`pay did not finish: ${err instanceof Error ? err.message : String(err)}`));
      if (!approved) { setMsg({ kind: 'error', text: PAY_FORM.unreachable }); setBusy(false); return; }
      setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed });
      setTimeout(() => router.refresh(), 4000);
    }
  };

  if (fatal) return (
    <div className="pt-card pt-card--next" role="alert">
      <h2 className="d4">{fatal.code === 'pushed_back' ? 'This car was just taken' : fatal.code === 'confirmed' ? 'Already confirmed' : fatal.code === 'card_off' ? 'Pay by e-Transfer' : 'Payment not available'}</h2>
      <p>{fatal.message}</p>
      {/* hotfix 3650: cards paused: the page shows the e-Transfer details once it reloads */}
      <p>{fatal.code === 'card_off'
        ? <button type="button" className="btn btn--primary" onClick={() => router.refresh()} data-testid="pay-card-off-refresh">Show the e-Transfer details</button>
        : <a className="btn btn--primary" href={`/account/bookings/${encodeURIComponent(number)}`}>Back to the booking</a>}</p>
    </div>
  );
  if (msg?.kind === 'pushed') return (
    <div className="pt-card pt-card--next" role="alert" data-testid="pay-pushed-back">
      <h2 className="d4">Your card was not charged</h2>
      <p>{msg.text}</p>
      <p><a className="btn btn--primary" href={`/account/bookings/${encodeURIComponent(number)}`}>Back to the booking</a></p>
    </div>
  );
  const err = (k: string) => errors[k];
  const input = (k: 'number' | 'exp' | 'cvc', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className={`field${err(k) ? ' has-error' : ''}`}>
      <label className="label" htmlFor={`pt-card-${k}`}>{label}</label>
      <input className="input" id={`pt-card-${k}`} value={card[k]} onChange={(e) => setCard({ ...card, [k]: e.target.value })} aria-invalid={!!err(k) || undefined} aria-describedby={`pt-card-${k}-err`} {...props} />
      <p className="error" role="alert" id={`pt-card-${k}-err`}>{err(k) ?? ''}</p>
    </div>
  );
  return (
    <form className="pt-pay" noValidate onSubmit={pay} aria-label="Pay for your booking" aria-busy={!p || busy} translate="no">
      <div className={`field${err('name') ? ' has-error' : ''}`}>
        <label className="label" htmlFor="pt-card-name">Name on the card</label>
        <input className="input" id="pt-card-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="cc-name" aria-invalid={!!err('name') || undefined} aria-describedby="pt-card-name-hint pt-card-name-err" />
        <p className="hint" id="pt-card-name-hint">{coverageOption === 2
          ? 'You chose the rental coverage on your credit card: pay with that credit card, in the renter\'s name. Debit and prepaid cards do not qualify.'
          : debitOk ? 'A credit card in the renter\'s name is preferred. This booking also takes a debit or prepaid card in the renter\'s name.'
          : 'The card must be a credit card in the renter\'s name. If you only have a debit or prepaid card, contact us.'}</p>
        <p className="error" role="alert" id="pt-card-name-err">{err('name') ?? ''}</p>
      </div>
      {p?.provider === 'fake' ? (
        <div className="pt-cardbox" data-testid="fake-card">
          <p className="small muted">Test mode: use a test card, for example 4242 4242 4242 4242.</p>
          {input('number', 'Card number', { inputMode: 'numeric', autoComplete: 'cc-number', placeholder: '1234 1234 1234 1234' })}
          <div className="field-row">
            {input('exp', 'Expiry (MM / YY)', { inputMode: 'numeric', autoComplete: 'cc-exp', placeholder: 'MM / YY' })}
            {input('cvc', 'Security code', { inputMode: 'numeric', autoComplete: 'cc-csc', placeholder: '123' })}
          </div>
        </div>
      ) : <div className="pt-cardwrap"><div className="pt-cardbox" ref={mount} role="group" aria-label="Card details" />{!p && <div className="skeleton sk-line" aria-hidden="true" />}</div>}
      {p?.coverageNetwork && <p className="alert alert--warn" role="note" data-testid="pay-coverage-network"><span>{coverageNetworkNotice(p.coverageNetwork.label)}</span></p>}
      <p className="small">This card becomes your Card on File for the {money(depositCents)} deposit hold on the day of pickup and any later charges, as you authorized when signing.</p>
      {debitOk && coverageOption !== 2 && <p className="small muted" data-testid="pay-debit-note">With a debit or prepaid card, the deposit hold lowers the money available on your card or account until it is released, and the release can take several business days.</p>}
      {msg && <p className={`alert ${msg.kind === 'wait' ? 'alert--warn' : 'alert--error'}`} role={msg.kind === 'wait' ? 'status' : 'alert'} data-testid="pay-message"><span>{msg.text}
        {msg.coverage && <> <a className="link" href={`/account/bookings/${encodeURIComponent(number)}/verify#pt-cov`}>Change how the car is covered</a></>}</span></p>}
      <><button className="btn btn--primary btn--lg btn--block pay-thumb" type="submit" disabled={!p || busy} aria-describedby="why-payform-160">{busy ? 'Confirming' : `Pay ${money(p?.amountCents ?? amountCents, { cents: true })}`}</button><WhyDisabled id="why-payform-160" why={((!p)) ? 'Wait for the card form to finish loading' : null} /></>
      <p className="pt-lock"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z" fill="currentColor" /></svg>Your card is authorized now and charged only once your booking is confirmed.</p>
    </form>
  );
}
