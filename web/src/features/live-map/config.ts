// The Live map (migration 0242): the map library, the basemap and the area it frames. Everything is served by the site
// itself (web/public): MapLibre GL JS, the Natural Earth basemap (scripts/live-map/basemap.mjs) and the label font, so
// the map looks the same with or without internet and needs no tile service, key or change to the security policy.
// No imports: the Worker entry bundles this file.

/** MapLibre GL JS 5.24.1 (BSD-3-Clause; 5.x for the globe), its build for a strict content security policy, and its worker, from /vendor. */
export const MAPLIBRE_VERSION = '5.24.1';
const VENDOR = `/vendor/maplibre-gl-${MAPLIBRE_VERSION}`;
export const MAPLIBRE_JS = `${VENDOR}/maplibre-gl-csp.js`;
export const MAPLIBRE_WORKER = `${VENDOR}/maplibre-gl-csp-worker.js`;
export const MAPLIBRE_CSS = `${VENDOR}/maplibre-gl.css`;
/** Water, the 400-series highways and the city labels (Natural Earth, public domain); Noto Sans for the labels (OFL). */
export const BASEMAP = '/live-map/basemap.geojson';
/** The GTA's highways (401, 404, 410, 427, QEW, DVP, Gardiner, 400, 403, 407), simplified by hand (scripts/live-map/highways.mjs). */
export const HIGHWAYS = '/live-map/highways.geojson';
/** Release 26: the GTA's regions and municipalities (Statistics Canada via geoBoundaries, ODbL), the glow where people
 * live, two ridges and the towns (scripts/live-map/regions.mjs). Drawn under the water, so the land carries the map. */
export const REGIONS = '/live-map/regions.geojson';
/** 5680 (REQ-676): the streets, water, parks and names are OpenStreetMap's, in the OpenMapTiles schema (ODbL).
 * Our own copy first: Ontario as one PMTiles file built on the company's server (infra/vps/bin/live-map-tiles, Caddy serves it with
 * range requests, so no tile service is involved). Until that file exists the map falls back to OpenFreeMap's free tiles. */
export const OWN_TILES = '/live-map/tiles/ontario.pmtiles';
export const OWN_TILES_STATUS = '/live-map/tiles/status';
export const OSM_TILES = 'https://tiles.openfreemap.org/planet';
/** PMTiles reader (BSD-3-Clause), from /vendor. */
export const PMTILES_VERSION = '4.5.0';
export const PMTILES_JS = `/vendor/pmtiles-${PMTILES_VERSION}/pmtiles.js`;
export const GLYPHS = '/live-map/fonts/{fontstack}/{range}.pbf';
export const MAP_ATTRIBUTION = 'Map: OpenStreetMap contributors and Statistics Canada via geoBoundaries (ODbL), Natural Earth';

/** [west, south, east, north]. */
export type Bounds = [number, number, number, number];
export const TORONTO: [number, number] = [-79.3832, 43.6532];
/** The view (Release 26, the owner's box): Hamilton the furthest south, Barrie the furthest north, Toronto in the
 * middle; the screen's width then takes in Kitchener to Oshawa and beyond. The map frames exactly this, inside the room
 * the header and the filmstrip leave, and widens only for a pin outside it. */
export const HOME_BOUNDS: Bounds = [TORONTO[0] - 0.5, 43.245, TORONTO[0] + 0.5, 44.395];
/** The closest the map ever comes: a city, never a street. */
export const FRAME_MAX_ZOOM = 9.6;
/** The farthest the map zooms out or fits to: southern Ontario. A pin outside it is counted, not drawn. */
export const MAX_BOUNDS: Bounds = [-83.6, 41.6, -74.3, 46.6];

/** The business whose map this is: home base's marker and its name. The only words of the engine that name a brand. */
export const BRAND = { name: 'CarmaCars', initial: 'C' };

/** REQ-1305: who is on the site now, asked this often while someone uses the page, and this often on a screen nobody touches (a TV). */
export const NOW_MS = 5_000;
export const NOW_IDLE_MS = 15_000;
/** The server keeps that light answer this long, so twenty open maps cost one read. */
export const NOW_CACHE_MS = 3_000;
/** Refresh every 30 seconds; the server keeps one answer 20 seconds. */
export const REFRESH_MS = 30_000;
export const CACHE_MS = 20_000;
/** An event this recent shows in the feed as new (and its pin ripples once when it arrives). */
export const NEW_MS = 5 * 60_000;
/** The TV spotlight moves to the next lead every 10 seconds. */
export const SPOTLIGHT_MS = 10_000;

/** Cloudflare's request.cf latitude or longitude (a string), rounded to 0.01 degree (about 1 km); null when not a number. */
export function roundGeo(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || Math.abs(n) > 180) return null;
  return Math.round(n * 100) / 100;
}

/** The box that holds the view and every pin: `core` (the owner's box), widened for each pin outside it and kept centred
 * on Toronto east to west (one far pin widens both sides, so Toronto stays in the middle); bad positions are skipped. */
export function frameBounds(points: Array<{ lng: number; lat: number }>, core: Bounds = HOME_BOUNDS, centre = TORONTO[0]): Bounds {
  const b: Bounds = [...core];
  for (const p of points) {
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat)) continue;
    b[0] = Math.min(b[0], p.lng); b[1] = Math.min(b[1], p.lat); b[2] = Math.max(b[2], p.lng); b[3] = Math.max(b[3], p.lat);
  }
  const half = Math.max(centre - b[0], b[2] - centre);
  return [centre - half, b[1], centre + half, b[3]];
}

export function inBounds(lng: number, lat: number, b: Bounds): boolean {
  return lng >= b[0] && lng <= b[2] && lat >= b[1] && lat <= b[3];
}
