// REQ-1370: the saves that wait for their files (the website's features/uploads/finishers.ts): each gets what the screen had
// when it was pressed, plus only what arrived. Pure: the call is handed in, so the unit test runs it in Node.
import type { Arrived, Finish, Sent } from './photo-queue.ts';

export type Call = (kind: 'ops' | 'fn' | 'route', action: string, p: Record<string, unknown>, params?: Record<string, string>) => Promise<{ ok: boolean; code?: string; message?: string; data?: unknown }>;
type Answer<T> = { ok: true; data: T } | { ok: false; code?: string; message?: string };
type Answers = Record<string, { photos?: string[] } & Record<string, unknown>>;
/** A photo that is still on its way, where a form keeps the path of one that arrived. */
export const pathOf = (tag: string): string => `tag:${tag}`;
/** What a form sends, each photo that was on its way replaced by the one that arrived. In a list, one that was taken away is
 *  left out; anywhere else (the selfie of a reading) the save must not go without it: null. */
export function withKeys<T>(p: T, arrived: Arrived[]): T | null {
  const keys = new Map(arrived.map((x) => [pathOf(x.tag), x.key]));
  const gone = Symbol('gone');
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.startsWith('tag:') ? keys.get(v) ?? gone : v;
    if (Array.isArray(v)) return v.map(walk).filter((x) => x !== gone);
    if (!v || typeof v !== 'object') return v;
    const out = Object.entries(v).map(([k, x]) => [k, walk(x)] as const);
    return out.some(([, x]) => x === gone) ? gone : Object.fromEntries(out);
  };
  const r = walk(p);
  return r === gone ? null : r as T;
}
export const MISSING = 'A photo this needs did not arrive. Take it again, then save.';
export const SAVING = 'This saves by itself when the photos arrive. Add more after that.';
/** A form that waited: the call its button makes, and its values with the photos still on their way (pathOf). */
export interface FormCall { call: 'ops' | 'fn' | 'route'; action: string; p: Record<string, unknown>; params?: Record<string, string>; /** nothing to save when no file arrived */ any?: boolean }
/** Messages with files: one each, in the order picked, the words with the last. */
export interface FileMessages { side: string; action: string; p: Record<string, unknown>; words: string; anyway?: boolean; files: string[]; once: string; notEmailed: string; held?: boolean }

// what this visit already wrote on a checklist step, so a later save made from an older screen keeps it
const wrote = new Map<string, string[]>();

