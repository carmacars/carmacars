// REQ-1321: the field photo queue (src/logic/photo-queue.ts) on the phone: the photos wait in the app's own folder, their
// list in a small file beside them, and go to the job's report through the field.photo route.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { API_URL, fileBlob } from '@/native';
import { Directory, File, Paths } from 'expo-file-system';
import type { Client, UploadFile } from '@/api/client';
import { createPhotoQueue, type Arrived, type Finish, type QueuedPhoto, type Saves, type Sent } from '@/logic/photo-queue';
import { finishSave, pathOf, sendDocument, withKeys } from '@/logic/photo-finish';
import { randomUUID } from 'expo-crypto';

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
      return finishSave(f, arrived, (kind, action, p, params) => (kind === 'route' ? c.call(action as never, { params, body: p } as never) : c.call('portal.act', { body: { kind, action, p, key: undefined, extra: undefined } })) as Promise<{ ok: boolean; code?: string; message?: string; data?: unknown }>);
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
    const { via, tag: _tag, as, name, params, damages, ...fields } = x.fields;
    const file = { uri: f.uri, name: name ?? x.file, type: x.type };
    if (via === 'permit') return (await import('@/ui/clients/fleet/permit-send')).sendPermit(api, file, fields);
    if (via === 'owner-document') return ownerDocument(api, file, x.fields as { vehicle: string; kind: string; ticket?: string });
    // REQ-1370: any other upload step goes as the screen's own button did: portal.upload, or the route named
    if (via) {
      const r = await api.upload((via === 'portal' ? 'portal.upload' : via) as 'portal.upload', params ? JSON.parse(params) as Record<string, string> : {}, file, fields) as unknown as
        { ok: boolean; code?: string; message?: string; path?: string; data?: { path?: string; id?: string } | null; similar?: number; watermark?: boolean };
      // no connection and a busy server have a code; an answer without one is the website's own refusal, which trying again does not change
      return r.ok ? { ok: true, key: r.data?.path ?? r.path ?? r.data?.id ?? x.id, similar: !!r.similar, watermark: !!r.watermark, data: r.data } : { ok: false, code: r.code ?? 'refused', message: r.message ?? 'The upload did not finish.' };
    }
    // a close-up is refused until its damage is on the report, and with no signal that waits too: it goes just before
    if (damages) { const s = await api.call('field.act', { body: { action: 'save_report', p: { job: x.job, report: { damages: JSON.parse(damages) as unknown } } } }); if (!s.ok) return { ok: false, code: s.code, message: s.message }; }
    const r = await api.upload('field.photo', { id: x.job }, file, { ...fields, shot: x.shot, seq: String(x.seq), mode: as ?? x.mode });
    return r.ok ? { ok: true, key: r.data.key } : { ok: false, code: r.code, message: r.message };
  }
});
/** An owner's document: a short-lived link straight to private storage, then recorded (the website's sendOwnerDoc). */
async function ownerDocument(c: Client, file: UploadFile, p: { vehicle: string; kind: string; ticket?: string }): Promise<Sent> {
  const blob = await fileBlob(file.uri).catch(() => null);
  if (!blob) return { ok: false, code: 'gone', message: 'This photo is no longer on the phone. Take it again.' };
  return sendDocument({
    start: () => c.call('owner.uploadStart', { params: { id: p.vehicle }, body: { kind: p.kind as never, contentType: file.type as never, size: blob.size } }) as never,
    put: async (url, headers) => (await fetch(url.startsWith('/') ? `${API_URL}${url}` : url, { method: 'PUT', headers: { ...headers, 'content-type': file.type }, body: blob }).catch(() => null))?.status ?? null,
    done: (ticket) => c.call('owner.uploadDone', { body: { ticket } }) as never
  }, p);
}
/** The app says who is signed in (app-state.tsx); null while signed out or previewing. */
export function photosAs(c: Client, who: string | null): void { api = c; queue.as(who); }
export const removePhoto = (id: string): void => queue.remove(id);
export const sendWaitingPhotos = (): void => { void queue.run(); };

