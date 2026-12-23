'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { allowOtherCard, linkCardPayment, lookupCardPayment, recordCardPayment } from '@/server/actions/card-tools';
import { DateInput } from '@/components/DateInput';

import { WhyDisabled } from '@/components/WhyDisabled';
// The card tools of a booking's money (Release 21): Record card payment (a card taken in the Airwallex dashboard or on a
// card reader, 0201), the same-card rule of a card-coverage rental with an Admin's override (0203), and (r35, 1081) an
// Admin's Link a payment taken outside the platform: the Airwallex payment id only, read at Airwallex and linked as the
// rental or the deposit. REQ-689: the Stripe Terminal S700 reader is removed. The database refuses with the reason, shown
// as written.
export interface CardRule { required: boolean; overridden?: boolean; override_reason?: string | null; brand?: string | null; last4?: string | null }
export interface CardToolsProps {
  booking: string; parts: Array<{ covers: string; open_cents: number }>; deposit_cents: number; depositTaken: boolean;
  rule: CardRule | null; isAdmin: boolean; mayRecord: boolean; mayCollect: boolean;
  /** r29: the Money tab's two panels: the rental panel's tools (no deposit hold), or the deposit panel's (the hold only) */
  only?: 'rental' | 'deposit';
}
const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t ? Math.round(Number(t) * 100) : null; };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const cardWords = (r: CardRule | null) => (r?.last4 ? `${(r.brand ?? 'card').replace(/^\w/, (c) => c.toUpperCase())} ending ${r.last4}` : 'the coverage card');