export async function finishSave(f: Finish, arrived: Arrived[], call: Call): Promise<Sent> {
  const done: Sent = { ok: true, key: '' };
  const no = (r: { code?: string; message?: string }): Sent => ({ ok: false, code: r.code ?? 'refused', message: r.message ?? 'Not saved.' });
  if (f.kind === 'form') {
    const a = f.args as unknown as FormCall;
    if (a.any && !arrived.length) return done;
    const p = withKeys(a.p, arrived);
    if (!p) return { ok: false, code: 'refused', message: MISSING };
    const r = await call(a.call, a.action, p, a.params);
    return r.ok ? done : no(r);
  }
  if (f.kind === 'messages') {
    const a = f.args as unknown as FileMessages;
    const files: Array<{ tag: string; key?: string }> = a.files.flatMap((t) => arrived.filter((x) => x.tag === t));
    if (!files.length && a.words.trim()) files.push({ tag: a.once });
    let unsent = false;
    for (const [i, x] of files.entries()) {
      const last = i === files.length - 1;
      const email = !!a.anyway && last;
      const r = await call('route', 'msg.do', { side: a.side, action: a.action, p: { ...a.p, body: last ? a.words : '', file_id: x.key, ...(a.action === 'reply' ? { email_anyway: email } : {}), once: x.tag } });
      if (!r.ok) return no(r);
      unsent = (r.data as { emailed?: boolean } | undefined)?.emailed === false && (!a.held || email);
    }
    return unsent ? { ...done, note: a.notEmailed } : done;
  }
  if (f.kind === 'accident-media') {
    // the photos and videos of an accident already reported, 20 at a time (the most one call takes). No key: the server skips a
    // file it holds, and a kept answer would leave out the photos added since
    const a = f.args as { number: string; incident: string; files: string[] };
    const media = arrived.filter((x) => a.files.includes(pathOf(x.tag)));
    for (let i = 0; i < media.length; i += 20) {
      const r = await call('route', 'account.accidentMore', { number: a.number, incident: a.incident, media: media.slice(i, i + 20).map((x) => ({ bucket: 'condition-photos', path: x.key })) });
      if (!r.ok) return no(r);
    }
    return done;
  }
  if (f.kind === 'listing-submit') {
    const r = await call('fn', 'cars.listingSubmit', f.args);
    return r.ok ? done : no(r);
  }
  if (f.kind === 'checkin') {
    const a = f.args as { payload: Record<string, unknown> };
    // one photo an angle, the newest
    const by = new Map(arrived.map((x) => [x.tag, { angle: x.tag, bucket: 'condition-photos', path: x.key }]));
    const r = await call('ops', 'checkin_do', { ...a.payload, photos: [...by.values()] });
    return r.ok ? done : no(r);
  }
  if (f.kind === 'job-photos') {
    const a = f.args as { job: string; done: boolean; answers: Answers };
    const steps = new Set<string>();
    for (const x of arrived) {
      const [kind, name] = x.tag.split(':') as [string, string];
      if (kind === 'reshoot') {
        const r = await call('fn', 'sfield.act', { action: 'reshoot_photo', p: { job: a.job, shot: name, bucket: 'condition-photos', path: x.key } });
        if (!r.ok) return no(r);
      } else if (kind === 'step') {
        const k = `${a.job}:${name}`;
        wrote.set(k, [...new Set([...(wrote.get(k) ?? []), x.key])]);
        steps.add(name);
      }
    }
    for (const s of steps) {
      const photos = [...new Set([...(a.answers[s]?.photos ?? []), ...wrote.get(`${a.job}:${s}`)!])];
      const r = await call('fn', 'sfield.act', { action: 'checklist_save', p: { job: a.job, answers: { [s]: { ...a.answers[s], photos } } } });
      if (!r.ok) return no(r);
    }
    if (!a.done) return done;
    const r = await call('fn', 'sfield.act', { action: 'complete_job', p: { job: a.job } });
    return r.ok ? done : no(r);
  }
  return { ok: false, code: 'invalid', message: 'Open the screen and save again.' };
}

/** An owner's document: a link to private storage, the file, then its record. `kept` outlives a try: a file that is stored
 *  but whose record got no answer is only recorded again (the database takes one path once), never stored twice. */
export async function sendDocument(d: { start(): Promise<Answer<{ url: string; headers: Record<string, string>; ticket: string }>>; put(url: string, headers: Record<string, string>): Promise<number | null>; done(ticket: string): Promise<Answer<unknown>> }, kept: { ticket?: string }): Promise<Sent> {
  const no = (r: { code?: string; message?: string }): Sent => ({ ok: false, code: r.code ?? 'refused', message: r.message ?? 'The file did not arrive.' });
  const record = async (ticket: string): Promise<Sent> => { const r = await d.done(ticket); return r.ok ? { ok: true, key: ticket } : no(r); };
  if (kept.ticket) {
    const r = await record(kept.ticket);
    // its link ended, or the file is not there after all: from the start
    if (r.ok || !['expired', 'not_arrived'].includes(r.code)) return r;
    kept.ticket = undefined;
  }
  const slot = await d.start();
  if (!slot.ok) return no(slot);
  const status = await d.put(slot.data.url, slot.data.headers);
  if (status === null) return no({ code: 'offline' });
  if (status >= 400) return no({ code: status === 408 || status === 429 || status >= 500 ? 'busy' : 'refused', message: 'The file could not be stored. Take it again.' });
  kept.ticket = slot.data.ticket;
  return record(slot.data.ticket);
}
