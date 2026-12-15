import 'server-only';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage } from '@/integrations/storage';
import { crmClient } from '@/integrations/crm';
import { runSync, testConnection, type Job, type Report } from '@/features/partner-crm/sync';
import { redact } from '@/features/partner-crm/ghl';
import { shrinkPartnerPhoto, shrinkStoredPhoto, type SharpLike, type SharpStored } from '@/features/partner-crm/shrink';
import { loadSharp } from '@/server/sharp';

// The partner CRM link's server side (migration 0147). The database decides what is shared (never a partner car), when a
// run is due and what their cars become; this file reads the token from the vault for the call only, talks to their CRM
// through src/features/partner-crm, copies their photos into the public bucket and reports back. The token is never
// logged, returned or put in an error.
const SR = { role: 'service_role' as const };

/** Only a public https address: no IP literals, no local names (their feed and their photos). */
export function publicHttps(u: string): URL | null {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:' || x.username || x.password) return null;
    // a trailing dot ("name.") is the same host: without it a name of the server's own network has no dot
    const h = x.hostname.toLowerCase().replace(/\.+$/, '');
    if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return null;
    return x;
  } catch { return null; }
}

async function fetchCapped(u: string, max: number, accept: RegExp): Promise<{ bytes: Uint8Array; type: string } | null> {
  let url = publicHttps(u);
  if (!url) throw new Error('Not a public https address');
  // r35 (security audit): redirects are followed one hop at a time and each address is checked again, so a public address
  // cannot redirect the server to a local or internal one
  let r: Response | null = null;
  for (let hop = 0; hop <= 5 && !r; hop++) {
    const res: Response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { 'user-agent': 'CarmaCars partner sync (+https://carmacars.ca)' } });
    const loc = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!loc) { r = res; break; }
    const next = publicHttps(new URL(loc, url).toString());
    if (!next) throw new Error('The address redirects to one that is not a public https address');
    url = next;
  }
  if (!r) throw new Error('Too many redirects');
  if (!r.ok) throw Object.assign(new Error(`The address answered ${r.status}`), { status: r.status });
  const type = (r.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!accept.test(type)) return null;
  const len = Number(r.headers.get('content-length') ?? '0');
  if (len > max) throw new Error('Too large');
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.byteLength > max) throw new Error('Too large');
  return { bytes: buf, type };
}

export async function fetchFeed(u: string): Promise<string> {
  const f = await fetchCapped(u, 2_000_000, /^(application\/json|text\/csv|text\/plain|application\/csv|text\/comma-separated-values|application\/octet-stream)$/);
  if (!f) throw new Error('Their feed is not JSON or CSV');
  return new TextDecoder().decode(f.bytes);
}

