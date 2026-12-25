// Mirrors web/src/features/live-map/engine.ts (MapEngine): the Live map drawn with MapLibre. The website's own style: the
// same dark land, regions, OpenStreetMap streets, highways and labels, the same dot colours, clusters, fleet cars and people.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { Image } from 'expo-image';
import Svg, { Defs, LinearGradient, Path, Rect, Stop, Circle as SvgCircle } from 'react-native-svg';
import { Camera, GeoJSONSource, Layer, Map, ViewAnnotation, type CameraRef, type GeoJSONSourceRef, type MapRef } from '@maplibre/maplibre-react-native';
import { color, font } from '@/theme';
import { useReducedMotion } from '@/ui/kit';
import { BASEMAP, BRAND, FLEET_STATUS, GLYPHS, HIGHWAYS, HOME_BOUNDS, MAX_BOUNDS, OSM_TILES, OWN_TILES, OWN_TILES_STATUS, REGIONS, arc, frameBounds, separate } from './_web';

export interface DotSpec { id: string; lng: number; lat: number; colour: string; hot: boolean; live: boolean; fresh: boolean; lead: boolean; who: string; known: boolean; photo?: { src: string | null; initial: string; route: boolean } }
export interface CarSpec { id: string; lng: number; lat: number; status: keyof typeof FLEET_STATUS; heading: number | null; label: string; photo: string | null;
  /** Fleet tracking colours a car by its tracker state (moving, parked, alert), as the web engine's CarSpec.colour. */
  colour?: string }
export interface PersonSpec { id: string; lng: number; lat: number; colour: string; initials: string; kind: 'staff' | 'renter' | 'owner'; label: string; job: boolean }

const NAME_ZOOM = 10.5;
const CLUSTER_UNTIL = 12.5;
const fc = (features: unknown[]) => ({ type: 'FeatureCollection' as const, features }) as unknown as GeoJSON.FeatureCollection;
const pt = (lng: number, lat: number, properties: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });
const k = 1;
const z = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 7, a * k, 11, b * k];
const HWY = ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]];

/** The tile source, as the website's tileSource: the site's own Ontario PMTiles file when its status says ready, else
 * OpenFreeMap when that answers within 6 s, else '' (the map then draws the site's own simple map: water, roads, city names,
 * and asks again every minute, REQ-1305). An answer is kept per site, a failure is not. */
const tiles: Record<string, Promise<string>> = {};
async function reachable(url: string): Promise<boolean> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 6000);
  try { return (await fetch(url, { signal: ctl.signal })).ok; } catch { return false; } finally { clearTimeout(t); }
}
function tileSource(site: string): Promise<string> {
  let p = tiles[site];
  if (!p) {
    p = (async () => {
      try {
        const st = await fetch(`${site}${OWN_TILES_STATUS}`, { headers: { 'cache-control': 'no-store' } });
        const ready = st.ok && ((await st.json()) as { ready?: boolean }).ready === true;
        if (!ready) return (await reachable(OSM_TILES)) ? OSM_TILES : '';
        return `pmtiles://${site}${OWN_TILES}`;
      } catch { return (await reachable(OSM_TILES)) ? OSM_TILES : ''; }
    })();
    tiles[site] = p;
    void p.then((u) => { if (!u) delete tiles[site]; });
  }
  return p;
}

