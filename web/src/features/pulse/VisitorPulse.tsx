'use client';
import { newestFirst } from '@/lib/sort';
import { useEffect, useRef, useState } from 'react';
import { HOME_BOUNDS, REFRESH_MS, frameBounds } from '@/features/live-map/config';
import type { EngineEvents, MapEngine, PinSpec } from '@/features/live-map/engine';
import { mountMap, type LiveEngine } from '@/features/live-map/canvas';
import { poller } from '@/lib/poll/poll';
import { StatCard, StatGrid, Delta } from '@/components/portal-ui';
import { bars, topLocations, ago, KIND, type Pulse, type PulseEvent } from './model';
import '@/features/live-map/live-map.css';
import './pulse.css';

/** MapLibre (engine.ts) or Canvas 2D (canvas.ts, no WebGL): the canvas map has no arcs and no globe. */
type Renderer = LiveEngine & Partial<Pick<MapEngine, 'setOrders' | 'setGlobe'>>;

// REQ-676 and REQ-677: the live visitor map and the visitor totals on the home page of every portal that is not Admin's
// Visitors page (owners, investors, every staff function). Anonymous: a dot is a city, the totals are unique browsers with
// bots and staff left out (migration 5680). The street map is the Live map's own engine (OpenStreetMap tiles).
const NONE: EngineEvents = { select: () => {}, hover: () => {}, moved: () => {} };
const evKey = (x: PulseEvent) => `${x.kind}|${x.at}|${x.city ?? ''}`;
const day = (s: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T12:00:00Z`));

function Bars({ title, items, testId }: { title: string; items: Array<{ key: string; label: string; n: number | null }>; testId: string }) {
  const h = bars(items.map((i) => i.n ?? 0));
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, []);
  return (
    <figure className="vp-bars" data-testid={testId}>
      <figcaption>{title}</figcaption>
      <ol>
        {items.map((i, k) => (
          <li key={i.key} title={`${i.label}: ${i.n ?? 'not kept'}`}>
            <span className="vp-bars__bar" style={{ height: on ? `${h[k]}%` : '0%' }} />
            <span className="vp-bars__n">{i.n ?? '-'}</span>
            <span className="vp-bars__l">{i.label}</span>
          </li>))}
      </ol>
    </figure>);
}

export function VisitorPulse() {
  const [d, setD] = useState<Pulse | null>(null);
  const [err, setErr] = useState(false);
  const [globe, setGlobe] = useState(false);
  const [canvas, setCanvas] = useState(false);
  const [drawn, setDrawn] = useState(0);
  const [hide, setHide] = useState(false);
  const [mode, setMode] = useState<'loading' | 'map' | 'list'>('loading');
  const box = useRef<HTMLDivElement>(null);
  const engine = useRef<Renderer | null>(null);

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
    // REQ-1305: a hidden tab does not ask (it did, all day), and one shown again asks at once
    const due = poller(REFRESH_MS), t = setInterval(() => { if (due()) void load(); }, REFRESH_MS);
    const shown = () => { if (document.visibilityState === 'visible') void load(); };
    document.addEventListener('visibilitychange', shown);
    return () => { dead = true; clearInterval(t); document.removeEventListener('visibilitychange', shown); };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    // the Live map's own: MapLibre, or the same map in Canvas 2D (no WebGL, or the graphics were lost)
    const stop = mountMap(el, NONE, { tv: false, scale: 1 }, (e, how) => { engine.current = e; setCanvas(how === 'canvas'); setMode(e ? 'map' : 'list'); setDrawn((n) => n + 1); });
    return () => { stop(); engine.current = null; };
  }, []);

  // the events already seen: a new one (after the first read) ripples on the map and slides into the list
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!d) return;
    const keys = d.events.map(evKey);
    if (seen.current) {
      const add = keys.filter((k) => !seen.current!.has(k));
      if (add.length) { setFresh(new Set(add)); const t = setTimeout(() => setFresh(new Set()), 30_000); seen.current = new Set(keys); return () => clearTimeout(t); }
    }
    seen.current = new Set(keys);
  }, [d]);

  useEffect(() => {
    const e = engine.current;
    if (!e || mode !== 'map' || !d) return;
    // the map's own palette (dark by design, like the Live map): cyan visitors (indigo when idle), green rentals with an arc from home base,
    // amber leads, violet requests; a new event ripples once
    const orders = d.orders.map((o, i): PinSpec => ({ id: `o${i}`, lng: o.lng, lat: o.lat, colour: KIND.booking.colour, stage: 'order', hot: true, live: false, fresh: false,
      label: o.city ?? 'Rental', who: o.city ?? 'Rental', known: false, lead: false, score: 0 }));
    const visitors = d.places.map((p, i): PinSpec => ({ id: `p${i}`, lng: p.lng, lat: p.lat, colour: p.live > 0 ? '#22d3ee' : '#6366f1', stage: 'visitor', hot: p.n >= 5, live: p.live > 0, fresh: false,
      label: p.city ?? 'Visitor', who: p.city ?? 'Visitor', known: false, lead: false, score: 0 }));
    const happened = d.events.filter((x) => x.kind !== 'booking' && x.lat !== null && x.lng !== null).map((x, i): PinSpec => ({ id: `e${i}`, lng: x.lng!, lat: x.lat!, colour: KIND[x.kind].colour, stage: x.kind, hot: true, live: false,
      fresh: fresh.has(evKey(x)), label: x.city ?? KIND[x.kind].label, who: x.city ?? KIND[x.kind].label, known: false, lead: false, score: 0 }));
    const pins = [...visitors, ...orders, ...happened];
    e.setHq(d.hq); e.setOrders?.(d.hq ? d.orders.map((o): [number, number] => [o.lng, o.lat]) : []);
    e.setPins(pins);
    // frame the pins near home: one far visitor (Ottawa, abroad) must not shrink the whole map
    const near = pins.filter((p) => Math.abs(p.lat - HOME_BOUNDS[1] - 0.57) < 1.6 && Math.abs(p.lng - (HOME_BOUNDS[0] + 0.5)) < 2.4);
    e.frame(HOME_BOUNDS, frameBounds(near), { top: 24, right: 24, bottom: 24, left: 24 });
  }, [d, mode, fresh, drawn]);

  // read once after the first paint (the server cannot know it)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { setHide(localStorage.getItem('cc-vp-hide') === '1'); } catch { /* private mode */ } }, []);
  useEffect(() => { if (mode === 'map') engine.current?.setGlobe?.(globe); }, [globe, mode, drawn]);
  const toggleHide = () => setHide((h) => { try { localStorage.setItem('cc-vp-hide', h ? '0' : '1'); } catch { /* private mode */ } return !h; });
  // the times in the list move on every minute without a new read
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const cities = d ? d.places.filter((p) => p.city).slice(0, 5) : [];
  return (
    <section className={`pt-card vp${hide ? ' vp--hide' : ''}`} aria-labelledby="vp-h" data-testid="visitor-pulse">
      <div className="pt-card__head">
        <h2 className="d4" id="vp-h">Visitors</h2>
        <div className="vp__acts">
          <button type="button" className="btn btn--sm btn--ghost" aria-pressed={hide} onClick={toggleHide} data-testid="vp-hide">{hide ? 'Show numbers' : 'Hide numbers'}</button>
          {mode === 'map' && !canvas && <button type="button" className="btn btn--sm btn--ghost" aria-pressed={globe} onClick={() => setGlobe((g) => !g)} data-testid="vp-globe">{globe ? 'Flat map' : 'Globe'}</button>}
        </div>
      </div>
      <p className="vp__live" data-testid="vp-live"><span className="vp__dot" aria-hidden="true" /><span className="vp__num">{d ? `${d.live_now} on the site now` : 'Loading'}</span></p>
      <StatGrid cols={4} label="Visitor totals">
        <StatCard card label="Today" value={d?.today ?? 0} testId="vp-today" delta={d && d.yesterday !== null ? <Delta now={d.today} before={d.yesterday} label="vs yesterday" /> : null} />
        <StatCard card label="Last 7 days" value={d?.this_week ?? 0} testId="vp-week" delta={d && d.last_week !== null ? <Delta now={d.this_week} before={d.last_week} label="vs the 7 days before" /> : null} />
        <StatCard card label="Requests today" value={d?.requests_today ?? 0} testId="vp-requests" />
        <StatCard card label="Booked today" value={d?.bookings_today ?? 0} testId="vp-booked" />
      </StatGrid>
      <div className="vp__stage" hidden={mode === 'list'}>
        <div className="vp__map" ref={box} data-testid="vp-map" />
        <p className="vp__badge" aria-hidden="true"><span className="vp__dot" />{d ? `${d.live_now} live` : 'Live'}</p>
        {d && <p className="vp__legend vp__legend--map"><span className="vp__sw vp__sw--visitor" aria-hidden="true" />Visitors{(['lead', 'request', 'booking'] as const).map((k) => <span key={k} className="vp__key"><span className="vp__sw" style={{ background: KIND[k].colour }} aria-hidden="true" />{KIND[k].plural}</span>)}</p>}
        {mode === 'loading' && <div className="vp__skeleton" aria-hidden="true" />}
      </div>
      {mode === 'list' && (
        <ul className="vp__cities" data-testid="vp-cities">{cities.length ? cities.map((c) => <li key={`${c.lat},${c.lng}`}>{c.city}: {c.n}</li>) : <li>No visits to place yet.</li>}</ul>)}
      {d && (
        <div className="vp__cols">
          <div data-testid="vp-events">
            <p className="vp__eyebrow">Just in</p>
            {d.events.length ? (
              <ul className="vp__feed">{newestFirst(d.events, 'at').slice(0, 8).map((x) => (
                <li key={evKey(x)} className={fresh.has(evKey(x)) ? 'is-new' : undefined}>
                  <span className="vp__sw" style={{ background: KIND[x.kind].colour }} aria-hidden="true" />
                  <span className="vp__feed__t"><b>{KIND[x.kind].label}</b>{x.city ? ` from ${x.city}` : ''}</span>
                  <time dateTime={x.at}>{ago(x.at, now)}</time>
                </li>))}</ul>)
              : <p className="vp__empty">No new leads, requests or bookings in the last 24 hours. They appear here the moment they come in.</p>}
          </div>
          <div className="vp__top" data-testid="vp-top">
            <p className="vp__eyebrow">Top locations</p>
            <ol>{topLocations(d.places).map((c) => <li key={c.city}><span>{c.city}</span><b className="vp__num">{c.n}</b></li>)}</ol>
          </div>
        </div>)}
      {err && <p className="vp__err" role="status">The visitors could not be read. Trying again in 30 seconds.</p>}
      {d && (
        <div className="vp__charts">
          <Bars title="Day by day" testId="vp-days" items={d.days.map((x) => ({ key: x.day, label: day(x.day), n: x.n }))} />
          <Bars title="Week by week" testId="vp-weeks" items={d.weeks.map((x) => ({ key: x.week_of, label: day(x.week_of), n: x.n }))} />
        </div>)}
      <p className="vp__note">{d?.note ?? 'Unique browsers per Toronto day. Bots, crawlers and staff are left out.'} Map data: OpenStreetMap contributors.</p>
    </section>);
}
