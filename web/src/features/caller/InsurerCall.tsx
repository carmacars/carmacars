'use client';
import { newestFirst } from '@/lib/sort';
import './caller.css';
import Link from '@/components/Link';
import { useState, type ReactNode } from 'react';
import { dayClock } from '@/features/live/staff';
import { phoneDo } from '@/features/phone/client';
import { noteProblem, claimGroups, claimHref, claimMoney, claimStanding, insurerHref, rateRowWords, type InsurerCard, type InsurerClaim, type LiveCall, type Portal } from './model';

// An insurance company on the phone (7362, REQ-1264 to 1267): the pop-up opens the insurer's active claims (the adjuster's own
// first), each with where it stands, the rate authorized and the last note, and a note box on each, so notes are written during
// the call. Below: the rates this adjuster and this company authorized before (by class), and the profile entries the site wrote by
// itself (calls, texts, emails, authorizations, approvals, payments) with the staff notes. The Call helper's tools sit above.

function NoteBox({ call, claim, insurer, onSaved, label }: { call: LiveCall; claim?: string; insurer: InsurerCard; onSaved: (body: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = noteProblem(body);
    if (problem) { setMsg({ ok: false, text: problem }); return; }
    setBusy(true); setMsg(null);
    try {
      await phoneDo('insurer_note_add', { body: body.trim(), call_id: call.id, ...(claim ? { booking_number: claim } : { insurer_id: insurer.insurer.id, ...(insurer.adjuster ? { adjuster_id: insurer.adjuster.id } : {}) }) });
      onSaved(body.trim()); setBody(''); setOpen(false); setMsg({ ok: true, text: 'Note added.' });
    } catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : 'Not saved. Try again.' }); }
    finally { setBusy(false); }
  };
  return (
    <div className="ic-note" data-testid="insurer-note">
      {open ? (
        <form className="rn-form" onSubmit={save}>
          <label className="small" htmlFor={`ic-${claim ?? 'profile'}-${call.id}`}>{label}</label>
          <textarea id={`ic-${claim ?? 'profile'}-${call.id}`} className="input rn-body" rows={2} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)}
            placeholder="What they said, what was agreed, what happens next" data-testid="insurer-note-body" autoFocus />
          <p className="rn-acts"><button type="submit" className="btn btn--primary btn--sm" disabled={busy} data-testid="insurer-note-save">{busy ? 'Saving' : 'Add note'}</button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setOpen(false)}>Cancel</button></p>
        </form>
      ) : <button type="button" className="btn btn--ghost btn--sm" onClick={() => { setOpen(true); setMsg(null); }} data-testid="insurer-note-open">{label}</button>}
      {msg && <span className={`small${msg.ok ? '' : ' cpop-warn'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</span>}
    </div>
  );
}

function Claim({ c, call, card, portal }: { c: InsurerClaim; call: LiveCall; card: InsurerCard; portal: Portal }) {
  const [added, setAdded] = useState<string | null>(null);
  const note = added ?? c.last_note?.body ?? null;
  return (
    <li className={`ic-claim${c.mine ? ' is-mine' : ''}`} data-testid="insurer-claim">
      <p className="ic-claim-head"><Link prefetch={false} className="link" href={claimHref(portal, c.booking_number)}><b>{c.booking_number}</b></Link>
        <span className="small">{c.claim_number ? ` claim ${c.claim_number}` : ' no claim number'} · {c.renter}</span></p>
      <p className="small ic-claim-line">{c.car ?? 'Car not set'}{c.plate ? ` (${c.plate})` : ''} · <span suppressHydrationWarning>{dayClock(c.pickup_at)}</span> to <span suppressHydrationWarning>{dayClock(c.return_at)}</span></p>
      <p className="small ic-claim-line"><b>{claimStanding(c)}</b>{c.authorized_daily_rate_cents != null ? ` · authorized ${claimMoney(c.authorized_daily_rate_cents)} a day${c.authorized_days ? ` for ${c.authorized_days} days` : ''}` : ''}
        {c.balance_cents ? ` · ${claimMoney(c.balance_cents)} owed${c.invoice_number ? ` on ${c.invoice_number}` : ''}` : ''}{!c.mine && c.adjuster ? ` · adjuster ${c.adjuster}` : ''}</p>
      {note && <p className="small ic-claim-note" data-testid="insurer-claim-note">Last note: {note}</p>}
      <NoteBox call={call} claim={c.booking_number} insurer={card} onSaved={setAdded} label={`Note on ${c.booking_number}`} />
    </li>
  );
}

function Rates({ title, rows }: { title: string; rows: InsurerCard['rates']['insurer'] }) {
  if (!rows.length) return null;
  return (<div className="ic-rates"><p className="small"><b>{title}</b></p><ul className="ic-list">{rows.map((r, i) => <li key={i} className="small">{rateRowWords(r)}</li>)}</ul></div>);
}

export function InsurerBody({ c, portal, tools }: { c: LiveCall; portal: Portal; tools: ReactNode }) {
  const card = c.insurer!;
  const [extra, setExtra] = useState<string[]>([]);
  const { mine, others } = claimGroups(card.claims);
  const adj = card.adjuster;
  return (
    <div className="cpop-body" data-testid="insurer-card">
      <dl className="cpop-kv">
        <div><dt>Company</dt><dd data-testid="insurer-name">{portal === 'admin' ? <Link prefetch={false} className="link" href={insurerHref(card.insurer.id)}>{card.insurer.name}</Link> : card.insurer.name}</dd></div>
        {adj && <div><dt>Adjuster</dt><dd data-testid="insurer-adjuster">{adj.name ?? adj.email}{adj.email && adj.name ? `, ${adj.email}` : ''}</dd></div>}
        <div><dt>Active claims</dt><dd data-testid="insurer-claim-count">{card.claims.length ? `${card.claims.length}${adj ? `, ${mine.length} with this adjuster` : ''}` : 'None open'}</dd></div>
      </dl>
      {tools}
      {card.claims.length > 0 && (
        <div className="ic-claims">
          {mine.length > 0 && <><p className="chelp-label">This adjuster&apos;s claims</p><ul className="ic-claim-list">{mine.map((x) => <Claim key={x.booking_number} c={x} call={c} card={card} portal={portal} />)}</ul></>}
          {others.length > 0 && <><p className="chelp-label">{mine.length ? 'Other active claims with this company' : 'Active claims with this company'}</p>
            <ul className="ic-claim-list">{others.map((x) => <Claim key={x.booking_number} c={x} call={c} card={card} portal={portal} />)}</ul></>}
        </div>)}
      <NoteBox call={c} insurer={card} onSaved={(b) => setExtra((e) => [b, ...e])} label={adj ? `Note on ${adj.name ?? 'this adjuster'}` : `Note on ${card.insurer.name}`} />
      {extra.length > 0 && <ul className="ic-list">{extra.map((b, i) => <li key={i} className="small">Just now: {b}</li>)}</ul>}
      <Rates title={adj ? `Rates ${adj.name ?? 'this adjuster'} authorized before` : 'Rates authorized before'} rows={card.rates.adjuster} />
      <Rates title={`Rates ${card.insurer.name} authorized before`} rows={card.rates.insurer} />
      {card.log.length > 0 && (
        <div className="ic-log" data-testid="insurer-log"><p className="small"><b>Profile</b></p>
          <ul className="ic-list">{newestFirst(card.log, 'at').slice(0, 6).map((l) => (
            <li key={l.id} className="small"><span suppressHydrationWarning>{dayClock(l.at)}</span> · {l.body}{l.by ? `, ${l.by}` : ''}</li>))}</ul></div>)}
      {portal === 'admin' && <p className="cpop-foot"><Link prefetch={false} className="btn btn--ghost btn--sm" href={insurerHref(card.insurer.id)} data-testid="insurer-open">Open the insurer&apos;s page</Link></p>}
    </div>
  );
}
