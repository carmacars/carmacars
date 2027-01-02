// REQ-1321: the field photo queue (src/logic/photo-queue.ts) on the phone: the photos wait in the app's own folder, their
// list in a small file beside them, and go to the job's report through the field.photo route.
import { useEffect, useSyncExternalStore } from 'react';
import { Directory, File, Paths } from 'expo-file-system';
import type { Client, UploadFile } from '@/api/client';
import { createPhotoQueue, type QueuedPhoto, type Saves, type Sent } from '@/logic/photo-queue';
import { finishSave } from '@/logic/photo-finish';

const STARTED = Date.now();
let api: Client | null = null;
const dir = () => { const d = new Directory(Paths.document, 'field-photos'); if (!d.exists) d.create({ intermediates: true, idempotent: true }); return d; };
const list = () => new File(dir(), 'list.json');
const saves = () => new File(dir(), 'waiting.json');
const queue = createPhotoQueue({
  // REQ-1370: the saves that wait for their files, and what arrived for them
  more: {
    async load() { const f = saves(); return f.exists ? (JSON.parse(await f.text()) as Saves) : { finishes: [], arrived: [] }; },
    save(x) { try { const f = new File(dir(), 'waiting.new'); if (!f.exists) f.create(); f.writeSync(JSON.stringify(x)); f.moveSync(saves(), { overwrite: true }); } catch { /* storage full: they stay in memory */ } },
    async finish(f, arrived) {
      if (!api) return { ok: false, code: 'auth', message: 'Sign in first.' };
      const c = api;
      return finishSave(f, arrived, (kind, action, p) => c.call('portal.act', { body: { kind, action, p, key: undefined, extra: undefined } }) as Promise<{ ok: boolean; code?: string; message?: string }>);
    }
  },
  async load() {
    const f = list();
    const items = f.exists ? (JSON.parse(await f.text()) as QueuedPhoto[]) : [];
    // a signature or a checklist photo nobody waits for any more (the app was closed): its file goes
    const known = new Set(['list.json', 'waiting.json', ...items.map((x) => x.file)]);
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
    const file = { uri: f.uri, name: x.file, type: x.type };
    const { via, tag: _tag, as, ...fields } = x.fields;
    // REQ-1370: any other upload step goes as the screen's own button did, through portal.upload
    if (via === 'portal') {
      const r = await api.upload('portal.upload', {}, file, fields) as unknown as { ok: boolean; code?: string; message?: string; data?: { path?: string } | null; similar?: number; watermark?: boolean };
      return r.ok ? { ok: true, key: r.data?.path ?? x.id, similar: !!r.similar, watermark: !!r.watermark } : { ok: false, code: r.code ?? 'error', message: r.message ?? 'The upload did not finish.' };
    }
    const r = await api.upload('field.photo', { id: x.job }, file, { ...fields, shot: x.shot, seq: String(x.seq), mode: as ?? x.mode });
    return r.ok ? { ok: true, key: r.data.key } : { ok: false, code: r.code, message: r.message };
  }
});
/** The app says who is signed in (app-state.tsx); null while signed out or previewing. */
export function photosAs(c: Client, who: string | null): void { api = c; queue.as(who); }
export const removePhoto = (id: string): void => queue.remove(id);
export const sendWaitingPhotos = (): void => { void queue.run(); };

export const NOT_KEPT = 'The photo could not be kept on this phone. Free some space, then try again.';
type Photo = { job: string; seq: number; shot: string; fields: Record<string, string> };
let taken = 0;
async function held(p: Photo, f: UploadFile) {
  const ext = f.type === 'image/png' ? 'png' : f.type === 'application/pdf' ? 'pdf' : 'jpg';
  const name = `${p.job.replace(/[^\w-]/g, '-')}-${p.seq}-${taken++}-${Date.now()}.${ext}`;
  await new File(f.uri).copy(new File(dir(), name));
  return { ...p, file: name, type: f.type };
}
/** A photo of a shot: kept on the phone at once, sent in the background. False: it could not be kept (no space). */
export async function queuePhoto(p: Photo, f: UploadFile): Promise<boolean> {
  try { return queue.add({ ...(await held(p, f)), mode: 'photo' }); } catch { return false; }
}
/** One whose key the next step needs (a signature, a checklist answer): waits for the signal, then answers. */
export async function sendPhoto(p: Photo, f: UploadFile): Promise<Sent> {
  try { return await queue.addAndWait(await held(p, f)); } catch { return { ok: false, code: 'error', message: NOT_KEPT }; }
}

/** REQ-1370: one of several files picked for a group: kept at once, sent in the background. False: it could not be kept. */
export async function queueFile(p: Photo, f: UploadFile): Promise<boolean> {
  try { return queue.add({ ...(await held(p, f)), mode: 'photo', many: true }); } catch { return false; }
}
export const finishWhenSent = (group: string, kind: string, args: Record<string, unknown>): void => queue.finishWhenSent(group, kind, args);
export const forgetGroup = (group: string): void => queue.forget(group);
/** A group on a screen: its files still on their way, the refused ones, the save that waits and what has arrived. */
export function useGroup(group: string) {
  const q = useJobPhotos(group);
  // a save that found no signal is tried again, though no file of it is still waiting
  const save = queue.saveOf(group);
  const due = !!save && !save.error;
  useEffect(() => { if (!due) return; const t = setInterval(sendWaitingPhotos, 10_000); return () => clearInterval(t); }, [due]);
  return { ...q, save, got: queue.arrivedOf(group) };
}

/** The photos of a job (or of every job) still on this phone. */
export function useJobPhotos(job?: string) {
  useSyncExternalStore(queue.on, queue.version, queue.version);
  const waiting = queue.waiting(job);
  const some = waiting.length > 0;
  useEffect(() => { if (!some) return; const t = setInterval(sendWaitingPhotos, 10_000); return () => clearInterval(t); }, [some]);
  const refused = waiting.filter((x) => x.error);
  return { waiting: waiting.filter((x) => !x.error), refused, has: (shot: string, seq: number) => !!job && queue.has(job, shot, seq), arrived: (shot: string, seq: number) => !!job && queue.arrived(job, shot, seq) };
}
/** "2 photos wait on this phone and go by themselves when there is signal." */
export const waitingLine = (n: number, online: boolean): string => (n === 1
  ? (online ? 'Sending 1 photo.' : '1 photo waits on this phone. It is sent by itself when there is signal.')
  : online ? `Sending ${n} photos.` : `${n} photos wait on this phone. They are sent by themselves when there is signal.`);
