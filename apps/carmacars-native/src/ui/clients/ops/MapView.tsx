// Mirrors web/src/features/live-map/engine.ts (MapEngine): the Live map drawn with MapLibre. The website's own style: the
// same dark land, regions, OpenStreetMap streets, highways and labels, the same dot colours, clusters, fleet cars and people.
import { useEffect, useMemo, useRef } from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Camera, GeoJSONSource, Layer, Map, ViewAnnotation, type CameraRef, type GeoJSONSourceRef } from '@maplibre/maplibre-react-native';
import { color, font } from '@/theme';
import { FLEET_STATUS, GLYPHS, HOME_BOUNDS, MAX_BOUNDS, OSM_TILES, REGIONS, frameBounds } from './_web';

export interface DotSpec { id: string; lng: number; lat: number; colour: string; hot: boolean; live: boolean; who: string; known: boolean; photo?: { src: string | null; initial: string } }
export interface CarSpec { id: string; lng: number; lat: number; status: keyof typeof FLEET_STATUS; label: string; photo: string | null }
export interface PersonSpec { id: string; lng: number; lat: number; colour: string; initials: string; job: boolean }

const NAME_ZOOM = 10.5;
const CLUSTER_UNTIL = 12.5;
const fc = (features: unknown[]) => ({ type: 'FeatureCollection' as const, features }) as unknown as GeoJSON.FeatureCollection;
const pt = (lng: number, lat: number, properties: Record<string, unknown>) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });
const k = 1;
const z = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 7, a * k, 11, b * k];
const HWY = ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]];

