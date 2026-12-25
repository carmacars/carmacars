import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type Bucket } from '@/integrations/storage';
import { decodeVin } from '@/integrations/vin';
import { textGenerator } from '@/integrations/llm';
import { photoProcessor } from '@/integrations/photos';
import { coverName } from '@/features/car/studio';
import { linkSecret } from '@/server/links';
import { runListingWorker, type Claim, type RunSummary } from '@/features/listing/worker';
import { ownCutouts } from '@/server/site-cutouts';
import { visionModel } from '@/integrations/vision';
import { providerOrder } from '@/integrations/ai/chain';
import { MARK_PROMPT, MARK_SYSTEM, parseMarks, type MarkBox } from '@/features/listing/photo-sort';
import { PLATE_AUTO_SCHEMA, PLATE_AUTO_SYSTEM, plateAutoPrompt } from '@/features/listing/plate-auto';
import { SORT_PROMPT, SORT_SYSTEM, parseSort } from '@/features/listing/photo-sort';

// The listing worker as the site runs it: the Cloudflare cron trigger (custom-worker.ts, every five
// minutes) and a submitted capture (right away, after the response) call runListingWorkerNow. The queue
// and its rules are the database's (migrations 0022 and 0032); this wires the real providers.
const SR = { role: 'service_role' as const };

/** The bearer token the cron trigger sends to /api/jobs/listing: HMAC of a fixed label with LINK_SIGNING_KEY. */
export async function workerToken(): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(linkSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('carmacars-listing-worker-v1')));
  return Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** REQ-1029: photo work (sorting, marks) is asked of an AI only when a provider serves it (chain.ts providerOrder; none since
 *  Dec 7, the Gemini studio is manual). Otherwise no call is made or recorded: Dec 12, every "Other detail" photo was
 *  asked again each hour and timed out or failed each time. */
const photoAi = () => providerOrder('photo_sort').length > 0;

const b64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** 0567: where the marks are on an edited inside or detail photo (the vision model, purpose photo_sort, within the live
 *  AI share); null when the model may not be asked or did not answer usefully. */
async function findMarks(img: { bytes: Uint8Array; contentType: string; width: number; height: number; photoId: string }): Promise<MarkBox[] | null> {
  if (!photoAi()) return null;
  const gate = (await rpc('server_photo_mark_gate', {}, SR).catch(() => null)) as unknown as { allowed?: boolean; model?: string; fallback_model?: string | null } | null;
  if (!gate?.allowed || !gate.model || img.bytes.length > 3_400_000) return null;
  const t0 = Date.now();
  const r = await (await visionModel()).read({ purpose: 'photo_sort', imageDataUrl: `data:${img.contentType};base64,${b64(img.bytes)}`, system: MARK_SYSTEM, prompt: MARK_PROMPT,
    schema: { type: 'object' }, maxOutputTokens: 200 }, [gate.model, gate.fallback_model ?? ''].filter(Boolean)).catch(() => null);
  const marks = r?.ok ? parseMarks(r.data, img) : null;
  await rpc('server_photo_mark_record', { p: { model: r?.model ?? null, ok: !!marks, neurons: r?.usage?.neurons ?? 0, duration_ms: Date.now() - t0, photo_id: img.photoId, marks: marks?.length ?? null } }, SR).catch(() => undefined);
  return marks;
}

/** r41 (2530): where the plates are on a listing photo (the vision model behind the marks' gate, within the live AI share);
 *  null when the model may not be asked now or did not answer (the job waits an hour). Every call is recorded. */
async function findPlates(img: { bytes: Uint8Array; contentType: string; width: number; height: number; photoId: string }): Promise<{ data: unknown; model: string } | null> {
  const gate = (await rpc('server_photo_mark_gate', {}, SR).catch(() => null)) as unknown as { allowed?: boolean; model?: string; fallback_model?: string | null } | null;
  if (!gate?.allowed || !gate.model || img.bytes.length > 3_400_000) return null;
  const t0 = Date.now();
  const url = `data:${img.contentType};base64,${b64(img.bytes)}`;
  const r = await (await visionModel()).read({ purpose: 'plate_detect', imageDataUrl: url, system: PLATE_AUTO_SYSTEM,
    prompt: plateAutoPrompt(img), schema: PLATE_AUTO_SCHEMA as unknown as Record<string, unknown>, maxOutputTokens: 300 }, [gate.model, gate.fallback_model ?? ''].filter(Boolean)).catch(() => null);
  await rpc('server_photo_mark_record', { p: { model: r?.model ?? null, ok: !!r?.ok, neurons: r?.usage?.neurons ?? 0, duration_ms: Date.now() - t0, photo_id: img.photoId, marks: null } }, SR).catch(() => undefined);
  return r?.ok ? { data: r.data, model: r.model } : null;
}

/** r44 (2780): a photo filed as an "Other detail" sorted again (the server's own vision model): an outside photo there was kept as taken, with
 *  the place it was photographed in, and never became the car's primary photo. Behind the marks' gate (the day's AI share). */
