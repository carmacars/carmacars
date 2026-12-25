'use client';
import { useEffect, useRef, useState } from 'react';
import { hasCardBox, loadCardJs, type CardJs } from '@/lib/card-js';
import { money } from '@/lib/format';
import { noticeIfStale } from '@/lib/client-error/recover';
import { reportClientError } from '@/lib/client-error/report';
import { payLinkFakeConfirm, payLinkFinish, payLinkHoldSaved, payLinkStandardHold, payLinkStart, type PayLinkStart } from '@/server/actions/paylink';

import { WhyDisabled } from '@/components/WhyDisabled';
// The card form of a pay link (0129): the processor's card form in its own frame (locally, the fake adapter's test
// card form). The result is read again from the processor on the server and recorded there.

export function PayLinkForm({ token, kind, amountCents, legalName, backTo = null, savedCard = null, debitOk = false, debitDepositCents = null }: { token: string; kind: 'charge' | 'hold' | 'setup'; amountCents: number; legalName: string; backTo?: string | null;
  /** REQ-1293: a deposit hold: the card on file, placed in one tap; another card opens the form */ savedCard?: string | null;
  /** 0230: the booking takes a debit or prepaid card (an Admin's override, the site-wide setting, a car needing no credit card) */ debitOk?: boolean;
  /** 0262: the deposit with a debit or prepaid card (higher), said before the card is entered */ debitDepositCents?: number | null }) {
  const [p, setP] = useState<PayLinkStart | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [card, setCard] = useState({ number: '', exp: '', cvc: '' });
  const [msg, setMsg] = useState<string | null>(null);
  // 0213: a card refused (debit or prepaid) leaves the link open with a new authorization: the form loads again
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [form, setForm] = useState(!savedCard);
  const box = useRef<{ js: CardJs; elements: unknown } | null>(null);
  const mount = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!form) return;
    let live = true;
    payLinkStart(token).then(async (r) => {
      if (!live) return;
      if (!r.ok) { reportClientError(new Error(`pay link refused: ${r.message.slice(0, 160)}`)); setFatal(r.message); return; }
      setP(r.data);
      if (hasCardBox(r.data.provider) && mount.current) {
        const js = (await loadCardJs(r.data.provider)) as unknown as CardJs;
        const elements = js.elements({ clientSecret: r.data.clientSecret });
        mount.current.replaceChildren();
        elements.create('payment').mount(mount.current);
        box.current = { js, elements };
      }
    }).catch((e) => {
      if (noticeIfStale(e) || !live) return;
      reportClientError(new Error(`pay link form did not load: ${e instanceof Error ? e.message : String(e)}`));
      setFatal('The card form did not load. Reload the page.');
    });
    return () => { live = false; };
  }, [token, round, form]);

  const holdSaved = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await payLinkHoldSaved(token);
      if (r.ok && r.data.ok) { setDone(true); return; }
      setMsg((r.ok ? r.data.message : r.message) ?? 'The saved card was not accepted. Enter a card below.');
      if (r.ok) setForm(true);
    } catch { setMsg('We could not finish. Reload the page to see if the hold was placed.'); }
    setBusy(false);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    if (!name.trim()) { setMsg('Enter the name on the card.'); return; }
    setBusy(true); setMsg(null);
    try {
      if (p.provider === 'fake') {
        const c = await payLinkFakeConfirm(token, { number: card.number, name, exp: card.exp });
        if (!c.ok) { setMsg(c.message); setBusy(false); return; }
        if (!['succeeded', 'requires_capture'].includes(c.data.status)) { setMsg(c.data.error ?? 'Your card was declined.'); setBusy(false); return; }
      } else if (box.current) {
        const params = { elements: box.current.elements, redirect: 'if_required' as const, confirmParams: { payment_method_data: { billing_details: { name } }, return_url: location.href } };
        let r = kind === 'setup' ? await box.current.js.confirmSetup(params) : await box.current.js.confirmPayment(params);
        // r42: a deposit hold asks for a longer hold (an extended authorization). Refused for that alone: the same hold
        // is asked once more as a standard one, so the longer hold never stops the renter
        if (r.error && kind === 'hold') {
          const s = await payLinkStandardHold(token, r.error.message ?? '').catch(() => null);
          if (s?.ok && s.data.retry) r = await box.current.js.confirmPayment(params);
        }
        if (r.error) { setMsg(r.error.message ?? 'Your card was declined.'); setBusy(false); return; }
      }
      const f = await payLinkFinish(token);
      if (f.ok && !f.data.ok && (f.data.reason === 'card_not_credit' || f.data.reason === 'hold_amount')) { setMsg(f.data.message ?? 'Please use a credit card. If you only have a debit or prepaid card, contact us.'); setBusy(false); setRound((x) => x + 1); return; }
      if (!f.ok || !f.data.ok) { setMsg(f.ok ? f.data.reason ?? 'The card was not accepted.' : f.message); setBusy(false); return; }
      setDone(true);
    } catch { setMsg('We could not finish. If your card was charged, we will see it: call us.'); setBusy(false); }
  };

  // r46: Chrome on Android translates the page by itself, putting its own elements in place of React's text; React then
  // failed to remove a node it no longer found ("Failed to execute 'removeChild' on 'Node'"). The form's changing words
  // (amounts, Working, the messages) are kept out of translation, and the processor's box holds no React child (the loading line
  // is beside it, so its mount and React never touch the same nodes).
  if (fatal) return <p className="alert alert--error" role="alert" translate="no"><span>{fatal}</span></p>;
  if (done) return <p className="alert alert--ok" role="status" data-testid="paylink-done" translate="no"><span className="alert__title">{kind === 'hold' ? 'Hold placed' : kind === 'setup' ? 'Card saved' : 'Paid'}</span><span>Thank you. {kind === 'charge' ? 'Your receipt is on its way by email.' : 'Nothing was charged now.'} You can hand the device back.</span>{backTo && <a className="btn btn--ghost btn--sm" href={backTo} data-testid="paylink-back">Back to the job</a>}</p>;
  if (!form) return (
    <div className="pt-pay stack" translate="no" aria-busy={busy} data-testid="paylink-saved">
      <button className="btn btn--primary btn--lg btn--block pay-thumb" type="button" disabled={busy} onClick={holdSaved} data-testid="paylink-saved-hold">{busy ? 'Working' : `Hold ${money(amountCents, { cents: true })} on ${savedCard}`}</button>
      <button className="btn btn--ghost btn--block" type="button" disabled={busy} onClick={() => { setMsg(null); setForm(true); }} data-testid="paylink-other-card">Use another card</button>
      {msg && <p className="alert alert--error" role="alert"><span>{msg}</span></p>}
    </div>
  );
  return (
    <form className="pt-pay stack" noValidate onSubmit={submit} aria-label="Card" aria-busy={!p || busy} translate="no">
      <div className="field"><label className="label" htmlFor="pl-name">Name on the card</label>
        <input className="input" id="pl-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="cc-name" placeholder={legalName} aria-describedby="pl-name-h" />
        <p className="hint" id="pl-name-h">{debitOk ? 'A credit card in the renter\'s name is preferred. This booking also takes a debit or prepaid card in the renter\'s name.' : 'A credit card in the renter\'s name. If you only have a debit or prepaid card, contact us.'}</p></div>
      {p?.provider === 'fake' ? (
        <div className="pt-cardbox stack" data-testid="fake-card">
          <p className="small muted">Test mode: use a test card, for example 4242 4242 4242 4242.</p>
          <div className="field"><label className="label" htmlFor="pl-num">Card number</label><input className="input" id="pl-num" inputMode="numeric" autoComplete="cc-number" value={card.number} onChange={(e) => setCard({ ...card, number: e.target.value })} /></div>
          <div className="field-row">
            <div className="field"><label className="label" htmlFor="pl-exp">Expiry (MM / YY)</label><input className="input" id="pl-exp" inputMode="numeric" autoComplete="cc-exp" value={card.exp} onChange={(e) => setCard({ ...card, exp: e.target.value })} /></div>
            <div className="field"><label className="label" htmlFor="pl-cvc">Security code</label><input className="input" id="pl-cvc" inputMode="numeric" autoComplete="cc-csc" value={card.cvc} onChange={(e) => setCard({ ...card, cvc: e.target.value })} /></div>
          </div>
        </div>
      ) : <div className="pt-cardwrap"><div className="pt-cardbox" ref={mount} role="group" aria-label="Card details" />{!p && <div className="skeleton sk-line" aria-hidden="true" />}</div>}
      {debitOk && kind !== 'setup' && <p className="small muted" data-testid="paylink-debit-note">With a debit or prepaid card, {kind === 'hold' ? 'this hold lowers' : 'a deposit hold lowers'} the money available on the card or account until it is released, and the release can take several business days.{debitDepositCents ? ` The deposit is ${money(debitDepositCents, { cents: true })} with a debit or prepaid card.` : ''}</p>}
      {msg && <p className="alert alert--error" role="alert" data-testid="paylink-message"><span>{msg}</span></p>}
      <><button className="btn btn--primary btn--lg btn--block pay-thumb" type="submit" disabled={!p || busy} data-testid="paylink-submit" aria-describedby="why-paylinkform-110">{busy ? 'Working' : kind === 'hold' ? `Place the hold of ${money(amountCents, { cents: true })}` : kind === 'setup' ? 'Save the card' : `Pay ${money(amountCents, { cents: true })}`}</button><WhyDisabled id="why-paylinkform-110" why={((!p)) ? 'Wait for the card form to finish loading' : null} /></>
    </form>
  );
}
