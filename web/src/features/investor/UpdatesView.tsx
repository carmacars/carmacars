'use client';
import { newestFirst } from '@/lib/sort';
import { useMemo, useState } from 'react';
import { AREAS, filterUpdates, type Area, type Update } from '../app-words/investor-updates';
import { UPDATES } from '@/features/app-words/investor';

const day = (d: string) => new Intl.DateTimeFormat('en-CA', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));

const FIRST = 5;

// The investor Updates page (release 29): a search box and an area filter over every release, newest first.
export function UpdatesView({ updates, preview = false }: { updates: Update[]; preview?: boolean }) {
  const [q, setQ] = useState('');
  const [area, setArea] = useState<Area | ''>('');
  const shown = useMemo(() => newestFirst(filterUpdates(updates, q, area), 'date'), [updates, q, area]);
  // REQ-1302: every release at once was 80 phone screens; a search or an area shows every match
  const [all, setAll] = useState(false);
  const listed = all || q || area ? shown : shown.slice(0, FIRST);
  const count = shown.reduce((n, u) => n + u.areas.reduce((m, a) => m + a.items.length, 0), 0);
  return (
    <section className="stack iv-updates" aria-labelledby="iv-updates-h" data-testid="investor-updates">
      <div className="pt-card">
        <h1 className="d3" id="iv-updates-h">{UPDATES.title}</h1>
        <p className="muted">{UPDATES.lead}</p>
        {preview && <p className="small muted" data-testid="updates-preview">{UPDATES.preview}</p>}
        <div className="iv-updates__tools" role="search">
          <label className="field"><span className="label">{UPDATES.search}</span>
            <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={UPDATES.searchHint} data-testid="updates-search" /></label>
          <label className="field"><span className="label">{UPDATES.area}</span>
            <select className="select" value={area} onChange={(e) => setArea(e.target.value as Area | '')} data-testid="updates-area">
              <option value="">{UPDATES.everyArea}</option>{AREAS.map((a) => <option key={a} value={a}>{a}</option>)}</select></label>
        </div>
        <p className="small muted" role="status" data-testid="updates-count">{UPDATES.count(shown.length, count)}</p>
      </div>
      {/* order: newest first (shown) */ listed.map((u) => (
        <article key={u.release} className="pt-card iv-release" aria-labelledby={`rel-${u.release}`} data-testid={`release-${u.release}`}>
          <header className="iv-release__head">
            <h2 className="d4" id={`rel-${u.release}`}>{u.title}</h2>
            <time className="small muted" dateTime={u.date}>{UPDATES.live(day(u.date))}</time>
          </header>
          <p>{u.summary}</p>
          <details key={`${q}|${area}`} className="pt-more" open={!!(q || area)}><summary>{UPDATES.added(u.areas.reduce((m, a) => m + a.items.length, 0))}</summary><div className="pt-more__body">
            {u.areas.map((a) => (
              <div key={a.area} className="iv-release__area">
                <h3 className="label">{a.area}</h3>
                <ul className="small">{a.items.map((i) => <li key={i}>{i.replaceAll('**', '')}</li>)}</ul>
              </div>))}
          </div></details>
        </article>))}
      {listed.length < shown.length && <p><button type="button" className="btn btn--ghost" onClick={() => setAll(true)} data-testid="updates-older">{UPDATES.older(shown.length - listed.length)}</button></p>}
      {!shown.length && <p className="pt-card muted" data-testid="updates-none">{UPDATES.none}</p>}
    </section>
  );
}
