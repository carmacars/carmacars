'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hasCardBox, loadCardJs } from '@/lib/card-js';
import { scrollOption } from '@/lib/nav/same-page';
import { noticeIfStale } from '@/lib/client-error/recover';
import { reportClientError } from '@/lib/client-error/report';
import type { PayTrouble } from '@/features/money/pay-trouble';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import type { ActionResult } from '@/features/forms/schemas';

import { WhyDisabled } from '@/components/WhyDisabled';
import { INVOICE, PAY_FORM } from '@/features/app-words/owner-money';

// Paying an invoice by card, built once (REQ-791): an owner invoice (OwnerPayForm) and an invoice to anyone (REQ-978,
// /pay/invoice/<token>) pass their own three server actions. The card goes into the processor's own form (Airwallex's
// Drop-in, lib/card-js.ts); locally the fake adapter stands in with the usual test card numbers.
interface Elements { create(type: 'payment', o?: unknown): { mount(el: HTMLElement): void; destroy(): void } }
interface CardBoxJs {
  elements(o: { clientSecret: string; appearance?: unknown }): Elements;
  confirmPayment(o: { elements: unknown; redirect: 'if_required'; confirmParams: Record<string, unknown>; onTrouble?: (what: 'empty' | 'refused') => void }): Promise<{ error?: { message?: string; code?: 'lapsed' }; paymentIntent?: { id: string; status: string } }>;
}

export interface CardPayStarted { provider: 'airwallex' | 'fake' | 'off'; intentId: string; clientSecret: string; amountCents: number }
export type CardPaySettle = { ok: true; status: string; message?: string | null } | { ok: false; message: string };
export interface CardPayActions {
  start(id: string): Promise<ActionResult<CardPayStarted>>;
  fakeConfirm(id: string, intentId: string, card: { number: string; name: string; exp: string }): Promise<ActionResult<{ status: string; error: string | null }>>;
  finalize(id: string, intentId: string): Promise<ActionResult<CardPaySettle>>;
  /** REQ-1309: tells staff the payer is stuck */ trouble?(id: string, what: PayTrouble): Promise<void>;
}

/** number: the invoice (shown); id: what the actions take (the number, or a pay link's token); page: where it lives.
 *  REQ-928: saving a card (no money) passes its own lead, button word and the page to go back to. */
