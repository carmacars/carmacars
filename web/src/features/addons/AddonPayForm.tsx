'use client';
import { PAY_FORM } from '@/features/app-words/owner-money';
import { useEffect, useRef, useState } from 'react';
import { hasCardBox, loadCardJs, type CardJs } from '@/lib/card-js';
import { scrollOption } from '@/lib/nav/same-page';
import { useRouter } from 'next/navigation';
import { fakeConfirmAddonCard, finalizeAddonPayment, startAddonPayment, type StartedAddonPayment } from '@/server/actions/addon-pay';
import { money } from '@/lib/format';
import { noticeIfStale } from '@/lib/client-error/recover';
import { reportClientError } from '@/lib/client-error/report';

import { WhyDisabled } from '@/components/WhyDisabled';
// The add-on pay page's card form (migration 0079): the processor's card form in its own frame; locally the fake
// adapter stands in with the usual test card numbers. The card is charged at once for the add-ons due.

export function AddonPayForm({ number, amountCents }: { number: string; amountCents: number }) {
  const router = useRouter();
  const [p, setP] = useState<StartedAddonPayment | null>(null);
  const [fatal, setFatal] = useState<{ code: string; message: string } | null>(null);
  const [name, setName] = useState('');
  const [card, setCard] = useState({ number: '', exp: '', cvc: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'wait'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<{ js: CardJs; elements: unknown } | null>(null);
  const mount = useRef<HTMLDivElement>(null);
  const back = `/account/bookings/${encodeURIComponent(number)}`;

  useEffect(() => {
    let live = true;
    startAddonPayment(number).then(async (r) => {
      if (!live) return;
      if (!r.ok) { setFatal({ code: r.code, message: r.message }); return; }
      setP(r.data);
      if (hasCardBox(r.data.provider) && mount.current) {
        const js = (await loadCardJs(r.data.provider)) as unknown as CardJs;
        const elements = js.elements({ clientSecret: r.data.clientSecret });
        elements.create('payment').mount(mount.current);
        box.current = { js, elements };
      }
    }).catch((e) => !noticeIfStale(e) && live && setFatal({ code: 'error', message: 'The payment form did not load. Reload the page.' }));
    return () => { live = false; };
  }, [number]);

  const finish = async (intentId: string) => {
    setMsg({ kind: 'wait', text: 'Card approved. We are recording your payment.' });
    const r = await finalizeAddonPayment(number, intentId);
    // REQ-1475: our own step failed after the card was approved: the button stays off, so nobody pays twice
    if (!r.ok) { setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed }); return; }
    if (r.data.ok) { router.push(`${back}?addons_paid=1`, scrollOption(`${back}?addons_paid=1`)); return; }
    setMsg({ kind: 'error', text: (r.data as { message: string }).message });
    setBusy(false);
  };

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    const fe: Record<string, string> = {};
    if (!name.trim()) fe.name = 'Enter the name on the card.';
    if (p.provider === 'fake') {
      if (card.number.replace(/\D/g, '').length < 13) fe.number = 'Enter the card number.';
      if (!/^\d{2}\s*\/\s*\d{2}$/.test(card.exp)) fe.exp = 'Use MM / YY.';
      if (!/^\d{3,4}$/.test(card.cvc)) fe.cvc = 'Enter the 3 or 4 digits.';
    }
    setErrors(fe);
    if (Object.keys(fe).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    setBusy(true); setMsg(null);
    // REQ-1475: set just before finish(): only an approved card may say "do not pay again"
    let approved = false;
    try {
      if (p.provider === 'fake') {
        const c = await fakeConfirmAddonCard(number, p.intentId, { number: card.number, name, exp: card.exp });
        if (!c.ok) { setMsg({ kind: 'error', text: c.message }); setBusy(false); return; }
        if (c.data.status !== 'succeeded') { setMsg({ kind: 'error', text: c.data.error ?? 'Your card was declined.' }); setBusy(false); return; }
        approved = true;
        await finish(p.intentId);
      } else if (box.current) {
        const r = await box.current.js.confirmPayment({ elements: box.current.elements, redirect: 'if_required', confirmParams: { payment_method_data: { billing_details: { name } }, return_url: `${location.origin}${back}/addons/pay` } });
        if (r.error) { setMsg({ kind: 'error', text: r.error.message ?? 'Your card was declined.' }); setBusy(false); return; }
        approved = true;
        await finish(r.paymentIntent?.id ?? p.intentId);
      }
    } catch (err) {
      reportClientError(new Error(`pay did not finish: ${err instanceof Error ? err.message : String(err)}`));
      if (!approved) { setMsg({ kind: 'error', text: PAY_FORM.unreachable }); setBusy(false); return; }
      setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed });
      setTimeout(() => router.refresh(), 4000);
    }
  };

  if (fatal) return (
    <div className="pt-card pt-card--next" role="alert" data-testid="addon-pay-fatal">
      <h2 className="d4">{fatal.code === 'nothing_due' ? 'Nothing to pay' : 'Payment not available'}</h2><p>{fatal.message}</p>
      <p><a className="btn btn--primary" href={back}>Back to the booking</a></p>
    </div>
  );
  const input = (k: 'number' | 'exp' | 'cvc', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <div className={`field${errors[k] ? ' has-error' : ''}`}>
      <label className="label" htmlFor={`ap-card-${k}`}>{label}</label>
      <input className="input" id={`ap-card-${k}`} value={card[k]} onChange={(e) => setCard({ ...card, [k]: e.target.value })} aria-invalid={!!errors[k] || undefined} aria-describedby={`ap-card-${k}-err`} {...props} />
      <p className="error" role="alert" id={`ap-card-${k}-err`}>{errors[k] ?? ''}</p>
    </div>
  );
  return (
    <form className="pt-pay" noValidate onSubmit={pay} aria-label="Pay for your add-ons" aria-busy={!p || busy} data-testid="addon-pay-form" translate="no">
      <div className={`field${errors.name ? ' has-error' : ''}`}>
        <label className="label" htmlFor="ap-card-name">Name on the card</label>
        <input className="input" id="ap-card-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="cc-name" aria-invalid={!!errors.name || undefined} aria-describedby="ap-card-name-err" />
        <p className="error" role="alert" id="ap-card-name-err">{errors.name ?? ''}</p>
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
      {msg && <p className={`alert ${msg.kind === 'wait' ? 'alert--warn' : 'alert--error'}`} role={msg.kind === 'wait' ? 'status' : 'alert'} data-testid="addon-pay-message"><span>{msg.text}</span></p>}
      <><button className="btn btn--primary btn--lg btn--block pay-thumb" type="submit" disabled={!p || busy} data-testid="addon-pay-submit" aria-describedby="why-addonpayform-125">{busy ? 'Paying' : `Pay ${money(p?.amountCents ?? amountCents, { cents: true })}`}</button><WhyDisabled id="why-addonpayform-125" why={((!p)) ? 'Wait for the card form to finish loading' : null} /></>
      <p className="pt-lock"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z" fill="currentColor" /></svg>Charged now for the add-ons listed. This card is not kept for later charges.</p>
    </form>
  );
}
