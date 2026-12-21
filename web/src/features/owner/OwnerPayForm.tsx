'use client';
import { useEffect, useRef, useState } from 'react';
import { hasCardBox, loadCardJs } from '@/lib/card-js';
import { scrollOption } from '@/lib/nav/same-page';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { fakeConfirmInvoiceCard, finalizeInvoicePayment, startInvoicePayment } from '@/server/actions/owner';
import type { StartedInvoicePayment } from '@/server/owner/payment';

import { WhyDisabled } from '@/components/WhyDisabled';

// Paying an owner invoice by card. The card goes into the processor's own form (Airwallex's Drop-in, lib/card-js.ts);
// locally the fake adapter stands in with the usual test card numbers. REQ-689: the pre-authorized bank debit ran on
// Stripe only; until it is rebuilt on Airwallex a due debit is collected from the next payout (migration 6050).
interface Elements { create(type: 'payment', o?: unknown): { mount(el: HTMLElement): void; destroy(): void } }
interface CardBoxJs {
  elements(o: { clientSecret: string; appearance?: unknown }): Elements;
  confirmPayment(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown> }): Promise<{ error?: { message?: string }; paymentIntent?: { id: string; status: string } }>;
}

export function OwnerPayForm({ number, amountCents }: { number: string; amountCents: number }) {
  const router = useRouter();
  const [p, setP] = useState<StartedInvoicePayment | null>(null);
  const [card, setCard] = useState({ name: '', number: '', exp: '', cvc: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'wait'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<{ js: CardBoxJs; elements: unknown } | null>(null);
  const mount = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    startInvoicePayment(number).then(async (r) => {
      if (!live) return;
      if (!r.ok) { setMsg({ kind: 'error', text: r.message }); if (r.code === 'paid' || r.code === 'pending') router.refresh(); return; }
      setP(r.data);
      if (hasCardBox(r.data.provider) && mount.current) {
        const js = (await loadCardJs(r.data.provider)) as unknown as CardBoxJs;
        const elements = js.elements({ clientSecret: r.data.clientSecret });
        elements.create('payment').mount(mount.current);
        box.current = { js, elements };
      }
    }).catch(() => { if (live) setMsg({ kind: 'error', text: 'The payment form did not load. Reload the page.' }); });
    return () => { live = false; };
  }, [number, router]);

  const finish = async (intentId: string) => {
    setMsg({ kind: 'wait', text: 'Card approved. Recording your payment.' });
    const r = await finalizeInvoicePayment(number, intentId);
    if (r.ok && r.data.ok && r.data.status === 'succeeded') { router.push(`/owner/invoices/${encodeURIComponent(number)}?paid=1`, scrollOption(`/owner/invoices/${encodeURIComponent(number)}?paid=1`)); router.refresh(); return; }
    if (r.ok && r.data.ok && r.data.status === 'pending') { router.refresh(); return; }
    setMsg({ kind: 'error', text: r.ok ? (r.data.ok ? r.data.message ?? 'The payment did not go through.' : r.data.message) : r.message });
    setBusy(false);
  };

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    const fe: Record<string, string> = {};
    if (p.provider === 'fake') {
      if (!card.name.trim()) fe.cname = 'Enter the name on the card.';
      if (card.number.replace(/\D/g, '').length < 13) fe.cnumber = 'Enter the card number.';
      if (!/^\d{2}\s*\/\s*\d{2}$/.test(card.exp)) fe.cexp = 'Use MM / YY.';
      if (!/^\d{3,4}$/.test(card.cvc)) fe.ccvc = 'Enter the 3 or 4 digits.';
    }
    setErrors(fe);
    if (Object.keys(fe).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    setBusy(true); setMsg(null);
    try {
      if (p.provider === 'fake') {
        const c = await fakeConfirmInvoiceCard(number, p.intentId, { number: card.number, name: card.name, exp: card.exp });
        if (!c.ok) { setMsg({ kind: 'error', text: c.message }); setBusy(false); return; }
        if (c.data.status !== 'succeeded') { setMsg({ kind: 'error', text: c.data.error ?? 'The payment was declined.' }); setBusy(false); return; }
        await finish(p.intentId);
      } else if (box.current) {
        const r = await box.current.js.confirmPayment({ elements: box.current.elements, redirect: 'if_required', confirmParams: { return_url: `${location.origin}/owner/invoices/${encodeURIComponent(number)}` } });
        if (r.error) { setMsg({ kind: 'error', text: r.error.message ?? 'The payment did not go through.' }); setBusy(false); return; }
        await finish(r.paymentIntent?.id ?? p.intentId);
      }
    } catch {
      setMsg({ kind: 'wait', text: 'Your payment was sent. This page will update in a moment.' });
      setTimeout(() => router.refresh(), 4000);
    }
  };

  const input = (k: string, label: string, value: string, set: (v: string) => void, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className={`field${errors[k] ? ' has-error' : ''}`}>
      <label className="label" htmlFor={`ow-${k}`}>{label}</label>
      <input className="input" id={`ow-${k}`} value={value} onChange={(e) => { set(e.target.value); setErrors((x) => ({ ...x, [k]: '' })); }} aria-invalid={!!errors[k] || undefined} aria-describedby={`ow-${k}-err`} {...props} />
      <p className="error" role="alert" id={`ow-${k}-err`}>{errors[k] ?? ''}</p>
    </div>
  );

  return (
    <form className="pt-pay" noValidate onSubmit={pay} aria-label={`Pay invoice ${number}`} aria-busy={busy}>
      <p className="small">Pay by card: Visa or Mastercard, paid at once.</p>
      {!p && !msg && <div className="skeleton sk-line" aria-hidden="true" />}
      {p && (p.provider === 'fake' ? (
        <div className="pt-cardbox" data-testid="fake-card">
          <p className="small muted">Test mode: use a test card, for example 4242 4242 4242 4242.</p>
          {input('cname', 'Name on the card', card.name, (v) => setCard({ ...card, name: v }), { autoComplete: 'cc-name' })}
          {input('cnumber', 'Card number', card.number, (v) => setCard({ ...card, number: v }), { inputMode: 'numeric', autoComplete: 'cc-number', placeholder: '1234 1234 1234 1234' })}
          <div className="field-row">
            {input('cexp', 'Expiry (MM / YY)', card.exp, (v) => setCard({ ...card, exp: v }), { inputMode: 'numeric', autoComplete: 'cc-exp', placeholder: 'MM / YY' })}
            {input('ccvc', 'Security code', card.cvc, (v) => setCard({ ...card, cvc: v }), { inputMode: 'numeric', autoComplete: 'cc-csc', placeholder: '123' })}
          </div>
        </div>
      ) : null)}
      <div className="pt-cardbox" ref={mount} role="group" aria-label="Card details" hidden={!p || p.provider === 'fake'} />
      {msg && <p className={`alert ${msg.kind === 'wait' ? 'alert--warn' : 'alert--error'}`} role={msg.kind === 'wait' ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <button className="btn btn--primary btn--lg btn--block pay-thumb" type="submit" disabled={!p || busy} aria-describedby="why-ownerpayform-195">{busy ? 'Sending' : `Pay ${money(p?.amountCents ?? amountCents, { cents: true })}`}</button><WhyDisabled id="why-ownerpayform-195" why={!p ? 'Wait for the card form to finish loading' : null} />
      <p className="pt-lock"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z" fill="currentColor" /></svg>Payments are processed by Airwallex. We never see your full card number.</p>
    </form>
  );
}
