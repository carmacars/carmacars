import { useCallback, useEffect, useMemo, useState, useTransition } from 'react';
import { Alert, AppState, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Circle, Line as SvgLine, Polyline, Rect } from 'react-native-svg';
import { color, radius, space, TOUCH, type } from '@/theme';
import { Button, Notice, Row } from '@/ui/kit';
import type { ClientComp } from '../types';
import { useCall, usePhotoUrls, type Res } from './parts';
import { ALERT, STATE, ago, circle, sorted, stateLine, stateOf, when, withDemo, type CarPhoto, type Fleet, type TrackedCar, type TrackerAlert } from './tracking-model';
import { Icon } from '@/ui/icons';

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
type Tab = 'alerts' | 'trips';
type P = { initial: Fleet | null; at: number; staff?: boolean | 'field' };

export const FleetTracking: ClientComp<P> = ({ p, ctx }) => {
  const { act } = useCall();
  const staff = p.staff ?? false;
  const [raw, setRaw] = useState<Fleet | null>(p.initial);
  const [now, setNow] = useState(p.at || Date.now());
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('alerts');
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
    return () => { clearInterval(t); if (first) clearTimeout(first); };
  }, [refresh, p.initial]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), raw?.demo ? DEMO_TICK_MS : REFRESH_MS);
    return () => clearInterval(t);
  }, [raw?.demo]);

  const view = useMemo(() => (raw ? withDemo(raw, now) : null), [raw, now]);
  const cars = useMemo(() => (view ? sorted(view.cars, now) : []), [view, now]);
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
  const ack = async (a: TrackerAlert | null) => {
    setBusy(a?.id ?? 'all');
    const r = await act('ops', 'tracker_alert_ack', a ? { id: a.id } : { all: true });
    setBusy('');
    if (!r.ok) setErr(r.message); else void refresh();
  };

  const k = view?.counts;
  const open = (view?.alerts ?? []).filter((a) => !a.ack_at);
  const ro = !!view?.read_only;
  const bookingHref = (n: string) => (staff === 'field' ? '/staff/field' : `${base}/bookings/${encodeURIComponent(n)}`);
  const zone = st?.zone_lat != null && st.zone_lng != null && st.zone_radius_km ? circle(Number(st.zone_lat), Number(st.zone_lng), Number(st.zone_radius_km)) : null;

  return (
    <View testID="fleet-tracking" style={s.panel}>
      <View accessibilityLabel="The fleet now" testID="ft-kpis" style={s.kpis}>
        {([['On rent', k?.on_rent ?? 0, false], ['Moving', k?.moving ?? 0, false], ['Parked', k?.parked ?? 0, false], ['Open alerts', open.length, open.length > 0]] as const).map(([l, v, red]) => (
          <View key={l} style={s.kpi} accessible accessibilityLabel={`${l}: ${v}`}>
            <Text style={[s.kpiV, red && { color: '#f87171' }]}>{v}</Text><Text style={s.dim}>{l}</Text>
          </View>))}
      </View>
      {view?.demo ? <Text style={s.demo} testID="ft-demo">Demo mode: simulated cars</Text> : null}
      <Text style={s.dim}>{k ? `${k.tracked} of ${k.cars} cars have a tracker` : ''}</Text>

      <FleetMap cars={placed} now={now} sel={sel} trail={trail?.path ?? null} zone={zone} hq={view?.hq ?? null} spot={spot} onCar={(id) => { setSel(id); setSpot(null); }} />
      {!placed.length ? <Text style={s.dim} testID="ft-no-tracker">No tracker yet. No car is reporting yet. Each car shows here once its tracker is paired and reports{view?.admin ? ', or turn on demo mode below to see simulated cars.' : '.'}</Text> : null}

      <View accessibilityLabel="Cars" testID="ft-cars" style={{ marginTop: space.md }}>
        <Text style={s.h} accessibilityRole="header">Cars {cars.length}</Text>
        {chosen ? <CarCard c={chosen} now={now} open={() => chosen.booking && ctx.open(bookingHref(chosen.booking.number))} onClose={() => { setSel(null); setTrail(null); }} /> : null}
        {cars.map((c) => {
          const sNow = stateOf(c, now), src = urls[pathOf(c.photo, 96) ?? ''];
          const on = sel === c.vehicle_id;
          return (
            <Pressable key={c.vehicle_id} onPress={() => pick(c)} accessibilityRole="button" accessibilityState={{ selected: on }} testID="ft-car"
              accessibilityLabel={`${c.name}, ${stateLine(c, now)}`} style={[s.row, on && s.rowOn]}>
              <View style={[s.ph, { borderColor: STATE[sNow].colour }]}>{src ? <Image source={{ uri: src }} style={s.phImg} contentFit="cover" accessible={false} /> : null}</View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.b}>{c.name}</Text>
                <Text style={s.dim}>{c.booking ? <>{c.booking.renter ?? 'Renter'} · {c.booking.status === 'on_rent' ? <>back {when(c.booking.return_at)}{c.booking.overdue ? <Text style={s.late}> late</Text> : null}</> : `pickup ${when(c.booking.pickup_at)}`}</> : (c.code ?? c.plate ?? 'Not on rent')}</Text>
                <Text style={[s.dim, { color: STATE[sNow].colour }]}>● {stateLine(c, now)}</Text>
              </View>
              {c.pos?.battery != null && c.pos.battery < (st?.battery_low_pct ?? 20) ? <Text style={s.flag} accessibilityLabel={`Tracker battery low, ${c.pos.battery}%`}>{c.pos.battery}%</Text> : null}
            </Pressable>);
        })}
        {!cars.length ? <Text style={s.dim}>No cars in the fleet.</Text> : null}
      </View>

      <View accessibilityRole="tablist" accessibilityLabel="Alerts and trips" style={s.tabs}>
        {([['alerts', `Alerts${open.length ? ` (${open.length})` : ''}`], ['trips', 'Trips by booking']] as const).map(([t, l]) => (
          <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: tab === t }} accessibilityLabel={l} onPress={() => setTab(t)} testID={`ft-tab-${t}`}
            style={[s.tab, tab === t && s.tabOn]}><Text style={[s.b, tab !== t && { color: '#94a3b8' }]}>{l}</Text></Pressable>))}
      </View>
      {tab === 'alerts' ? (
        <View accessibilityLabel="Alerts" testID="ft-alerts">
          {!ro && open.filter((a) => !a.demo).length > 1 ? <Button label="Mark all as seen" variant="outline" busy={busy === 'all'} onPress={() => void ack(null)} /> : null}
          {view?.alerts.length ? view.alerts.map((a) => (
            <View key={a.id} style={[s.alert, { borderLeftColor: a.ack_at ? '#475569' : ALERT[a.kind].tone === 'red' ? '#f87171' : ALERT[a.kind].tone === 'amber' ? '#facc15' : '#94a3b8' }, a.ack_at && { opacity: 0.6 }]} testID="ft-alert">
              <Text style={s.dim}>{ALERT[a.kind].label}{a.demo ? ' · demo' : ''}</Text>
              <Text style={s.b}>{a.title}</Text>
              <Text style={s.dim}>{a.detail} {ago(a.at, now) === 'now' ? 'Just now' : `${ago(a.at, now)} ago`}{a.booking_number ? ' · ' : ''}{a.booking_number ? <Text style={s.link} accessibilityRole="link" onPress={() => ctx.open(bookingHref(a.booking_number!))}>{a.booking_number}</Text> : null}</Text>
              {a.ack_at ? <Text style={s.dim}>Seen by {a.ack_by ?? 'staff'}{a.ack_note ? `: ${a.ack_note}` : ''}</Text> : null}
              <Row style={{ flexWrap: 'wrap' }}>
                {a.lat != null && a.lng != null ? <Button label="Show" variant="ghost" onPress={() => { setSpot([a.lng!, a.lat!]); if (a.vehicle_id) setSel(a.vehicle_id); }} /> : null}
                {!ro && !a.ack_at && !a.demo ? <Button label="Seen" variant="outline" busy={busy === a.id} onPress={() => void ack(a)} testID="ft-ack" /> : null}
              </Row>
            </View>))
            : <Text style={s.dim}>No alerts. Speeding over {st?.speed_alert_kmh ?? 140} km/h, leaving Ontario{st?.zone_name ? ` or ${st.zone_name}` : ''}, driving after the return time, a low or unplugged tracker and a tracker that stops reporting show here, in the bell and as a phone alert.</Text>}
        </View>
      ) : (
        <View accessibilityLabel="Trips by booking" testID="ft-trips">
          {view?.bookings.length ? view.bookings.map((b) => {
            const t = b.list[0]!, red = !!(b.max_speed && st && b.max_speed >= st.speed_alert_kmh);
            return (
              <View key={b.booking_id + (b.demo ? 'd' : '')} style={s.trip}>
                <Text style={s.link} accessibilityRole="link" onPress={() => ctx.open(bookingHref(b.number))}>{b.number}{b.demo ? <Text style={s.dim}> demo</Text> : null}</Text>
                <Text style={s.dim}>Renter: {b.renter}  ·  Car: {b.vehicle}</Text>
                <Text style={s.dim}>Trips: {b.trips}  ·  Km: {b.km}  ·  Top speed: <Text style={red ? { color: '#f87171' } : undefined}>{b.max_speed ?? ''}{b.max_speed ? ' km/h' : ''}</Text></Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Last trip ${when(t.started_at)}, ${t.km} km`} accessibilityState={{ selected: trail?.trip === t.id }} onPress={() => void showTrip(t.id)} style={s.tripBtn}>
                  <Text style={s.link}>Last trip: {when(t.started_at)}, {t.km} km</Text>
                </Pressable>
              </View>);
          }) : <Text style={s.dim}>Trips show here per booking once the trackers report: each trip from ignition on to off, its km and top speed. Choose one to draw its route.</Text>}
        </View>
      )}
      {err ? <Text style={s.err} accessibilityRole="alert">Not refreshed: {err}.</Text> : null}
      <Text style={[s.dim, { marginTop: space.md }]}>Positions are seen by CarmaCars staff (read only; Admins and fleet staff mark alerts as seen) and each car&apos;s owner sees their own car. History is kept {st?.history_days ?? 90} days, trips and alerts {st?.trip_days ?? 365} days.</Text>
    </View>
  );
};

/** The map: the box that holds the area and every car (the web's first framing), equirectangular, north up. */
function FleetMap({ cars, now, sel, trail, zone, hq, spot, onCar }: { cars: TrackedCar[]; now: number; sel: string | null; trail: Array<[number, number]> | null; zone: Array<[number, number]> | null;
  hq: { lat: number; lng: number } | null; spot: [number, number] | null; onCar: (id: string) => void }) {
  const [w, setW] = useState(0);
  const h = 320;
  const b: Bounds = [...HOME_BOUNDS];
  const grow = (lng: number, lat: number, m: number) => { b[0] = Math.min(b[0], lng - m); b[1] = Math.min(b[1], lat - m); b[2] = Math.max(b[2], lng + m); b[3] = Math.max(b[3], lat + m); };
  for (const c of cars) grow(c.pos!.lng, c.pos!.lat, 0.05);
  for (const [lng, lat] of trail ?? []) if (inBounds(lng, lat, MAX_BOUNDS)) grow(lng, lat, 0.02);
  const cos = Math.cos((((b[1] + b[3]) / 2) * Math.PI) / 180);
  const kx = w / ((b[2] - b[0]) * cos), ky = h / (b[3] - b[1]), k = Math.min(kx, ky);
  const ox = (w - (b[2] - b[0]) * cos * k) / 2, oy = (h - (b[3] - b[1]) * k) / 2;
  const X = (lng: number) => ox + (lng - b[0]) * cos * k, Y = (lat: number) => oy + (b[3] - lat) * k;
  const pts = (l: Array<[number, number]>) => l.map(([lng, lat]) => `${X(lng)},${Y(lat)}`).join(' ');
  return (
    <View testID="ft-map" style={s.map} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityLabel={`Map of ${cars.length} cars`}>
      {w ? <Svg width={w} height={h}>
        <Rect x={0} y={0} width={w} height={h} fill="#0b1220" />
        {[0.25, 0.5, 0.75].map((f) => <SvgLine key={`v${f}`} x1={w * f} y1={0} x2={w * f} y2={h} stroke="#1e293b" strokeWidth={1} />)}
        {[0.25, 0.5, 0.75].map((f) => <SvgLine key={`h${f}`} x1={0} y1={h * f} x2={w} y2={h * f} stroke="#1e293b" strokeWidth={1} />)}
        {zone ? <Polyline points={pts(zone)} fill="none" stroke="#a78bfa" strokeWidth={1.5} strokeDasharray="4 4" /> : null}
        {trail?.length ? <Polyline points={pts(trail)} fill="none" stroke="#f472b6" strokeWidth={3} /> : null}
        {hq ? <Rect x={X(hq.lng) - 5} y={Y(hq.lat) - 5} width={10} height={10} fill="#ffffff" accessibilityLabel="The office" /> : null}
        {spot ? <Circle cx={X(spot[0])} cy={Y(spot[1])} r={16} fill="none" stroke="#f87171" strokeWidth={2} /> : null}
        {cars.map((c) => {
          const st = stateOf(c, now), on = sel === c.vehicle_id, x = X(c.pos!.lng), y = Y(c.pos!.lat);
          return (
            <Circle key={c.vehicle_id} cx={x} cy={y} r={on ? 11 : 8} fill={STATE[st].colour} stroke={on ? '#ffffff' : '#0b1220'} strokeWidth={on ? 3 : 2}
              onPress={() => onCar(c.vehicle_id)} accessibilityLabel={`${c.name}${c.code ? ` (${c.code})` : ''}: ${stateLine(c, now)}${c.booking?.renter ? `, ${c.booking.renter}` : ''}`} />);
        })}
      </Svg> : null}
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
      {key ? <Button label={copied ? 'Copied' : 'Copy'} variant="ghost" onPress={() => { void Share.share({ message: key }).then((r) => { if (r.action === Share.sharedAction) setCopied(true); }); }} /> : null}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Button label={pending ? 'Working' : p.hasKey ? 'Make a new key' : 'Make the ingest key'} variant="ghost" busy={pending} onPress={make} testID="ingest-key-make" />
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
      <Button label={pending ? 'Finding the pins' : 'Find the pins from the addresses'} variant="ghost" busy={pending} onPress={run} testID="find-pins-run" />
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
  tabs: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  tab: { minHeight: TOUCH, flex: 1, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: color.red },
  alert: { borderLeftWidth: 4, backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.sm, marginTop: space.sm, gap: 2 },
  trip: { backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.sm, marginTop: space.sm, gap: 2 },
  tripBtn: { minHeight: TOUCH, justifyContent: 'center' },
  link: { color: '#7dd3fc', textDecorationLine: 'underline', fontSize: 15 },
  err: { color: '#f87171' },
  card: { backgroundColor: '#1e293b', borderRadius: radius.md, padding: space.md, gap: 4, marginBottom: space.sm },
  x: { minWidth: TOUCH, minHeight: TOUCH, alignItems: 'center', justifyContent: 'center' }
});