export const NOT_KEPT = 'The photo could not be kept on this phone. Free some space, then try again.';
type Photo = { job: string; seq: number; shot: string; fields: Record<string, string> };
let taken = 0;
async function held(p: Photo, f: UploadFile) {
  const ext = f.type === 'image/png' ? 'png' : f.type === 'application/pdf' ? 'pdf' : f.type.startsWith('image/') ? 'jpg' : /\.(\w{2,4})$/.exec(f.name)?.[1]?.toLowerCase() ?? 'bin';
  const name = `${p.job.replace(/[^\w-]/g, '-')}-${p.fields.cid ?? p.seq}-${taken++}-${Date.now()}.${ext}`;
  await new File(f.uri).copy(new File(dir(), name));
  // the same key with every try, so a file whose answer was lost is never attached twice
  return { ...p, fields: { once: randomUUID(), ...p.fields }, file: name, type: f.type };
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

/** REQ-1370: one of several files picked for a group: kept at once, sent in the background. False: it could not be kept. */
export async function queueFile(p: Photo, f: UploadFile): Promise<boolean> {
  try { return queue.add({ ...(await held(p, f)), mode: 'photo', many: true }); } catch { return false; }
}
/** A file for a step of the website's (`via`): its place in the form until it has arrived (pathOf). Null: it could not be kept. */
export async function queueFor(group: string, shot: string, f: UploadFile, fields: Record<string, string>): Promise<string | null> {
  const tag = randomUUID();
  return (await queueFile({ job: group, seq: 0, shot, fields: { tag, ...fields } }, f)) ? pathOf(tag) : null;
}
/** A photo taken off a form: it is not sent any more. */
export function unqueue(path: string): void { for (const x of queue.mine().items) if (x.fields.tag && pathOf(x.fields.tag) === path) queue.remove(x.id); }
export const finishWhenSent = (group: string, kind: string, args: object, label?: string): void => queue.finishWhenSent(group, kind, args as Record<string, unknown>, label);
export const retryGroup = (group: string): void => queue.retry(group);
/** While `run` puts a group's files in the queue, its save waits and the form's button too (useGroup `adding`). */
export const picking = <T,>(group: string, run: () => Promise<T>): Promise<T> => queue.hold(group, run);
/** The save that waits for a group now (a screen's own copy may be older). */
export const saveOf = (group: string): Finish | undefined => queue.saveOf(group);
export const dropSave = (group: string): void => queue.dropSave(group);
export const forgetGroup = (group: string): void => queue.forget(group);
/** A group on a screen: its files still on their way, the refused ones, the save that waits and what has arrived. */
export function useGroup(group: string) {
  const q = useJobPhotos(group);
  // a save that found no signal is tried again, though no file of it is still waiting
  const save = queue.saveOf(group);
  const due = !!save && !save.error;
  useEffect(() => { if (!due) return; const t = setInterval(sendWaitingPhotos, 10_000); return () => clearInterval(t); }, [due]);
  const got = queue.arrivedOf(group);
  return { ...q, save, got, /** files are being put in the queue: pressing save now would miss some */ adding: queue.held(group), /** something the form's save has to wait for */ onWay: q.waiting.length + q.refused.length > 0, ready: <T,>(p: T) => withKeys(p, got) };
}
/** Calls back when a group's waiting save went through (the screen that is open says so and reads again). */
export function useSaved(group: string, then: (f: Finish) => void) {
  useSyncExternalStore(queue.on, queue.version, queue.version);
  const n = queue.went(group)?.n ?? 0;
  const was = useRef({ group, n });
  const call = useRef(then); call.current = then;
  useEffect(() => { const w = was.current; was.current = { group, n }; if (w.group === group && n > w.n) call.current(queue.went(group)!.f); }, [group, n]);
}
/** For a screen whose files need no save of their own: calls back with each that arrived, and forgets them once none is left. */
export function useArrivals(group: string, came: (x: Arrived) => void) {
  const q = useGroup(group);
  const seen = useRef(0);
  const then = useRef(came); then.current = came;
  const n = q.got.length;
  useEffect(() => {
    for (const x of q.got.slice(seen.current)) then.current(x);
    seen.current = n;
    if (n && !q.onWay && !q.save) { seen.current = 0; forgetGroup(group); }
  }, [n, q.onWay]); // eslint-disable-line react-hooks/exhaustive-deps
  return q;
}
/** Everything of this person in the queue, for the line on every screen and for lists over several groups. */
export function useQueue() {
  useSyncExternalStore(queue.on, queue.version, queue.version);
  const q = queue.mine();
  const due = q.items.some((x) => !x.error) || q.saves.some((f) => !f.error);
  useEffect(() => { if (!due) return; const t = setInterval(sendWaitingPhotos, 10_000); return () => clearInterval(t); }, [due]);
  return q;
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
