// The Live map's drawing (migration 0242), outside React. MapLibre GL JS draws the site's own basemap (Natural Earth
// water, the major highways, a dozen city labels with collision handling) and the leads as small glowing dots, clustered
// into a count where they crowd; a hot lead is larger with a soft halo, a visitor on the site breathes slowly, and a new
// event sends one ripple out from its dot. The fleet's cars (once trackers report) are photo markers that glide to each
// new position. Release 25: the GTA's highways by hand (401, 404, 410, 427, QEW, DVP, Gardiner), and the city labels keep
// clear of the photo pins, home base and the cars. Release 26: the land carries the map (regions, a glow where people
// live, the ridges, a quiet lake), the view fits the pins inside the room the TV's header and filmstrip leave, and photo
// pins that would cover each other fan out with a fine line back to their spot. Everything comes from this site
// (config.ts), so it draws the same offline.
import { aside, CAR_SILHOUETTE, arc, clusterPins, nearest, separate, spiderOffsets, splitZoom, yards, type Box, type Cluster, type ClusterIn } from './model';
import { BASEMAP, FRAME_MAX_ZOOM, HIGHWAYS, GLYPHS, HOME_BOUNDS, OSM_TILES, OWN_TILES, OWN_TILES_STATUS, PMTILES_JS, MAPLIBRE_CSS, MAPLIBRE_JS, MAPLIBRE_WORKER, MAP_ATTRIBUTION, MAX_BOUNDS, REGIONS, BRAND, type Bounds } from './config';

export interface PinSpec { id: string; lng: number; lat: number; colour: string; stage: string; hot: boolean; live: boolean; fresh: boolean; label: string;
  /** Release 26: the name on the pin (first name and last initial, or "Visitor in Toronto"); `known` puts real names first */
  who: string; known: boolean;
  /** Release 27: a lead (not someone renting) and its score: names show only for leads and hot visitors; a bubble takes the hottest member's colour */
  lead: boolean; score: number;
  /** A photo pin (on rent, booked or hot): the car's thumbnail, else the make's initial in the ring; `route` draws its delivery arc from home base. */
  photo?: { src: string | null; initial: string; route: boolean } }
export interface CarSpec { id: string; lng: number; lat: number; colour: string; heading: number | null; label: string; photo: string | null }
/** 3350 (release 48 part MAP): a person on the map (staff on shift or on a job, a renter or owner at a pickup or return). */
export interface PersonSpec { id: string; lng: number; lat: number; colour: string; label: string; initials: string; kind: 'staff' | 'renter' | 'owner'; job: boolean }

/** The person marker's inside: their initials in a ring of their role's colour; a field job adds a small badge. */
export function personHtml(s: Pick<PersonSpec, 'initials' | 'job'>): string {
  const t = s.initials.replace(/[^A-Za-z0-9?]/g, '').slice(0, 2) || '?';
  return `<span class="lm-person__body" aria-hidden="true">${t}</span>${s.job ? '<span class="lm-person__job" aria-hidden="true"></span>' : ''}`;
}
/** A car's marker, the same on both maps (Fleet tracking makes it a button). */
export function carEl(s: CarSpec, ev: Pick<EngineEvents, 'car'>): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'lm-car';
  el.setAttribute('role', 'img');
  el.innerHTML = `<span class="lm-car__arrow" aria-hidden="true"></span><span class="lm-car__body" aria-hidden="true">${s.photo ? `<img alt="" src="${encodeURI(s.photo)}" decoding="async">` : `<span class="lm-car__shape">${CAR_SILHOUETTE}</span>`}</span>`;
  // Fleet tracking (0400): a car can be chosen (a button then, for the keyboard too)
  if (ev.car) pressable(el, 'lm-car--pick', () => ev.car?.(s.id));
  return el;
}
/** The car's colour, heading and words on its marker. */
export function dressCar(el: HTMLElement, s: CarSpec, chosen: boolean) {
  el.style.setProperty('--c', s.colour);
  el.style.setProperty('--h', `${s.heading ?? 0}deg`);
  el.classList.toggle('lm-car--still', s.heading === null);
  el.classList.toggle('lm-car--sel', chosen);
  el.setAttribute('aria-label', s.label);
}
/** Several cars at one place, as one count. */
export function yardEl(n: number, press: () => void): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'lm-yard';
  el.textContent = String(n);
  el.setAttribute('aria-label', `${n} cars here: show them`);
  pressable(el, 'lm-car--pick', press);
  return el;
}
function pressable(el: HTMLElement, cls: string, press: () => void) {
  el.setAttribute('role', 'button'); el.tabIndex = 0; el.classList.add(cls);
  el.addEventListener('click', (e) => { e.stopPropagation(); press(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); } });
}
export interface Spot { x: number; y: number; w: number; h: number; bw: number; bh: number }
export interface EngineEvents { select(id: string | null, at: Spot | null): void; hover(id: string | null, at: Spot | null): void; moved(): void;
  /** Fleet tracking (0400): a car marker was pressed. */ car?(id: string): void;
  /** REQ-1305: the browser took the graphics away and did not give them back: the caller draws the Canvas map instead. */ lost?(): void }
/** Pixels the view keeps clear on each side (what sits over the map: the TV's header and filmstrip, the page's layer chips). */
export interface Pad { top: number; right: number; bottom: number; left: number }

/* eslint-disable @typescript-eslint/no-explicit-any -- MapLibre is loaded at run time from /vendor; its types are not installed */
type Ml = any;
type MlMap = any;
type MlMarker = any;

let loading: Promise<Ml | null> | null = null;
/** MapLibre from this site, once per page; null when it cannot load or the browser has no WebGL. */
export function loadMapLibre(): Promise<Ml | null> {
  const w = window as unknown as { maplibregl?: Ml };
  if (w.maplibregl) return Promise.resolve(w.maplibregl);
  loading ??= new Promise<Ml | null>((resolve) => {
    if (!document.querySelector(`link[href="${MAPLIBRE_CSS}"]`)) {
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = MAPLIBRE_CSS;
      document.head.appendChild(css);
    }
    const s = document.createElement('script');
    s.src = MAPLIBRE_JS; s.async = true;
    s.onload = () => {
      const m = w.maplibregl;
      if (!m) return resolve(null);
      m.setWorkerUrl?.(MAPLIBRE_WORKER);
      resolve(!m.supported || m.supported() ? m : null);
    };
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
  }).then((m) => { if (!m) loading = null; return m; });
  return loading;
}

/** The tile source: our own Ontario PMTiles file when it is on the server, else OpenFreeMap (until the server's file is built). */
let tiles: Promise<string> | null = null;
/** True when a tile description loads within 6 s (a blocked or down tile host must not blank the whole map). */
async function reachable(url: string): Promise<boolean> {
  try { return (await fetch(url, { signal: AbortSignal.timeout(6000) })).ok; } catch { return false; }
}

export function tileSource(ml: Ml): Promise<string> {
  tiles ??= (async () => {
    try {
      const st = await fetch(OWN_TILES_STATUS, { cache: 'no-store' });
      const ready = st.ok && ((await st.json()) as { ready?: boolean }).ready === true;
      if (!ready) return await reachable(OSM_TILES) ? OSM_TILES : '';
      const w = window as unknown as { pmtiles?: { Protocol: new () => { tile: unknown } } };
      if (!w.pmtiles) await new Promise<void>((ok, no) => { const s = document.createElement('script'); s.src = PMTILES_JS; s.onload = () => ok(); s.onerror = () => no(new Error('pmtiles')); document.head.appendChild(s); });
      ml.addProtocol('pmtiles', new w.pmtiles!.Protocol().tile);
      return `pmtiles://${location.origin}${OWN_TILES}`;
    } catch { return await reachable(OSM_TILES) ? OSM_TILES : ''; }
  // none reachable: the next ask tries again (REQ-1305: one bad minute left the map without streets until a reload)
  })().then((u) => { if (!u) tiles = null; return u; });
  return tiles;
}