/** The site's own basemap, as the website's engine builds it. `globe`: MapLibre's globe projection (the website's setGlobe). */
function baseStyle(site: string, tileUrl: string, globe: boolean) {
  return {
    version: 8, glyphs: `${site}${GLYPHS}`,
    ...(globe ? { projection: { type: 'globe' } } : {}),
    sources: { ...(tileUrl ? { ofm: { type: 'vector', url: tileUrl } } : {}), land: { type: 'geojson', data: `${site}${REGIONS}` },
      ...(tileUrl ? {} : { base: { type: 'geojson', data: `${site}${BASEMAP}` }, hwy: { type: 'geojson', data: `${site}${HIGHWAYS}` } }) },
    layers: [
      { id: 'land', type: 'background', paint: { 'background-color': '#11161f' } },
      { id: 'gta', type: 'fill', source: 'land', filter: ['==', ['get', 'k'], 'muni'], paint: { 'fill-color': '#161d29', 'fill-antialias': false } },
      { id: 'glow', type: 'heatmap', source: 'land', filter: ['==', ['get', 'k'], 'glow'], paint: {
        'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 11, 0.25],
        'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 7, 12 * k, 11, 170 * k], 'heatmap-opacity': 0.9,
        'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(40,52,74,0)', 0.2, 'rgba(46,62,92,0.35)', 0.5, 'rgba(66,86,124,0.45)', 0.8, 'rgba(120,124,150,0.45)', 1, 'rgba(170,150,130,0.5)'] } },
      { id: 'border-muni', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'muni']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#45526b', 'line-width': z(0.8, 1.1), 'line-opacity': 0.8, 'line-dasharray': [2, 2] } },
      { id: 'border-glow', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'region']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#5b6f96', 'line-width': z(5, 8), 'line-blur': z(4, 7), 'line-opacity': 0.16 } },
      { id: 'border', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'region']], layout: { 'line-join': 'round' },
        paint: { 'line-color': '#55678a', 'line-width': z(1.1, 1.6), 'line-opacity': 0.8 } },
      // engine.ts SIMPLE: the site's own simple map, drawn while the street map's host does not answer
      ...(tileUrl ? [] : [
        { id: 'b-water', type: 'fill', source: 'base', filter: ['==', ['get', 'k'], 'water'], paint: { 'fill-color': '#07090e' } },
        { id: 'b-shore', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'water'], paint: { 'line-color': '#334560', 'line-width': 0.9 * k, 'line-opacity': 0.85 } },
        { id: 'b-road', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'road'], paint: { 'line-color': '#6e5a3c', 'line-width': z(0.7, 1.1), 'line-opacity': 0.5 } },
        { id: 'b-arterial', type: 'line', source: 'land', filter: ['==', ['get', 'k'], 'arterial'], paint: { 'line-color': '#5d6a82', 'line-width': z(0.7, 1.3), 'line-opacity': 0.6 } },
        { id: 'b-hwy', type: 'line', source: 'hwy', paint: { 'line-color': '#b8925a', 'line-width': z(1, 1.8), 'line-opacity': 0.8 } },
        { id: 'b-cities', type: 'symbol', source: 'base', filter: ['==', ['get', 'k'], 'city'],
          layout: { 'text-field': ['get', 'name'], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'symbol-sort-key': ['get', 'rank'], 'text-letter-spacing': 0.18, 'text-transform': 'uppercase', 'text-padding': 4 * k },
          paint: { 'text-color': '#c3cee0', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k } }
      ]),
      { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', paint: { 'fill-color': '#07090e', 'fill-antialias': true } },
      { id: 'waterway', type: 'line', source: 'ofm', 'source-layer': 'waterway', minzoom: 9, paint: { 'line-color': '#0b1019', 'line-width': 1 * k } },
      { id: 'shore-glow', type: 'line', source: 'ofm', 'source-layer': 'water', paint: { 'line-color': '#24344d', 'line-width': 4 * k, 'line-blur': 4 * k, 'line-opacity': 0.5 } },
      { id: 'shore', type: 'line', source: 'ofm', 'source-layer': 'water', paint: { 'line-color': '#334560', 'line-width': 0.9 * k, 'line-opacity': 0.85 } },
      { id: 'park', type: 'fill', source: 'ofm', 'source-layer': 'park', minzoom: 8, paint: { 'fill-color': '#12201f', 'fill-opacity': 0.7 } },
      { id: 'roads-minor', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 10.5,
        filter: ['all', ['in', ['get', 'class'], ['literal', ['minor', 'tertiary']]], ['!=', ['get', 'brunnel'], 'tunnel']], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#2b3547', 'line-width': ['interpolate', ['linear'], ['zoom'], 10.5, 0.3 * k, 14, 1.2 * k], 'line-opacity': 0.9 } },
      { id: 'roads-arterial', type: 'line', source: 'ofm', 'source-layer': 'transportation', minzoom: 8.5,
        filter: ['all', ['in', ['get', 'class'], ['literal', ['primary', 'secondary']]], ['!=', ['get', 'brunnel'], 'tunnel']], layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#5d6a82', 'line-width': ['interpolate', ['linear'], ['zoom'], 8.5, 0.5 * k, 14, 2 * k], 'line-opacity': 0.75 } },
      { id: 'hwy-glow', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: HWY, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#f59e0b', 'line-width': z(5, 8), 'line-blur': z(4, 6), 'line-opacity': 0.09 } },
      { id: 'hwy', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: HWY, layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#b8925a', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5 * k, 11, 1.8 * k, 14, 3 * k], 'line-opacity': 0.8 } },
      { id: 'region-label', type: 'symbol', source: 'land', filter: ['==', ['get', 'k'], 'region'],
        layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'text-letter-spacing': 0.5, 'text-allow-overlap': false, 'text-padding': 6 * k },
        paint: { 'text-color': '#4d5b78', 'text-opacity': 0.75 } }
    ].filter((l) => tileUrl || (l as { source?: string }).source !== 'ofm')
  };
}
/** The labels that sit over the dots and under the clusters, as the website orders them. */
const LABELS = [
  { id: 'hwy-label', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 8.6, filter: HWY,
    layout: { 'symbol-placement': 'line', 'symbol-spacing': 420 * k, 'text-field': ['coalesce', ['get', 'ref'], ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': 10 * k, 'text-letter-spacing': 0.08, 'text-padding': 8 * k, 'text-allow-overlap': false },
    paint: { 'text-color': '#a08660', 'text-halo-color': '#0f131a', 'text-halo-width': 2 * k, 'text-opacity': 0.85 } },
  { id: 'cities', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
    layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': ['match', ['get', 'class'], 'city', 15 * k, 12 * k], 'symbol-sort-key': ['coalesce', ['get', 'rank'], 50],
      'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'bottom-left', 'top-right', 'bottom-right'], 'text-radial-offset': 2.4, 'text-justify': 'auto', 'text-letter-spacing': 0.18, 'text-max-width': 30, 'text-transform': 'uppercase', 'text-allow-overlap': false, 'text-padding': 4 * k },
    paint: { 'text-color': ['match', ['get', 'class'], 'city', '#c3cee0', '#93a1b8'], 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k, 'text-halo-blur': 1 * k } },
  { id: 'towns', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'suburb'], minzoom: 10.5,
    layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['noto-regular'], 'text-size': 10.5 * k, 'text-letter-spacing': 0.16, 'text-transform': 'uppercase', 'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'center'], 'text-radial-offset': 2.2, 'text-allow-overlap': false, 'text-padding': 4 * k },
    paint: { 'text-color': '#647189', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.4 * k } }
];

// ---------------------------------------------------------------- markers (the website's page elements, as native views)
const rose = '#fb7185';
const CYAN = '#22d3ee';
const EMPTY = { type: 'FeatureCollection' as const, features: [] } as unknown as GeoJSON.FeatureCollection;
type Pt = [number, number];
const glow = (c: string, r: number, o = 0.5) => ({ shadowColor: c, shadowOpacity: o, shadowRadius: r, shadowOffset: { width: 0, height: 0 }, elevation: 4 });

/** A timer in milliseconds that re-renders its component (the website's requestAnimationFrame loops, at their frame rate). */
function useTick(ms: number, on: boolean) {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setT(Date.now()), ms); return () => clearInterval(i); }, [ms, on]);
  return t;
}

