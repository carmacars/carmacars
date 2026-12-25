'use client';
import { newestFirst } from '@/lib/sort';
import { useCallback, useEffect, useState } from 'react';
import { SkeletonLines } from '@/components/Skeleton';
import { Heatmaps } from './Heatmaps';
import { Player } from './Player';
import { agoWords } from '@/features/live/staff';
import { lensRead, pageName, type LensOverview, type LensPageRow, type LensRecRow } from './client';
import './lens.css';

// Admin and staff > Visitors > Lens (REQ-1096): what people do on the public pages. Overview (the pages where people got
// stuck, and where visits came from, AI answer engines named), Recordings and Heat maps. Staff only; nothing here holds
// anything a visitor typed.
type Tab = 'overview' | 'recordings' | 'heat';
const TABS: Array<[Tab, string]> = [['overview', 'Overview'], ['recordings', 'Recordings'], ['heat', 'Heat maps']];
const DAYS = [7, 30, 90];

export function LensPanel() {
  const [tab, setTab] = useState<Tab>('overview');
  const [days, setDays] = useState(7);
  const [focus, setFocus] = useState<{ path: string; device: LensPageRow['device'] } | null>(null);
  return (
    <div className="lens" data-testid="lens">
      <div className="lens-top">
        <div className="lens-seg" role="tablist" aria-label="Lens">
          {TABS.map(([k, label]) => <button type="button" role="tab" key={k} className={`lens-seg__b${tab === k ? ' is-on' : ''}`} aria-selected={tab === k} onClick={() => setTab(k)} data-testid={`lens-tab-${k}`}>{label}</button>)}
        </div>
        <label className="small lens-field"><span>Last</span>
          <select className="select" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Days">{DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</select></label>
      </div>
      {tab === 'overview' && <Overview days={days} onHeat={(p) => { setFocus(p); setTab('heat'); }} onRecs={() => setTab('recordings')} />}
      {tab === 'recordings' && <Recordings days={days} />}
      {tab === 'heat' && <HeatTab days={days} focus={focus} />}
    </div>
  );
}

function useRead<T>(what: string, p: Record<string, string | number | undefined>) {
  const key = what + JSON.stringify(p);
  const [st, setSt] = useState<{ k: string; d: T | null; err: string }>({ k: '', d: null, err: '' });
  useEffect(() => {
    let live = true;
    lensRead<T>(what, JSON.parse(key.slice(what.length)) as Record<string, string | number | undefined>)
      .then((x) => { if (live) setSt({ k: key, d: x, err: '' }); })
      .catch((e: unknown) => { if (live) setSt({ k: key, d: null, err: e instanceof Error ? e.message : 'Could not load' }); });
    return () => { live = false; };
  }, [what, key]);
  const cur = st.k === key ? st : null;
  return { d: cur?.d ?? null, err: cur?.err ?? '' };
}

