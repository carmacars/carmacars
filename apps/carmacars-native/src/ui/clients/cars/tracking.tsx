import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { Alert, AppState, Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { NativeMap, type CarSpec } from '../ops/MapView';
import { useApp } from '@/app-state';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Button, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useCall, usePhotoUrls, type Res } from './parts';
import { ALERT, STATE, ago, circle, sorted, stateLine, stateOf, when, withDemo, type CarPhoto, type Fleet, type TrackedCar, type TrackerAlert } from '../../../../../../web/src/features/tracking/model.ts';
import { Icon } from '@/ui/icons';
import { CarList, useCarList } from '../common/car-filter';

// Cars > Fleet tracking, the tracker ingest key and the pound lots' pins (web/src/features/tracking). The web's map is
// MapLibre with a basemap; the app has no map library, so the map here is react-native-svg: every car a dot in its
// state's colour on the area's box, the geofence, the office and the chosen trip's route. The list has every car.

const REFRESH_MS = 15_000, DEMO_TICK_MS = 2_000;
type Bounds = [number, number, number, number];
// copied from web/src/features/live-map/config.ts (pure)
const TORONTO_LNG = -79.3832;
const HOME_BOUNDS: Bounds = [TORONTO_LNG - 0.5, 43.245, TORONTO_LNG + 0.5, 44.395];
const MAX_BOUNDS: Bounds = [-83.6, 41.6, -74.3, 46.6];
const inBounds = (lng: number, lat: number, b: Bounds) => lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];
const pathOf = (p: CarPhoto | null | undefined, w = 160): string | null => {
  if (!p?.path || p.sample) return null;
  const v = (p.variants ?? []).filter((x) => x?.path && x.width >= w).sort((a, b) => a.width - b.width)[0];
  return v?.path ?? p.path;
};
// REQ-1034: one view at a time, the page's tabs choose it (the web's FleetTracking `show`)
type FleetView = 'cars' | 'alerts' | 'trips';
type P = { initial: Fleet | null; at: number; staff?: boolean | 'field'; show?: FleetView; focus?: string | null; trip?: string | null; here?: string };