export function CardPayForm({ number, id, amountCents, page, actions, lead, submitLabel, doneHref, noMoney }: { number: string; id: string; amountCents: number; page: string; actions: CardPayActions;
  lead?: string; submitLabel?: string; doneHref?: string;
  /** REQ-1475: a form that charges nothing (saving a card): what to say when the processor or our step cannot be reached; the button stays usable */ noMoney?: string }) {
  const router = useRouter();
  const [p, setP] = useState<CardPayStarted | null>(null);
  const [card, setCard] = useState({ name: '', number: '', exp: '', cvc: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ kind: 'error' | 'wait'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<{ js: CardBoxJs; elements: unknown } | null>(null);
  const mount = useRef<HTMLDivElement>(null);

  // staff are told once a page for each kind of trouble; a failed report never stops the payer
  const told = useRef(new Set<PayTrouble>());
  const trouble = useCallback((what: PayTrouble) => {
    if (told.current.has(what)) return;
    told.current.add(what);
    void actions.trouble?.(id, what).catch(() => undefined);
  }, [actions, id]);
  // the payment and its card box; asked again when the box has timed out (REQ-1309: an hour-old page showed an empty window)
  const open = useCallback(async (live: () => boolean): Promise<CardPayStarted | null> => {
    const r = await actions.start(id);
    if (!live()) return null;
    if (!r.ok) {
      setMsg({ kind: r.code === 'pending' ? 'wait' : 'error', text: r.message });
      if (r.code === 'paid' || r.code === 'pending') router.refresh(); else reportClientError(new Error(`invoice pay refused: ${r.message.slice(0, 160)}`));
      return null;
    }
    if (hasCardBox(r.data.provider) && mount.current) {
      const js = (await loadCardJs(r.data.provider)) as unknown as CardBoxJs;
      const elements = js.elements({ clientSecret: r.data.clientSecret });
      elements.create('payment').mount(mount.current);
      box.current = { js, elements };
    }
    setP(r.data);
    return r.data;
  }, [actions, id, router]);

  useEffect(() => {
    let live = true;
    open(() => live).catch((e) => {
      if (noticeIfStale(e) || !live) return;
      reportClientError(new Error(`invoice pay form did not load: ${e instanceof Error ? e.message : String(e)}`));
      trouble('not_loaded');
      setMsg({ kind: 'error', text: PAY_FORM.noLoad });
    });
    return () => { live = false; };
  }, [open, trouble]);

  const finish = async (intentId: string) => {
    setMsg({ kind: 'wait', text: PAY_FORM.approved });
    const r = await actions.finalize(id, intentId);
    const done = doneHref ?? `${page}?paid=1`;
    // REQ-1475: our own step failed after the card was approved: the button stays off, so nobody pays twice
    if (!r.ok) {
      trouble('not_recorded');
      if (noMoney) { setMsg({ kind: 'error', text: r.message }); setBusy(false); return; }
      setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed }); return;
    }
    if (r.data.ok && r.data.status === 'succeeded') { router.push(done, scrollOption(done)); router.refresh(); return; }
    if (r.data.ok && r.data.status === 'pending') { router.refresh(); return; }
    trouble('not_recorded');
    setMsg({ kind: 'error', text: r.data.ok ? r.data.message ?? PAY_FORM.notThrough : r.data.message });
    setBusy(false);
  };

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    const fe: Record<string, string> = {};
    if (p.provider === 'fake') {
      if (!card.name.trim()) fe.cname = PAY_FORM.errName;
      if (card.number.replace(/\D/g, '').length < 13) fe.cnumber = PAY_FORM.errNumber;
      if (!/^\d{2}\s*\/\s*\d{2}$/.test(card.exp)) fe.cexp = PAY_FORM.errExp;
      if (!/^\d{3,4}$/.test(card.cvc)) fe.ccvc = PAY_FORM.errCvc;
    }
    setErrors(fe);
    if (Object.keys(fe).length) { requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()); return; }
    setBusy(true); setMsg(null);
    // REQ-1475: set just before finish(): only an approved card may say "do not pay again"
    let approved = false;
    try {
      if (p.provider === 'fake') {
        const c = await actions.fakeConfirm(id, p.intentId, { number: card.number, name: card.name, exp: card.exp });
        if (!c.ok) { setMsg({ kind: 'error', text: c.message }); setBusy(false); return; }
        if (c.data.status !== 'succeeded') { setMsg({ kind: 'error', text: c.data.error ?? PAY_FORM.declined }); setBusy(false); return; }
        approved = true;
        await finish(p.intentId);
      } else if (box.current) {
        const ask = () => box.current!.js.confirmPayment({ elements: box.current!.elements, redirect: 'if_required', confirmParams: { return_url: `${location.origin}${page}` }, onTrouble: trouble });
        let r = await ask();
        let at = p;
        if (r.error?.code === 'lapsed') {
          const again = await open(() => true).catch((err) => {
            reportClientError(new Error(`invoice pay form did not load again: ${err instanceof Error ? err.message : String(err)}`));
            trouble('not_loaded');
            setMsg({ kind: 'error', text: PAY_FORM.noLoad });
            return null;
          });
          if (!again) { setBusy(false); return; }
          if (again.amountCents !== p.amountCents) { setMsg({ kind: 'error', text: `The amount is now ${money(again.amountCents)}. Nothing was charged. Press Pay to go on.` }); setBusy(false); return; }
          at = again;
          r = await ask();
        }
        if (r.error) { setMsg({ kind: 'error', text: r.error.message ?? PAY_FORM.notThrough }); setBusy(false); return; }
        approved = true;
        await finish(r.paymentIntent?.id ?? at.intentId);
      }
    } catch (err) {
      reportClientError(new Error(`invoice pay did not finish: ${err instanceof Error ? err.message : String(err)}`));
      trouble(approved ? 'not_recorded' : 'not_loaded');
      if (!approved || noMoney) { setMsg({ kind: 'error', text: noMoney ?? PAY_FORM.unreachable }); setBusy(false); return; }
      setMsg({ kind: 'wait', text: PAY_FORM.unconfirmed });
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
    <form className="pt-pay" noValidate onSubmit={pay} aria-label={submitLabel ?? `Pay invoice ${number}`} aria-busy={busy}>
      <p className="small">{lead ?? PAY_FORM.lead}</p>
      {!p && !msg && <div className="skeleton sk-line" aria-hidden="true" />}
      {p && (p.provider === 'fake' ? (
        <div className="pt-cardbox" data-testid="fake-card">
          <p className="small muted">{PAY_FORM.test}</p>
          {input('cname', PAY_FORM.name, card.name, (v) => setCard({ ...card, name: v }), { autoComplete: 'cc-name' })}
          {input('cnumber', PAY_FORM.number, card.number, (v) => setCard({ ...card, number: v }), { inputMode: 'numeric', autoComplete: 'cc-number', placeholder: '1234 1234 1234 1234' })}
          <div className="field-row">
            {input('cexp', PAY_FORM.exp, card.exp, (v) => setCard({ ...card, exp: v }), { inputMode: 'numeric', autoComplete: 'cc-exp', placeholder: 'MM / YY' })}
            {input('ccvc', PAY_FORM.cvc, card.cvc, (v) => setCard({ ...card, cvc: v }), { inputMode: 'numeric', autoComplete: 'cc-csc', placeholder: '123' })}
          </div>
        </div>
      ) : null)}
      <div className="pt-cardbox" ref={mount} role="group" aria-label="Card details" hidden={!p || p.provider === 'fake'} />
      {msg && <p className={`alert ${msg.kind === 'wait' ? 'alert--warn' : 'alert--error'}`} role={msg.kind === 'wait' ? 'status' : 'alert'}><span>{msg.text}</span></p>}
      <button className="btn btn--primary btn--lg btn--block pay-thumb" type="submit" disabled={!p || busy} aria-describedby="why-ownerpayform-195">{busy ? PAY_FORM.sending : submitLabel ?? INVOICE.pay(money(p?.amountCents ?? amountCents, { cents: true }))}</button><WhyDisabled id="why-ownerpayform-195" why={!p ? PAY_FORM.waitLoad : null} />
      <p className="pt-lock"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 7V5a4 4 0 0 1 8 0v2h1v8H3V7zm2 0h4V5a2 2 0 0 0-4 0z" fill="currentColor" /></svg>{PAY_FORM.lock}</p>
    </form>
  );
}