export function CardTools(x: CardToolsProps) {
  const router = useRouter();
  const [open, setOpen] = useState<'' | 'card' | 'override' | 'link'>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, run] = useTransition();
  const openRental = x.parts.filter((p) => p.covers !== 'later').reduce((t, p) => t + Math.max(p.open_cents, 0), 0);
  const blankRec = () => ({ covers: openRental > 0 ? 'both' : 'later', amount: '', last4: '', brand: '', source: 'dashboard', stripe_id: '', received_on: today(), note: '', same_card: false });
  const [rec, setRec] = useState(blankRec);
  const [found, setFound] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [link, setLink] = useState({ id: '', same_card: false, note: '' });
  const [linkSeen, setLinkSeen] = useState<string | null>(null);
  const linkAs: 'rental' | 'deposit' = x.only === 'deposit' ? 'deposit' : 'rental';
  const rule = x.rule?.required ? x.rule : null;
  const ruleApplies = (covers: string) => !!rule && !rule.overridden && ['rental', 'fees', 'both', 'balance'].includes(covers);
  const done = (ok: boolean, text: string) => { setMsg({ ok, text }); if (ok) { setOpen(''); router.refresh(); } };

  if (!x.mayRecord && !x.mayCollect && !rule && !x.isAdmin) return null;
  return (
    <div className="stack" data-testid="card-tools">
      {rule && x.only !== 'deposit' && <p className={`alert ${rule.overridden ? 'alert--info' : 'alert--warn'}`} role="status" data-testid="card-rule"><span>
        {rule.overridden ? <>Another card or method is allowed for this rental: {rule.override_reason}</>
          : <>Credit card coverage: the whole rental is paid on {cardWords(rule)}. Another card or method is refused.</>}
        {x.isAdmin && !rule.overridden && <> <button className="btn btn--quiet btn--sm" type="button" onClick={() => setOpen(open === 'override' ? '' : 'override')} data-testid="card-rule-override">Allow another card</button></>}
      </span></p>}
      <div className="row">
        {x.only !== 'deposit' && x.mayRecord && <button className="btn btn--ghost btn--sm" type="button" aria-expanded={open === 'card'} onClick={() => setOpen(open === 'card' ? '' : 'card')} data-testid="ct-record-open">Record card payment</button>}
        {x.isAdmin && (linkAs === 'rental' || (x.deposit_cents > 0 && !x.depositTaken)) && <button className="btn btn--ghost btn--sm" type="button" aria-expanded={open === 'link'} onClick={() => setOpen(open === 'link' ? '' : 'link')} data-testid={`ct-link-open-${linkAs}`}>Link a payment taken outside the platform</button>}
      </div>

      {open === 'override' && (
        <form className="adm-form adm-form--narrow" aria-label="Allow another card" data-testid="ct-override" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await allowOtherCard({ booking: x.booking, reason: why }); done(r.ok, r.ok ? 'Another card or method is allowed for this rental.' : r.message); }); }}>
          <div className="field adm-field adm-field--wide"><label className="label" htmlFor="ct-why">Reason (10 characters or more, kept on the booking)</label><input className="input" id="ct-why" value={why} onChange={(e) => setWhy(e.target.value)} data-testid="ct-why" /></div>
          <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Allow</button>
        </form>)}

      {open === 'link' && (
        <form className="adm-form adm-form--narrow" aria-label="Link a payment taken outside the platform" data-testid="ct-link" onSubmit={(e) => { e.preventDefault(); setMsg(null); run(async () => {
          const r = await linkCardPayment({ booking: x.booking, id: link.id, as: linkAs, same_card: link.same_card, note: link.note });
          if (r.ok) { setLink({ id: '', same_card: false, note: '' }); setLinkSeen(null); }
          done(r.ok, r.ok ? (r.data.held ? 'Linked: the deposit is held on the card.' : r.data.captured ? 'Linked: the deposit was charged and is kept as captured.' : `Linked as a rental payment.${r.data.confirmed ? ' The booking is confirmed.' : ''}`) : r.message);
        }); }}>
          <p className="small muted">{linkAs === 'deposit'
            ? 'A deposit taken in the Airwallex dashboard or through a payment link. A hold waiting to be captured is kept as held (settle it as any hold); a charged deposit is kept as captured. It must be the whole deposit.'
            : 'A charge taken in the Airwallex dashboard or through a payment link. The processor gives the amount and the card; it may not be more than is open for the rental and fees.'}</p>
          <div className="adm-fields">
            <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`ct-link-id-${linkAs}`}>Payment id (int_ from Airwallex)</label>
              <span className="row"><input className="input" id={`ct-link-id-${linkAs}`} value={link.id} onChange={(e) => { setLink({ ...link, id: e.target.value.trim() }); setLinkSeen(null); }} placeholder="int_..." autoComplete="off" data-testid="ct-link-id" />
                <><button className="btn btn--quiet btn--sm" type="button" disabled={pending || !link.id} data-testid="ct-link-lookup" onClick={() => run(async () => {
                  const r = await lookupCardPayment({ booking: x.booking, id: link.id });
                  if (!r.ok) { setLinkSeen(null); setMsg({ ok: false, text: r.message }); return; }
                  const v = r.data;
                  setLinkSeen(`Found: ${v.status === 'requires_capture' ? `a hold of ${fmt(v.capturable_cents)}` : `${fmt(v.amount_cents)} ${v.status === 'succeeded' ? 'paid' : v.status.replace(/_/g, ' ')}`}${v.last4 ? ` on ${v.brand ?? 'card'} ending ${v.last4}` : ''}.`);
                })} aria-describedby="why-cardtools-90">Look up</button><WhyDisabled id="why-cardtools-90" why={((!link.id)) ? 'Paste the payment id first' : null} /></></span>
              {linkSeen && <span className="small" data-testid="ct-link-found">{linkSeen}</span>}</div>
            <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`ct-link-note-${linkAs}`}>Note (optional)</label><input className="input" id={`ct-link-note-${linkAs}`} value={link.note} onChange={(e) => setLink({ ...link, note: e.target.value })} /></div>
          </div>
          {linkAs === 'rental' && ruleApplies('both') && <label className="check" htmlFor="ct-link-same"><input type="checkbox" role="switch" className="switch" id="ct-link-same" checked={link.same_card} onChange={(e) => setLink({ ...link, same_card: e.target.checked })} /> <span>This is the same card as the coverage card ({cardWords(rule)})</span></label>}
          <><button className="btn btn--primary btn--sm" type="submit" disabled={pending || !link.id} data-testid="ct-link-save" aria-describedby="why-cardtools-100">{pending ? 'Linking' : linkAs === 'deposit' ? 'Link as the deposit' : 'Link as a rental payment'}</button><WhyDisabled id="why-cardtools-100" why={((!link.id)) ? 'Paste the payment id first' : null} /></>
        </form>)}

      {open === 'card' && (
        <form className="adm-form adm-form--narrow" aria-label="Record card payment" data-testid="ct-record" onSubmit={(e) => { e.preventDefault(); run(async () => {
          const r = await recordCardPayment({ booking: x.booking, covers: rec.covers, amount_cents: cents(rec.amount), last4: rec.last4, brand: rec.brand, source: rec.source,
            stripe_id: rec.stripe_id || null, received_on: rec.received_on, note: rec.note, same_card: rec.same_card });
          if (r.ok) { setRec(blankRec()); setFound(null); }
          done(r.ok, r.ok ? (r.data.held ? 'Deposit hold recorded: it is held on the card.' : `Recorded.${r.data.confirmed ? ' The booking is confirmed.' : ''}`) : r.message);
        }); }}>
          <p className="small muted">A card taken in the Airwallex dashboard or on a card reader, outside this site. A deposit hold needs its payment id, so it can be captured or released from Settle the deposit.</p>
          <div className="adm-fields">
            <div className="field adm-field"><label className="label" htmlFor="ct-covers">For</label>
              <select className="select" id="ct-covers" value={rec.covers} onChange={(e) => setRec({ ...rec, covers: e.target.value })} data-testid="ct-covers">
                <option value="both">Rental and fees</option><option value="rental">Rental</option><option value="fees">Fees</option><option value="later">Later charges</option><option value="deposit">Deposit hold</option></select></div>
            <div className="field adm-field"><label className="label" htmlFor="ct-source">Taken</label>
              <select className="select" id="ct-source" value={rec.source} onChange={(e) => setRec({ ...rec, source: e.target.value })} data-testid="ct-source">
                <option value="dashboard">In the Airwallex dashboard or a payment link</option><option value="reader">On a card reader</option></select></div>
            <div className="field adm-field"><label className="label" htmlFor="ct-last4">Last 4 digits</label><input className="input" id="ct-last4" inputMode="numeric" maxLength={4} value={rec.last4} onChange={(e) => setRec({ ...rec, last4: e.target.value.replace(/\D/g, '') })} data-testid="ct-last4" /></div>
            <div className="field adm-field"><label className="label" htmlFor="ct-amount">Amount ($)</label><input className="input" id="ct-amount" inputMode="decimal" value={rec.amount} onChange={(e) => setRec({ ...rec, amount: e.target.value })} placeholder={rec.covers === 'deposit' ? (x.deposit_cents / 100).toFixed(2) : ''} data-testid="ct-amount" /></div>
            <div className="field adm-field adm-field--wide"><label className="label" htmlFor="ct-sid">Payment id (optional for a payment: int_ from Airwallex)</label>
              <span className="row"><input className="input" id="ct-sid" value={rec.stripe_id} onChange={(e) => { setRec({ ...rec, stripe_id: e.target.value.trim() }); setFound(null); }} placeholder="int_..." data-testid="ct-sid" />
                <><button className="btn btn--quiet btn--sm" type="button" disabled={pending || !rec.stripe_id} data-testid="ct-lookup" onClick={() => run(async () => {
                  const r = await lookupCardPayment({ booking: x.booking, id: rec.stripe_id });
                  if (!r.ok) { setFound(null); setMsg({ ok: false, text: r.message }); return; }
                  const v = r.data;
                  setFound(`Found: ${v.status === 'requires_capture' ? `a hold of ${fmt(v.capturable_cents)}` : `${fmt(v.amount_cents)} ${v.status === 'succeeded' ? 'paid' : v.status.replace(/_/g, ' ')}`}${v.last4 ? ` on ${v.brand ?? 'card'} ending ${v.last4}` : ''}.`);
                  setRec((s) => ({ ...s, last4: s.last4 || (v.last4 ?? ''), brand: v.brand ?? s.brand, amount: s.amount || ((v.status === 'requires_capture' ? v.capturable_cents : v.amount_cents) / 100).toFixed(2) }));
                })} aria-describedby="why-cardtools-122">Look up</button><WhyDisabled id="why-cardtools-122" why={((!rec.stripe_id)) ? 'Add the payment id first' : null} /></></span>
              {found && <span className="small" data-testid="ct-found">{found}</span>}</div>
            {rec.covers !== 'deposit' && <div className="field adm-field"><label className="label" htmlFor="ct-on">Paid on</label><DateInput className="input" id="ct-on" type="date" value={rec.received_on} max={today()} onChange={(e) => setRec({ ...rec, received_on: e.target.value })} /></div>}
            <div className="field adm-field adm-field--wide"><label className="label" htmlFor="ct-note">Note (optional)</label><input className="input" id="ct-note" value={rec.note} onChange={(e) => setRec({ ...rec, note: e.target.value })} /></div>
          </div>
          {ruleApplies(rec.covers) && <label className="check" htmlFor="ct-same"><input type="checkbox" role="switch" className="switch" id="ct-same" checked={rec.same_card} onChange={(e) => setRec({ ...rec, same_card: e.target.checked })} data-testid="ct-same" /> <span>This is the same card as the coverage card ({cardWords(rule)})</span></label>}
          <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="ct-record-save">{pending ? 'Saving' : 'Record it'}</button>
        </form>)}

      {msg && <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid="ct-message"><span>{msg.text}</span></p>}
    </div>
  );
}