export const FleetTracking: ClientComp<P> = ({ p, ctx }) => {
  const { act } = useCall();
  const staff = p.staff ?? false;
  const [raw, setRaw] = useState<Fleet | null>(p.initial);
  const [now, setNow] = useState(p.at || Date.now());
  const [err, setErr] = useState('');
  const show = p.show ?? 'cars', here = p.here ?? '';
  const [sel, setSel] = useState<string | null>(p.focus ?? null);
  const [trail, setTrail] = useState<{ trip: string; path: Array<[number, number]> } | null>(null);
  const [spot, setSpot] = useState<[number, number] | null>(null);
  const [busy, setBusy] = useState('');
  const base = staff ? '/staff' : '/admin';

  const refresh = useCallback(async () => {
    const r = await act<Fleet>('opsread', 'tracker_fleet', {});
    if (r.ok) { setRaw(r.data); setErr(''); } else setErr(r.message || 'Could not refresh');
  }, [act]);
  useEffect(() => {
    const first = p.initial ? null : setTimeout(() => void refresh(), 0);
    const t = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, REFRESH_MS);
    const back = AppState.addEventListener('change', (x) => { if (x === 'active') void refresh(); });
    return () => { clearInterval(t); back.remove(); if (first) clearTimeout(first); };
  }, [refresh, p.initial]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), raw?.demo ? DEMO_TICK_MS : REFRESH_MS);
    return () => clearInterval(t);
  }, [raw?.demo]);

  const view = useMemo(() => (raw ? withDemo(raw, now) : null), [raw, now]);
  const every = useMemo(() => (view ? sorted(view.cars, now) : []), [view, now]);
  const { bar: carBar, rows: cars } = useCarList(every); // REQ-1356: the filter also thins the map
  const placed = useMemo(() => cars.filter((c) => c.pos && inBounds(c.pos.lng, c.pos.lat, MAX_BOUNDS)), [cars]);
  const chosen = cars.find((c) => c.vehicle_id === sel) ?? null;
  const urls = usePhotoUrls(cars.map((c) => pathOf(c.photo, 96)));
  const st = view?.settings;

  const pick = (c: TrackedCar) => { setSel(c.vehicle_id); setSpot(null); };
  const showTrip = async (id: string) => {
    if (id.startsWith('demo-')) { setTrail(null); return; }
    const r = await act<{ path?: Array<[number, number]> }>('opsread', 'tracker_trip_path', { trip: id });
    if (r.ok) setTrail({ trip: id, path: r.data.path ?? [] }); else setErr(r.message || 'Could not read the trip');
  };
  // a trip chosen on the Trips view: draw its route once
  useEffect(() => { if (show === 'cars' && p.trip) void showTrip(p.trip); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const ack = async (a: TrackerAlert | null) => {
    setBusy(a?.id ?? 'all');
    const r = await act('ops', 'tracker_alert_ack', a ? { id: a.id } : { all: true });
    setBusy('');
    if (!r.ok) setErr(r.message); else void refresh();
  };

  const k = view?.counts;
  const unseen = useMemo(() => (view?.alerts ?? []).filter((a) => !a.ack_at), [view]);
  const { bar: alertBar, rows: open, chosen: alertCars } = useCarList(unseen);
  const ro = !!view?.read_only;
  const bookingHref = (n: string) => (staff === 'field' ? '/staff/field' : `${base}/bookings/${encodeURIComponent(n)}`);
  const zone = st?.zone_lat != null && st.zone_lng != null && st.zone_radius_km ? circle(Number(st.zone_lat), Number(st.zone_lng), Number(st.zone_radius_km)) : null;

  const carsHref = (q: Record<string, string>) => `${here}?${new URLSearchParams({ tab: 'cars', ...q }).toString()}`;
  const seen = (view?.alerts ?? []).filter((a) => a.ack_at);
  const alertRow = (a: TrackerAlert) => (
    <View key={a.id} style={[s.alert, { borderLeftColor: a.ack_at ? '#475569' : ALERT[a.kind].tone === 'red' ? '#f87171' : ALERT[a.kind].tone === 'amber' ? '#facc15' : '#94a3b8' }, a.ack_at && { opacity: 0.6 }]} testID="ft-alert">
      <Text style={s.dim}>{ALERT[a.kind].label}{a.demo ? ' · demo' : ''}</Text>
      <Text style={s.b}>{a.title}</Text>
      <Text style={s.dim}>{a.detail ? `${a.detail} ` : ''}{ago(a.at, now) === 'now' ? 'Just now' : `${ago(a.at, now)} ago`}{a.booking_number ? ' · ' : ''}{a.booking_number ? <Text style={s.link} accessibilityRole="link" onPress={() => ctx.open(bookingHref(a.booking_number!))}>{a.booking_number}</Text> : null}</Text>
      {a.ack_at ? <Text style={s.dim}>Seen by {a.ack_by ?? 'staff'}{a.ack_note ? `: ${a.ack_note}` : ''}</Text> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        {a.vehicle_id && here ? <Button label="Show" variant="outline" onPress={() => ctx.open(carsHref({ car: a.vehicle_id! }))} /> : null}
        {!ro && !a.ack_at && !a.demo ? <Button label="Seen" variant="outline" busy={busy === a.id} onPress={() => void ack(a)} testID="ft-ack" /> : null}
      </Row>
    </View>);
  const [seenOpen, setSeenOpen] = useState(false);
  const errLine = err ? <Text style={s.err} accessibilityRole="alert">Not refreshed: {err}.</Text> : null;

  if (show === 'alerts') return (
    <View testID="fleet-tracking" style={s.panel}>
      <View accessibilityLabel="Alerts" testID="ft-alerts">
        {alertBar}
        {/* with cars chosen, some alerts are not on screen: they are seen one by one */ !ro && !alertCars && open.filter((a) => !a.demo).length > 1 ? <Button label="Mark all as seen" busy={busy === 'all'} onPress={() => void ack(null)} /> : null}
        {open.length ? open.map(alertRow) : <Text style={s.dim}>{alertCars ? 'No open alerts for these cars.' : 'No open alerts.'}</Text>}
        {seen.length ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: seenOpen }} onPress={() => setSeenOpen(!seenOpen)} style={s.tripBtn}><Text style={s.b}>Seen ({seen.length})</Text></Pressable> : null}
        {seenOpen ? seen.map(alertRow) : null}
      </View>
      {errLine}
    </View>);

  if (show === 'trips') return (
    <View testID="fleet-tracking" style={s.panel}>
      <View accessibilityLabel="Trips by booking" testID="ft-trips">
        {view?.bookings.length ? <CarList rows={view.bookings}>{(b) => {
          const t = b.list[0]!, red = !!(b.max_speed && st && b.max_speed >= st.speed_alert_kmh);
          return (
            <View key={b.booking_id + (b.demo ? 'd' : '')} style={s.trip}>
              <Text style={s.link} accessibilityRole="link" onPress={() => ctx.open(bookingHref(b.number))}>{b.number}{b.demo ? <Text style={s.dim}> demo</Text> : null}</Text>
              <Text style={s.dim}>{b.vehicle}  ·  {b.km} km  ·  top <Text style={red ? { color: '#f87171' } : undefined}>{b.max_speed ?? 0} km/h</Text></Text>
              <Pressable accessibilityRole="link" accessibilityLabel={`Last trip ${when(t.started_at)}, ${t.km} km`} onPress={() => here && ctx.open(carsHref({ trip: t.id, car: b.vehicle_id }))} style={s.tripBtn}>
                <Text style={s.link}>Last trip: {when(t.started_at)}, {t.km} km</Text>
              </Pressable>
            </View>);
        }}</CarList> : <Text style={s.dim}>No trips yet.</Text>}
      </View>
      {errLine}
    </View>);

  return (
    <View testID="fleet-tracking" style={s.panel}>
      <View accessibilityLabel="The fleet now" testID="ft-kpis" style={s.kpis}>
        {([['On rent', k?.on_rent ?? 0, false], ['Moving', k?.moving ?? 0, false], ['Open alerts', open.length, open.length > 0]] as const).map(([l, v, red]) => (
          <View key={l} style={s.kpi} accessible accessibilityLabel={`${l}: ${v}`}>
            <Text style={[s.kpiV, red && { color: '#f87171' }]}>{v}</Text><Text style={s.dim}>{l}</Text>
          </View>))}
      </View>
      {view?.demo ? <Text style={s.demo} testID="ft-demo">Demo mode</Text> : null}

      <FleetMap cars={placed} now={now} sel={sel} trail={trail?.path ?? null} zone={zone} hq={view?.hq ?? null} spot={spot} onCar={(id) => { setSel(id); setSpot(null); }} />
      {!placed.length ? <Text style={s.dim} testID="ft-no-tracker">No car is reporting yet.</Text> : null}

      <View accessibilityLabel="Cars" testID="ft-cars" style={{ marginTop: space.md }}>
        <Text style={s.h} accessibilityRole="header">Cars {cars.length}</Text>
        {carBar}
        {chosen ? <CarCard c={chosen} now={now} open={() => chosen.booking && ctx.open(bookingHref(chosen.booking.number))} onClose={() => { setSel(null); setTrail(null); }} /> : null}
        {cars.map((c) => {
          const sNow = stateOf(c, now), src = urls[pathOf(c.photo, 96) ?? ''];
          const on = sel === c.vehicle_id;
          const low = c.pos?.battery != null && c.pos.battery < (st?.battery_low_pct ?? 20);
          return (
            <Pressable key={c.vehicle_id} onPress={() => pick(c)} accessibilityRole="button" accessibilityState={{ selected: on }} testID="ft-car"
              accessibilityLabel={`${c.name}, ${stateLine(c, now)}${c.booking?.overdue ? ', late' : ''}`} style={[s.row, on && s.rowOn]}>
              <View style={[s.ph, { borderColor: STATE[sNow].colour }]}>{src ? <Image source={{ uri: src }} style={s.phImg} contentFit="cover" accessible={false} /> : null}</View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.b}>{c.name}</Text>
                <Text style={[s.dim, { color: STATE[sNow].colour }]}>● {stateLine(c, now)}</Text>
              </View>
              {c.booking?.overdue ? <Text style={[s.flag, { color: '#f87171', borderColor: '#f87171' }]}>Late</Text>
                : low ? <Text style={s.flag} accessibilityLabel={`Tracker battery low, ${c.pos!.battery}%`}>{c.pos!.battery}%</Text> : null}
            </Pressable>);
        })}
        {!cars.length ? <Text style={s.dim}>{every.length ? 'No car matches the filter.' : 'No cars in the fleet.'}</Text> : null}
      </View>
      {errLine}
    </View>
  );
};

