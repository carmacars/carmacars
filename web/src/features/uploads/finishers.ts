import { oneScreenHandover, selfPickup } from '@/server/actions/self-handover';
import { staffDo } from '@/server/actions/staff-tools';
import { setReviewPhotos } from '@/server/actions/renter-extras';
import { renterAccidentMedia } from '@/server/actions/accident';
import { Refused, type Result } from './outbox-core';
import { asMedia } from './media';

// The saves that wait for photos. Each gets the arguments the screen had when Save was pressed, plus only the photos
// that arrived. A server refusal (a deposit not taken, a signature missing) is shown on the upload line with a way back.
export interface Photo { bucket: string; path: string; angle: string | null }
export interface Pending {
  /** photos already stored when Save was pressed (with their angles), and the readings' own photos */
  kept: Photo[]; tail: Photo[];
  payload: Record<string, unknown>; who?: 'staff' | 'renter'; refresh?: string[]; url?: string;
}

/** Those already stored, then each arrived one once, then the readings' photos. */
export function allPhotos(p: Pick<Pending, 'kept' | 'tail'>, results: Result[]): Photo[] {
  const kept = new Set(p.kept.map((x) => x.path));
  const came = results.map((r) => ({ bucket: String(r.bucket), path: String(r.path), angle: (r.angle as string | null) ?? null })).filter((x) => !kept.has(x.path));
  return [...p.kept, ...came, ...p.tail];
}

export async function finish(kind: string, args: unknown, results: Result[]): Promise<void> {
  if (kind === 'review') {
    const r = await setReviewPhotos((args as { number: string }).number, [...(args as { kept: string[] }).kept, ...results.map((x) => String(x.path))].slice(0, 6));
    if (!r.ok) throw new Refused(r.message);
    return;
  }
  if (kind === 'accident-media') {
    const a = args as { number: string; incident: string };
    const r = await renterAccidentMedia(a.number, a.incident, results.map(asMedia));
    if (!r.ok) throw new Refused(r.message);
    return;
  }
  const p = args as Pending;
  const photos = allPhotos(p, results);
  if (kind === 'returned') {
    const r = await fetch(p.url!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...p.payload, photos }) });
    const j = (await r.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!j || r.status >= 500) throw new Error('busy');
    if (!j.ok) throw new Refused(j.message ?? 'The report could not be sent.');
    return;
  }
  const body = { ...p.payload, photos };
  const r = kind === 'owner-handoff' ? await staffDo('owner_handoff_save', body, p.refresh)
    : p.who === 'renter' ? await selfPickup(body as unknown as Parameters<typeof selfPickup>[0])
      : await oneScreenHandover(body as unknown as Parameters<typeof oneScreenHandover>[0]);
  if (!r.ok) throw new Refused(r.message);
}