const EMPTY = { type: 'FeatureCollection', features: [] as unknown[] };
/** A 4 px transparent square: scaled to each blocker's size (icon-size is a multiple of it). */
const BLOCK_ICON = 'lm-block';
const BLOCK_PX = 4;
/** The same for a photo pin's landscape card (6 by 4 px, the card's shape), so a city label can sit just under it. */
const BLOCK_CARD = 'lm-block-card';
/** The layers of the site's own simple map: drawn until the street tiles are there, and again when they stop coming. */
const SIMPLE = ['b-water', 'b-shore', 'b-road', 'b-arterial', 'b-hwy-glow', 'b-hwy', 'b-cities', 'b-towns'];
/** REQ-1305: how far from a dot a press still counts: a finger, a mouse. */
export const TOUCH_PX = 22, MOUSE_PX = 7;
/** Names by the dots show from this zoom (about city level) up. */
export const NAME_ZOOM = 10.5;
/** The pixels within which pins gather into a count, and the zoom from which they never do. */
export const CLUSTER_UNTIL = 12.5;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export class MapEngine {
  mode: 'loading' | 'map' | 'nogl' = 'loading';
  private ml: Ml | null = null;
  private map: MlMap | null = null;
  private made: MlMap | null = null;
  private cars = new Map<string, { el: HTMLDivElement; marker: MlMarker; lng: number; lat: number; anim: number }>();
  private photos = new Map<string, { el: HTMLDivElement; marker: MlMarker; key: string; w: number; h: number; lng: number; lat: number; colour: string }>();
  private hq: { marker: MlMarker; key: string } | null = null;
  private hqAt: [number, number] | null = null;
  private dash = 0;
  private where = new Map<string, [number, number]>();
  private seen: Set<string> | null = null;
  private lastPins: PinSpec[] = [];
  private orders: Array<[number, number]> = [];
  private globe = false;
  /** '' until street tiles answer: the site's own simple map (Natural Earth water and roads, the GTA's highways and names) draws meanwhile */
  private tileUrl = '';
  private streets = false;
  private again: ReturnType<typeof setTimeout> | undefined;
  private lostT: ReturnType<typeof setTimeout> | undefined;
  private seenBy: IntersectionObserver | null = null;
  private onScreen = true;
  private sway = 0;
  /** Release 27: the bubbles drawn now (by key), and the bubble opened on the spot (its members round its middle) */
  private bubbles = new Map<string, Cluster>();
  private spider: { ids: string[]; at: [number, number]; zoom: number } | null = null;
  private lastCars: CarSpec[] = [];
  private lastPeople: PersonSpec[] = [];
  private people = new Map<string, { el: HTMLDivElement; marker: MlMarker; key: string }>();
  private selCar: string | null = null;
  private trail: Array<[number, number]> | null = null;
  private zone: Array<[number, number]> | null = null;
  private pinsKey = '';
  private fitKey = '';
  private widest: { b: Bounds; size: string; at: number } | null = null;
  private framed = false;
  private lastFrame: [Bounds, Bounds, Pad] | null = null;
  private back: ReturnType<typeof setTimeout> | undefined;
  /** On the page, once the user moved the map (or a lead was shown on it), new pins no longer re-fit it: it stays where they put it. */
  private held = false;
  private breath = 0;
  /** REQ-1305: the breath and the arcs repaint the whole map several times a second: only while there is one to see */
  private anyLive = false;
  private anyArc = false;
  private ripple = 0;
  private dead = false;

  /** `scale`: the size of a pixel on this screen (1 at 1080 lines, 2 at 2160), so dots and labels keep their size across the room. */
  constructor(private box: HTMLElement, private ev: EngineEvents, private o: { tv: boolean; scale: number }) {}

  async start(): Promise<'map' | 'nogl'> {
    const ml = await loadMapLibre();
    if (this.dead) return 'nogl';
    if (ml) {
      try {
        const map = new ml.Map({
          container: this.box, style: this.style(), bounds: [[HOME_BOUNDS[0], HOME_BOUNDS[1]], [HOME_BOUNDS[2], HOME_BOUNDS[3]]],
          maxBounds: [[MAX_BOUNDS[0], MAX_BOUNDS[1]], [MAX_BOUNDS[2], MAX_BOUNDS[3]]], fitBoundsOptions: { padding: 24 * this.o.scale, maxZoom: FRAME_MAX_ZOOM },
          // REQ-1305: on a touch screen one finger scrolls the page past the map and two fingers move it (one finger again in full screen)
          cooperativeGestures: !this.o.tv && matchMedia('(pointer: coarse)').matches,
          attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false, minZoom: 5.5, maxZoom: 14, fadeDuration: 0,
          // Release 26: a TV's leads open their card on a click, so the map listens; it still never pans or zooms by hand
          ...(this.o.tv ? { dragPan: false, scrollZoom: false, boxZoom: false, doubleClickZoom: false, keyboard: false, touchZoomRotate: false } : {})
        });
        map.addControl(new ml.AttributionControl({ compact: true, customAttribution: MAP_ATTRIBUTION }), 'bottom-right');
        // the credits start folded behind their (i) button (MapLibre opens them at first), so they never cover the map
        const foldCredits = () => this.box.querySelector('.maplibregl-ctrl-attrib.maplibregl-compact-show')?.classList.remove('maplibregl-compact-show');
        map.once('load', foldCredits); map.once('idle', foldCredits);
        if (!this.o.tv) map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-right');
        // the last problem MapLibre met (a file that did not load), for whoever looks at the page
        map.on('error', (e: any) => { this.box.dataset.error = String(e?.error?.message ?? e?.error ?? 'error').slice(0, 200); });
        const ok = await new Promise<boolean>((resolve) => {
          const t = setTimeout(() => resolve(false), 20_000);
          // the style is enough to draw on: the pins never wait for a file of the background
          map.once('style.load', () => { clearTimeout(t); resolve(true); });
        });
        if (this.dead) { map.remove(); return 'nogl'; }
        if (ok) {
          this.ml = ml; this.map = map; this.made = map; this.mode = 'map';
          if (!map.hasImage(BLOCK_ICON)) map.addImage(BLOCK_ICON, { width: BLOCK_PX, height: BLOCK_PX, data: new Uint8Array(BLOCK_PX * BLOCK_PX * 4) });
          if (!map.hasImage(BLOCK_CARD)) map.addImage(BLOCK_CARD, { width: 6, height: 4, data: new Uint8Array(6 * 4 * 4) });
          this.wire();
          this.render();
          this.animate();
          this.animateArcs();
          void this.addStreets();
          return 'map';
        }
        map.remove();
      } catch { /* no WebGL */ }
    }
    this.mode = 'nogl';
    return 'nogl';
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.breath); cancelAnimationFrame(this.ripple); cancelAnimationFrame(this.dash); cancelAnimationFrame(this.sway); clearTimeout(this.back); clearTimeout(this.again); clearTimeout(this.lostT); this.seenBy?.disconnect();
    for (const c of this.cars.values()) cancelAnimationFrame(c.anim);
    (this.map ?? this.made)?.remove();
  }

  /** 1068: where a place is on screen (CSS pixels in the map's box), for the booking celebration's pulse. */
  screenOf(lng: number, lat: number): { x: number; y: number } | null { if (!this.map) return null; const p = this.map.project([lng, lat]); return { x: p.x, y: p.y }; }
  setPins(p: PinSpec[]) { this.lastPins = p; if (this.map) this.syncPins(); }
  setCars(c: CarSpec[]) { this.lastCars = c; if (this.map) this.syncCars(); }
  /** 3350: the people layer (an empty list hides it). */
  setPeople(p: PersonSpec[]) { this.lastPeople = p; if (this.map) this.syncPeople(); }
  /** Home base (the delivery origin of Program settings): a branded marker with a soft pulse, and where the arcs start. */
  /** 5680 (REQ-677): orders for the visitor pulse: an arc from home base to each, as Shopify's live map draws every order. */
  setOrders(p: Array<[number, number]>) { this.orders = p; if (this.map) this.syncPins(true); }
  setHq(at: { lat: number; lng: number } | null) { this.hqAt = at ? [at.lng, at.lat] : null; if (this.map) { this.syncHq(); this.syncPins(true); } }

  /** Fleet tracking (0400): a trip's route as a line under the cars (null: none). */
  setTrail(path: Array<[number, number]> | null) { this.trail = path && path.length > 1 ? path : null; if (this.map) this.syncLines(); }
  /** Fleet tracking (0400): the geofence, a ring of points (null: none). */
  setZone(ring: Array<[number, number]> | null) { this.zone = ring; if (this.map) this.syncLines(); }
  /** Fleet tracking (0400): the chosen car's ring stands out. */
  selectCar(id: string | null) { this.selCar = id; if (this.map) this.syncCars(); }
  /** 5680 (REQ-677): the globe (MapLibre 5): the whole world turns under the dots and arcs; off, the flat map frames the pins again. */
  setGlobe(on: boolean) {
    const m = this.map;
    if (!m || this.globe === on) return;
    this.globe = on;
    m.setProjection({ type: on ? 'globe' : 'mercator' });
    if (on) {
      m.setMaxBounds(null); m.setMinZoom(0.8);
      m.easeTo({ center: [-79.4, 43.7], zoom: 1.8, duration: 900 });
      // a slow sway east and west so the globe feels alive; the first touch of the map stops it (less motion: it stays still)
      if (!reduced()) {
        const t0 = performance.now() + 1000;
        const stop = (e: any) => { if (e.originalEvent) { cancelAnimationFrame(this.sway); m.off('movestart', stop); } };
        m.on('movestart', stop);
        const step = (t: number) => { if (!this.globe || this.dead) return; if (t > t0) m.jumpTo({ center: [-79.4 + 30 * Math.sin((t - t0) / 9000), 40 + 3 * Math.sin((t - t0) / 13000)] }); this.sway = requestAnimationFrame(step); };
        this.sway = requestAnimationFrame(step);
      }
    } else {
      cancelAnimationFrame(this.sway);
      m.setMinZoom(5.5); m.setMaxBounds([[MAX_BOUNDS[0], MAX_BOUNDS[1]], [MAX_BOUNDS[2], MAX_BOUNDS[3]]]);
      this.held = false;
      if (this.lastFrame) this.frame(...this.lastFrame);
    }
    this.box.dataset.globe = on ? '1' : '0';
  }
  /** REQ-1305: full screen gives the map every touch; on the page one finger scrolls past it. */
  setOwnTouch(on: boolean) { const g = this.map?.cooperativeGestures; if (g && matchMedia('(pointer: coarse)').matches) { if (on) g.disable(); else g.enable(); } }
  /** A phone: brings a pin to `y` pixels from the top, above the card that opened over the map's foot. */
  peek(id: string, y: number) {
    const at = this.spotOf(id), dy = at ? at.y + at.h / 2 - y : 0;
    if (Math.abs(dy) > 12) { this.held = true; this.map.panBy([0, dy], { duration: reduced() ? 0 : 300 }); }
  }
  /** Where a pin is drawn now (its card follows it when the map moves); null when it is in a bubble or gone. */
  spotOf(id: string): Spot | null {
    if (!this.map) return null;
    const ph = this.photos.get(id);
    if (ph) return this.elSpot(ph.el);
    const at = this.drawn.get(id);
    return at ? this.spotAt(at) : null;
  }
  private drawn = new Map<string, [number, number]>();
  private elSpot(el: HTMLElement): Spot { const r = el.getBoundingClientRect(), b = this.box.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height, bw: b.width, bh: b.height }; }
  /** The street tiles go under the pins once they answer; until then (or when their host is down) the simple map stays. */
  private async addStreets() {
    const url = await tileSource(this.ml);
    const m = this.map;
    if (this.dead || !m) return;
    if (!url) { this.again = setTimeout(() => void this.addStreets(), 60_000); return; }
    this.tileUrl = url;
    const show = (on: boolean) => {
      if (this.streets === on) return;
      this.streets = on; this.box.dataset.streets = on ? '1' : '0';
      for (const l of SIMPLE) m.setLayoutProperty(l, 'visibility', on ? 'none' : 'visible');
    };
    m.on('sourcedata', (e: any) => { if (e.sourceId === 'ofm' && e.tile) show(true); });
    m.on('error', (e: any) => { if (e.sourceId === 'ofm') show(false); });
    m.addSource('ofm', { type: 'vector', url, attribution: '' });
    const all = this.layers() as unknown as Array<{ id: string; source?: string }>;
    for (let i = all.length - 1; i >= 0; i--) if (all[i]!.source === 'ofm') m.addLayer(all[i], all.slice(i + 1).find((l) => m.getLayer(l.id))?.id);
  }
  /** The map's box changed size (a layout that settles after the map started). */
  resize() { this.map?.resize(); }
  /** Moves the map to a point (a car or an alert). */
  flyTo(lng: number, lat: number, zoom = 12) { this.map?.easeTo({ center: [lng, lat], zoom: Math.max(this.map.getZoom(), zoom), duration: 700 }); }

  /** Frames `home` (the owner's box) edge to edge inside what `pad` leaves clear, never closer than a city
   * (FRAME_MAX_ZOOM). When a pin would then sit under the UI (a photo pin's half size counts), it frames `all` (the box
   * and every pin, config.frameBounds) instead, with that half size added. Only when something changed. */
  frame(home: Bounds, all: Bounds, pad: Pad) {
    if (!this.map) return;
    this.lastFrame = [home, all, pad];
    if (this.globe) return;
    if (this.held && !this.o.tv) return;
    // REQ-1305: people come and go every few seconds: the frame widens for someone new outside it, it does not close in again
    // when they leave (it did, over and over). It starts afresh every 10 minutes, or when the screen changes size
    const now = Date.now(), size = `${this.box.clientWidth}x${this.box.clientHeight}`;
    if (this.widest && this.widest.size === size && now - this.widest.at < 600_000) all = [Math.min(all[0], this.widest.b[0]), Math.min(all[1], this.widest.b[1]), Math.max(all[2], this.widest.b[2]), Math.max(all[3], this.widest.b[3])];
    this.widest = { b: all, size, at: this.widest?.size === size && now - this.widest.at < 600_000 ? this.widest.at : now };
    const k = this.o.scale, half = this.pinSize(false).h / 2 + 6 * k;
    const w = this.box.clientWidth, h = this.box.clientHeight;
    const fit = (p: Pad): Pad => {
      // a screen too small for the padding: keep a little room in the middle rather than fail
      const q = { ...p };
      if (q.left + q.right > w - 80) { const f = (w - 80) / (q.left + q.right); q.left *= f; q.right *= f; }
      if (q.top + q.bottom > h - 80) { const f = (h - 80) / (q.top + q.bottom); q.top *= f; q.bottom *= f; }
      return q;
    };
    const p0 = fit(pad), p1 = fit({ top: pad.top + half, right: pad.right + half, bottom: pad.bottom + half, left: pad.left + half });
    // does every pin (all's corners) land inside the safe area when the box alone is framed?
    const cam = this.map.cameraForBounds([[home[0], home[1]], [home[2], home[3]]], { padding: p0, maxZoom: FRAME_MAX_ZOOM });
    let use: { b: Bounds; p: Pad } = { b: home, p: p0 };
    if (cam) {
      const scale = 512 * 2 ** cam.zoom, c = this.ml.MercatorCoordinate.fromLngLat(cam.center);
      const px = (lng: number, lat: number): [number, number] => { const m = this.ml.MercatorCoordinate.fromLngLat([lng, lat]); return [w / 2 + (m.x - c.x) * scale, h / 2 + (m.y - c.y) * scale]; };
      const [x0, y0] = px(all[0], all[3]), [x1, y1] = px(all[2], all[1]);
      if (x0 < p1.left || y0 < p1.top || x1 > w - p1.right || y1 > h - p1.bottom) use = { b: all, p: p1 };
    }
    const key = [...use.b.map((x) => x.toFixed(3)), ...Object.values(use.p).map((x) => Math.round(x)), w, h].join(',');
    if (key === this.fitKey) return;
    this.fitKey = key;
    this.box.dataset.frame = use.b === home ? 'home' : 'pins';
    this.map.fitBounds([[use.b[0], use.b[1]], [use.b[2], use.b[3]]], { padding: use.p, duration: this.framed && !reduced() ? 2400 : 0, maxZoom: FRAME_MAX_ZOOM, essential: false });
    this.framed = true;
  }

  /** Back to the frame (after a card closes or a cluster was opened on a TV): the same view as before. */
  reframe() {
    this.held = false;
    if (!this.lastFrame || !this.map) return;
    const [home, all, pad] = this.lastFrame;
    this.fitKey = '';
    this.frame(home, all, pad);
  }

  /** Shows one lead: the map moves to it (out of its cluster) and its card opens. */
  focus(id: string) {
    const at = this.where.get(id);
    if (!at || !this.map) return;
    this.held = true;
    this.map.once('moveend', () => this.ev.select(id, this.spotAt(at)));
    this.map.easeTo({ center: at, zoom: Math.max(this.map.getZoom(), 11.5), duration: 700 });
  }

  // ---------------------------------------------------------------- the style: the site's own basemap
  // Release 26: the land carries the map. The GTA's municipalities a shade lighter than the land round them, a soft glow
  // where people live and where the leads are, the two ridges as gentle relief, the region and municipal borders, all
  // under a near-black, quiet lake; then the highways, the labels and the pins.
  private style() {
    return {
      version: 8, glyphs: GLYPHS,
      sources: {
        // 5680 (REQ-676): the streets, water, parks and names are OpenStreetMap's own (OpenFreeMap vector tiles), so a city and a street sit where they are
        // they are added by addStreets once their host answers; base and hwy are the site's own simple map for the time before
        base: { type: 'geojson', data: BASEMAP, attribution: '' },
        hwy: { type: 'geojson', data: HIGHWAYS, attribution: '' },
        land: { type: 'geojson', data: REGIONS, attribution: '' },
        // where the photo pins, home base and the fleet's cars sit: invisible, so the labels make room for them (Release 25)
        blockers: { type: 'geojson', data: EMPTY },
        // a photo pin moved aside to make room: a fine line back to its spot (Release 26)
        leaders: { type: 'geojson', data: EMPTY },
        // Release 27: the pins are clustered by model.clusterPins (the same on the Canvas map), so this source holds the lone pins
        pins: { type: 'geojson', data: EMPTY },
        clusters: { type: 'geojson', data: EMPTY },
        spider: { type: 'geojson', data: EMPTY },
        ripples: { type: 'geojson', data: EMPTY },
        heat: { type: 'geojson', data: EMPTY },
        arcs: { type: 'geojson', data: EMPTY, lineMetrics: true },
        // Fleet tracking (0400): a trip's route and the geofence
        trail: { type: 'geojson', data: EMPTY },
        zone: { type: 'geojson', data: EMPTY }
      },
      layers: (this.layers() as unknown as Array<{ source?: string }>).filter((l) => l.source !== 'ofm')
    };
  }
  /** Every layer in drawing order, the street tiles' too. */
  private layers() {
    const k = this.o.scale;
    const z = (a: number, b: number) => ['interpolate', ['linear'], ['zoom'], 7, a * k, 11, b * k];
    const line = { 'line-join': 'round', 'line-cap': 'round' };
    return [
        // the land round the GTA: a deep slate; the GTA's municipalities a shade lighter, so the region reads at a glance
        { id: 'land', type: 'background', paint: { 'background-color': '#11161f' } },
        { id: 'gta', type: 'fill', source: 'land', filter: ['==', ['get', 'k'], 'muni'], paint: { 'fill-color': '#161d29', 'fill-antialias': false } },
        // where people live: a soft cool light, warmer where the city is densest (under everything, never a hard edge)
        { id: 'glow', type: 'heatmap', source: 'land', filter: ['==', ['get', 'k'], 'glow'], paint: {
          'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 11, 0.25],
          'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 7, 12 * k, 11, 170 * k], 'heatmap-opacity': 0.9,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(40,52,74,0)', 0.2, 'rgba(46,62,92,0.35)', 0.5, 'rgba(66,86,124,0.45)', 0.8, 'rgba(120,124,150,0.45)', 1, 'rgba(170,150,130,0.5)'] } },
        // where the leads are: a soft cyan to violet bloom on the land
        { id: 'heat', type: 'heatmap', source: 'heat', maxzoom: 13, paint: {
          'heatmap-weight': ['get', 'w'], 'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 11, 1.2],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 6, 26 * k, 11, 60 * k], 'heatmap-opacity': 0.55,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(34,211,238,0)', 0.25, 'rgba(34,211,238,0.22)', 0.6, 'rgba(99,102,241,0.38)', 1, 'rgba(168,85,247,0.5)'] } },
        // the borders: municipalities a fine dotted line, the regions a clear soft line
        { id: 'border-muni', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'muni']], layout: { 'line-join': 'round' },
          paint: { 'line-color': '#45526b', 'line-width': z(0.8, 1.1), 'line-opacity': 0.8, 'line-dasharray': [2, 2] } },
        { id: 'border-glow', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'region']], layout: { 'line-join': 'round' },
          paint: { 'line-color': '#5b6f96', 'line-width': z(5, 8), 'line-blur': z(4, 7), 'line-opacity': 0.16 } },
        { id: 'border', type: 'line', source: 'land', filter: ['all', ['==', ['get', 'k'], 'border'], ['==', ['get', 'lvl'], 'region']], layout: { 'line-join': 'round' },
          paint: { 'line-color': '#55678a', 'line-width': z(1.1, 1.6), 'line-opacity': 0.8 } },
        // the water, parks and streets: OpenStreetMap through OpenFreeMap, drawn as a city at night (REQ-676): near black water with
        // a fine shore glow, dark parks, the street grid in cool grey, the arterials brighter, the highways in warm light
        { id: 'b-water', type: 'fill', source: 'base', filter: ['==', ['get', 'k'], 'water'], paint: { 'fill-color': '#07090e' } },
        { id: 'b-shore', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'water'], paint: { 'line-color': '#334560', 'line-width': 0.9 * k, 'line-opacity': 0.85 } },
        { id: 'b-road', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'road'], layout: line, paint: { 'line-color': '#6e5a3c', 'line-width': z(0.7, 1.1), 'line-opacity': 0.5 } },
        { id: 'b-arterial', type: 'line', source: 'land', filter: ['==', ['get', 'k'], 'arterial'], layout: line, paint: { 'line-color': '#5d6a82', 'line-width': z(0.7, 1.3), 'line-opacity': 0.6 } },
        { id: 'b-hwy-glow', type: 'line', source: 'hwy', layout: line, paint: { 'line-color': '#f59e0b', 'line-width': z(5, 8), 'line-blur': z(4, 6), 'line-opacity': 0.09 } },
        { id: 'b-hwy', type: 'line', source: 'hwy', layout: line, paint: { 'line-color': '#b8925a', 'line-width': z(1, 1.8), 'line-opacity': 0.8 } },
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
        { id: 'hwy-glow', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#f59e0b', 'line-width': z(5, 8), 'line-blur': z(4, 6), 'line-opacity': 0.09 } },
        { id: 'hwy', type: 'line', source: 'ofm', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]], layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: { 'line-color': '#b8925a', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5 * k, 11, 1.8 * k, 14, 3 * k], 'line-opacity': 0.8 } },
        // the regions' names: large, faint and widely spaced, under everything else that is written
        { id: 'region-label', type: 'symbol', source: 'land', filter: ['==', ['get', 'k'], 'region'],
          layout: { 'text-field': ['upcase', ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'text-letter-spacing': 0.5, 'text-allow-overlap': false, 'text-padding': 6 * k },
          paint: { 'text-color': '#4d5b78', 'text-opacity': 0.75 } },
        // the geofence (Fleet tracking): a faint fill and a dashed edge; a trip's route: a cyan line with a soft glow
        { id: 'zone-fill', type: 'fill', source: 'zone', paint: { 'fill-color': '#22d3ee', 'fill-opacity': 0.04 } },
        { id: 'zone-edge', type: 'line', source: 'zone', paint: { 'line-color': '#22d3ee', 'line-width': 1.2 * k, 'line-opacity': 0.5, 'line-dasharray': [3, 3] } },
        { id: 'trail-glow', type: 'line', source: 'trail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#22d3ee', 'line-width': 8 * k, 'line-blur': 6 * k, 'line-opacity': 0.35 } },
        { id: 'trail', type: 'line', source: 'trail', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#a5f3fc', 'line-width': 2.4 * k } },
        // the delivery arcs from home base: a faint gradient line, and a dash travelling along it
        { id: 'arc', type: 'line', source: 'arcs', layout: { 'line-cap': 'round' }, paint: { 'line-width': 1.4 * k,
          'line-gradient': ['interpolate', ['linear'], ['line-progress'], 0, 'rgba(250,250,250,0.05)', 1, 'rgba(52,211,153,0.6)'] } },
        { id: 'arc-dash', type: 'line', source: 'arcs', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#a7f3d0', 'line-width': 1.6 * k, 'line-opacity': 0.75, 'line-dasharray': [0, 4, 3] } },
        // a photo pin's way back to its spot: a fine line and a small dot where it belongs
        { id: 'leader', type: 'line', source: 'leaders', filter: ['==', ['geometry-type'], 'LineString'], layout: { 'line-cap': 'round' },
          paint: { 'line-color': ['get', 'colour'], 'line-width': 1.2 * k, 'line-opacity': 0.55 } },
        { id: 'leader-dot', type: 'circle', source: 'leaders', filter: ['==', ['geometry-type'], 'Point'],
          paint: { 'circle-color': ['get', 'colour'], 'circle-radius': 3 * k, 'circle-stroke-color': '#07090e', 'circle-stroke-width': 1.2 * k } },
        // the dots: a soft glow under each, the dot (a little smaller at city zoom, Release 27)
        { id: 'spider-line', type: 'line', source: 'spider', paint: { 'line-color': '#8b98ae', 'line-width': 1 * k, 'line-opacity': 0.6 } },
        { id: 'pin-glow', type: 'circle', source: 'pins',
          paint: { 'circle-color': ['get', 'colour'], 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 11 * k, 7.5 * k], 12, ['case', ['==', ['get', 'hot'], 1], 16 * k, 11 * k]],
            'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.4] } },
        { id: 'pin-breath', type: 'circle', source: 'pins', filter: ['==', ['get', 'live'], 1],
          paint: { 'circle-color': '#22d3ee', 'circle-radius': 9 * k, 'circle-blur': 0.9, 'circle-opacity': 0.3 } },
        { id: 'pin', type: 'circle', source: 'pins',
          // REQ-1090: three looks: in a booking = big filled dot with a white ring, a lead = hollow ring, on the site = small filled dot
          paint: { 'circle-color': ['case', ['==', ['get', 'stage'], 'progress'], '#0b1020', ['get', 'colour']],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, ['case', ['==', ['get', 'hot'], 1], 5.2 * k, ['==', ['get', 'stage'], 'booked'], 5.5 * k, 4 * k], 12, ['case', ['==', ['get', 'hot'], 1], 7 * k, ['==', ['get', 'stage'], 'booked'], 7.5 * k, 5.5 * k]],
            'circle-stroke-color': ['case', ['==', ['get', 'stage'], 'booked'], '#ffffff', ['==', ['get', 'stage'], 'progress'], ['get', 'colour'], '#07090e'],
            'circle-stroke-width': ['case', ['==', ['get', 'stage'], 'booked'], 2 * k, ['==', ['get', 'stage'], 'progress'], 2.5 * k, 1.5 * k] } },
        // the names by the dots (Release 27): only for leads and hot visitors, from city zoom up, the hottest first, a name with no room waits
        { id: 'pin-name', type: 'symbol', source: 'pins', filter: ['==', ['get', 'named'], 1], minzoom: NAME_ZOOM,
          layout: { 'text-field': ['get', 'who'], 'text-font': ['noto-medium'], 'text-size': 11 * k, 'text-anchor': 'left', 'text-offset': [0.9, 0],
            'symbol-sort-key': ['-', 3, ['+', ['*', ['get', 'hot'], 2], ['get', 'known']]], 'text-optional': true, 'text-padding': 4 * k, 'text-allow-overlap': false },
          paint: { 'text-color': '#dbe4f3', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k, 'text-opacity': ['case', ['==', ['get', 'known'], 1], 0.95, 0.7] } },
        // the labels, over the dots and under the clusters: a highway's number along its line (only closer in, and only where
        // nothing else is), then the towns and the cities, each on whichever side of its spot is free
        { id: 'hwy-label', type: 'symbol', source: 'ofm', 'source-layer': 'transportation_name', minzoom: 8.6, filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk']]],
          layout: { 'symbol-placement': 'line', 'symbol-spacing': 420 * k, 'text-field': ['coalesce', ['get', 'ref'], ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': 10 * k,
            'text-letter-spacing': 0.08, 'text-padding': 8 * k, 'text-allow-overlap': false },
          paint: { 'text-color': '#a08660', 'text-halo-color': '#0f131a', 'text-halo-width': 2 * k, 'text-opacity': 0.85 } },
        { id: 'b-cities', type: 'symbol', source: 'base', filter: ['==', ['get', 'k'], 'city'],
          layout: { 'text-field': ['get', 'name'], 'text-font': ['noto-medium'], 'text-size': ['match', ['get', 'rank'], 1, 16 * k, 13 * k], 'symbol-sort-key': ['get', 'rank'],
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': this.o.tv ? 2.9 : 2.4, 'text-letter-spacing': 0.18, 'text-transform': 'uppercase', 'text-padding': 4 * k },
          paint: { 'text-color': '#c3cee0', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k } },
        { id: 'b-towns', type: 'symbol', source: 'land', filter: ['==', ['get', 'k'], 'town'], minzoom: 7,
          layout: { 'text-field': ['get', 'name'], 'text-font': ['noto-regular'], 'text-size': 11.5 * k, 'symbol-sort-key': ['get', 'rank'],
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'], 'text-radial-offset': 2.2, 'text-letter-spacing': 0.16, 'text-transform': 'uppercase', 'text-padding': 4 * k },
          paint: { 'text-color': '#8f9cb3', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.4 * k } },
        { id: 'cities', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: ['in', ['get', 'class'], ['literal', ['city', 'town']]],
          layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['noto-medium'], 'text-size': ['match', ['get', 'class'], 'city', 15 * k, 12 * k], 'symbol-sort-key': ['coalesce', ['get', 'rank'], 50],
            // far enough out to clear a photo pin on the city's spot (a home-city lead sits exactly there)
            'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'top-left', 'bottom-left', 'top-right', 'bottom-right'], 'text-radial-offset': this.o.tv ? 2.9 : 2.4,
            'text-justify': 'auto', 'text-letter-spacing': 0.18, 'text-max-width': 30, 'text-transform': 'uppercase', 'text-allow-overlap': false, 'text-padding': 4 * k },
          paint: { 'text-color': ['match', ['get', 'class'], 'city', '#c3cee0', '#93a1b8'], 'text-halo-color': '#0b0e14', 'text-halo-width': 1.6 * k, 'text-halo-blur': 1 * k } },
        { id: 'towns', type: 'symbol', source: 'ofm', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'suburb'], minzoom: 10.5,
          layout: { 'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['noto-regular'], 'text-size': 10.5 * k, 'text-letter-spacing': 0.16, 'text-transform': 'uppercase',
            'text-variable-anchor': ['top', 'bottom', 'left', 'right', 'center'], 'text-radial-offset': this.o.tv ? 2.6 : 2.2, 'text-allow-overlap': false, 'text-padding': 4 * k },
          paint: { 'text-color': '#647189', 'text-halo-color': '#0b0e14', 'text-halo-width': 1.4 * k } },
        { id: 'cluster-glow', type: 'circle', source: 'clusters',
          paint: { 'circle-color': ['get', 'colour'], 'circle-radius': ['step', ['get', 'n'], 22 * k, 10, 28 * k, 40, 34 * k], 'circle-blur': 1, 'circle-opacity': ['case', ['==', ['get', 'hot'], 1], 0.55, 0.35] } },
        { id: 'cluster', type: 'circle', source: 'clusters',
          paint: { 'circle-color': '#0f1624', 'circle-radius': ['step', ['get', 'n'], 13 * k, 10, 16 * k, 40, 19 * k],
            'circle-stroke-color': ['get', 'colour'], 'circle-stroke-width': ['case', ['==', ['get', 'hot'], 1], 3 * k, 2 * k] } },
        { id: 'cluster-n', type: 'symbol', source: 'clusters',
          // always drawn, and the labels keep clear of the bubble (the padding is about the size of a small one)
          layout: { 'text-field': ['get', 'label'], 'text-font': ['noto-medium'], 'text-size': 13 * k, 'text-allow-overlap': true, 'text-ignore-placement': false,
            'text-padding': 10 * k },
          paint: { 'text-color': '#e8eef8' } },
        { id: 'ripple', type: 'circle', source: 'ripples', paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': 6 * k, 'circle-stroke-color': '#22d3ee', 'circle-stroke-width': 2 * k, 'circle-stroke-opacity': 0 } },
        // on top, so placed first: a transparent box the size of each photo pin, home base and car (drawn as page
        // elements above the map, which the labels cannot see), so a city label moves to a free side or waits
        { id: 'pin-block', type: 'symbol', source: 'blockers',
          layout: { 'icon-image': ['get', 'i'], 'icon-size': ['get', 's'], 'icon-allow-overlap': true, 'icon-ignore-placement': false, 'icon-padding': 2 * k },
          paint: { 'icon-opacity': 0 } }
    ];
  }
  // ---------------------------------------------------------------- pointer: a dot's card, a cluster opens
  private wire() {
    const map = this.map;
    const at = (e: any): Spot => ({ x: e.point.x - 6, y: e.point.y - 6, w: 12, h: 12, bw: this.box.clientWidth, bh: this.box.clientHeight });
    map.on('mousemove', 'pin', (e: any) => { map.getCanvas().style.cursor = 'pointer'; const id = e.features?.[0]?.properties?.id; if (id) this.ev.hover(String(id), at(e)); });
    map.on('mouseleave', 'pin', () => { map.getCanvas().style.cursor = ''; this.ev.hover(null, null); });
    map.on('click', (e: any) => {
      const r = e.originalEvent?.pointerType === 'touch' || (e.originalEvent?.pointerType === undefined && matchMedia('(pointer: coarse)').matches) ? TOUCH_PX : MOUSE_PX;
      const near = map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['pin', 'cluster'] }) as any[];
      const f = nearest(near.map((x) => { const q = map.project(x.geometry.coordinates); return { x: q.x as number, y: q.y as number, f: x }; }), e.point.x, e.point.y)?.f;
      if (!f) { if (this.spider) { this.spider = null; this.syncPins(true); } return this.ev.select(null, null); }
      if (f.properties?.cluster === 1) { this.open(String(f.properties.key)); return; }
      const id = String(f.properties.id);
      this.ev.select(id, this.spotOf(id) ?? at(e));
    });
    map.on('mouseenter', 'cluster', () => { map.getCanvas().style.cursor = 'pointer'; });
    map.on('mouseleave', 'cluster', () => { map.getCanvas().style.cursor = ''; });
    map.on('movestart', (e: any) => { if (e?.originalEvent) this.held = true; });
    // the bubbles regroup when the zoom settles (a bubble splits as you zoom in)
    map.on('zoomend', () => { this.syncPins(); if (this.lastCars.length > 1) this.syncCars(); });
    map.on('move', () => this.ev.moved());
    // REQ-1305: the graphics taken away (a laptop's sleep, a driver reset): MapLibre draws again when the browser gives them
    // back; when it does not within 4 seconds the caller switches to the Canvas map
    // (until then the map has no style: nothing may touch it, so this.map is null meanwhile)
    map.on('webglcontextlost', () => { this.map = null; clearTimeout(this.lostT); this.lostT = setTimeout(() => this.ev.lost?.(), 4000); });
    map.on('webglcontextrestored', () => { clearTimeout(this.lostT); map.once('style.load', () => { if (this.dead) return; this.map = map; this.pinsKey = ''; this.render(); }); });
    // nothing moves while the map is scrolled out of sight
    if (typeof IntersectionObserver !== 'undefined') { this.seenBy = new IntersectionObserver((x) => { this.onScreen = !!x[x.length - 1]?.isIntersecting; }); this.seenBy.observe(this.box); }
    map.on('moveend', () => this.layout());
    map.on('resize', () => this.layout());
  }

  private spotAt(ll: [number, number]): Spot {
    const p = this.map.project(ll);
    return { x: p.x - 6, y: p.y - 6, w: 12, h: 12, bw: this.box.clientWidth, bh: this.box.clientHeight };
  }

  private render() { this.syncHq(); this.syncPins(); this.syncCars(); this.syncPeople(); this.syncLines(); }

  private syncPeople() {
    const seen = new Set<string>();
    for (const s of this.lastPeople) {
      seen.add(s.id);
      const key = `${s.initials}|${s.job}|${s.colour}`;
      let v = this.people.get(s.id);
      if (!v) {
        const el = document.createElement('div');
        el.className = `lm-person lm-person--${s.kind}`;
        el.setAttribute('role', 'img');
        const marker = new this.ml.Marker({ element: el, anchor: 'center' }).setLngLat([s.lng, s.lat]).addTo(this.map);
        v = { el, marker, key: '' };
        this.people.set(s.id, v);
      }
      if (v.key !== key) { v.el.innerHTML = personHtml(s); v.key = key; }
      v.el.style.setProperty('--c', s.colour);
      v.el.setAttribute('aria-label', s.label); v.el.title = s.label;
      v.marker.setLngLat([s.lng, s.lat]);
    }
    for (const [id, v] of this.people) if (!seen.has(id)) { v.marker.remove(); this.people.delete(id); }
    this.box.dataset.people = String(this.lastPeople.length);
  }

  private syncLines() {
    this.map.getSource('trail')?.setData(this.trail ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: this.trail }, properties: {} }] } : EMPTY);
    this.map.getSource('zone')?.setData(this.zone ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [this.zone] }, properties: {} }] } : EMPTY);
    this.box.dataset.trail = String(this.trail?.length ?? 0);
  }

  /** The pixels within which pins gather into a bubble at this zoom (none from CLUSTER_UNTIL up). */
  private radiusAt = (z: number) => (z >= CLUSTER_UNTIL ? 0 : (z < 10 ? 36 : 30) * this.o.scale);

  /** A bubble was pressed: zoom in to where it splits; when it will not (its pins sit on one spot) open it as a ring. */
  private open(key: string) {
    const c = this.bubbles.get(key);
    if (!c) return;
    this.held = true;
    const members: ClusterIn[] = c.ids.map((id) => this.lastPins.find((p) => p.id === id)).filter((p): p is PinSpec => !!p)
      .map((p) => ({ id: p.id, lng: p.lng, lat: p.lat, hot: p.hot, score: p.score, colour: p.colour }));
    const z = splitZoom(members, this.map.getZoom(), 14, this.radiusAt);
    if (z === null || z > 14) {
      this.spider = { ids: c.ids, at: [c.lng, c.lat], zoom: this.map.getZoom() };
      this.syncPins(true);
    } else {
      this.spider = null;
      this.map.easeTo({ center: [c.lng, c.lat], zoom: Math.min(14, z + 0.2), duration: reduced() ? 0 : 600 });
    }
    // a TV goes back to its frame by itself after 20 seconds
    if (this.o.tv) { clearTimeout(this.back); this.back = setTimeout(() => { this.spider = null; this.reframe(); }, 20_000); }
  }

  private syncPins(force = false) {
    const zoom = this.map.getZoom();
    if (this.spider && Math.abs(this.spider.zoom - zoom) > 0.4) this.spider = null;
    const key = JSON.stringify([this.hqAt, Math.round(zoom * 20), this.spider?.ids.length ?? 0, this.lastPins.map((p) => [p.id, p.lng, p.lat, p.colour, p.hot, p.live, p.lead, p.photo?.src ?? p.photo?.initial ?? '', p.who, p.stage])]);
    this.where = new Map(this.lastPins.map((p) => [p.id, [p.lng, p.lat] as [number, number]]));
    this.box.dataset.pins = String(this.lastPins.length);
    if (key === this.pinsKey && !force) return;
    this.pinsKey = key;
    // who is alone and who is in a bubble at this zoom; a bubble opened on the spot shows its members round its middle
    const open = new Set(this.spider?.ids ?? []);
    const grouped = clusterPins(this.lastPins.filter((p) => !open.has(p.id)).map((p): ClusterIn => ({ id: p.id, lng: p.lng, lat: p.lat, hot: p.hot, score: p.score, colour: p.colour })),
      512 * 2 ** zoom, this.radiusAt(zoom));
    const alone = new Set(grouped.singles.map((s) => s.id));
    const at = new Map<string, [number, number]>();
    const lines: unknown[] = [];
    if (this.spider) {
      const centre = this.map.project(this.spider.at), offs = spiderOffsets(this.spider.ids.length, 30 * this.o.scale);
      this.spider.ids.forEach((id, i) => {
        const o = offs[i]!, ll = this.map.unproject([centre.x + o[0], centre.y + o[1]]);
        at.set(id, [ll.lng, ll.lat]); alone.add(id);
        lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [this.spider!.at, [ll.lng, ll.lat]] }, properties: {} });
      });
    }
    this.bubbles = new Map(grouped.clusters.map((c) => [c.key, c]));
    const pos = (p: PinSpec): [number, number] => at.get(p.id) ?? [p.lng, p.lat];
    const lone = this.lastPins.filter((p) => alone.has(p.id)).map((p) => ({ ...p, lng: pos(p)[0], lat: pos(p)[1] }));
    this.drawn = new Map(lone.map((p) => [p.id, [p.lng, p.lat]]));
    this.anyLive = lone.some((p) => p.live && !p.photo);
    const dots = lone.filter((p) => !p.photo), photos = lone.filter((p) => p.photo);
    this.box.dataset.photos = String(photos.length);
    this.box.dataset.clusters = String(grouped.clusters.length);
    this.syncPhotos(photos);
    this.map.getSource('heat').setData({ type: 'FeatureCollection', features: this.lastPins.map((p) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { w: p.hot ? 1 : 0.55 } })) });
    const hq = this.hqAt, routes = hq ? photos.filter((p) => p.photo?.route) : [];
    const to = [...routes.map((p): [number, number] => [p.lng, p.lat]), ...(hq ? this.orders : [])];
    this.map.getSource('arcs').setData({ type: 'FeatureCollection', features: to.map((q) => ({
      type: 'Feature', geometry: { type: 'LineString', coordinates: arc(hq!, q) }, properties: {} })) });
    this.box.dataset.arcs = String(to.length);
    this.anyArc = to.length > 0;
    this.map.getSource('pins').setData({ type: 'FeatureCollection', features: dots.map((p) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, colour: p.colour, stage: p.stage, hot: p.hot ? 1 : 0, live: p.live ? 1 : 0, who: p.who, known: p.known ? 1 : 0, named: p.hot || (p.lead && p.known) ? 1 : 0 }
    })) });
    this.map.getSource('clusters').setData({ type: 'FeatureCollection', features: grouped.clusters.map((c) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [c.lng, c.lat] }, properties: { key: c.key, cluster: 1, n: c.n, label: c.n > 99 ? '99+' : String(c.n), colour: c.colour, hot: c.hot ? 1 : 0 } })) });
    this.map.getSource('spider').setData({ type: 'FeatureCollection', features: lines });
    // a new event since the last refresh: one ripple from its dot (none on the first load)
    const ids = new Set(this.lastPins.map((p) => p.id));
    if (this.seen) {
      const fresh = lone.filter((p) => p.fresh && !this.seen!.has(p.id));
      if (fresh.length) this.rippleOut(fresh);
    }
    this.seen = ids;
  }

  /** Photo pins: the car on a small card framed in its stage colour, above the dots, never clustered. */
  private syncPhotos(list: PinSpec[]) {
    const seen = new Set<string>();
    for (const p of list) {
      seen.add(p.id);
      const sz0 = this.pinSize(p.hot && !p.photo!.route), key = `${p.colour}|${p.photo!.src ?? p.photo!.initial}|${p.hot}|${p.who}|${sz0.w}`;
      let v = this.photos.get(p.id);
      if (!v) {
        const el = document.createElement('div');
        el.className = 'lm-ph';
        el.tabIndex = this.o.tv ? -1 : 0;
        el.setAttribute('role', 'button');
        const id = p.id, spot = () => this.elSpot(el);
        el.addEventListener('mouseenter', () => this.ev.hover(id, spot()));
        el.addEventListener('mouseleave', () => this.ev.hover(null, null));
        el.addEventListener('focus', () => this.ev.hover(id, spot()));
        el.addEventListener('blur', () => this.ev.hover(null, null));
        el.addEventListener('click', (e) => { e.stopPropagation(); this.ev.select(id, spot()); });
        v = { el, marker: new this.ml.Marker({ element: el, anchor: 'center' }).setLngLat([p.lng, p.lat]).addTo(this.map), key: '', w: 0, h: 0, lng: p.lng, lat: p.lat, colour: p.colour };
        this.photos.set(p.id, v);
      }
      v.marker.setLngLat([p.lng, p.lat]);
      v.lng = p.lng; v.lat = p.lat; v.colour = p.colour;
      v.el.setAttribute('aria-label', p.label);
      if (v.key !== key) {
        v.key = key;
        v.el.style.setProperty('--c', p.colour);
        const sz = this.pinSize(p.hot && !p.photo!.route);
        v.w = sz.w; v.h = sz.h;
        v.el.style.setProperty('--w', `${sz.w}px`);
        v.el.style.setProperty('--h', `${sz.h}px`);
        // the rose ring marks a hot lead still to win; a booked or rented car keeps its stage colour clean
        v.el.classList.toggle('lm-ph--hot', p.hot && !p.photo!.route);
        const ini = p.photo!.initial.replace(/[^A-Z0-9]/g, '');
        v.el.innerHTML = (p.photo!.src ? `<img alt="" src="${encodeURI(p.photo!.src)}" decoding="async">` : ini ? `<span aria-hidden="true">${ini}</span>` : `<span class="lm-ph__shape">${CAR_SILHOUETTE}</span>`)
          // the name along the card's foot (Release 26); text only, never markup from the data
          + '<b class="lm-ph__name" aria-hidden="true"></b>';
        v.el.querySelector('.lm-ph__name')!.textContent = p.who;
      }
    }
    for (const [id, v] of this.photos) if (!seen.has(id)) { v.marker.remove(); this.photos.delete(id); }
    this.layout();
  }

  /** A photo pin's size on screen: a small landscape card (the car is wider than tall); a hot lead's car a little smaller. */
  private pinSize(small: boolean) {
    // a phone's map is small: smaller cards, so the pins do not cover the area they sit in
    // Release 27: a little smaller at city zoom, full size once you are close
    const z = this.map ? this.map.getZoom() : 10, zoomK = z < 10 ? 0.78 : z < 11.5 ? 0.9 : 1;
    const k = this.o.scale * (this.o.tv ? 1 : this.box.clientWidth < 560 ? 0.6 : 0.8) * zoomK, w = (small ? 66 : 80) * k;
    return { w, h: Math.round(w * 0.66) };
  }

  /** Photo pins and home base that would cover each other move apart (model.separate) with a line back to each spot;
   * the labels' keep-out boxes follow where they are drawn. Runs when the view settles and when the pins change. */
  private layout() {
    const map = this.map;
    if (!map) return;
    const boxes: Box[] = [];
    for (const [id, v] of this.cars) if (!this.openYard.includes(id)) v.marker.setOffset([0, 0]);
    for (const [id, v] of this.photos) { const pt = map.project([v.lng, v.lat]); boxes.push({ id, x: pt.x, y: pt.y, w: v.w, h: v.h }); }
    for (const id of this.openYard) { const v = this.cars.get(id); if (v) { const pt = map.project([v.lng, v.lat]); boxes.push({ id: `car:${id}`, x: pt.x, y: pt.y, w: 34 * this.o.scale, h: 34 * this.o.scale }); } }
    const hqPx = 30 * this.o.scale;
    if (this.hqAt) {
      const pt = map.project(this.hqAt), k = this.o.scale;
      const near = [...[...this.bubbles.values()].map((c) => ({ ll: [c.lng, c.lat] as [number, number], r: (c.n >= 40 ? 19 : c.n >= 10 ? 16 : 13) * k })), ...[...this.drawn].filter(([id]) => !this.photos.has(id)).map(([, ll]) => ({ ll, r: 7 * k })), ...this.yardList.map((y) => ({ ll: [y.lng, y.lat] as [number, number], r: 17 * k }))]
        .map(({ ll, r }) => ({ ...map.project(ll), r })).filter((o) => Math.hypot(o.x - pt.x, o.y - pt.y) < hqPx * 4);
      const off = aside(pt.x, pt.y, hqPx, near.map(({ x, y, r }) => ({ x, y, r })));
      this.hq?.marker.setOffset(off);
      boxes.push({ id: 'home-base', x: pt.x + off[0], y: pt.y + off[1], w: hqPx, h: hqPx, fixed: true });
    }
    const at = separate(boxes, 8 * this.o.scale);
    const leaders: unknown[] = [];
    let moved = 0;
    for (const b of boxes) {
      const to = at.get(b.id)!, dx = to.x - b.x, dy = to.y - b.y;
      if (b.id.startsWith('car:')) { this.cars.get(b.id.slice(4))?.marker.setOffset([dx, dy]); continue; }
      const v = this.photos.get(b.id);
      if (!v) continue;
      v.marker.setOffset([dx, dy]);
      if (Math.hypot(dx, dy) > 2) {
        moved++;
        const end = map.unproject([to.x, to.y]);
        leaders.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[v.lng, v.lat], [end.lng, end.lat]] }, properties: { colour: v.colour } },
          { type: 'Feature', geometry: { type: 'Point', coordinates: [v.lng, v.lat] }, properties: { colour: v.colour } });
      }
    }
    map.getSource('leaders')?.setData({ type: 'FeatureCollection', features: leaders });
    this.box.dataset.fanned = String(moved);
    this.box.dataset.zoom = map.getZoom().toFixed(2);
    this.syncBlockers(at);
  }

  private syncHq() {
    const at = this.hqAt, key = at ? at.join(',') : '';
    if (this.hq && this.hq.key === key) return;
    this.hq?.marker.remove(); this.hq = null;
    if (!at) return;
    const el = document.createElement('div');
    el.className = 'lm-hq';
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', `${BRAND.name} home base`);
    el.style.setProperty('--s', `${30 * this.o.scale}px`);
    el.innerHTML = `<span class="lm-hq__pulse" aria-hidden="true"></span><span class="lm-hq__mark" aria-hidden="true">${BRAND.initial}</span>`;
    this.hq = { marker: new this.ml.Marker({ element: el, anchor: 'center' }).setLngLat(at).addTo(this.map), key };
    this.layout();
  }

  /** The dash travelling along the delivery arcs (MapLibre's dash sequence, about one step every 70 ms). */
  private animateArcs() {
    if (reduced()) return;
    const seq = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0], [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
    let step = -1, last = 0;
    const tick = (t: number) => {
      if (this.dead || !this.map) return;
      if (t - last > 70 && this.anyArc && this.onScreen) {
        last = t;
        const n = Math.floor(t / 70) % seq.length;
        if (n !== step) { step = n; this.map.setPaintProperty('arc-dash', 'line-dasharray', seq[n]); }
      }
      this.dash = requestAnimationFrame(tick);
    };
    this.dash = requestAnimationFrame(tick);
  }

  private rippleOut(pins: PinSpec[]) {
    const k = this.o.scale, src = this.map.getSource('ripples');
    src.setData({ type: 'FeatureCollection', features: pins.map((p) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: {} })) });
    if (reduced()) { setTimeout(() => src.setData(EMPTY), 1500); this.map.setPaintProperty('ripple', 'circle-stroke-opacity', 0.6); return; }
    cancelAnimationFrame(this.ripple);
    const t0 = performance.now(), ms = 1800;
    const step = (t: number) => {
      if (this.dead || !this.map) return;
      const f = Math.min(1, (t - t0) / ms), e = 1 - (1 - f) ** 3;
      this.map.setPaintProperty('ripple', 'circle-radius', (6 + 42 * e) * k);
      this.map.setPaintProperty('ripple', 'circle-stroke-opacity', 0.7 * (1 - f));
      if (f < 1) this.ripple = requestAnimationFrame(step); else src.setData(EMPTY);
    };
    this.ripple = requestAnimationFrame(step);
  }

  /** Visitors on the site breathe: a slow glow, about 4 seconds a breath, 12 frames a second. */
  private animate() {
    if (reduced()) return;
    const k = this.o.scale;
    let last = 0;
    const step = (t: number) => {
      if (this.dead || !this.map) return;
      if (t - last > 80 && this.anyLive && this.onScreen) {
        last = t;
        const s = (Math.sin((t / 4000) * Math.PI * 2) + 1) / 2;
        this.map.setPaintProperty('pin-breath', 'circle-radius', (8 + 7 * s) * k);
        this.map.setPaintProperty('pin-breath', 'circle-opacity', 0.12 + 0.3 * s);
      }
      this.breath = requestAnimationFrame(step);
    };
    this.breath = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- the fleet (once trackers report)
  private syncCars() {
    const seen = new Set<string>();
    // REQ-1305: cars parked at one yard covered each other: they gather into one count, and a press opens them
    const zoom = this.map.getZoom(), g = yards(this.lastCars, 512 * 2 ** zoom, 34 * this.o.scale, this.openYard, this.selCar);
    for (const s of g.alone) {
      seen.add(s.id);
      let v = this.cars.get(s.id);
      if (!v) {
        const el = carEl(s, this.ev);
        const marker = new this.ml.Marker({ element: el, anchor: 'center' }).setLngLat([s.lng, s.lat]).addTo(this.map);
        v = { el, marker, lng: s.lng, lat: s.lat, anim: 0 };
        this.cars.set(s.id, v);
      }
      dressCar(v.el, s, s.id === this.selCar);
      if (v.lng !== s.lng || v.lat !== s.lat) this.glide(v, s.lng, s.lat);
    }
    for (const [id, v] of this.cars) if (!seen.has(id)) { cancelAnimationFrame(v.anim); v.marker.remove(); this.cars.delete(id); }
    const keep = new Set(g.yards.map((y) => y.key));
    for (const [key, m] of this.yardEls) if (!keep.has(key)) { m.remove(); this.yardEls.delete(key); }
    for (const y of g.yards) {
      if (this.yardEls.has(y.key)) { this.yardEls.get(y.key).setLngLat([y.lng, y.lat]); continue; }
      const el = yardEl(y.ids.length, () => this.pressYard(y.key));
      this.yardEls.set(y.key, new this.ml.Marker({ element: el, anchor: 'center' }).setLngLat([y.lng, y.lat]).addTo(this.map));
    }
    this.yardList = g.yards;
    this.layout();
    this.box.dataset.cars = String(this.lastCars.length);
    this.box.dataset.yards = String(g.yards.length);
  }
  private yardEls = new Map<string, MlMarker>();
  private yardList: Array<{ key: string; ids: string[]; lng: number; lat: number }> = [];
  private openYard: string[] = [];
  /** A yard was pressed: zoom in while that parts its cars, else lay them side by side. */
  private pressYard(key: string) {
    const y = this.yardList.find((q) => q.key === key);
    if (!y) return;
    this.held = true;
    const at = this.lastCars.filter((c) => y.ids.includes(c.id));
    const z = splitZoom(at.map((c) => ({ id: c.id, lng: c.lng, lat: c.lat, hot: false, score: 0, colour: '' })), this.map.getZoom(), 14, () => 34 * this.o.scale);
    this.openYard = z === null ? y.ids : [];
    this.map.easeTo({ center: [y.lng, y.lat], zoom: z === null ? Math.max(12, this.map.getZoom()) : z + 0.2, duration: reduced() ? 0 : 600 });
    this.syncCars();
  }

  /** The labels' keep-out squares: every photo pin (where it is drawn, once moved aside), home base and car, at its size on screen. */
  private syncBlockers(at?: Map<string, { x: number; y: number }>) {
    const src = this.map?.getSource('blockers');
    if (!src) return;
    const k = this.o.scale, f: unknown[] = [];
    const add = (lng: number, lat: number, px: number, card = false) => f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: card ? { i: BLOCK_CARD, s: px / 6 } : { i: BLOCK_ICON, s: px / BLOCK_PX } });
    for (const [id, v] of this.photos) {
      const to = at?.get(id), ll = to ? this.map.unproject([to.x, to.y]) : { lng: v.lng, lat: v.lat };
      add(ll.lng, ll.lat, v.w, true);
    }
    if (this.hqAt) add(this.hqAt[0], this.hqAt[1], 30 * k);
    for (const c of this.lastCars) add(c.lng, c.lat, 34 * k);
    src.setData({ type: 'FeatureCollection', features: f });
    this.box.dataset.blockers = String(f.length);
  }

  /** A car moves smoothly to its new position over two seconds (at once with reduced motion). */
  private glide(v: { marker: MlMarker; lng: number; lat: number; anim: number }, lng: number, lat: number) {
    cancelAnimationFrame(v.anim);
    const from = { lng: v.lng, lat: v.lat }, t0 = performance.now(), ms = reduced() ? 0 : 2000;
    const step = (t: number) => {
      const k = ms ? Math.min(1, (t - t0) / ms) : 1, e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      v.lng = from.lng + (lng - from.lng) * e; v.lat = from.lat + (lat - from.lat) * e;
      v.marker.setLngLat([v.lng, v.lat]);
      if (k < 1) v.anim = requestAnimationFrame(step);
    };
    v.anim = requestAnimationFrame(step);
  }
}
