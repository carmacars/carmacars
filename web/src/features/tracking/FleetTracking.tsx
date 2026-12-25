'use client';
import '@/features/live-map/live-map.css';
import './tracking.css';
import Link from '@/components/Link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { photoUrl } from '@/lib/photo';
import { HOME_BOUNDS, MAX_BOUNDS, inBounds, type Bounds } from '@/features/live-map/config';
import type { CarSpec } from '@/features/live-map/engine';
import { mountMap, type LiveEngine } from '@/features/live-map/canvas';
import { CAR_SILHOUETTE } from '@/features/live-map/model';
import { usePeople } from '@/features/live-map/usePeople';
import { opsAct } from '@/server/actions/ops';
import { directionsLink } from './location';
import { ALERT, STATE, ago, circle, sorted, stateLine, stateOf, when, withDemo, type CarPhoto, type Fleet, type TrackedCar, type TrackerAlert } from './model';
import { CarBar, CarItems } from '@/components/portal-ui/SortedList';
import { CarFilterBar, useCarFilter } from '@/features/car-picker/CarFilter';
import { carChosen, carRefs } from '@/features/car-picker/model';

// Cars > Fleet tracking (migration 0400; REQ-1034 one view at a time). `show` picks the view, the page's tabs pick `show`:
// cars = three numbers, the map beside the list (each car: name and its state, a flag only when late or the battery is
// low; renter, booking and readings open on a tap); alerts = open alerts with the one primary action, seen ones folded;
// trips = the trips per booking, each opening the cars view with its route. Refreshes every 15 seconds while visible;
// in demo mode the simulated cars move every 2 seconds in the browser.

const REFRESH_MS = 15_000, DEMO_TICK_MS = 2_000;
const imgOf = (p: CarPhoto | null | undefined, w = 160): string | null => {
  if (!p?.path || p.sample) return null;
  const v = (p.variants ?? []).filter((x) => x?.path && x.width >= w).sort((a, b) => a.width - b.width)[0];
  return photoUrl(v?.path ?? p.path);
};
export type FleetView = 'cars' | 'alerts' | 'trips';

