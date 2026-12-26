import 'server-only';
import { revalidatePath } from 'next/cache';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import type { Json } from '@/lib/db/types';
import { storage, type StorageAdapter } from '@/integrations/storage';
import type { FoundPlate } from '@/features/listing/plate-auto';
import { plateAuto, type PlateAutoInput, type WorkerDeps } from '@/features/listing/worker';

// REQ-1393: the plates of a photo, found on our own server (infra/vps/web/rembg/plates.py, in the background remover's container)
// and covered before or right after the photo is public. No outside service and no AI allowance.
const SR = { role: 'service_role' as const };

/** Where the plates are; null when the finder is not set up, is down or could not read the photo (it is asked again later). */
export async function findPlates(bytes: Uint8Array): Promise<{ plates: FoundPlate[]; model: string } | null> {
  const url = env().REMBG_URL;
  if (!url) return null;
  const form = new FormData();
  form.append('file', new Blob([bytes as BlobPart]), 'photo');
  const r = await fetch(`${url.replace(/\/$/, '')}/api/plates`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) }).catch(() => null);
  if (!r?.ok) return null;
  const a = (await r.json().catch(() => null)) as { plates?: FoundPlate[]; model?: string } | null;
  return Array.isArray(a?.plates) ? { plates: a.plates, model: a.model ?? 'plate finder' } : null;
}

export async function plateAutoApply(p: Record<string, unknown>): Promise<{ applied: boolean; previous?: string[] }> {
  const r = (await rpc('server_plate_auto_apply', { p: p as unknown as Json }, SR)) as unknown as { applied?: boolean; previous?: string[] } | null;
  return { applied: !!r?.applied, previous: Array.isArray(r?.previous) ? r.previous : [] };
}

/** The listing worker's way to the photo files. */
export const photoFiles = (s: StorageAdapter) => ({
  getPublic: (path) => s.get('vehicle-public', path),
  putPublic: (path, bytes, type) => s.put('vehicle-public', path, bytes, type),
  removePublic: (path) => s.remove('vehicle-public', path),
  putPrivate: (path, bytes, type) => s.put('vehicle-originals', path, bytes, type),
  removePrivate: (path) => s.remove('vehicle-originals', path)
}) satisfies Partial<WorkerDeps['files']>;

const carPages = () => { for (const x of ['/cars/[slug]', '/cars/[slug]/[model]', '/cars/[slug]/[model]/[year]', '/cars/[slug]/[model]/[year]/[trim]']) revalidatePath(x, 'page'); revalidatePath('/cars'); };

/** The pages that show a car's photos, made again after a photo's file changed. */
export function revalidateCars(): void {
  carPages(); revalidatePath('/', 'layout');
}

/** REQ-1426: the same after a listing worker run, which can be every five minutes: the car pages, the fleet and the home page
 *  only, not every page of the site. It also marks the server's kept copies out of date (lib/edge/page-cache.ts). */
export function revalidateCarPages(): void {
  carPages(); revalidatePath('/');
}

/** New photos of partner cars. They are public as soon as they are copied (the owner, Dec 5), so their plates are covered right
 *  after, with the listing worker's own step. A photo the finder could not take stays waiting and is asked again. */
export async function coverPartnerPlates(deadlineMs: number): Promise<{ checked: number; covered: number; waiting: number }> {
  const out = { checked: 0, covered: 0, waiting: 0 };
  if (!env().REMBG_URL) return out;
  const s = await storage(), end = Date.now() + deadlineMs;
  while (Date.now() < end) {
    const due = ((await rpc('server_partner_plates_claim' as never, { p_limit: 4 } as never, SR)) ?? []) as unknown as PlateAutoInput[];
    if (!due.length) break;
    let answered = false;
    for (const plate of due) {
      const r = await plateAuto({ findPlates, plateAutoApply, files: photoFiles(s) }, { id: crypto.randomUUID(), input: { plate } }).catch(() => null);
      const a = (r?.ok ? r.output?.plate_auto : null) as { decision?: string; applied?: boolean } | null;
      if (!a || a.decision === 'deferred') { out.waiting++; continue; }
      answered = true; out.checked++;
      if (a.decision === 'cover' && a.applied) out.covered++;
    }
    if (!answered) break; // the finder is down: the next run asks again
  }
  if (out.covered) revalidateCars();
  return out;
}