/** The site's own basemap, as the website's engine builds it (tiles: OpenFreeMap, the website's fallback source). */
function baseStyle(site: string) {
  return {
    version: 8, glyphs: `${site}${GLYPHS}`,
    sources: { ofm: { type: 'vector', url: OSM_TILES }, land: { type: 'geojson', data: `${site}${REGIONS}` } },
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
    ]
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

const ring = (colour: string, size: number) => ({ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: colour, backgroundColor: color.black, alignItems: 'center' as const, justifyContent: 'center' as const, overflow: 'hidden' as const });

export function NativeMap({ site, dots, cars, people, focus, tv, onSelect, onSelectCar }: {
  site: string; dots: DotSpec[]; cars: CarSpec[]; people: PersonSpec[]; focus: { id: string; lng: number; lat: number } | null; tv: boolean;
  onSelect: (id: string) => void; onSelectCar?: (id: string) => void;
}) {
  const cam = useRef<CameraRef>(null);
  const src = useRef<GeoJSONSourceRef>(null);
  const style = useMemo(() => ({ ...baseStyle(site), layers: baseStyle(site).layers.concat(LABELS as never) }), [site]);
  const lone = useMemo(() => dots.filter((d) => !d.photo), [dots]);
  const photos = useMemo(() => dots.filter((d) => d.photo), [dots]);
  const pins = useMemo(() => fc(lone.map((d) => pt(d.lng, d.lat, { id: d.id, colour: d.colour, hot: d.hot ? 1 : 0, live: d.live ? 1 : 0, who: d.who, named: d.hot || d.known ? 1 : 0, known: d.known ? 1 : 0 }))), [lone]);
  const heat = useMemo(() => fc(dots.map((d) => pt(d.lng, d.lat, { w: d.hot ? 1 : 0.5 }))), [dots]);
  const frame = useMemo(() => frameBounds(dots), [dots]);
  const framed = useRef('');
  // the view frames the owner's box and widens only for a pin outside it; it frames again only when that box changes
  useEffect(() => {
    const key = frame.join(',');
    if (framed.current === key) return;
    framed.current = key;
    cam.current?.fitBounds(frame, { padding: { top: 24, right: 24, bottom: 24, left: 24 }, duration: 400 });
  }, [frame]);
  // a lead asked for (the list's Show on the map, the spotlight): the map brings it to the middle
  useEffect(() => { if (focus) cam.current?.easeTo({ center: [focus.lng, focus.lat], zoom: 12, duration: 700 }); }, [focus]);
  const NOT_CLUSTER = ['!', ['has', 'point_count']];
  return (
    <View testID="lm-map" accessibilityLabel="Map of the Greater Toronto Area with a dot per lead" style={{ height: tv ? 420 : 340, borderRadius: 12, overflow: 'hidden', backgroundColor: '#11161f' }}>
      <Map mapStyle={style as never} logo={false} attribution={false} touchRotate={false} touchPitch={false} style={{ flex: 1 }}>
        <Camera ref={cam} initialViewState={{ bounds: HOME_BOUNDS }} minZoom={5.5} maxBounds={MAX_BOUNDS} maxZoom={16} />
        <GeoJSONSource id="heat" data={heat}>
          <Layer id="heat" type="heatmap" maxzoom={13} paint={{
            'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 11, 1.2],
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 26 * k, 11, 60 * k], 'heatmap-opacity': 0.55,
            'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(34,211,238,0)', 0.25, 'rgba(34,211,238,0.22)', 0.6, 'rgba(99,102,241,0.38)', 1, 'rgba(168,85,247,0.5)'] } as never} />
        </GeoJSONSource>
        <GeoJSONSource ref={src} id="pins" data={pins} cluster clusterRadius={44} clusterMaxZoom={CLUSTER_UNTIL} clusterProperties={{ hot: ['max', ['get', 'hot']] } as never}
          onPress={(e) => {
            const f = e.nativeEvent.features[0];
            if (!f) return;
            const p = f.properties as Record<string, unknown> | null;
            if (p?.cluster) {
              void src.current?.getClusterExpansionZoom(Number(p.cluster_id)).then((zm) => cam.current?.easeTo({ center: [e.nativeEvent.lngLat[0], e.nativeEvent.lngLat[1]], zoom: zm, duration: 500 })).catch(() => undefined);
            } else if (typeof p?.id === 'string') onSelect(p.id);
          }}>
          <Layer id="pin-glow" type="circle" filter={NOT_CLUSTER as never} paint={{ 'circle-color': ['get', 'colour'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 11 * k, 7.5 * k], 12, ['case', ['==', ['get', 'hot'], 1], 16 * k, 11 * k]],
            'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.4] } as never} />
          <Layer id="pin-breath" type="circle" filter={['all', NOT_CLUSTER, ['==', ['get', 'live'], 1]] as never} paint={{ 'circle-color': '#22d3ee', 'circle-radius': 9 * k, 'circle-blur': 0.9, 'circle-opacity': 0.3 } as never} />
          <Layer id="pin" type="circle" filter={NOT_CLUSTER as never} paint={{ 'circle-color': ['get', 'colour'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 5.2 * k, 4 * k], 12, ['case', ['==', ['get', 'hot'], 1], 7 * k, 5.5 * k]],
            'circle-stroke-color': '#07090e', 'circle-stroke-width': 1.5 * k } as never} />
          <Layer id="pin-name" type="symbol" filter={['all', NOT_CLUSTER, ['==', ['get', 'named'], 1]] as never} minzoom={NAME_ZOOM}
            layout={{ 'text-field': ['get', 'who'], 'text-font': ['noto-medium'], 'text-size': 11 * k, 'text-anchor': 'left', 'text-offset': [0.9, 0], 'symbol-sort-key': ['-', 3, ['+', ['*', ['get', 'hot'], 2], ['get', 'known']]], 'text-optional': true, 'text-padding': 4 * k, 'text-allow-overlap': false } as never}
            paint={{ 'text-color': '#dbe4f3', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k, 'text-opacity': ['case', ['==', ['get', 'known'], 1], 0.95, 0.7] } as never} />
          <Layer id="cluster-glow" type="circle" filter={['has', 'point_count'] as never} paint={{ 'circle-color': ['case', ['==', ['get', 'hot'], 1], '#ef4444', '#22d3ee'], 'circle-radius': ['step', ['get', 'point_count'], 22 * k, 10, 28 * k, 40, 34 * k], 'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.35] } as never} />
          <Layer id="cluster" type="circle" filter={['has', 'point_count'] as never} paint={{ 'circle-color': '#0f1624', 'circle-radius': ['step', ['get', 'point_count'], 13 * k, 10, 16 * k, 40, 19 * k],
            'circle-stroke-color': ['case', ['==', ['get', 'hot'], 1], '#ef4444', '#22d3ee'], 'circle-stroke-width': ['case', ['==', ['get', 'hot'], 1], 3 * k, 2 * k] } as never} />
          <Layer id="cluster-n" type="symbol" filter={['has', 'point_count'] as never}
            layout={{ 'text-field': ['to-string', ['get', 'point_count']], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'text-allow-overlap': true } as never} paint={{ 'text-color': '#e8eef8' } as never} />
        </GeoJSONSource>
        {photos.map((d) => (
          <ViewAnnotation key={`p${d.id}`} id={`p${d.id}`} lngLat={[d.lng, d.lat]} onPress={() => onSelect(d.id)}>
            <View testID="lm-photo-pin" accessibilityLabel={d.who} style={{ ...ring(d.colour, 44), borderRadius: 8 }}>
              {d.photo?.src ? <Image source={{ uri: d.photo.src }} style={{ width: 40, height: 40 }} contentFit="cover" /> : <Text style={{ color: d.colour, fontFamily: font.semi, fontSize: 16 }}>{d.photo?.initial ?? ''}</Text>}
            </View>
          </ViewAnnotation>))}
        {cars.map((c) => (
          <ViewAnnotation key={`c${c.id}`} id={`c${c.id}`} lngLat={[c.lng, c.lat]} onPress={() => onSelectCar?.(c.id)}>
            <View testID="lm-car" accessibilityLabel={c.label} style={ring(FLEET_STATUS[c.status].colour, 34)}>
              {c.photo ? <Image source={{ uri: c.photo }} style={{ width: 30, height: 30 }} contentFit="cover" /> : <Text style={{ color: FLEET_STATUS[c.status].colour, fontFamily: font.semi, fontSize: 12 }}>CAR</Text>}
            </View>
          </ViewAnnotation>))}
        {people.map((q) => (
          <ViewAnnotation key={`u${q.id}`} id={`u${q.id}`} lngLat={[q.lng, q.lat]}>
            <View testID="lm-person" accessibilityLabel={q.initials} style={ring(q.colour, 28)}>
              <Text style={{ color: q.colour, fontFamily: font.semi, fontSize: 11 }}>{q.initials.replace(/[^A-Za-z0-9?]/g, '').slice(0, 2) || '?'}</Text>
              {q.job ? <View style={{ position: 'absolute', right: 0, top: 0, width: 8, height: 8, borderRadius: 4, backgroundColor: '#fde047' }} /> : null}
            </View>
          </ViewAnnotation>))}
      </Map>
    </View>
  );
}