/** model.CAR_SILHOUETTE: a neutral car seen from the side. */
function CarShape({ colour }: { colour: string }) {
  return (
    <Svg viewBox="0 0 48 24" width="100%" height="100%" fill={colour}>
      <Path opacity={0.55} d="M4 15.6c0-1.6 1.1-3 2.7-3.3l5.6-1.2 4.9-4.6a6 6 0 0 1 4.1-1.7h7.4c1.8 0 3.5.8 4.6 2.2l3.6 4.5 4.6.9a3.2 3.2 0 0 1 2.5 3.2V17a1.5 1.5 0 0 1-1.5 1.5h-2.1a4.6 4.6 0 0 0-9 0H16.6a4.6 4.6 0 0 0-9 0H5.5A1.5 1.5 0 0 1 4 17z" />
      <Path opacity={0.35} d="M17.4 11.2l3.4-3.1a3.6 3.6 0 0 1 2.4-.9h3.1v4zm10.9 0v-4h.6c1.1 0 2.1.5 2.8 1.4l2.1 2.6z" />
      <SvgCircle cx={12.1} cy={18.6} r={3.3} /><SvgCircle cx={35.9} cy={18.6} r={3.3} />
    </Svg>
  );
}

/** A photo pin's size on screen (engine.pinSize): a small landscape card; smaller on a phone and at city zoom. */
function pinSize(small: boolean, zoom: number, tv: boolean, width: number) {
  const zoomK = zoom < 10 ? 0.78 : zoom < 11.5 ? 0.9 : 1;
  const k = (tv ? 1 : width < 560 ? 0.6 : 0.8) * zoomK, w = (small ? 66 : 80) * k;
  return { w, h: Math.round(w * 0.66) };
}

/** engine.syncPhotos: the car on a small card framed in its stage colour, a soft glow, the name along its foot; a hot lead adds a rose ring. */
function PhotoPin({ d, size, offset, onPress }: { d: DotSpec; size: { w: number; h: number }; offset: Pt; onPress: () => void }) {
  const { w, h } = size, hotRing = d.hot && !d.photo?.route, ini = (d.photo?.initial ?? '').replace(/[^A-Z0-9]/g, ''), ring = hotRing ? h * 0.14 : 0;
  return (
    <ViewAnnotation id={`p${d.id}`} lngLat={[d.lng, d.lat]} offset={offset} onPress={onPress}>
      <View testID="lm-photo-pin" accessibilityLabel={d.who} style={{ padding: ring, borderRadius: h * 0.24 + ring, backgroundColor: hotRing ? 'rgba(251,113,133,.55)' : 'transparent', ...glow(hotRing ? rose : d.colour, h * 0.6, 0.45) }}>
        <View style={{ width: w, height: h, borderRadius: h * 0.24, overflow: 'hidden', borderWidth: h * 0.055, borderColor: d.colour, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={w} height={h} style={{ position: 'absolute' }}>
            <Defs><LinearGradient id="ph" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#232b3b" /><Stop offset="1" stopColor="#151b27" /></LinearGradient></Defs>
            <Rect width={w} height={h} fill="url(#ph)" />
          </Svg>
          {d.photo?.src ? <Image source={{ uri: d.photo.src }} style={{ width: w, height: h }} contentFit="cover" />
            : ini ? <Text style={{ color: d.colour, fontFamily: font.semi, fontSize: h * 0.48 }}>{ini}</Text>
            : <View style={{ width: w * 0.7, height: h * 0.5 }}><CarShape colour={d.colour} /></View>}
          <Text numberOfLines={1} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: h * 0.22, paddingHorizontal: h * 0.12, paddingBottom: h * 0.06, backgroundColor: 'rgba(7,9,14,.7)', color: '#f1f5fb', fontFamily: font.semi, fontSize: h * 0.22, textAlign: 'center' }}>{d.who}</Text>
        </View>
      </View>
    </ViewAnnotation>
  );
}

