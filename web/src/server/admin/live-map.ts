import 'server-only';
import { door } from '@/server/door';
import { env } from '@/lib/env';
import { caught } from '@/server/caught';
import { CACHE_MS, NOW_CACHE_MS } from '@/features/live-map/config';
import { MAP_PARTS, mergeParts, toView, type FleetCar, type LiveNow, type MapPart, type MapView, type RawMap } from '@/features/live-map/model';
import { stateOf, withDemo, type Fleet } from '@/features/tracking/model';
import { staleKeeper } from '@/features/live-map/stale';

// The Live map's read (migration 0242; 1080: a call per layer, at once): through the door (admin_read live_map; the database checks the Admin
// again), kept 20 seconds in this Worker instance so a TV and a laptop refreshing together cost one read. The answer is
// the same for every Admin; it is only reused after the caller passed the Admin check. Phones and emails only with `contact` (Release 26). Outside
// production every call reads afresh (the end-to-end tests change the data between two loads).
// 1080: the three layers (the KPI tiles, the pins, the fleet) are read at once, each on its own: one that fails or runs
// long is left out and named (the page says "Couldn't load ..."), the others are drawn. A read that fails everywhere throws.
let kept: { at: number; data: RawMap } | null = null;
async function readParts(userId: string, call: 'admin_read' | 'va_read', aal?: 'aal1' | 'aal2' | null): Promise<RawMap> {
  const parts = await Promise.all(MAP_PARTS.map((part: MapPart) => door<RawMap>(userId, call, 'live_map', { part }, aal)
    .then((value) => ({ part, ok: true as const, value }), (error: unknown) => ({ part, ok: false as const, error }))));
  // a refusal (not an Admin, two-step sign-in) is the same for every layer: the caller sees it
  const refused = parts.find((x) => !x.ok && /only|two-step|second|Admin/i.test(x.error instanceof Error ? x.error.message : ''));
  if (refused && !refused.ok) throw refused.error;
  // REQ-542: each failed layer is kept in the site's errors (BR-442: the 503 of Nov 29 left no trace)
  for (const x of parts) if (!x.ok) caught('/api/staff/live-map', `live map ${x.part} layer`, null)(x.error);
  return mergeParts(parts);
}
let pending: Promise<RawMap> | null = null;

// REQ-719: a busy database fails every layer at once; the last good answer of this reader (5 minutes) is shown instead of nothing
const lastGood = staleKeeper<RawMap>();
async function readOrStale(userId: string, call: 'admin_read' | 'va_read', aal?: 'aal1' | 'aal2' | null): Promise<RawMap> {
  const key = `${call}:${userId}`;
  try {
    const data = await readParts(userId, call, aal);
    if (!data.failed?.length) lastGood.remember(key, data);
    return data;
  } catch (e) {
    const old = lastGood.fallback(key, e);
    if (old) { caught('/api/staff/live-map', 'live map served from its last good answer', null)(e); return old; }
    throw e;
  }
}

/** REQ-1305: how old the answer is as it leaves (a kept one while the database is busy): the page says so. */
const aged = (v: MapView): MapView => ({ ...v, age_ms: Math.max(0, Date.now() - Date.parse(v.at)) });
/** A kept answer that is older than what the caller already knows happened (the light read's `mark` moved) is read again. */
const behindOf = (raw: RawMap, since?: string | null) => !!since && Date.parse(raw.at) < Date.parse(since);

/** REQ-1305: the light read: who is on the site now. The same for every reader, so one answer serves them all for NOW_CACHE_MS;
 *  each caller passed the route's role check, and the database checks the one that reads. */
let nowKept: { at: number; data: LiveNow } | null = null, nowPending: Promise<LiveNow> | null = null;
export async function liveNow(userId: string, admin: boolean, aal?: 'aal1' | 'aal2' | null): Promise<LiveNow> {
  if (nowKept && Date.now() - nowKept.at < NOW_CACHE_MS) return nowKept.data;
  nowPending ??= door<LiveNow>(userId, admin ? 'admin_read' : 'va_read', 'live_map', { part: 'now' }, aal)
    .then((data) => { nowKept = { at: Date.now(), data }; return data; }).finally(() => { nowPending = null; });
  return nowPending;
}

export async function liveMap(adminId: string, contact: boolean, aal?: 'aal1' | 'aal2' | null, since?: string | null): Promise<MapView> {
  const now = Date.now();
  const keep = env().APP_ENV === 'production' ? CACHE_MS : 0;
  if (!kept || now - kept.at >= keep || behindOf(kept.data, since)) {
    pending ??= readOrStale(adminId, 'admin_read', aal).then((data) => { kept = { at: data.failed?.length ? 0 : Date.now(), data }; return data; }).finally(() => { pending = null; });
    await pending;
  }
  const raw = kept!.data as RawMap & { tracker_demo?: boolean };
  // 0400: demo mode (Fleet tracking settings) puts the simulated cars on the fleet layer while no tracker reports
  if (raw.tracker_demo && !raw.fleet.length) {
    const fleet = await demoFleet(adminId, aal);
    if (fleet.length) return aged({ ...toView({ ...raw, fleet }, contact), fleet_demo: true });
  }
  return aged(toView(raw, contact));
}

async function demoFleet(adminId: string, aal?: 'aal1' | 'aal2' | null): Promise<FleetCar[]> {
  const f = await door<Fleet>(adminId, 'ops_read', 'tracker_fleet', {}, aal).catch(() => null);
  if (!f) return [];
  const now = Date.now();
  return withDemo(f, now).cars.filter((c) => c.pos).map((c): FleetCar => ({
    vehicle_id: c.vehicle_id, code: c.code, name: c.name, lat: c.pos!.lat, lng: c.pos!.lng, heading: stateOf(c, now) === 'moving' ? c.pos!.heading : null, speed: c.pos!.speed,
    status: c.booking?.status === 'on_rent' ? 'on_rent' : c.status === 'available' || c.status === 'ready_to_list' ? 'available' : 'in_service', updated_at: c.pos!.at,
    photo: (c.photo as FleetCar['photo']) ?? null }));
}

/** The staff Visitors page's map (r27 consolidation, migration 0500): customer service and Sales, through va_read live_map
 *  (the database checks the function again and leaves out the fleet layer and the money). The answer depends on the
 *  person, so it is kept per person: REQ-1059 (Dec 16) the page's first load and the map's own refresh asked at the same
 *  moment (the pins layer is 1.1 s and 2.9 MB idle) and three reads at once ran past the 8 s limit. One read per person
 *  is in flight at a time and its answer serves for CACHE_MS. */
const staffKept = new Map<string, { at: number; data: RawMap }>();
const staffPending = new Map<string, Promise<RawMap>>();
export async function staffLiveMap(userId: string, contact: boolean, aal?: 'aal1' | 'aal2' | null, since?: string | null): Promise<MapView> {
  const keep = env().APP_ENV === 'production' ? CACHE_MS : 0;
  const k = staffKept.get(userId);
  if (k && Date.now() - k.at < keep && !behindOf(k.data, since)) return aged(toView(k.data, contact));
  let p = staffPending.get(userId);
  if (!p) {
    p = readOrStale(userId, 'va_read', aal)
      .then((data) => { if (!data.failed?.length) staffKept.set(userId, { at: Date.now(), data }); if (staffKept.size > 200) staffKept.delete(staffKept.keys().next().value!); return data; })
      .finally(() => staffPending.delete(userId));
    staffPending.set(userId, p);
  }
  return aged(toView(await p, contact));
}
