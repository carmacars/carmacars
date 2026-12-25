'use client';
import './phone.css';
import { useState } from 'react';
import { OPEN_CARD_EVENT, searchDesk, type CardRef, type DeskInsurer } from '@/features/caller/desk';
import type { DeskState } from './client';
import { dismiss, openDialer, placeCall } from './voice';

// The phone's Insurance tab (REQ-1324): the companies with open claims first, each with its adjusters. Call places the call and
// opens the claims card; Claims opens the card alone, for a call on another phone.

const openCard = (detail: CardRef) => window.dispatchEvent(new CustomEvent<CardRef>(OPEN_CARD_EVENT, { detail }));
const claimWords = (n: number) => (n ? `${n} open claim${n === 1 ? '' : 's'}` : null);

function DeskRow({ name, callAs, phone, sub, card, small }: { name: string; callAs: string; phone: string | null; sub: string | null; card: CardRef; small?: boolean }) {
  return (
    <div className={`vc-ins__row${small ? ' vc-ins__row--adj' : ''}`}>
      <span className="vc-contact__t"><span className="vc-ins__n">{name}</span>{sub && <span className="vc-contact__s">{sub}</span>}</span>
      {phone && <button type="button" className="vc-ins__b vc-ins__b--go" onClick={() => { openCard(card); void placeCall({ number: phone, name: callAs }); }} aria-label={`Call ${callAs}`} data-testid="insurance-call">Call</button>}
      <button type="button" className="vc-ins__b" onClick={() => { dismiss(); openCard(card); }} aria-label={`Claims with ${callAs}`} data-testid="insurance-claims">Claims</button>
    </div>
  );
}

function DeskCompany({ i, searching }: { i: DeskInsurer; searching: boolean }) {
  const always = searching || i.open_claims > 0;
  const [open, setOpen] = useState(false);
  return (
    <li data-testid="insurance-company">
      <DeskRow name={i.name} callAs={i.name} phone={i.phone} sub={claimWords(i.open_claims)} card={{ insurer_id: i.id, adjuster_id: null }} />
      {!always && i.adjusters.length > 0 && <button type="button" className="vc-link vc-ins__more" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="insurance-adjusters">
        {open ? 'Hide adjusters' : `${i.adjusters.length} adjuster${i.adjusters.length === 1 ? '' : 's'}`}<span className="vh"> at {i.name}</span></button>}
      {(always || open) && i.adjusters.map((a) => <DeskRow key={a.id} small name={a.name} callAs={`${a.name} (${i.name})`} phone={a.phone} sub={claimWords(a.open_claims)}
        card={{ insurer_id: i.id, adjuster_id: a.id }} />)}
    </li>
  );
}

export function InsuranceTab({ desk, reload }: { desk: DeskState; reload: () => void }) {
  const [q, setQ] = useState('');
  if (!desk) return <p className="small muted" role="status">Loading...</p>;
  if (typeof desk === 'string') return (
    <div className="vc-contacts"><p className="alert alert--warn small" role="alert"><span>The companies did not load.</span></p>
      <button type="button" className="vc-link" onClick={reload}>Try again</button></div>);
  const found = searchDesk(desk.insurers, q);
  const groups = [{ title: 'Open claims', list: found.filter((i) => i.open_claims > 0) }, { title: 'Other companies', list: found.filter((i) => !i.open_claims) }].filter((g) => g.list.length);
  return (
    <div className="vc-contacts" data-testid="voice-insurance">
      <label className="vh" htmlFor="vc-insurer">Find an insurance company</label>
      <input id="vc-insurer" className="input vc-find" type="search" autoComplete="off" autoFocus value={q} placeholder="Company, adjuster or number"
        onChange={(e) => setQ(e.target.value.slice(0, 60))} data-testid="insurance-find" />
      {groups.length === 0 ? <p className="small muted" role="status">{q.trim() ? 'No company found.' : 'No company saved yet.'}</p>
        : <div className="vc-ins">{groups.map((g) => (
            <section key={g.title} aria-label={g.title}>
              <h3 className="vc-ins__h">{g.title}</h3>
              <ul>{g.list.map((i) => <DeskCompany key={i.id} i={i} searching={!!q.trim()} />)}</ul>
            </section>))}</div>}
    </div>
  );
}

/** Insurance replacements, page head: the phone on its Insurance tab. */
export function CallInsurerButton() {
  return <button type="button" className="btn btn--ghost btn--sm" onClick={() => openDialer('insurance')} data-testid="call-insurer">Call an insurer</button>;
}