async function sortPhoto(img: { bytes: Uint8Array; contentType: string; photoId: string }): Promise<{ shot: string; model: string } | 'unsure' | null> {
  // no AI serves photo work: the photo stays filed as it is (plain code), never asked again every hour
  if (!photoAi()) return 'unsure';
  const gate = (await rpc('server_photo_mark_gate', {}, SR).catch(() => null)) as unknown as { allowed?: boolean; model?: string; fallback_model?: string | null } | null;
  if (!gate?.allowed || !gate.model || img.bytes.length > 3_400_000) return null;
  const t0 = Date.now();
  const ask = { purpose: 'photo_sort' as const, imageDataUrl: `data:${img.contentType};base64,${b64(img.bytes)}`, system: SORT_SYSTEM, prompt: SORT_PROMPT, schema: { type: 'object' }, maxOutputTokens: 80 };
  const r = await (await visionModel()).read(ask, [gate.model, gate.fallback_model ?? ''].filter(Boolean)).catch(() => null);
  await rpc('server_photo_mark_record', { p: { model: r?.model ?? null, ok: !!r?.ok, neurons: r?.usage?.neurons ?? 0, duration_ms: Date.now() - t0, photo_id: img.photoId, marks: null } }, SR).catch(() => undefined);
  if (!r?.ok) return null;
  const parsed = parseSort(r.data);
  return parsed ? { shot: parsed.shot, model: r.model } : 'unsure';
}

const absolute = (u: string) => (/^https?:\/\//.test(u) ? u : `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}${u.startsWith('/') ? '' : '/'}${u}`);

export async function runListingWorkerNow(o: { maxJobs?: number; deadlineMs?: number } = {}): Promise<RunSummary> {
  const s = await storage();
  // the links handed to the photo provider, so the fake can read them back from storage
  const issued = new Map<string, { bucket: Bucket; path: string }>();
  const read = async (url: string) => { const f = issued.get(url); return f ? s.get(f.bucket, f.path) : null; };
  const worker = `web-${crypto.randomUUID().slice(0, 8)}`;
  return runListingWorker({
    claim: async (n) => {
      const c = (await rpc('server_listing_claim', { p_worker: worker, p_limit: n }, SR)) as unknown as Claim;
      // the usage guard (0080): photos keep their original while the month's included transformations are used
      if (c.jobs.some((j) => j.kind === 'process_photo' || j.kind === 'resize')) {
        try { c.budget = { ...c.budget, images_paused: ((await rpc('server_usage_gate', { p_service: 'images' }, SR)) as unknown as { ok: boolean }).ok === false }; }
        catch { /* the guard cannot be read: the photo budget of 0032 still applies */ }
      }
      return c;
    },
    report: (id, r) => rpc('server_listing_result', { p_job: id, p: r as unknown as Json }, SR),
    decodeVin: async (vin) => {
      const a = await decodeVin(vin);
      return { provider: a.provider, result: { ...a.result } };
    },
    text: await textGenerator(),
    plainCopy: true,
    // r45 (2840): no Cloudflare image processing in the listing pipeline (the owner: its cut-outs look poor): the steps that
    // are not Gemini's (the sizes, an odometer photo) are made here
    // REQ-001: outside photos are cut out by our own server's remover when it is set up
    photos: ownCutouts(await photoProcessor(read, { localOnly: true }), read),
    // REQ-732: no AI image making through an API (the Gemini photo studio is manual, in the Gemini app): no image model, no second check
    checkPhoto: null,
    findMarks,
    findPlates,
    coverName: async (vehicleId) => {
      const c = (await rpc('cover_name_get', { p_vehicle: vehicleId }, SR).catch(() => null)) as unknown as { override?: string | null; model?: string | null; trim?: string | null } | null;
      return c ? coverName(c) : null;
    },
    sortPhoto,
    plateAutoApply: async (p) => {
      const r = (await rpc('server_plate_auto_apply', { p: p as unknown as Json }, SR)) as unknown as { applied?: boolean; previous?: string[] } | null;
      return { applied: !!r?.applied, previous: Array.isArray(r?.previous) ? r!.previous : [] };
    },
    showroomAi: null,
    showroomNoKey: true,
    angleAi: null,
    files: {
      privateUrl: async (path) => { const u = absolute(await s.signedDownloadUrl('vehicle-originals', path, 900)); issued.set(u, { bucket: 'vehicle-originals', path }); return u; },
      publicUrl: (path) => { const u = absolute(s.publicUrl(path)); issued.set(u, { bucket: 'vehicle-public', path }); return u; },
      getPrivate: (path) => s.get('vehicle-originals', path),
      putPrivate: (path, bytes, type) => s.put('vehicle-originals', path, bytes, type),
      putPublic: (path, bytes, type) => s.put('vehicle-public', path, bytes, type),
      hasPublic: async (path) => (await s.get('vehicle-public', path)) !== null,
      // r36 (2100): the cover photo the flyer is drawn on
      getPublic: (path) => s.get('vehicle-public', path),
      // r41 (2530): the uncovered file an automatic cover replaced
      removePublic: (path) => s.remove('vehicle-public', path),
      removePrivate: (path) => s.remove('vehicle-originals', path),
      // r48 (2900): a check-in or check-out photo, a reference for the generated views only (never published)
      getCondition: (path) => s.get('condition-photos', path)
    }
  }, o);
}
