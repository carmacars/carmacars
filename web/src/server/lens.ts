import 'server-only';
import { gunzipSync } from 'node:zlib';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { sanitizeCopy } from '@/features/lens/model';

// Lens (REQ-1096, REQ-1097): what the visitor route and the staff route share. The settings and the list of sessions staff
// are watching are read once every 3 seconds per process, so the start of a page and the poll every 8 seconds answer from
// memory and never call the database.
export interface LensState { on: boolean; sample: number; live: boolean; watching: Set<string> }
let state: { at: number; v: LensState } | undefined;
let loading: Promise<LensState> | undefined;
export const STATE_MS = 3000;

export async function lensState(): Promise<LensState> {
  if (state && Date.now() - state.at < STATE_MS) return state.v;
  loading ??= (async () => {
    try {
      const r = (await rpc('server_lens_state', {}, { role: 'service_role' })) as { on: boolean; sample: number; live: boolean; watching: string[] };
      state = { at: Date.now(), v: { on: r.on, sample: r.sample, live: r.live, watching: new Set(r.watching ?? []) } };
    } catch {
      // the database is slow: keep the last answer, or record nothing
      state = { at: Date.now() - STATE_MS + 1000, v: state?.v ?? { on: false, sample: 0, live: false, watching: new Set() } };
    } finally { loading = undefined; }
    return state!.v;
  })();
  return loading;
}
/** A staff member started or stopped watching: the next poll sees it. */
export function lensStateStale() { state = undefined; }

/** Whether a session is one of the recorded ones: the first eight hex digits of its id decide, the same every time. */
export function lensSampled(sid: string, percent: number): boolean { return Number.parseInt(sid.slice(0, 8), 16) % 100 < percent; }

const fresh = new Map<string, number>();
/** A page and device no copy was taken of lately (in this process, within the hour): ask this visitor for one. */
export function lensWantCopy(path: string, dev: string): boolean {
  const k = `${path}|${dev}`, now = Date.now();
  const at = fresh.get(k);
  if (at && now - at < 3600_000) return false;
  if (fresh.size > 5000) fresh.clear();
  fresh.set(k, now);
  return true;
}

export async function lensIngest(p: unknown): Promise<{ rec?: boolean; watch?: boolean } | null> {
  const r = await rpc('server_lens_ingest', { p: p as Json }, { role: 'service_role' });
  return r as { rec?: boolean; watch?: boolean } | null;
}

/** The stored copy as text staff may draw: unpacked (bounded: a forged packet cannot grow past 3 MB) and cleaned again. */
export function openCopy(z: string | null | undefined): string | null {
  if (!z) return null;
  try { return sanitizeCopy(gunzipSync(Buffer.from(z, 'base64'), { maxOutputLength: 3_000_000 }).toString('utf8')); } catch { return null; }
}
