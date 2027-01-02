import { fieldCompleteOnce, oneScreenHandover, ownerHandoffOnce, selfPickup } from '@/server/actions/self-handover';
import { setReviewPhotos } from '@/server/actions/renter-extras';
import { renterAccidentMedia } from '@/server/actions/accident';
import { fieldAct } from '@/server/actions/field';
import { listingSubmit } from '@/server/actions/listing';
import { opsAct } from '@/server/actions/ops';
import { Refused, type Result } from './outbox-core';
import { asMedia } from './media';
import { withVideo } from '@/features/field/one-screen';

// The saves that wait for photos. Each gets the arguments the screen had when Save was pressed, plus only the photos
// that arrived. A server refusal (a deposit not taken, a signature missing) is shown on the upload line with a way back.
export interface Photo { bucket: string; path: string; angle: string | null }
export interface Pending {
  /** photos already stored when Save was pressed (with their angles), and the readings' own photos */
  kept: Photo[]; tail: Photo[];
  payload: Record<string, unknown>; who?: 'staff' | 'renter'; refresh?: string[]; url?: string;
}

/** A save the same key is still running is asked again (server/once.ts); any other no is the server's answer. */
const no = (r: { message: string; code?: string }): Error => (r.code === 'busy' ? new Error('busy') : new Refused(r.message));

/** Those already stored, then each arrived one once, then the readings' photos. */
export function allPhotos(p: Pick<Pending, 'kept' | 'tail'>, results: Result[]): Photo[] {
  const kept = new Set(p.kept.map((x) => x.path));
  const came = results.map((r) => ({ bucket: String(r.bucket), path: String(r.path), angle: (r.angle as string | null) ?? null })).filter((x) => !kept.has(x.path));
  return [...p.kept, ...came, ...p.tail];
}

/** A job checklist's photos (features/field/JobChecklist): each is written on its step once it has arrived, then Done if it was pressed. */
export interface JobPhotos { job: string; done: boolean; answers: Record<string, { photos?: string[] } & Record<string, unknown>> }
// what this visit already wrote on a step, so a later save made from an older screen keeps it
const wrote = new Map<string, string[]>();
async function jobPhotos(a: JobPhotos, results: Result[]): Promise<void> {
  const steps = new Set<string>();
  for (const x of results) {
    const [kind, name] = String(x.tag ?? '').split(':');
    if (kind === 'reshoot') {
      const r = await fieldAct('reshoot_photo', { job: a.job, shot: name!, bucket: 'condition-photos', path: String(x.path) });
      if (!r.ok) throw new Refused(r.message);
    } else if (kind === 'step') {
      const k = `${a.job}:${name}`;
      wrote.set(k, [...new Set([...(wrote.get(k) ?? []), String(x.path)])]);
      steps.add(name!);
    }
  }
  for (const s of steps) {
    const photos = [...new Set([...(a.answers[s]?.photos ?? []), ...wrote.get(`${a.job}:${s}`)!])];
    const r = await fieldAct('checklist_save', { job: a.job, answers: { [s]: { ...a.answers[s], photos } } });
    if (!r.ok) throw new Refused(r.message);
  }
  if (!a.done) return;
  const r = await fieldAct('complete_job', { job: a.job });
  if (!r.ok) throw new Refused(r.message);
}

export async function finish(kind: string, args: unknown, results: Result[], key: string): Promise<void> {
  if (kind === 'review') {
    const r = await setReviewPhotos((args as { number: string }).number, results.map((x) => String(x.path)), true);
    if (!r.ok) throw new Refused(r.message);
    return;
  }
  if (kind === 'accident-media') {
    const a = args as { number: string; incident: string };
    // the server takes 20 at a time
    for (let i = 0; i < results.length; i += 20) {
      const r = await renterAccidentMedia(a.number, a.incident, results.slice(i, i + 20).map(asMedia));
      if (!r.ok) throw new Refused(r.message);
    }
    return;
  }
  if (kind === 'checkin') {
    // the check-in visit (features/checkins): saved with the photo that arrived for each angle
    const a = args as { payload: Record<string, unknown>; kept: Array<{ angle: string; bucket: string; path: string }>; refresh: string[] };
    const by = new Map(a.kept.map((x) => [x.angle, x]));
    for (const x of results) by.set(String(x.angle), { angle: String(x.angle), bucket: String(x.bucket), path: String(x.path) });
    const r = await opsAct('checkin_do', { ...a.payload, photos: [...by.values()] }, a.refresh);
    if (!r.ok) throw new Refused(r.message);
    return;
  }
  if (kind === 'listing-submit') {
    const a = args as { intake: string; refresh: string[] };
    const r = await listingSubmit(a.intake, a.refresh);
    if (!r.ok) throw new Refused(r.message);
    return;
  }
  if (kind === 'job-photos') { await jobPhotos(args as JobPhotos, results); return; }
  if (kind === 'field') {
    const a = args as { action: 'complete_handover' | 'complete_return'; payload: Record<string, unknown>; key: string };
    const r = await fieldCompleteOnce(a.action, withVideo(a.payload, results), key);
    if (!r.ok) throw no(r);
    try { localStorage.removeItem(a.key); } catch { /* private mode */ }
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
  const r = kind === 'owner-handoff' ? await ownerHandoffOnce(body, p.refresh ?? [], key)
    : p.who === 'renter' ? await selfPickup({ ...body, save_key: key } as unknown as Parameters<typeof selfPickup>[0])
      : await oneScreenHandover({ ...body, save_key: key } as unknown as Parameters<typeof oneScreenHandover>[0]);
  if (!r.ok) throw no(r);
}