/** The map: the real street map (MapLibre with the site's own tiles, ops/MapView), as the website's MapEngine: every
 *  car coloured by its tracker state, the chosen trip's route and the geofence ring. */
function FleetMap({ cars, now, sel, trail, zone, hq, onCar }: { cars: TrackedCar[]; now: number; sel: string | null; trail: Array<[number, number]> | null; zone: Array<[number, number]> | null;
  hq: { lat: number; lng: number } | null; spot: [number, number] | null; onCar: (id: string) => void }) {
  const { config } = useApp();
  const site = (config?.site_url ?? '').replace(/\/$/, '');
  const specs = useMemo(() => cars.map((c): CarSpec => {
    const st = stateOf(c, now);
    return { id: c.vehicle_id, lng: c.pos!.lng, lat: c.pos!.lat, status: c.booking?.status === 'on_rent' ? 'on_rent' : 'available', colour: STATE[st].colour,
      heading: st === 'moving' ? c.pos!.heading ?? 0 : null, photo: null,
      label: `${c.name}${c.code ? ` (${c.code})` : ''}: ${stateLine(c, now)}${c.booking?.renter ? `, ${c.booking.renter}` : ''}` };
  }), [cars, now]);
  const focus = useMemo(() => { const c = cars.find((x) => x.vehicle_id === sel); return c ? { id: c.vehicle_id, lng: c.pos!.lng, lat: c.pos!.lat } : null; }, [cars, sel]);
  return (
    <View testID="ft-map" style={[s.map, { height: 340 }]} accessibilityLabel={`Map of ${cars.length} cars`}>
      <NativeMap site={site} dots={[]} cars={specs} people={[]} focus={focus} tv={false} hq={hq} trail={trail} zone={zone} selCar={sel} onSelect={() => {}} onSelectCar={onCar} />
    </View>
  );
}

