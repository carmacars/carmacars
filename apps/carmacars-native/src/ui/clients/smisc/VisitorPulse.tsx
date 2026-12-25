import { newestFirst } from '@/ui/clients/common/rules';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { useWindow } from '@/ui/layout';
import { useApp } from '@/app-state';
import { NativeMap, type DotSpec } from '../ops/MapView';
import { usePortalAct } from '@/api/portal';
import { getFlag, setFlag } from '@/native';
import { Appear, useReducedMotion } from '@/ui/kit';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { HOME_BOUNDS, REFRESH_MS, frameBounds, type Bounds } from '../../../../../../web/src/features/live-map/config.ts';
import type { ClientComp } from '../types';
import { Rolling } from './AnimatedNumber';
import { ago, bars, KIND, topLocations, type Pulse, type PulseEvent } from './rules';

// features/pulse/VisitorPulse.tsx: the live visitor card on the staff home page (REQ-676, REQ-677). Anonymous: a dot is
// a city, the totals are unique browsers with bots and staff left out. Read every 30 seconds (the site's /api/pulse, as
// smisc.pulse). The card is black like the website's (its own palette in pulse.css, copied below). The map is drawn
// natively on the real street map (ops/MapView, MapLibre): the pins, home base and the arcs to the rentals.
const VP = { ink: '#0a0b0e', ink2: '#14161c', up: '#4ade80', down: '#ff6b73', map: '#0a0d13', map2: '#182033', edge: '#243049', bright: '#e8eef8', white: '#ffffff', cyan: '#22d3ee', indigo: '#6366f1', line: 'rgba(255,255,255,0.1)', text: '#f5f6f8', text2: '#a3a9b6', tile: 'rgba(255,255,255,0.045)' } as const;
const evKey = (x: PulseEvent) => `${x.kind}|${x.at}|${x.city ?? ''}`;
const day = (s: string) => new Intl.DateTimeFormat('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${s}T12:00:00Z`));

/** A figure the Hide numbers button covers (the web blurs it): a bar in its place, the words kept from VoiceOver too. */
function Hid({ hide, children, w = 64 }: { hide: boolean; children: React.ReactNode; w?: number }) {
  if (!hide) return <>{children}</>;
  return <View accessible accessibilityLabel="Hidden" style={{ width: w, height: 18, borderRadius: radius.sm, backgroundColor: 'rgba(255,255,255,0.22)', marginVertical: 4 }} />;
}

function Dot({ tint = color.red }: { tint?: string }) {
  const reduce = useReducedMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(0); return; }
    const loop = Animated.loop(Animated.timing(v, { toValue: 1, duration: 2000, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [reduce, v]);
  return (
    <View style={{ width: 10, height: 10 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[s.dot, { backgroundColor: tint, position: 'absolute', opacity: v.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.5, 0, 0] }), transform: [{ scale: v.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 2.8, 1] }) }] }]} />
      <View style={[s.dot, { backgroundColor: tint }]} />
    </View>
  );
}

function Delta({ now, before, label }: { now: number; before: number; label: string }) {
  if (!before && !now) return null;
  const dir = now > before ? 'up' : now < before ? 'down' : 'flat';
  const pctv = before ? Math.round(((now - before) / Math.abs(before)) * 100) : null;
  const words = dir === 'flat' ? `Same as ${label.replace(/^vs /, '')}` : pctv === null ? `New ${label}` : `${dir === 'up' ? 'Up' : 'Down'} ${Math.abs(pctv)}% ${label}`;
  return <Text style={[s.delta, { color: dir === 'up' ? VP.up : dir === 'down' ? VP.down : VP.text2 }]}>{dir === 'up' ? '↑ ' : dir === 'down' ? '↓ ' : ''}{words}</Text>;
}

function Stat({ label, value, delta, testID, hide }: { label: string; value: number; delta?: React.ReactNode; testID: string; hide: boolean }) {
  return (
    <View style={s.stat}>
      <Text style={s.statLabel} numberOfLines={2}>{label}</Text>
      <Hid hide={hide}><Rolling value={value} testID={testID} style={s.statValue} /></Hid>
      {delta ? <Hid hide={hide} w={90}>{delta}</Hid> : null}
    </View>
  );
}

