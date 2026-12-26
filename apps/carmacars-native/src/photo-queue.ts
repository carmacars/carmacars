// REQ-1321: the field photo queue (src/logic/photo-queue.ts) on the phone: the photos wait in the app's own folder, their
// list in a small file beside them, and go to the job's report through the field.photo route.
import { useEffect, useSyncExternalStore } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import type { Client, UploadFile } from '@/api/client';
import { createPhotoQueue, type QueuedPhoto, type Sent } from '@/logic/photo-queue';

const STARTED = Date.now();
let api: Client | null = null;
const dir = () => { const d = new Directory(Paths.document, 'field-photos'); if (!d.exists) d.create({ intermediates: true, idempotent: true }); return d; };
const list = () => new File(dir(), 'list.json');
const queue = createPhotoQueue({
  async load() {
    const f = list();
    const items = f.exists ? (JSON.parse(await f.text()) as QueuedPhoto[]) : [];
    // a signature or a checklist photo nobody waits for any more (the app was closed): its file goes
    const known = new Set(['list.json', ...items.map((x) => x.file)]);
    for (const x of dir().list()) if (x instanceof File && !known.has(x.name) && Number(/-(\d{13})\.\w+$/.exec(x.name)?.[1] ?? 0) < STARTED) { try { x.delete(); } catch { /* gone */ } }
    return items;
  },
  // written beside, then put in place: a phone that dies while writing keeps the old list
  save(items) { try { const f = new File(dir(), 'list.new'); if (!f.exists) f.create(); f.writeSync(JSON.stringify(items)); f.moveSync(list(), { overwrite: true }); } catch { /* storage full: they stay in memory */ } },
  drop(name) { try { const f = new File(dir(), name); if (f.exists) f.delete(); } catch { /* already gone */ } },
  async send(x): Promise<Sent> {
    if (!api) return { ok: false, code: 'auth', message: 'Sign in first.' };
    const f = new File(dir(), x.file);
    if (!f.exists) return { ok: false, code: 'gone', message: 'This photo is no longer on the phone. Take it again.' };
    // a close-up is refused until its damage is on the report, and with no signal that waits too: it goes just before
    const { damages, ...fields } = x.fields;
    if (damages) { const s = await api.call('field.act', { body: { action: 'save_report', p: { job: x.job, report: { damages: JSON.parse(damages) as unknown } } } }); if (!s.ok) return { ok: false, code: s.code, message: s.message }; }
    const r = await api.upload('field.photo', { id: x.job }, { uri: f.uri, name: x.file, type: x.type }, { ...fields, shot: x.shot, seq: String(x.seq), mode: x.mode });
    return r.ok ? { ok: true, key: r.data.key } : { ok: false, code: r.code, message: r.message };
  }
});
/** The app says who is signed in (app-state.tsx); null while signed out or previewing. */
export function photosAs(c: Client, who: string | null): void { api = c; queue.as(who); }
export const removePhoto = (id: string): void => queue.remove(id);
export const sendWaitingPhotos = (): void => { void queue.run(); };

export const NOT_KEPT = 'The photo could not be kept on this phone. Free some space, then try again.';
type Photo = { job: string; seq: number; shot: string; fields: Record<string, string> };
async function held(p: Photo, f: UploadFile) {
  const name = `${p.job}-${p.fields.cid ?? p.seq}-${Date.now()}.${f.type === 'image/png' ? 'png' : 'jpg'}`;
  await new File(f.uri).copy(new File(dir(), name));
  return { ...p, file: name, type: f.type };
}
/** A photo of a shot: kept on the phone at once, sent in the background. False: it could not be kept (no space). */
export async function queuePhoto(p: Photo, f: UploadFile): Promise<boolean> {
  try { return queue.add({ ...(await held(p, f)), mode: 'photo' }); } catch { return false; }
}
/** Photos of the car in no set order: each is kept, then sent in the background. False: one could not be kept. */
export async function queuePhotos(job: string, fields: Record<string, string>, files: UploadFile[]): Promise<boolean> {
  try { for (const f of files) { const cid = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; if (!queue.add({ ...(await held({ job, seq: 0, shot: 'other', fields: { ...fields, cid } }, f)), mode: 'add' })) return false; } return true; } catch { return false; }
}
/** One whose key the next step needs (a signature, a checklist answer): waits for the signal, then answers. */
export async function sendPhoto(p: Photo, f: UploadFile): Promise<Sent> {
  try { return await queue.addAndWait(await held(p, f)); } catch { return { ok: false, code: 'error', message: NOT_KEPT }; }
}

/** The photos of a job (or of every job) still on this phone. */
export function useJobPhotos(job?: string) {
  useSyncExternalStore(queue.on, queue.version, queue.version);
  const waiting = queue.waiting(job);
  const some = waiting.length > 0;
  useEffect(() => { if (!some) return; const t = setInterval(sendWaitingPhotos, 10_000); return () => clearInterval(t); }, [some]);
  const refused = waiting.filter((x) => x.error);
  return { waiting: waiting.filter((x) => !x.error), refused, added: job ? queue.added(job) : [], has: (shot: string, seq: number) => !!job && queue.has(job, shot, seq), arrived: (shot: string, seq: number) => !!job && queue.arrived(job, shot, seq) };
}
/** "2 photos wait on this phone and go by themselves when there is signal." */
export const waitingLine = (n: number, online: boolean): string => (n === 1
  ? (online ? 'Sending 1 photo.' : '1 photo waits on this phone. It is sent by itself when there is signal.')
  : online ? `Sending ${n} photos.` : `${n} photos wait on this phone. They are sent by themselves when there is signal.`);