export function FleetTracking({ initial, at, staff = false, show = 'cars', focus = null, trip = null, here = '' }: { initial: Fleet | null; at: number; /** the fleet staff's page: booking links go to /staff; 'field' (r27 consolidation): field staff's map of their jobs' cars, a booking opens My jobs */ staff?: boolean | 'field';
  /** REQ-1034: the one view this tab shows */ show?: FleetView; /** the car to open first (an alert's Show) */ focus?: string | null; /** the trip whose route to draw first */ trip?: string | null; /** this page's address, for the links between views */ here?: string }) {
  const [raw, setRaw] = useState<Fleet | null>(initial);
  const [now, setNow] = useState(at);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(focus);
  const [trail, setTrail] = useState<{ trip: string; path: Array<[number, number]> } | null>(null);
  const [mode, setMode] = useState<'loading' | 'map' | 'nogl'>('loading');
  const [busy, setBusy] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const engine = useRef<LiveEngine | null>(null);
  /** counts the maps started: a new one (the graphics were lost) is handed everything again */
  const [drawn, setDrawn] = useState(0);
  const framed = useRef(false);
  const base = staff ? '/staff' : '/admin';

  const refresh = useCallback(async () => {
    try {
      const r = await fetch('/api/staff/tracking', { cache: 'no-store', credentials: 'same-origin' }).catch(() => null);
      if (!r) throw new Error('no connection. The cars are where they were last seen');
      const j = (await r.json()) as Fleet & { error?: string };
      if (!r.ok) throw new Error(r.status === 401 ? 'you are signed out. Reload the page' : j.error ?? 'Could not refresh');
      setRaw(j); setErr('');
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not refresh'); }
  }, []);
  useEffect(() => {
    // no first data with the page (it could not be read): ask at once, then every 15 seconds
    const first = initial ? null : setTimeout(() => void refresh(), 0);
    const now = () => { if (document.visibilityState === 'visible') void refresh(); };
    const t = setInterval(now, REFRESH_MS);
    // REQ-1305: a phone taken out of a pocket reads at once, not up to 15 seconds later
    document.addEventListener('visibilitychange', now); window.addEventListener('online', now);
    return () => { clearInterval(t); if (first) clearTimeout(first); document.removeEventListener('visibilitychange', now); window.removeEventListener('online', now); };
  }, [refresh, initial]);
  // the clock: every 2 seconds in demo mode (the simulated cars move), else every 15
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), raw?.demo ? DEMO_TICK_MS : REFRESH_MS);
    return () => clearInterval(t);
  }, [raw?.demo]);

  const view = useMemo(() => (raw ? withDemo(raw, now) : null), [raw, now]);
  const every = useMemo(() => (view ? sorted(view.cars, now) : []), [view, now]);
  const refs = useMemo(() => carRefs(every), [every]);
  const { keeps, value: choice } = useCarFilter(refs);
  const filtered = carChosen(choice);
  const cars = useMemo(() => every.filter((_, i) => keeps(i)), [every, keeps]);
  const placed = useMemo(() => cars.filter((c) => c.pos && inBounds(c.pos.lng, c.pos.lat, MAX_BOUNDS)), [cars]);
  const chosen = cars.find((c) => c.vehicle_id === sel) ?? null;

  // ---------------------------------------------------------------- the map
  useEffect(() => {
    if (show !== 'cars' || !boxRef.current) return;
    // REQ-1305: with no WebGL this page had no map at all: the same Canvas 2D map as the Live map (mountMap)
    const stop = mountMap(boxRef.current, { select: () => undefined, hover: () => undefined, moved: () => undefined, car: (id) => setSel(id) }, { tv: false, scale: 1 },
      (e) => { engine.current = e; framed.current = false; setMode(e ? 'map' : 'nogl'); setDrawn((n) => n + 1); });
    // the panel's grid settles after the map starts (and changes with the window): keep the map the size of its box
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => engine.current?.resize());
    ro?.observe(boxRef.current);
    return () => { ro?.disconnect(); stop(); engine.current = null; };
  }, [show]);
  useEffect(() => {
    const e = engine.current;
    if (!e || mode !== 'map') return;
    e.setCars(placed.map((c): CarSpec => {
      const s = stateOf(c, now);
      return { id: c.vehicle_id, lng: c.pos!.lng, lat: c.pos!.lat, heading: s === 'moving' ? c.pos!.heading ?? 0 : null, colour: STATE[s].colour, photo: imgOf(c.photo),
        label: `${c.name}${c.code ? ` (${c.code})` : ''}: ${stateLine(c, now)}${c.booking?.renter ? `, ${c.booking.renter}` : ''}` };
    }));
    if (!framed.current && placed.length) {
      framed.current = true;
      const b: Bounds = [...HOME_BOUNDS];
      for (const c of placed) { b[0] = Math.min(b[0], c.pos!.lng - 0.05); b[1] = Math.min(b[1], c.pos!.lat - 0.05); b[2] = Math.max(b[2], c.pos!.lng + 0.05); b[3] = Math.max(b[3], c.pos!.lat + 0.05); }
      e.frame(HOME_BOUNDS, b, { top: 24, right: 24, bottom: 24, left: 24 });
    }
  }, [placed, now, mode, drawn]);
  useEffect(() => { if (mode === 'map') engine.current?.setHq(view?.hq ?? null); }, [view?.hq, mode, drawn]);
  const st = view?.settings;
  useEffect(() => {
    if (mode !== 'map') return;
    engine.current?.setZone(st?.zone_lat != null && st.zone_lng != null && st.zone_radius_km ? circle(Number(st.zone_lat), Number(st.zone_lng), Number(st.zone_radius_km)) : null);
  }, [st?.zone_lat, st?.zone_lng, st?.zone_radius_km, mode, drawn]);
  useEffect(() => { if (mode === 'map') engine.current?.setTrail(trail?.path ?? null); }, [trail, mode, drawn]);
  useEffect(() => { engine.current?.selectCar(sel); }, [sel, mode, drawn]);
  // 3350 (release 48 part MAP): the people layer (Admin and Fleet see everyone; field staff's map shows cars only)
  const { chips: peopleChips } = usePeople(engine, mode === 'map', REFRESH_MS, staff !== 'field', drawn);

  const pick = (c: TrackedCar) => {
    setSel(c.vehicle_id);
    if (c.pos) { boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); engine.current?.flyTo(c.pos.lng, c.pos.lat); }
  };
  const showTrip = async (id: string) => {
    if (id.startsWith('demo-')) { setTrail(null); return; }
    try {
      const r = await fetch(`/api/staff/tracking?trip=${id}`, { cache: 'no-store', credentials: 'same-origin' });
      const j = (await r.json()) as { path?: Array<[number, number]>; error?: string };
      if (!r.ok) throw new Error(j.error ?? 'Could not read the trip');
      setTrail({ trip: id, path: j.path ?? [] });
      const p = j.path?.[Math.floor((j.path.length - 1) / 2)];
      if (p) { boxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); engine.current?.flyTo(p[0], p[1], 10); }
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not read the trip'); }
  };
  // a trip chosen on the Trips view: draw its route once the map is up
  const tripDone = useRef(false);
  useEffect(() => {
    if (mode !== 'map' || tripDone.current) return;
    if (trip) { tripDone.current = true; void Promise.resolve(trip).then(showTrip); return; }
    const c = focus ? placed.find((x) => x.vehicle_id === focus) : null;
    if (c) { tripDone.current = true; engine.current?.flyTo(c.pos!.lng, c.pos!.lat); }
  });
  const ack = async (a: TrackerAlert | null) => {
    setBusy(a?.id ?? 'all');
    const r = await opsAct('tracker_alert_ack', a ? { id: a.id } : { all: true });
    setBusy('');
    if (!r.ok) setErr(r.message); else void refresh();
  };

  const k = view?.counts;
  const open = (view?.alerts ?? []).filter((a) => !a.ack_at);
  const ro = !!view?.read_only;
  const bookingHref = (n: string) => (staff === 'field' ? '/staff/field' : `${base}/bookings/${encodeURIComponent(n)}`);
  const carsHref = (q: Record<string, string>) => `${here}?${new URLSearchParams({ tab: 'cars', ...q }).toString()}`;
  const seen = (view?.alerts ?? []).filter((a) => a.ack_at);
  const alertRow = (a: TrackerAlert) => (
    <li key={a.id} className={`ft-alert ft-alert--${ALERT[a.kind].tone}${a.ack_at ? ' is-seen' : ''}`} data-testid="ft-alert">
      <span className="ft-alert__k">{ALERT[a.kind].label}{a.demo ? ' · demo' : ''}</span>
      <span className="ft-alert__t"><b>{a.title}</b><span className="ft-sub">{a.detail ? `${a.detail} ` : ''}{ago(a.at, now) === 'now' ? 'Just now' : `${ago(a.at, now)} ago`}{a.booking_number && <> · <Link prefetch={false} href={bookingHref(a.booking_number)}>{a.booking_number}</Link></>}</span>
        {a.ack_at && <span className="ft-sub">Seen by {a.ack_by ?? 'staff'}{a.ack_note ? `: ${a.ack_note}` : ''}</span>}</span>
      <span className="ft-alert__acts">
        {a.vehicle_id && here && <Link prefetch={false} className="ft-btn ft-btn--q" href={carsHref({ car: a.vehicle_id })}>Show</Link>}
        {!ro && !a.ack_at && !a.demo && <button type="button" className="ft-btn" onClick={() => void ack(a)} disabled={busy === a.id} data-testid="ft-ack">Seen</button>}
      </span>
    </li>);

  if (show === 'alerts') return (
    <div className="lm lm--page ft" data-testid="fleet-tracking">
      <section className="ft-sec" aria-label="Alerts" data-testid="ft-alerts">
        {/* with cars chosen, some alerts are not on screen: they are seen one by one */ !ro && !filtered && open.filter((a) => !a.demo).length > 1 && <p><button type="button" className="btn btn--primary btn--sm" onClick={() => void ack(null)} disabled={busy === 'all'}>Mark all as seen</button></p>}
        {open.length ? <><CarBar rows={open} /><ul className="ft-alerts"><CarItems rows={open}>{alertRow}</CarItems></ul></> : <p className="lm-quiet">No open alerts.</p>}
        {seen.length > 0 && <details className="ft-more"><summary>Seen ({seen.length})</summary><ul className="ft-alerts"><CarItems rows={seen}>{alertRow}</CarItems></ul></details>}
      </section>
      {err && <p className="lm-err" role="status">Not refreshed: {err}.</p>}
    </div>);

  if (show === 'trips') return (
    <div className="lm lm--page ft" data-testid="fleet-tracking">
      <section className="ft-sec" aria-label="Trips by booking" data-testid="ft-trips">
        {view?.bookings.length ? <><CarBar rows={view.bookings} /><div className="ft-scroll"><table className="ft-table">
          <thead><tr><th scope="col">Booking</th><th scope="col">Car</th><th scope="col" className="num">Km</th><th scope="col" className="num">Top speed</th><th scope="col">Last trip</th></tr></thead>
          <tbody>{/* order: the booking with the latest trip first */ <CarItems rows={view.bookings}>{(b) => {
            const last = b.list[0]!;
            return (
              <tr key={b.booking_id + (b.demo ? 'd' : '')}>
                <td><Link prefetch={false} href={bookingHref(b.number)}>{b.number}</Link>{b.demo && <span className="ft-sub"> demo</span>}</td><td>{b.vehicle}</td>
                <td className="num">{b.km}</td>
                <td className={`num${b.max_speed && st && b.max_speed >= st.speed_alert_kmh ? ' ft-red' : ''}`}>{b.max_speed ?? ''}{b.max_speed ? ' km/h' : ''}</td>
                <td>{here ? <Link prefetch={false} className="ft-link" href={carsHref({ trip: last.id, car: b.vehicle_id })}>{when(last.started_at)}, {last.km} km</Link> : `${when(last.started_at)}, ${last.km} km`}</td>
              </tr>);
          }}</CarItems>}</tbody></table></div></>
          : <p className="lm-quiet">No trips yet.</p>}
      </section>
      {err && <p className="lm-err" role="status">Not refreshed: {err}.</p>}
    </div>);

  return (
    <div className="lm lm--page ft" data-testid="fleet-tracking">
      <div className="lm-head">
        <ul className="lm-kpis" aria-label="The fleet now" data-testid="ft-kpis">
          <li><b className="lm-kpi__v">{k?.on_rent ?? 0}</b><span className="lm-kpi__k">On rent</span></li>
          <li><b className="lm-kpi__v">{k?.moving ?? 0}</b><span className="lm-kpi__k"><span className="lm-live" aria-hidden="true" />Moving</span></li>
          <li><b className={`lm-kpi__v${open.length ? ' ft-red' : ''}`}>{open.length}</b><span className="lm-kpi__k">Open alerts</span></li>
        </ul>
        {view?.demo && <div className="lm-head__acts"><span className="ft-demo" data-testid="ft-demo">Demo mode</span></div>}
      </div>

      <div className="ft-hero">
        <div className="ft-mapwrap">
        <div className="lm-map ft-map" ref={boxRef} data-testid="ft-map" data-mode={mode}>
          {mode === 'nogl' && <p className="lm-map__note">This browser cannot draw the map. The list has every car.</p>}
          {mode === 'map' && !placed.length && <p className="ft-empty" data-testid="ft-no-tracker">No car is reporting yet.</p>}
        </div>
        {peopleChips && <div className="lm-layers" role="group" aria-label="Layers">{peopleChips}</div>}
        </div>
        <section className="ft-list" aria-label="Cars" data-testid="ft-cars">
          <h2 className="lm-h">Cars <span>{cars.length}</span></h2>
          <CarFilterBar refs={refs} local />
          {chosen && <FleetTrackingCarCard c={chosen} now={now} bookingHref={bookingHref} onClose={() => { setSel(null); setTrail(null); }} />}
          <ul>
            {/* cars: already filtered above */ cars.map((c) => {
              const s = stateOf(c, now), src = imgOf(c.photo, 96);
              const low = c.pos?.battery != null && c.pos.battery < (st?.battery_low_pct ?? 20);
              return (
                <li key={c.vehicle_id}>
                  <button type="button" className={`ft-row${sel === c.vehicle_id ? ' is-sel' : ''}`} onClick={() => pick(c)} aria-pressed={sel === c.vehicle_id} data-testid="ft-car">
                    {/* eslint-disable-next-line @next/next/no-img-element -- the listing photos come pre-sized */}
                    <span className="ft-ph" style={{ ['--c' as string]: STATE[s].colour }}>{src ? <img src={src} alt="" decoding="async" /> : <span dangerouslySetInnerHTML={{ __html: CAR_SILHOUETTE }} />}</span>
                    <span className="ft-t">
                      <b>{c.name}</b>
                      <span className="ft-state" style={{ ['--c' as string]: STATE[s].colour }}><span className="lm-dot" aria-hidden="true" />{stateLine(c, now)}</span>
                    </span>
                    {c.booking?.overdue ? <span className="ft-flag ft-flag--late">Late</span> : low ? <span className="ft-flag" title="Tracker battery low">{c.pos!.battery}%</span> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          {!cars.length && <p className="lm-quiet">{every.length ? 'No car matches the filter.' : 'No cars in the fleet.'}</p>}
        </section>
      </div>
      {err && <p className="lm-err" role="status">Not refreshed: {err}.</p>}
    </div>
  );
}

function FleetTrackingCarCard({ c, now, bookingHref, onClose }: { c: TrackedCar; now: number; bookingHref: (n: string) => string; onClose: () => void }) {
  const p = c.pos, rows: Array<[string, string]> = [];
  if (p) {
    rows.push(['Last report', ago(p.at, now) === 'now' ? 'just now' : `${ago(p.at, now)} ago`]);
    if (p.odometer != null) rows.push(['Odometer', `${Math.round(p.odometer).toLocaleString('en-CA')} km`]);
    if (p.fuel != null) rows.push(['Fuel', `${p.fuel}%`]);
    if (p.battery != null) rows.push(['Tracker battery', `${p.battery}%`]);
    if (p.power != null) rows.push(['Car power', p.power ? 'Connected' : 'Unplugged']);
  }
  if (c.trip) rows.push(['This trip', `${c.trip.km} km, top ${c.trip.max ?? 0} km/h, since ${when(c.trip.started_at)}`]);
  if (c.device) rows.push(['Tracker', c.device.serial]);
  return (
    <div className="ft-card" data-testid="ft-card">
      <div className="ft-card__h"><span><b>{c.name}</b>{c.code && <span className="ft-sub"> · {c.code}</span>}</span><button type="button" className="ft-x" onClick={onClose} aria-label="Close">×</button></div>
      {c.booking && <p className="ft-sub"><Link prefetch={false} href={bookingHref(c.booking.number)}>{c.booking.number}</Link> · {c.booking.renter} · {c.booking.status === 'on_rent' ? `due back ${when(c.booking.return_at)}` : `pickup ${when(c.booking.pickup_at)}`}{c.booking.overdue && <em className="ft-late"> late</em>}</p>}
      {p && <p><a className="btn btn--primary btn--sm" href={directionsLink(p)} target="_blank" rel="noopener noreferrer" data-testid="ft-directions">Directions</a></p>}
      <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {c.demo && <p className="ft-sub">Simulated (demo mode).</p>}
    </div>
  );
}