function Bars({ title, items, testID, hide }: { title: string; items: Array<{ key: string; label: string; n: number | null }>; testID: string; hide: boolean }) {
  const reduce = useReducedMotion();
  const h = bars(items.map((i) => i.n ?? 0));
  const grow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { grow.setValue(1); return; }
    Animated.timing(grow, { toValue: 1, duration: 300, easing: Easing.out(Easing.quad), useNativeDriver: false }).start();
  }, [reduce, grow]);
  return (
    <View testID={testID} style={{ gap: 8, marginTop: space.md }}>
      <Text style={s.eyebrow}>{title}</Text>
      <View style={s.barsRow} accessible accessibilityLabel={`${title}: ${items.map((i) => `${i.label} ${i.n ?? 'not kept'}`).join(', ')}`}>
        {items.map((i, k) => (
          <View key={i.key} style={s.barCol}>
            <Animated.View style={[s.bar, k === items.length - 1 && { backgroundColor: color.red }, { height: grow.interpolate({ inputRange: [0, 1], outputRange: [0, (h[k]! / 100) * 92] }) }]} />
            {hide ? <View style={{ width: 12, height: 8, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' }} /> : <Text style={s.barN} numberOfLines={1}>{i.n ?? '-'}</Text>}
          </View>
        ))}
      </View>
    </View>
  );
}

/** The map: the real street map (MapLibre with the site's own tiles, ops/MapView), as the website's MapEngine on the pulse
 *  card: a dot per city (cyan while someone is there now), the rentals, the events with their colours, home base and the
 *  arcs from it to each rental. */
function PulseMap({ d, fresh }: { d: Pulse; fresh: Set<string>; width: number }) {
  const { config } = useApp();
  const site = (config?.site_url ?? '').replace(/\/$/, '');
  const dots = useMemo(() => {
    const out: DotSpec[] = [];
    const dot = (id: string, lng: number, lat: number, colour: string, live: boolean, isNew: boolean, who: string): DotSpec => ({ id, lng, lat, colour, hot: live, live, fresh: isNew, lead: false, who, known: false });
    d.places.forEach((p, i) => out.push(dot(`p${i}`, p.lng, p.lat, p.live > 0 ? VP.cyan : VP.indigo, p.live > 0, false, `${p.city ?? 'Visitors'}: ${p.n}`)));
    d.orders.forEach((o, i) => out.push(dot(`o${i}`, o.lng, o.lat, KIND.booking.colour, false, false, 'Rental')));
    d.events.filter((x) => x.kind !== 'booking' && x.lat !== null && x.lng !== null).forEach((x, i) => out.push(dot(`e${i}`, x.lng!, x.lat!, KIND[x.kind].colour, true, fresh.has(evKey(x)), x.city ?? '')));
    return out;
  }, [d, fresh]);
  const orders = useMemo(() => d.orders.map((o) => [o.lng, o.lat] as [number, number]), [d.orders]);
  return (
    <View style={{ height: 300 }}>
      <NativeMap site={site} dots={dots} cars={[]} people={[]} focus={null} tv={false} hq={d.hq ?? null} orders={orders} onSelect={() => {}} />
    </View>
  );
}

export const VisitorPulse: ClientComp = () => {
  const act = usePortalAct();
  const { width: screen } = useWindow();
  const [d, setD] = useState<Pulse | null>(null);
  const [err, setErr] = useState(false);
  const [hide, setHide] = useState(false);
  const [mapW, setMapW] = useState(Math.max(0, screen - 2 * space.lg - 2 * space.lg));

  useEffect(() => {
    let dead = false;
    const load = async () => {
      try {
        const r = await act<Pulse>('fn', 'smisc.pulse');
        if (!r.ok) throw new Error(r.message);
        // the route's own refusal ({ error }) arrives as data, like the website's non-2xx answer
        const j = r.data as Pulse & { error?: string };
        if (!j || j.error || typeof j.live_now !== 'number') throw new Error('not read');
        if (!dead) { setD(j); setErr(false); }
      } catch { if (!dead) setErr(true); }
    };
    void load();
    // REQ-1305: the app in a pocket does not ask; back in front, at once
    const t = setInterval(() => { if (AppState.currentState === 'active') void load(); }, REFRESH_MS);
    const back = AppState.addEventListener('change', (x) => { if (x === 'active') void load(); });
    return () => { dead = true; clearInterval(t); back.remove(); };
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

  useEffect(() => { void getFlag('vp-hide').then((v) => setHide(v === '1')); }, []);
  const toggleHide = () => setHide((h) => { void setFlag('vp-hide', h ? '0' : '1'); return !h; });
  // the times in the list move on every minute without a new read
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);

  return (
    <View style={s.card} testID="visitor-pulse">
      <View style={s.edge} />
      <View style={s.head}>
        <Text accessibilityRole="header" style={s.h2}>Visitors</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={hide ? 'Show numbers' : 'Hide numbers'} accessibilityState={{ selected: hide }} onPress={toggleHide}
          style={[s.ghost, hide && { backgroundColor: VP.white }]} testID="vp-hide">
          <Text style={[s.ghostText, hide && { color: VP.ink }]}>{hide ? 'Show numbers' : 'Hide numbers'}</Text>
        </Pressable>
      </View>
      <View style={s.live} testID="vp-live"><Dot /><Hid hide={hide && !!d} w={140}><Text style={s.liveText}>{d ? `${d.live_now} on the site now` : 'Loading'}</Text></Hid></View>
      <View style={s.grid} accessibilityLabel="Visitor totals">
        <Stat hide={hide} label="Today" value={d?.today ?? 0} testID="vp-today" delta={d && d.yesterday !== null ? <Delta now={d.today} before={d.yesterday} label="vs yesterday" /> : null} />
        <Stat hide={hide} label="Last 7 days" value={d?.this_week ?? 0} testID="vp-week" delta={d && d.last_week !== null ? <Delta now={d.this_week} before={d.last_week} label="vs the 7 days before" /> : null} />
        <Stat hide={hide} label="Requests today" value={d?.requests_today ?? 0} testID="vp-requests" />
        <Stat hide={hide} label="Booked today" value={d?.bookings_today ?? 0} testID="vp-booked" />
      </View>
      <View style={s.stage} onLayout={(e) => setMapW(e.nativeEvent.layout.width)} testID="vp-map"
        accessible accessibilityLabel={d ? `Map of visitors: ${topLocations(d.places).map((c) => `${c.city} ${c.n}`).join(', ') || 'no visits to place yet'}` : 'Map of visitors, loading'}>
        {d && mapW > 0 ? <PulseMap d={d} fresh={fresh} width={mapW} /> : <View style={{ height: 300, backgroundColor: VP.map }} />}
        <View style={[s.badge, { top: 12, left: 12 }]}><Dot tint={VP.cyan} />{hide ? <View style={{ width: 40, height: 12, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' }} /> : <Text style={s.badgeText}>{d ? `${d.live_now} live` : 'Live'}</Text>}</View>
        {d ? (
          <View style={[s.badge, s.legend]}>
            <View style={s.key}><View style={[s.sw, { backgroundColor: VP.cyan }]} /><Text style={s.badgeText}>Visitors</Text></View>
            {(['lead', 'request', 'booking'] as const).map((k) => <View key={k} style={s.key}><View style={[s.sw, { backgroundColor: KIND[k].colour }]} /><Text style={s.badgeText}>{KIND[k].plural}</Text></View>)}
          </View>) : null}
      </View>
      {d ? (
        <View>
          <View testID="vp-events" style={{ marginTop: space.lg }}>
            <Text style={s.eyebrow}>Just in</Text>
            {d.events.length ? newestFirst(d.events, 'at').slice(0, 8).map((x) => {
              const row = (
                <View style={s.li}>
                  <View style={[s.sw, { backgroundColor: KIND[x.kind].colour }]} />
                  <Text style={[s.liText, { flex: 1 }]}><Text style={s.b}>{KIND[x.kind].label}</Text>{x.city ? ` from ${x.city}` : ''}</Text>
                  <Text style={s.time}>{ago(x.at, now)}</Text>
                </View>);
              return fresh.has(evKey(x)) ? <Appear key={evKey(x)}>{row}</Appear> : <View key={evKey(x)}>{row}</View>;
            }) : <Text style={s.empty}>No new leads, requests or bookings in the last 24 hours. They appear here the moment they come in.</Text>}
          </View>
          <View testID="vp-top" style={{ marginTop: space.lg }}>
            <Text style={s.eyebrow}>Top locations</Text>
            {!d.places.length ? <Text style={s.empty}>No visits with a location yet.</Text> : null}
            {topLocations(d.places).map((c) => (
              <View key={c.city} style={[s.li, { justifyContent: 'space-between' }]}><Text style={[s.liText, { flexShrink: 1 }]}>{c.city}</Text><Hid hide={hide} w={28}><Text style={s.b}>{c.n}</Text></Hid></View>))}
          </View>
        </View>) : null}
      {err ? <Text style={s.err} accessibilityLiveRegion="polite">The visitors could not be read. Trying again in 30 seconds.</Text> : null}
      {d ? (
        <View>
          <Bars hide={hide} title="Day by day" testID="vp-days" items={d.days.map((x) => ({ key: x.day, label: day(x.day), n: x.n }))} />
          <Bars hide={hide} title="Week by week" testID="vp-weeks" items={d.weeks.map((x) => ({ key: x.week_of, label: day(x.week_of), n: x.n }))} />
        </View>) : null}
      <Text style={s.note}>{d?.note ?? 'Unique browsers per Toronto day. Bots, crawlers and staff are left out.'} Map data: OpenStreetMap contributors.</Text>
    </View>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: VP.ink, borderRadius: radius.lg, borderWidth: 1, borderColor: VP.line, padding: space.lg, marginBottom: space.md, overflow: 'hidden', gap: space.md },
  edge: { position: 'absolute', top: 0, left: 0, right: '30%', height: 2, backgroundColor: color.red },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  h2: { ...type.h3, color: VP.text },
  ghost: { minHeight: TOUCH, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: VP.line, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  ghostText: { fontFamily: font.semi, fontSize: 14, color: VP.text },
  live: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  liveText: { fontFamily: font.display, fontSize: 17, color: VP.text, fontVariant: ['tabular-nums'] },
  dot: { width: 10, height: 10, borderRadius: 5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  stat: { flexBasis: '47%', flexGrow: 1, backgroundColor: VP.tile, borderWidth: 1, borderColor: VP.line, borderRadius: radius.md, padding: space.md, gap: 4 },
  statLabel: { fontFamily: font.semi, fontSize: 11, letterSpacing: 1.3, textTransform: 'uppercase', color: VP.text2 },
  statValue: { fontFamily: font.display, fontSize: 30, lineHeight: 34, color: VP.white },
  delta: { fontFamily: font.semi, fontSize: 12 },
  stage: { borderRadius: radius.md, overflow: 'hidden', backgroundColor: VP.map, borderWidth: 1, borderColor: VP.line, minHeight: 300 },
  badge: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: 'rgba(9,13,22,0.8)', borderWidth: 1, borderColor: VP.edge },
  badgeText: { fontFamily: font.semi, fontSize: 12, color: VP.bright, fontVariant: ['tabular-nums'] },
  legend: { left: 12, bottom: 12, right: 12, flexWrap: 'wrap', borderRadius: radius.md, rowGap: 4 },
  key: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sw: { width: 9, height: 9, borderRadius: 5 },
  eyebrow: { fontFamily: font.semi, fontSize: 11, letterSpacing: 1.5, textTransform: 'uppercase', color: VP.text2, marginBottom: 6 },
  li: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: VP.line },
  liText: { fontFamily: font.text, fontSize: 15, color: VP.text },
  b: { fontFamily: font.display, color: VP.white },
  time: { fontFamily: font.text, fontSize: 13, color: VP.text2 },
  empty: { fontFamily: font.text, fontSize: 15, color: VP.text2 },
  err: { fontFamily: font.text, fontSize: 15, color: VP.text, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 120 },
  barCol: { flex: 1, minWidth: 0, height: '100%', justifyContent: 'flex-end', alignItems: 'center', gap: 2 },
  bar: { width: '100%', maxWidth: 24, borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: 'rgba(255,255,255,0.75)' },
  barN: { fontSize: 10, color: VP.text2, fontVariant: ['tabular-nums'] },
  note: { fontFamily: font.text, fontSize: 12, color: VP.text2 }
});