function Overview({ days, onHeat, onRecs }: { days: number; onHeat: (p: { path: string; device: LensPageRow['device'] }) => void; onRecs: () => void }) {
  const { d, err } = useRead<LensOverview>('lens_overview', { days });
  if (err) return <p className="pt-note" role="alert">{err}</p>;
  if (!d) return <SkeletonLines />;
  const t = d.totals;
  const ai = d.channels.filter((c) => c.group === 'ai').reduce((a, c) => a + c.sessions, 0);
  const top = Math.max(1, ...d.channels.map((c) => c.sessions));
  return (
    <div className="lens-grid">
      <div className="adm-tiles" data-testid="lens-tiles">
        <div className="adm-tile"><span className="adm-tile__k">Page views</span><b className="adm-tile__v">{t.views}</b><span className="adm-tile__s">{t.sessions} visits</span></div>
        <div className="adm-tile"><span className="adm-tile__k">Rage clicks</span><b className="adm-tile__v">{t.rage}</b></div>
        <div className="adm-tile"><span className="adm-tile__k">Dead clicks</span><b className="adm-tile__v">{t.dead}</b></div>
        <div className="adm-tile"><span className="adm-tile__k">Read on average</span><b className="adm-tile__v">{t.avg_depth}%</b><span className="adm-tile__s">of the page</span></div>
      </div>
      <section className="lens-card" aria-labelledby="lens-trouble">
        <h2 className="d4" id="lens-trouble">Where people get stuck</h2>
        {d.pages.length ? (
          <ul className="lens-rows" data-testid="lens-trouble">
            {d.pages.map((p) => (
              <li key={`${p.path}|${p.device}`} className="lens-row">
                <span className="lens-row__name">{pageName(p)}</span>
                <span className="lens-chip lens-chip--r">{p.rage} rage</span><span className="lens-chip lens-chip--d">{p.dead} dead</span>
                <button type="button" className="btn btn--quiet btn--sm" onClick={() => onHeat({ path: p.path, device: p.device })}>Heat map</button>
              </li>))}
          </ul>) : <p className="vs-empty">No rage or dead clicks in this period.</p>}
        <button type="button" className="btn btn--quiet btn--sm" onClick={onRecs}>Watch recordings</button>
      </section>
      <section className="lens-card" aria-labelledby="lens-chan">
        <h2 className="d4" id="lens-chan">Where visits came from</h2>
        {ai > 0 && <p className="lens-ai" data-testid="lens-ai"><b>{ai}</b> from AI answer engines ({Math.round((ai / Math.max(d.sessions, 1)) * 100)}%)</p>}
        {d.channels.length ? (
          <ul className="lens-bars" data-testid="lens-channels">
            {d.channels.map((c) => (
              <li key={c.channel}><span className="lens-bars__k">{c.label}</span>
                <span className="lens-bars__t"><span className={`lens-bars__b lens-bars__b--${c.group}`} style={{ width: `${Math.max(3, (c.sessions / top) * 100)}%` }} /></span>
                <b>{c.sessions}</b></li>))}
          </ul>) : <p className="vs-empty">No visits kept yet.</p>}
      </section>
    </div>
  );
}

function Recordings({ days }: { days: number }) {
  const [kind, setKind] = useState<'all' | 'any' | 'rage' | 'dead'>('any');
  const { d, err } = useRead<{ rows: LensRecRow[] }>('lens_recordings', { days, kind });
  const [open, setOpen] = useState<number | null>(null);
  const pick = useCallback((v: number) => setOpen(v), []);
  return (
    <div className="lens-recs" data-testid="lens-recordings">
      <div className="lens-filters">
        <div className="lens-seg" role="group" aria-label="Show">
          {([['any', 'Trouble'], ['rage', 'Rage'], ['dead', 'Dead'], ['all', 'All']] as const).map(([k, label]) => <button type="button" key={k} className={`lens-seg__b${kind === k ? ' is-on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setOpen(null); }}>{label}</button>)}
        </div>
      </div>
      {err ? <p className="pt-note" role="alert">{err}</p> : !d ? <SkeletonLines /> : (
        <div className={`lens-split${open ? ' is-open' : ''}`}>
          <ul className="lens-rows">
            {d.rows.length === 0 && <li className="vs-empty">No recordings in this period.</li>}
            {newestFirst(d.rows, 'at').map((r) => (
              <li key={r.view}>
                <button type="button" className={`lens-row lens-row--btn${open === r.view ? ' is-on' : ''}`} onClick={() => setOpen(r.view)} data-testid="lens-rec">
                  <span className="lens-row__name">{pageName(r)}</span>
                  <span className="small muted">{r.who}{r.city ? `, ${r.city}` : ''} · {r.channel} · {agoWords(r.at)} · {r.seconds}s · read {r.depth}%</span>
                  {r.rage > 0 && <span className="lens-chip lens-chip--r">{r.rage} rage</span>}{r.dead > 0 && <span className="lens-chip lens-chip--d">{r.dead} dead</span>}
                </button>
              </li>))}
          </ul>
          {open && <div className="lens-split__view"><Player key={open} view={open} onOpen={pick} /><button type="button" className="btn btn--quiet btn--sm" onClick={() => setOpen(null)}>Close</button></div>}
        </div>)}
    </div>
  );
}

function HeatTab({ days, focus }: { days: number; focus: { path: string; device: LensPageRow['device'] } | null }) {
  const { d, err } = useRead<{ pages: LensPageRow[] }>('lens_pages', { days });
  if (err) return <p className="pt-note" role="alert">{err}</p>;
  if (!d) return <SkeletonLines />;
  return <Heatmaps pages={d.pages} startPath={focus?.path} startDevice={focus?.device} days={days} />;
}