/** engine.syncCars: a car's photo in a ring of its status colour, an arrow for its heading; it glides to each new position over 2 s (at once with Reduce Motion). */
function CarMarker({ c, selected, reduce, onPress }: { c: CarSpec; selected: boolean; reduce: boolean; onPress?: () => void }) {
  const [pos, setPos] = useState<Pt>([c.lng, c.lat]);
  const cur = useRef<Pt>(pos);
  useEffect(() => {
    const from = cur.current;
    if (from[0] === c.lng && from[1] === c.lat) return;
    if (reduce) { cur.current = [c.lng, c.lat]; setPos(cur.current); return; }
    const t0 = Date.now();
    const i = setInterval(() => {
      const k = Math.min(1, (Date.now() - t0) / 2000), e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      cur.current = [from[0] + (c.lng - from[0]) * e, from[1] + (c.lat - from[1]) * e];
      setPos(cur.current);
      if (k >= 1) clearInterval(i);
    }, 33);
    return () => clearInterval(i);
  }, [c.lng, c.lat, reduce]);
  const col = c.colour ?? FLEET_STATUS[c.status].colour, s = 35, pad = 8;
  return (
    <ViewAnnotation id={`c${c.id}`} lngLat={pos} onPress={onPress}>
      <View testID="lm-car" accessibilityLabel={c.label} style={{ width: s + pad * 2, height: s + pad * 2, alignItems: 'center', justifyContent: 'center' }}>
        {c.heading !== null ? (
          <View style={{ position: 'absolute', width: s + pad * 2, height: s + pad * 2, alignItems: 'center', transform: [{ rotate: `${c.heading}deg` }] }}>
            <View style={{ width: 0, height: 0, borderLeftWidth: 5.6, borderRightWidth: 5.6, borderBottomWidth: 8.8, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: col }} />
          </View>) : null}
        <View style={{ width: s, height: s, borderRadius: s / 2, overflow: 'hidden', backgroundColor: '#0f1522', borderWidth: 2, borderColor: selected ? '#fff' : col, alignItems: 'center', justifyContent: 'center', ...glow(selected ? col : col, selected ? 14 : 11, 0.5) }}>
          {c.photo ? <Image source={{ uri: c.photo }} style={{ width: s, height: s }} contentFit="cover" /> : <View style={{ width: s * 0.7, height: s * 0.35 }}><CarShape colour="#8b98ae" /></View>}
        </View>
      </View>
    </ViewAnnotation>
  );
}

/** engine.personHtml: initials in a ring of the role's colour (dashed for a renter or an owner); a field job adds a small dot. */
function PersonMarker({ q }: { q: PersonSpec }) {
  const s = 30.4;
  return (
    <ViewAnnotation id={`u${q.id}`} lngLat={[q.lng, q.lat]}>
      <View testID="lm-person" accessibilityLabel={q.label} style={{ width: s, height: s, borderRadius: s / 2, borderWidth: 2, borderColor: q.colour, borderStyle: q.kind === 'staff' ? 'solid' : 'dashed', backgroundColor: '#0f1522', alignItems: 'center', justifyContent: 'center', ...glow(q.colour, 11, 0.45) }}>
        <Text style={{ color: q.colour, fontFamily: font.displayHeavy, fontSize: 11.5, letterSpacing: 0.3 }}>{q.initials.replace(/[^A-Za-z0-9?]/g, '').slice(0, 2) || '?'}</Text>
        {q.job ? <View style={{ position: 'absolute', right: -4, top: -4, width: 11, height: 11, borderRadius: 5.5, backgroundColor: q.colour, borderWidth: 2, borderColor: '#0b0f17' }} /> : null}
      </View>
    </ViewAnnotation>
  );
}