function CarCard({ c, now, open, onClose }: { c: TrackedCar; now: number; open: () => void; onClose: () => void }) {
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
    <View style={s.card} testID="ft-card">
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={[s.b, { flex: 1 }]}>{c.name}{c.code ? <Text style={s.dim}> · {c.code}</Text> : null}</Text>
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={s.x}><Icon name="close" size={22} tint={color.ink} /></Pressable>
      </Row>
      {c.booking ? <Text style={s.dim}><Text style={s.link} accessibilityRole="link" onPress={open}>{c.booking.number}</Text> · {c.booking.renter} · {c.booking.status === 'on_rent' ? `due back ${when(c.booking.return_at)}` : `pickup ${when(c.booking.pickup_at)}`}{c.booking.overdue ? <Text style={s.late}> late</Text> : null}</Text> : null}
      {rows.map(([kk, v]) => <Row key={kk} style={{ justifyContent: 'space-between' }}><Text style={s.dim}>{kk}</Text><Text style={[s.b, { flexShrink: 1, textAlign: 'right' }]}>{v}</Text></Row>)}
      {/* REQ-1305: the way there, in the phone's maps app (web: tracking/location.ts directionsLink) */}
      {p ? <Button label="Directions" testID="ft-directions" onPress={() => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lng.toFixed(6)}`)} /> : null}
      {c.demo ? <Text style={s.dim}>Simulated (demo mode).</Text> : null}
    </View>
  );
}

/** The tracker ingest key: made here, shown once. The app has no clipboard module: the key is selectable and Copy opens the Share sheet. */
export const IngestKey: ClientComp<{ hasKey: boolean; hint: string | null }> = ({ p, ctx }) => {
  const { act } = useCall();
  const [key, setKey] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const go = () => start(async () => {
    const r = await act<{ key: string }>('ops', 'tracker_key_new', {});
    if (r.ok) { setKey(r.data.key); setErr(''); ctx.reload(); } else setErr(r.message);
  });
  const make = () => {
    if (!p.hasKey) { go(); return; }
    Alert.alert('Make a new key?', 'Make a new key? The old key stops working at once: put the new one in the relay or tracker service straight away.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'OK', style: 'destructive', onPress: go }]);
  };
  return (
    <View testID="ingest-key" style={{ gap: space.sm }}>
      <Text style={type.small}>{p.hasKey ? <>A key is set (ending <Text style={{ fontFamily: type.label.fontFamily }}>{p.hint}</Text>).</> : 'No key yet: the ingest refuses every batch until one is made.'} The relay or tracker service signs each batch with it.</Text>
      {key ? <Notice tone="ok">
        <Text>Copy it now, it is shown only once: <Text selectable style={{ fontFamily: 'monospace' }} testID="ingest-key-value">{key}</Text></Text>
      </Notice> : null}
      {key ? <Button label={copied ? 'Copied' : 'Copy'} variant="outline" onPress={() => { void Share.share({ message: key }).then((r) => { if (r.action === Share.sharedAction) setCopied(true); }); }} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={pending ? 'Working' : p.hasKey ? 'Make a new key' : 'Make the ingest key'} variant="outline" busy={pending} onPress={make} testID="ingest-key-make" />
    </View>
  );
};

/** Pound lots: finds the pin of every lot that has none from its address. */
export const FindPins: ClientComp<{ count: number; refresh: string[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<Res>(null);
  const run = () => start(async () => {
    const r = await fn<{ found: number; asked: number }>('findPoundPins', { refresh: p.refresh });
    setMsg(r.ok ? { ok: true, text: r.data.found ? `Found ${r.data.found} of ${r.data.asked}. ${r.data.asked - r.data.found ? 'Type the pin of the others (Edit).' : 'Every lot has its pin.'}` : 'No address was found by the lookup. Type each pin (Edit): the latitude and longitude from a map.' }
      : { ok: false, text: r.message });
    if (r.ok) ctx.reload();
  });
  return (
    <View testID="find-pins" style={{ gap: space.sm }}>
      <Text style={type.small}><Text style={{ fontFamily: type.label.fontFamily }}>{p.count} lot{p.count === 1 ? ' has' : 's have'} no pin yet</Text>, so a car parked there is not flagged.</Text>
      <Button label={pending ? 'Finding the pins' : 'Find the pins from the addresses'} variant="outline" busy={pending} onPress={run} testID="find-pins-run" />
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
    </View>
  );
};

const s = StyleSheet.create({
  panel: { backgroundColor: '#0f172a', borderRadius: radius.md, padding: space.md, gap: space.sm },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  kpi: { minWidth: 72, flexGrow: 1, backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.sm },
  kpiV: { color: '#ffffff', fontSize: 24, fontFamily: type.label.fontFamily },
  dim: { color: '#cbd5e1', fontSize: 14 },
  b: { color: '#ffffff', fontSize: 15, fontFamily: type.label.fontFamily },
  h: { color: '#ffffff', fontSize: 18, fontFamily: type.label.fontFamily, marginBottom: space.sm },
  demo: { color: '#facc15', fontFamily: type.label.fontFamily },
  map: { height: 320, borderRadius: radius.md, overflow: 'hidden', backgroundColor: '#0b1220', marginTop: space.sm },
  row: { minHeight: TOUCH, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.md },
  rowOn: { backgroundColor: '#1e293b' },
  ph: { width: 48, height: 48, borderRadius: 24, borderWidth: 3, overflow: 'hidden', backgroundColor: '#334155' },
  phImg: { width: '100%', height: '100%' },
  late: { color: '#f87171', fontStyle: 'italic' },
  flag: { color: '#fb923c', fontFamily: type.label.fontFamily },
  alert: { borderLeftWidth: 4, backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.sm, marginTop: space.sm, gap: 2 },
  trip: { backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.sm, marginTop: space.sm, gap: 2 },
  tripBtn: { minHeight: TOUCH, justifyContent: 'center' },
  link: { color: '#7dd3fc', textDecorationLine: 'underline', fontSize: 15 },
  err: { color: '#f87171' },
  card: { backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.md, gap: 4, marginBottom: space.sm },
  x: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' }
});