async function sha(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(d.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function importPhotos(list: Array<{ vehicle_id: string; urls: string[] }>, budget = 24): Promise<{ copied: number; failed: number }> {
  const s = await storage();
  const sharp = (await loadSharp()) as unknown as SharpLike | null;
  let copied = 0, failed = 0;
  for (const p of list) {
    for (const url of p.urls) {
      if (copied + failed >= budget) return { copied, failed };
      try {
        const got = await fetchCapped(url, 8_000_000, /^image\/(jpeg|png|webp)$/);
        if (!got) { failed++; continue; }
        const img = await shrinkPartnerPhoto(sharp, got); // REQ-1076: at most 1600 px, never the 8 MB original
        const ext = img.type === 'image/png' ? 'png' : img.type === 'image/webp' ? 'webp' : 'jpg';
        const key = `partners/${p.vehicle_id}/${await sha(url)}.${ext}`;
        await s.put('vehicle-public', key, img.bytes, img.type);
        await rpc('server_partner_crm_photo', { p: { vehicle_id: p.vehicle_id, url, path: key, mime: img.type, bytes: img.bytes.byteLength } as unknown as Json }, SR);
        copied++;
      } catch (e) {
        failed++;
        // REQ-1150: an address their site no longer has is recorded and never fetched again
        if ([404, 410].includes((e as { status?: number }).status ?? 0)) await rpc('server_partner_photo_dead_url' as never, { p: { vehicle_id: p.vehicle_id, url } } as never, SR).catch(() => undefined);
      }
    }
  }
  return { copied, failed };
}

function absolute(u: string, site: string): string {
  return /^https?:\/\//.test(u) ? u : `${site.replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`;
}

type JobResult = { ok: boolean; busy?: boolean; error?: string; run_id?: string } & Partial<Job>;

/** One sync of one partner link (the five-minute job, or "Run sync now"). */
export async function runPartnerCrm(connectionId: string, by: string | null = null): Promise<{ ok: boolean; error: string | null; counts?: Record<string, unknown>; busy?: boolean }> {
  const job = (await rpc('server_partner_crm_job', { p_conn: connectionId, p_by: by ?? undefined, p_kind: 'sync' }, SR)) as unknown as JobResult;
  if (!job.ok) return { ok: false, busy: !!job.busy, error: job.error ?? 'Not ready' };
  let token: string | null = null;
  let report: Report | null = null;
  try {
    token = (await rpc('server_partner_crm_secret', { p_conn: connectionId }, SR)) as unknown as string | null;
    if (!token) throw new Error('No token in the vault: paste their token again');
    const ghl = crmClient({ token, locationId: job.connection!.location_id, version: job.connection!.api_version });
    const s = await storage();
    report = await runSync(job as Job, { ghl, bucketUrl: (p) => absolute(s.publicUrl(p), job.site!.url), fetchFeed });
  } catch (e) {
    report = { run_id: job.run_id!, connection_id: connectionId, kind: 'sync', ok: false, error: redact(e instanceof Error ? e.message : String(e), token ?? undefined), target: null,
      counts: {}, records: [], removed: [], inbound: null, leads: [], partner_leads: [] };
  }
  token = null;
  const done = (await rpc('server_partner_crm_done', { p: report as unknown as Json }, SR)) as unknown as { counts: Record<string, unknown>; photos: Array<{ vehicle_id: string; urls: string[] }> };
  if (done.photos?.length) {
    const ph = await importPhotos(done.photos);
    done.counts = { ...done.counts, photos_copied: ph.copied, photos_failed: ph.failed };
  }
  return { ok: report.ok, error: report.error, counts: done.counts };
}

/** Test connection: reads their location, objects, products and pipelines; never writes to their CRM. */
export async function testPartnerCrm(connectionId: string, by: string | null): Promise<{ ok: boolean; error: string | null; test?: unknown }> {
  const job = (await rpc('server_partner_crm_job', { p_conn: connectionId, p_by: by ?? undefined, p_kind: 'test' }, SR)) as unknown as JobResult;
  if (!job.ok) return { ok: false, error: job.error ?? 'Not ready' };
  let token: string | null = null;
  let out: Awaited<ReturnType<typeof testConnection>>;
  try {
    token = (await rpc('server_partner_crm_secret', { p_conn: connectionId }, SR)) as unknown as string | null;
    if (!token) throw new Error('No token in the vault: paste their token again');
    out = await testConnection(crmClient({ token, locationId: job.connection!.location_id, version: job.connection!.api_version }));
  } catch (e) {
    out = { ok: false, error: redact(e instanceof Error ? e.message : String(e), token ?? undefined), target: null, test: { location: null, checks: {}, objects: [], pipelines: [], requests: 0 } };
  }
  token = null;
  await rpc('server_partner_crm_done', { p: { run_id: job.run_id, connection_id: connectionId, kind: 'test', ok: out.ok, error: out.error, target: out.target, test: out.test, counts: { requests: out.test.requests } } as unknown as Json }, SR);
  return { ok: out.ok, error: out.error, test: out.test };
}

/** The five-minute job: every link that is due (every 15 minutes, and soon after a change). */
export async function runDuePartnerCrm(): Promise<Record<string, unknown>> {
  const due = (await rpc('server_partner_crm_due', {} as never, SR)) as unknown as string[];
  const out: Array<{ id: string; ok: boolean; error: string | null }> = [];
  for (const id of due.slice(0, 5)) {
    try { const r = await runPartnerCrm(id); out.push({ id, ok: r.ok, error: r.error }); }
    catch (e) { out.push({ id, ok: false, error: e instanceof Error ? e.message.slice(0, 200) : 'failed' }); }
  }
  return { ok: true, links: out.length, failed: out.filter((x) => !x.ok).length };
}

/** REQ-1150 (7171): the partner photo re-sync. The stored partner photos least recently checked (20 a run, each again after
 *  a week) are looked up in the public bucket; a missing file drops the photo, so the next read of their site copies it
 *  again while their site has it, and the Gemini studio never offers it. A failed look-up changes nothing. */
export async function recheckPartnerPhotos(max = 20): Promise<{ checked: number; dropped: number }> {
  const due = ((await rpc('server_partner_photos_recheck' as never, { p_limit: max } as never, SR)) ?? []) as unknown as Array<{ photo: string; path: string }>;
  const s = await storage();
  const out = { checked: 0, dropped: 0 };
  for (const d of due) {
    const readable = await s.exists('vehicle-public', d.path).catch(() => null);
    if (readable === null) continue;
    // exists() is false only on the storage's not-found answer (any other failure throws, skipped above): the database
    // marks a file dead only on a 404 or 410 (7171)
    await rpc('server_partner_photo_checked' as never, { p: { photo: d.photo, readable, status: readable ? 200 : 404 } } as never, SR);
    out.checked++;
    if (!readable) out.dropped++;
  }
  return out;
}

/** REQ-1076: the partner photos stored before copies were shrunk, a few per run (the 15-minute CRM tick). Same file, same address. */
export async function shrinkStoredPartnerPhotos(max = 3): Promise<{ shrunk: number; kept: number; failed: number; skipped?: string }> {
  const sharp = (await loadSharp()) as unknown as SharpStored | null;
  if (!sharp) return { shrunk: 0, kept: 0, failed: 0, skipped: 'sharp is not installed' };
  const due = ((await rpc('server_partner_photos_oversized', { p_limit: max }, SR)) ?? []) as unknown as Array<{ photo: string; path: string; mime: string | null }>;
  const s = await storage();
  const out = { shrunk: 0, kept: 0, failed: 0 };
  for (const d of due) {
    try {
      const src = await s.get('vehicle-public', d.path);
      if (!src) { out.failed++; continue; }
      const type = d.path.endsWith('.png') ? 'image/png' : d.path.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
      const r = await shrinkStoredPhoto(sharp, src, type);
      if (r.changed) await s.put('vehicle-public', d.path, r.bytes, type);
      await rpc('server_partner_photo_resized', { p: { photo: d.photo, bytes: r.bytes.byteLength, width: r.width, height: r.height, mime: type } as unknown as Json }, SR);
      if (r.changed) out.shrunk++; else out.kept++;
    } catch { out.failed++; }
  }
  return out;
}