/** engine.syncHq: the brand mark with a soft pulse (scale 0.9 to 1.9, fading, every 3.2 s). */
function HqMarker({ at, reduce }: { at: { lat: number; lng: number }; reduce: boolean }) {
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const a = Animated.loop(Animated.timing(p, { toValue: 1, duration: 3200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [reduce, p]);
  const s = 30, box = 84;
  return (
    <ViewAnnotation id="hq" lngLat={[at.lng, at.lat]}>
      <View accessibilityRole="image" accessibilityLabel={`${BRAND.name} home base`} style={{ width: box, height: box, alignItems: 'center', justifyContent: 'center' }}>
        {reduce ? null : <Animated.View style={{ position: 'absolute', width: s * 1.4, height: s * 1.4, borderRadius: 14, borderWidth: 2, borderColor: 'rgba(34,211,238,.6)',
          opacity: p.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.9] }) }] }} />}
        <View style={{ width: s, height: s, borderRadius: 9, overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(10,12,18,.9)', alignItems: 'center', justifyContent: 'center', ...glow(CYAN, 19, 0.55) }}>
          <Svg width={s} height={s} style={{ position: 'absolute' }}>
            <Defs><LinearGradient id="hq" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#22d3ee" /><Stop offset="1" stopColor="#a855f7" /></LinearGradient></Defs>
            <Rect width={s} height={s} fill="url(#hq)" />
          </Svg>
          <Text style={{ color: '#0b0f17', fontFamily: font.displayHeavy, fontSize: s * 0.55 }}>{BRAND.initial}</Text>
        </View>
      </View>
    </ViewAnnotation>
  );
}

// ---------------------------------------------------------------- animated layers (engine.animate, animateArcs, rippleOut)
const DASH = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
/** The delivery arcs from home base: a faint gradient line and a dash travelling along it (a step every 70 ms; still with Reduce Motion). */
function ArcLayers({ data, anchor, reduce }: { data: GeoJSON.FeatureCollection; anchor?: string; reduce: boolean }) {
  const t = useTick(70, !reduce);
  const dash = reduce ? DASH[0]! : DASH[Math.floor(t / 70) % DASH.length]!;
  return (
    <GeoJSONSource id="arcs" data={data} lineMetrics>
      <Layer id="arc" type="line" beforeId={anchor} layout={{ 'line-cap': 'round' }} paint={{ 'line-width': 1.4 * k, 'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(250,250,250,0.05)', 1, 'rgba(52,211,153,0.6)'] } as never} />
      <Layer id="arc-dash" type="line" beforeId={anchor} layout={{ 'line-cap': 'round' }} paint={{ 'line-color': '#a7f3d0', 'line-width': 1.6 * k, 'line-opacity': 0.75, 'line-dasharray': dash } as never} />
    </GeoJSONSource>
  );
}

/** Visitors on the site breathe: a slow glow, about 4 seconds a breath, 12 frames a second (still with Reduce Motion). */
function Breath({ anchor, reduce }: { anchor?: string; reduce: boolean }) {
  const t = useTick(80, !reduce);
  const s = reduce ? null : (Math.sin((t / 4000) * Math.PI * 2) + 1) / 2;
  return <Layer id="pin-breath" type="circle" beforeId={anchor} filter={['all', ['!', ['has', 'point_count']], ['==', ['get', 'live'], 1]] as never}
    paint={{ 'circle-color': CYAN, 'circle-radius': s === null ? 9 * k : (8 + 7 * s) * k, 'circle-blur': 0.9, 'circle-opacity': s === null ? 0.3 : 0.12 + 0.3 * s } as never} />;
}

/** A new event since the last refresh: one ripple from its dot, 1.8 s (a still ring for 1.5 s with Reduce Motion). */
function Ripples({ burst, reduce }: { burst: { at: number; pts: Pt[] } | null; reduce: boolean }) {
  const t = useTick(50, !!burst && !reduce);
  const f = !burst ? 1 : reduce ? 0 : Math.min(1, Math.max(0, (t - burst.at) / 1800)), e = 1 - (1 - f) ** 3;
  const data = useMemo(() => (burst ? fc(burst.pts.map((p) => pt(p[0], p[1], {}))) : EMPTY), [burst]);
  return (
    <GeoJSONSource id="ripples" data={data}>
      <Layer id="ripple" type="circle" paint={{ 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': (6 + 42 * (reduce ? 0 : e)) * k, 'circle-stroke-color': CYAN, 'circle-stroke-width': 2 * k, 'circle-stroke-opacity': reduce ? 0.6 : 0.7 * (1 - f) } as never} />
    </GeoJSONSource>
  );
}

type Box = Parameters<typeof separate>[0][number];
const line = (a: Pt, b: Pt, properties: Record<string, unknown> = {}) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [a, b] }, properties });

/** MapLibre has no web build (its map is a native view): the web preview of the app (expo export, the tap test) shows a
 *  dark frame with the dot count instead of crashing the page; a phone always draws the real map. */
