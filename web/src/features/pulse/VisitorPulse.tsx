'use client';
import { useEffect, useRef, useState } from 'react';
import { HOME_BOUNDS, REFRESH_MS, frameBounds } from '@/features/live-map/config';
import { MapEngine, type EngineEvents, type PinSpec } from '@/features/live-map/engine';
import { bars, change, topLocations, type Pulse } from './model';
import './pulse.css';

// REQ-676 and REQ-677: the live visitor map and the visitor totals on the home page of every portal that is not Admin's
// Visitors page (owners, investors, every staff function). Anonymous: a dot is a city, the totals are unique browsers with
// bots and staff left out (migration 5680). The street map is the Live map's own engine (OpenStreetMap tiles).
const NONE: EngineEvents = { select: () => {}, hover: () => {}, moved: () => {} };
const day = (s: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T12:00:00Z`));

function Tile({ label, value, delta, testId }: { label: string; value: number; delta?: string | null; testId: string }) {
  return (
    <div className="vp-tile" data-testid={testId}>
      <span className="vp-tile__label">{label}</span>
      <b className="vp-tile__value">{value.toLocaleString('en-CA')}</b>
      {delta ? <span className={`vp-tile__delta${delta.startsWith('-') ? ' is-down' : ''}`}>{delta}</span> : null}
    </div>);
}

function Bars({ title, items, testId }: { title: string; items: Array<{ key: string; label: string; n: number }>; testId: string }) {
  const h = bars(items.map((i) => i.n));
  return (
    <figure className="vp-bars" data-testid={testId}>
      <figcaption>{title}</figcaption>
      <ol>
        {items.map((i, k) => (
          <li key={i.key} title={`${i.label}: ${i.n}`}>
            <span className="vp-bars__bar" style={{ height: `${h[k]}%` }} />
            <span className="vp-bars__n">{i.n}</span>
            <span className="vp-bars__l">{i.label}</span>
          </li>))}
      </ol>
    </figure>);
}

export function VisitorPulse() {
  const [d, setD] = useState<Pulse | null>(null);
  const [err, setErr] = useState(false);
  const [globe, setGlobe] = useState(false);
  const [hide, setHide] = useState(false);
  const [mode, setMode] = useState<'loading' | 'map' | 'list'>('loading');
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<MapEngine | null>(null);

  useEffect(() => {
    let dead = false;
    const load = async () => {
      try {
        const r = await fetch('/api/pulse', { cache: 'no-store' });
        if (!r.ok) throw new Error(String(r.status));
        const j = (await r.json()) as Pulse;
        if (!dead) { setD(j); setErr(false); }
      } catch { if (!dead) setErr(true); }
    };
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => { dead = true; clearInterval(t); };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const e = new MapEngine(el, NONE, { tv: false, scale: 1 });
    engine.current = e;
    let dead = false;
    void e.start().then((m) => { if (!dead) setMode(m === 'map' ? 'map' : 'list'); });
    return () => { dead = true; e.destroy(); engine.current = null; };
  }, []);

  useEffect(() => {
    const e = engine.current;
    if (!e || mode !== 'map' || !d) return;
    // our palette: cyan dots are visitors (violet when idle), green dots are rentals confirmed in 24 hours, each with an arc from home base
    const orders = d.orders.map((o, i): PinSpec => ({ id: `o${i}`, lng: o.lng, lat: o.lat, colour: '#34d399', stage: 'order', hot: true, live: false, fresh: false,
      label: o.city ?? 'Order', who: o.city ?? 'Order', known: false, lead: false, score: 0 }));
    const visitors = d.places.map((p, i): PinSpec => ({ id: `p${i}`, lng: p.lng, lat: p.lat, colour: p.live > 0 ? '#22d3ee' : '#6366f1', stage: 'visitor', hot: p.n >= 5, live: p.live > 0, fresh: false,
      label: p.city ?? 'Visitor', who: p.city ?? 'Visitor', known: false, lead: false, score: 0 }));
    const pins = [...visitors, ...orders];
    e.setHq(d.hq); e.setOrders(d.hq ? d.orders.map((o): [number, number] => [o.lng, o.lat]) : []);
    e.setPins(pins);
    e.frame(HOME_BOUNDS, frameBounds(pins), { top: 24, right: 24, bottom: 24, left: 24 });
  }, [d, mode]);

  // read once after the first paint (the server cannot know it)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { setHide(localStorage.getItem('cc-vp-hide') === '1'); } catch { /* private mode */ } }, []);
  useEffect(() => { if (mode === 'map') engine.current?.setGlobe(globe); }, [globe, mode]);
  const toggleHide = () => setHide((h) => { try { localStorage.setItem('cc-vp-hide', h ? '0' : '1'); } catch { /* private mode */ } return !h; });
  const cities = d ? d.places.filter((p) => p.city).slice(0, 5) : [];
  return (
    <section className={`vp${hide ? ' vp--hide' : ''}`} aria-label="Visitors" data-testid="visitor-pulse">
      <header className="vp__head">
        <h2>Visitors</h2>
        <div className="vp__acts">
          <button type="button" className="btn btn--sm btn--ghost" aria-pressed={hide} onClick={toggleHide} data-testid="vp-hide">{hide ? 'Show numbers' : 'Hide numbers'}</button>
          {mode === 'map' && <button type="button" className="btn btn--sm btn--ghost" aria-pressed={globe} onClick={() => setGlobe((g) => !g)} data-testid="vp-globe">{globe ? 'Flat map' : 'Globe'}</button>}
        </div>
        <p className="vp__live" data-testid="vp-live"><span className="vp__dot" aria-hidden="true" />{d ? `${d.live_now} on the site now` : 'Loading'}</p>
      </header>
      <div className="vp__tiles">
        <Tile label="Today" value={d?.today ?? 0} delta={d ? change(d.today, d.yesterday) : null} testId="vp-today" />
        <Tile label="Yesterday" value={d?.yesterday ?? 0} testId="vp-yesterday" />
        <Tile label="Requests today" value={d?.requests_today ?? 0} testId="vp-requests" />
        <Tile label="Booked today" value={d?.bookings_today ?? 0} testId="vp-booked" />
        <Tile label="This week" value={d?.this_week ?? 0} delta={d ? change(d.this_week, d.last_week) : null} testId="vp-week" />
        <Tile label="Last week" value={d?.last_week ?? 0} testId="vp-last-week" />
      </div>
      <div className="vp__map" ref={box} data-testid="vp-map" hidden={mode === 'list'} />
      {mode === 'list' && (
        <ul className="vp__cities" data-testid="vp-cities">{cities.length ? cities.map((c) => <li key={`${c.lat},${c.lng}`}>{c.city}: {c.n}</li>) : <li>No visits to place yet.</li>}</ul>)}
      {d && (
        <div className="vp__top" data-testid="vp-top">
          <p className="vp__legend"><span className="vp__sw vp__sw--v" aria-hidden="true" /> Visitors <span className="vp__sw vp__sw--o" aria-hidden="true" /> Orders, last 24 hours</p>
          <ol>{topLocations(d.places).map((c) => <li key={c.city}><span>{c.city}</span><b>{c.n}</b></li>)}</ol>
        </div>)}
      {err && <p className="vp__err" role="status">The visitors could not be read. Trying again in 30 seconds.</p>}
      {d && (
        <div className="vp__charts">
          <Bars title="Day by day" testId="vp-days" items={d.days.map((x) => ({ key: x.day, label: day(x.day), n: x.n }))} />
          <Bars title="Week by week" testId="vp-weeks" items={d.weeks.map((x) => ({ key: x.week_of, label: day(x.week_of), n: x.n }))} />
        </div>)}
      <p className="vp__note">{d?.note ?? 'Unique browsers per Toronto day. Bots, crawlers and staff are left out.'} Map: OpenStreetMap contributors via OpenFreeMap.</p>
    </section>);
}
