// REQ-1370: the saves that wait for their files (the website's features/uploads/finishers.ts): each gets what the screen had
// when it was pressed, plus only what arrived. Pure: the call is handed in, so the unit test runs it in Node.
import type { Arrived, Finish, Sent } from './photo-queue.ts';

export type Call = (kind: 'ops' | 'fn', action: string, p: Record<string, unknown>) => Promise<{ ok: boolean; code?: string; message?: string }>;
type Answers = Record<string, { photos?: string[] } & Record<string, unknown>>;
// what this visit already wrote on a checklist step, so a later save made from an older screen keeps it
const wrote = new Map<string, string[]>();

export async function finishSave(f: Finish, arrived: Arrived[], call: Call): Promise<Sent> {
  const done: Sent = { ok: true, key: '' };
  const no = (r: { code?: string; message?: string }): Sent => ({ ok: false, code: r.code ?? 'error', message: r.message ?? 'Not saved.' });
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