export function NativeMap(p: Parameters<typeof MapOnPhone>[0]) {
  if (Platform.OS === 'web') return (
    <View testID="map-web-stand-in" style={{ height: 240, borderRadius: 12, backgroundColor: '#0A0B0E', alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: '#B8B8BD', fontFamily: font.medium, fontSize: 13 }}>{`Map: ${p.dots.length} dots, ${p.cars.length} cars, ${p.people.length} people`}</Text>
    </View>
  );
  return <MapOnPhone {...p} />;
}
function MapOnPhone({ site, dots, cars, people, focus, tv, hq = null, orders = [], trail = null, zone = null, globe = false, selCar = null, onSelect, onSelectCar }: {
  site: string; dots: DotSpec[]; cars: CarSpec[]; people: PersonSpec[]; focus: { id: string; lng: number; lat: number } | null; tv: boolean;
  /** Home base: the marker, and where the arcs start. `orders`: an arc from home base to each (the pulse page). */
  hq?: { lat: number; lng: number } | null; orders?: Pt[];
  /** Fleet tracking: a trip's route and the geofence ring (engine.setTrail, setZone). */
  trail?: Pt[] | null; zone?: Pt[] | null;
  /** The globe: the world turns under the dots and arcs (engine.setGlobe); off, the flat map frames the pins again. */
  globe?: boolean; selCar?: string | null;
  onSelect: (id: string) => void; onSelectCar?: (id: string) => void;
}) {
  const reduce = useReducedMotion();
  const cam = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const src = useRef<GeoJSONSourceRef>(null);
  const [tileUrl, setTileUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true, t: ReturnType<typeof setTimeout> | undefined;
    const ask = () => void tileSource(site).then((u) => { if (!live) return; setTileUrl(u); if (!u) t = setTimeout(ask, 60_000); });
    ask();
    return () => { live = false; clearTimeout(t); };
  }, [site]);
  const style = useMemo(() => {
    const b = baseStyle(site, tileUrl ?? '', globe);
    return { ...b, layers: b.layers.concat((tileUrl ? LABELS : []) as never) };
  }, [site, tileUrl, globe]);
  const A = tileUrl ? 'hwy-label' : undefined;
  const lone = useMemo(() => dots.filter((d) => !d.photo), [dots]);
  const photos = useMemo(() => dots.filter((d) => d.photo), [dots]);
  const pins = useMemo(() => fc(lone.map((d) => pt(d.lng, d.lat, { id: d.id, colour: d.colour, hot: d.hot ? 1 : 0, live: d.live ? 1 : 0, who: d.who, named: d.hot || (d.lead && d.known) ? 1 : 0, known: d.known ? 1 : 0 }))), [lone]);
  const heat = useMemo(() => fc(dots.map((d) => pt(d.lng, d.lat, { w: d.hot ? 1 : 0.55 }))), [dots]);
  const frame = useMemo(() => frameBounds(dots), [dots]);
  const zoneData = useMemo(() => (zone ? fc([{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [zone] }, properties: {} }]) : EMPTY), [zone]);
  const trailData = useMemo(() => (trail && trail.length > 1 ? fc([{ type: 'Feature', geometry: { type: 'LineString', coordinates: trail }, properties: {} }]) : EMPTY), [trail]);
  const arcs = useMemo(() => {
    if (!hq) return EMPTY;
    const from: Pt = [hq.lng, hq.lat], to = [...photos.filter((d) => d.photo?.route).map((d): Pt => [d.lng, d.lat]), ...orders];
    return fc(to.map((q) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: arc(from, q) }, properties: {} })));
  }, [hq, photos, orders]);

  // the view frames the owner's box and widens only for a pin outside it; it frames again only when that box changes
  // (the first time at once, later over 2.4 s, at once with Reduce Motion), and never while the globe turns
  const framed = useRef(''), moved = useRef(false);
  useEffect(() => {
    if (globe) return;
    const key = frame.join(',');
    if (framed.current === key) return;
    cam.current?.fitBounds(frame, { padding: { top: 24, right: 24, bottom: 24, left: 24 }, duration: framed.current && !reduce ? 2400 : 0 });
    framed.current = key;
  }, [frame, globe, reduce]);
  // the globe: the world at zoom 1.8 over Toronto, swaying slowly east and west until the first touch (still with Reduce Motion)
  const touched = useRef(false);
  useEffect(() => {
    if (!globe) { framed.current = ''; return; }
    touched.current = false;
    cam.current?.easeTo({ center: [-79.4, 43.7], zoom: 1.8, duration: reduce ? 0 : 900 });
    if (reduce) return;
    const t0 = Date.now() + 1000;
    const i = setInterval(() => { const t = Date.now(); if (touched.current || t < t0) return; cam.current?.jumpTo({ center: [-79.4 + 30 * Math.sin((t - t0) / 9000), 40 + 3 * Math.sin((t - t0) / 13000)] }); }, 50);
    return () => clearInterval(i);
  }, [globe, reduce]);
  // a lead asked for (the list's Show on the map, the spotlight): the map brings it to the middle
  const zoomNow = useRef(8);
  useEffect(() => { if (focus) { moved.current = true; cam.current?.easeTo({ center: [focus.lng, focus.lat], zoom: Math.max(zoomNow.current, 11.5), duration: reduce ? 0 : 700 }); } }, [focus, reduce]);

  // a new event since the last refresh: one ripple from its dot (none on the first load)
  const seen = useRef<Set<string> | null>(null);
  const [burst, setBurst] = useState<{ at: number; pts: Pt[] } | null>(null);
  useEffect(() => {
    const fresh = seen.current ? dots.filter((d) => d.fresh && !seen.current!.has(d.id)) : [];
    seen.current = new Set(dots.map((d) => d.id));
    if (fresh.length) setBurst({ at: Date.now(), pts: fresh.map((d): Pt => [d.lng, d.lat]) });
  }, [dots]);
  useEffect(() => { if (!burst) return; const t = setTimeout(() => setBurst(null), reduce ? 1500 : 1800); return () => clearTimeout(t); }, [burst, reduce]);

  // photo pins and home base that would cover each other move apart (model.separate), a line back to each spot (engine.layout)
  const [zoom, setZoom] = useState(8), [width, setWidth] = useState(340), [settled, setSettled] = useState(0);
  const [fan, setFan] = useState<{ key: string; off: Record<string, Pt>; lines: GeoJSON.FeatureCollection }>({ key: '', off: {}, lines: EMPTY });
  const sizeOf = (d: DotSpec) => pinSize(d.hot && !d.photo?.route, zoom, tv, width);
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !photos.length) { setFan((f) => (f.key === '' ? f : { key: '', off: {}, lines: EMPTY })); return; }
    let live = true;
    void (async () => {
      try {
        const at = await Promise.all(photos.map((d) => m.project([d.lng, d.lat])));
        const boxes: Box[] = photos.map((d, i) => ({ id: d.id, x: at[i]![0], y: at[i]![1], w: sizeOf(d).w, h: sizeOf(d).h }));
        if (hq) { const h = await m.project([hq.lng, hq.lat]); boxes.push({ id: 'home-base', x: h[0], y: h[1], w: 30, h: 30, fixed: true }); }
        const to = separate(boxes, 8 * k);
        const off: Record<string, Pt> = {}, ends: Array<Promise<GeoJSON.Feature[]>> = [];
        for (const b of boxes) {
          const d = photos.find((x) => x.id === b.id), p = to.get(b.id);
          if (!d || !p) continue;
          const dx = p.x - b.x, dy = p.y - b.y;
          off[d.id] = [dx, dy];
          if (Math.hypot(dx, dy) > 2) ends.push(m.unproject([p.x, p.y]).then((e) => [line([d.lng, d.lat], [e[0], e[1]], { colour: d.colour }), pt(d.lng, d.lat, { colour: d.colour })] as unknown as GeoJSON.Feature[]));
        }
        const feats = (await Promise.all(ends)).flat();
        const key = JSON.stringify(Object.entries(off).map(([id, o]) => [id, Math.round(o[0]), Math.round(o[1])]));
        if (live) setFan((f) => (f.key === key ? f : { key, off, lines: fc(feats) }));
      } catch { /* the map is not ready yet: the next settle tries again */ }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photos, hq, zoom, width, settled, tv]);

  const NOT_CLUSTER = ['!', ['has', 'point_count']];
  return (
    <View testID="lm-map" accessibilityLabel="Map of the Greater Toronto Area with a dot per lead" onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onTouchStartCapture={() => { touched.current = true; }}
      style={{ height: tv ? 420 : 340, borderRadius: 12, overflow: 'hidden', backgroundColor: '#0f131a' }}>
      {tileUrl === null ? null : (
      <Map ref={mapRef} mapStyle={style as never} logo={false} attribution={false} touchRotate={false} touchPitch={false} style={{ flex: 1 }}
        onRegionDidChange={(e) => { zoomNow.current = e.nativeEvent.zoom; setZoom((z) => (Math.abs(z - e.nativeEvent.zoom) > 0.05 ? e.nativeEvent.zoom : z)); setSettled((n) => n + 1); }}>
        <Camera ref={cam} initialViewState={{ bounds: HOME_BOUNDS }} minZoom={globe ? 0.8 : 5.5} maxBounds={globe ? undefined : MAX_BOUNDS} maxZoom={14} />
        <GeoJSONSource id="heat" data={heat}>
          <Layer id="heat" type="heatmap" maxzoom={13} beforeId="border-muni" paint={{
            'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 11, 1.2],
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 26 * k, 11, 60 * k], 'heatmap-opacity': 0.55,
            'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(34,211,238,0)', 0.25, 'rgba(34,211,238,0.22)', 0.6, 'rgba(99,102,241,0.38)', 1, 'rgba(168,85,247,0.5)'] } as never} />
        </GeoJSONSource>
        {zone ? (
          <GeoJSONSource id="zone" data={zoneData}>
            <Layer id="zone-fill" type="fill" beforeId={A} paint={{ 'fill-color': CYAN, 'fill-opacity': 0.04 }} />
            <Layer id="zone-edge" type="line" beforeId={A} paint={{ 'line-color': CYAN, 'line-width': 1.2 * k, 'line-opacity': 0.5, 'line-dasharray': [3, 3] } as never} />
          </GeoJSONSource>) : null}
        {trail && trail.length > 1 ? (
          <GeoJSONSource id="trail" data={trailData}>
            <Layer id="trail-glow" type="line" beforeId={A} layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': CYAN, 'line-width': 8 * k, 'line-blur': 6 * k, 'line-opacity': 0.35 }} />
            <Layer id="trail" type="line" beforeId={A} layout={{ 'line-join': 'round', 'line-cap': 'round' }} paint={{ 'line-color': '#a5f3fc', 'line-width': 2.4 * k }} />
          </GeoJSONSource>) : null}
        {hq ? <ArcLayers data={arcs} anchor={A} reduce={reduce} /> : null}
        <GeoJSONSource id="leaders" data={fan.lines}>
          <Layer id="leader" type="line" beforeId={A} filter={['==', ['geometry-type'], 'LineString'] as never} layout={{ 'line-cap': 'round' }} paint={{ 'line-color': ['get', 'colour'], 'line-width': 1.2 * k, 'line-opacity': 0.55 } as never} />
          <Layer id="leader-dot" type="circle" beforeId={A} filter={['==', ['geometry-type'], 'Point'] as never} paint={{ 'circle-color': ['get', 'colour'], 'circle-radius': 3 * k, 'circle-stroke-color': '#07090e', 'circle-stroke-width': 1.2 * k } as never} />
        </GeoJSONSource>
        <GeoJSONSource ref={src} id="pins" data={pins} cluster clusterRadius={44} clusterMaxZoom={CLUSTER_UNTIL} clusterProperties={{ hot: ['max', ['get', 'hot']] } as never}
          onPress={(e) => {
            const f = e.nativeEvent.features[0];
            if (!f) return;
            const p = f.properties as Record<string, unknown> | null;
            if (p?.cluster) {
              moved.current = true;
              void src.current?.getClusterExpansionZoom(Number(p.cluster_id)).then((zm) => cam.current?.easeTo({ center: [e.nativeEvent.lngLat[0], e.nativeEvent.lngLat[1]], zoom: Math.min(14, zm + 0.2), duration: reduce ? 0 : 600 })).catch(() => undefined);
            } else if (typeof p?.id === 'string') onSelect(p.id);
          }}>
          <Layer id="pin-glow" type="circle" beforeId={A} filter={NOT_CLUSTER as never} paint={{ 'circle-color': ['get', 'colour'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 11 * k, 7.5 * k], 12, ['case', ['==', ['get', 'hot'], 1], 16 * k, 11 * k]],
            'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.4] } as never} />
          <Breath anchor={A} reduce={reduce} />
          <Layer id="pin" type="circle" beforeId={A} filter={NOT_CLUSTER as never} paint={{ 'circle-color': ['get', 'colour'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 5.2 * k, 4 * k], 12, ['case', ['==', ['get', 'hot'], 1], 7 * k, 5.5 * k]],
            'circle-stroke-color': '#07090e', 'circle-stroke-width': 1.5 * k } as never} />
          <Layer id="pin-name" type="symbol" beforeId={A} filter={['all', NOT_CLUSTER, ['==', ['get', 'named'], 1]] as never} minzoom={NAME_ZOOM}
            layout={{ 'text-field': ['get', 'who'], 'text-font': ['noto-medium'], 'text-size': 11 * k, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'symbol-sort-key': ['-', 3, ['+', ['*', ['get', 'hot'], 2], ['get', 'known']]], 'text-optional': true, 'text-padding': 4 * k, 'text-allow-overlap': false } as never}
            paint={{ 'text-color': '#dbe4f3', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k, 'text-opacity': ['case', ['==', ['get', 'known'], 1], 0.95, 0.7] } as never} />
          <Layer id="cluster-glow" type="circle" filter={['has', 'point_count'] as never} paint={{ 'circle-color': ['case', ['==', ['get', 'hot'], 1], '#ef4444', CYAN], 'circle-radius': ['step', ['get', 'point_count'], 22 * k, 10, 28 * k, 40, 34 * k], 'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.35] } as never} />
          <Layer id="cluster" type="circle" filter={['has', 'point_count'] as never} paint={{ 'circle-color': '#0f1624', 'circle-radius': ['step', ['get', 'point_count'], 13 * k, 10, 16 * k, 40, 19 * k],
            'circle-stroke-color': ['case', ['==', ['get', 'hot'], 1], '#ef4444', CYAN], 'circle-stroke-width': ['case', ['==', ['get', 'hot'], 1], 3 * k, 2 * k] } as never} />
          <Layer id="cluster-n" type="symbol" filter={['has', 'point_count'] as never}
            layout={{ 'text-field': ['to-string', ['get', 'point_count']], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'text-allow-overlap': true } as never} paint={{ 'text-color': '#e8eef8' } as never} />
        </GeoJSONSource>
        <Ripples burst={burst} reduce={reduce} />
        {photos.map((d) => <PhotoPin key={`p${d.id}`} d={d} size={sizeOf(d)} offset={fan.off[d.id] ?? [0, 0]} onPress={() => onSelect(d.id)} />)}
        {hq ? <HqMarker at={hq} reduce={reduce} /> : null}
        {cars.map((c) => <CarMarker key={`c${c.id}`} c={c} selected={c.id === selCar} reduce={reduce} onPress={onSelectCar ? () => onSelectCar(c.id) : undefined} />)}
        {people.map((q) => <PersonMarker key={`u${q.id}`} q={q} />)}
      </Map>)}
    </View>
  );
}
