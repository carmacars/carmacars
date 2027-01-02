// REQ-1321: the photos of a field job wait on the phone and are sent one at a time; one that could not be sent is tried
// again when the connection is back (and every 10 seconds). The website's queue (web/src/features/field/queue.ts) for the
// phone: a retake replaces the photo of the same shot still waiting, a refusal of the server stops that photo and says why.
// Pure: the files, the clock and the upload are handed in (src/photo-queue.ts), so the unit test runs it in Node.
export interface QueuedPhoto {
  id: string; /** whose photo: sent only while the same person is signed in */ who: string; job: string; seq: number; shot: string; /** add: one more photo of the car, in no set order (REQ-1371); its `cid` field is its own */ mode: 'photo' | 'raw' | 'add';
  /** REQ-1370: one of several of the same shot, so a later one does not take its place */ many?: boolean;
  /** the photo's file: its name in the queue's folder */ file: string; type: string; fields: Record<string, string>; at: number; state: 'waiting' | 'sending' | 'failed'; error?: string;
}
/** `data`: what the server said of it, for the screen; `note`: the save went through, and this is to be read */
export type Sent = { ok: true; key: string; similar?: boolean; watermark?: boolean; data?: unknown; note?: string } | { ok: false; code: string; message: string };
/** REQ-1370: the save that waits for a group's files (the group is the item's `job`): run once they have all arrived. */
export interface Finish { group: string; who: string; kind: string; args: Record<string, unknown>; /** what it is, for the line that shows it on any screen */ label?: string; error?: string; /** it went through: `error` is only something to read */ done?: boolean }
/** One that arrived and carries a `tag` field: what its finish or its screen needs. */
export interface Arrived { group: string; who: string; tag: string; shot: string; seq: number; key: string; similar?: boolean; watermark?: boolean; data?: unknown; at?: number }
export interface Saves { finishes: Finish[]; arrived: Arrived[] }
export interface QueueDeps {
  more?: { load(): Promise<Saves>; save(x: Saves): void; finish(f: Finish, arrived: Arrived[]): Promise<Sent> };
  load(): Promise<QueuedPhoto[]>; save(items: QueuedPhoto[]): void; drop(file: string): void;
  send(item: QueuedPhoto): Promise<Sent>; now?: () => number;
}
/** Not the photo's fault: sent again. 'auth' too, once the same person signs in again. */
const AGAIN = new Set(['offline', 'timeout', 'busy', 'rate_limited', 'error', 'auth', 'expired']);
/** Nothing else would get through now either. After any other of AGAIN the next photo goes: one the server fails on does not hold the rest. */
const STOP = new Set(['offline', 'auth', 'expired']);
export const KEEP_DAYS = 14;
export const TOO_OLD = `A photo waited ${KEEP_DAYS} days and is no longer on this phone. Take it again and save, or press Try again to save without it.`;
/** How long a signature or a checklist answer waits for the signal before the person is told. */
export const WAIT_MS = 120_000;
const GAVE_UP: Sent = { ok: false, code: 'offline', message: 'No signal, so it was not sent. Do it again where there is signal.' };

/** What a group is for, in words: the line on every screen says where a refused file belongs. */
const PLACES: Record<string, string> = { handover: 'Check-in or check-out', pickup: 'Your check-in', checkin: 'The check-in visit', listing: 'The listing photos', accident: 'The accident report', msg: 'Your message',
  'booking-files': 'The booking files', 'fee-evidence': 'The evidence', 'claim-item': 'The claim', 'owner-document': 'The car documents', 'owner-handoff': 'The owner handoff',
  'onboarding-photo': 'The ownership papers', 'onboarding-photo-add': 'The ownership papers', 'old-photos': 'The old photos', permits: 'The registrations' };
export const placeOf = (group: string): string => PLACES[group.split(':')[0]!] ?? 'The job';

export function createPhotoQueue(d: QueueDeps) {
  const now = d.now ?? Date.now;
  let items: QueuedPhoto[] = [];
  let version = 0; let who: string | null = null; let loaded: Promise<void> | null = null; let running = false;
  const arrived = new Map<string, string>(); const added = new Map<string, string>();
  const waiters = new Map<string, (r: Sent) => void>();
  let saves: Saves = { finishes: [], arrived: [] };
  // groups whose files are being put in the queue right now: their save waits until the last one is in
  const holds = new Map<string, number>();
  // the saves that went through while the app is open, for the screen that waits
  const went = new Map<string, { n: number; f: Finish }>();
  const keepSaves = () => d.more?.save(saves);
  const ls = new Set<() => void>();
  const emit = () => { version++; for (const l of ls) l(); };
  // a photo somebody waits for (a signature, a checklist answer) is worth nothing after a restart: only the others are kept
  const keep = () => d.save(items.filter((x) => x.mode !== 'raw').map((x) => ({ ...x, state: 'waiting' as const })));
  const load = () => (loaded ??= Promise.all([d.load(), d.more?.load()]).then(([old, was]) => {
    if (was) saves = { finishes: [...was.finishes.filter((f) => !saves.finishes.some((x) => x.group === f.group)), ...saves.finishes], arrived: [...was.arrived.filter((a) => !a.at || now() - a.at < KEEP_DAYS * 86_400_000), ...saves.arrived] };
    const known = new Set(items.map((x) => x.id));
    for (const x of old) {
      if (known.has(x.id)) continue;
      if (now() - x.at <= KEEP_DAYS * 86_400_000) { items.push({ ...x, state: 'waiting' }); continue; }
      d.drop(x.file);
      // its save never goes without it unless the person says so
      for (const f of saves.finishes) if (f.group === x.job && f.who === x.who) f.error = TOO_OLD;
    }
    keep(); keepSaves(); emit();
  }).catch(() => undefined));

  async function run(): Promise<void> {
    await load();
    if (running) return;
    running = true;
    try {
      const tried = new Set<string>();
      for (;;) {
        const x = items.find((i) => i.who === who && !tried.has(i.id) && i.state !== 'sending' && !i.error);
        if (!x) {
          const f = saves.finishes.find((i) => i.who === who && !i.error && !holds.has(i.group) && !tried.has(`save:${i.group}`) && !items.some((p) => p.who === who && p.job === i.group));
          if (!f || !d.more) return;
          tried.add(`save:${f.group}`);
          const r = await d.more.finish(f, saves.arrived.filter((a) => a.who === f.who && a.group === f.group));
          // replaced while it ran (more files, or pressed again): the newer one stays
          if (r.ok) { if (saves.finishes.includes(f)) { went.set(f.group, { n: (went.get(f.group)?.n ?? 0) + 1, f }); forget(f.group); } if (r.note) saves.finishes = [...saves.finishes, { ...f, error: r.note, done: true }]; } else if (!AGAIN.has(r.code)) f.error = r.message;
          keepSaves(); emit();
          continue;
        }
        tried.add(x.id);
        x.state = 'sending'; emit();
        const r = await d.send(x);
        // taken again, or dropped, while it was on its way
        if (!items.includes(x)) continue;
        if (r.ok) {
          items = items.filter((i) => i !== x);
          if (x.mode === 'photo') arrived.set(`${x.job}:${x.shot}:${x.seq}`, r.key);
          if (x.mode === 'add') added.set(r.key, x.job);
          const tag = x.fields.tag;
          if (tag) {
            saves.arrived = [...saves.arrived.filter((a) => x.many || !(a.group === x.job && a.shot === x.shot && a.seq === x.seq)),
              { group: x.job, who: x.who, tag, shot: x.shot, seq: x.seq, key: r.key, similar: r.similar, watermark: r.watermark, data: r.data, at: now() }];
            keepSaves();
          }
          d.drop(x.file); keep(); done(x.id, r); emit();
        } else if (AGAIN.has(r.code)) { x.state = 'failed'; keep(); emit(); if (STOP.has(r.code)) return; }
        else {
          x.state = 'failed'; x.error = r.message;
          if (x.mode === 'raw') leave(x, r);
          keep(); emit();
        }
      }
    } finally { running = false; }
  }
  const leave = (x: QueuedPhoto, r: Sent) => { items = items.filter((i) => i !== x); d.drop(x.file); done(x.id, r); };
  const done = (id: string, r: Sent) => { waiters.get(id)?.(r); waiters.delete(id); };

  function add(p: Omit<QueuedPhoto, 'id' | 'who' | 'at' | 'state'>): string | null {
    if (!who) return null;
    if (p.mode === 'photo' && !p.many) {
      for (const old of items.filter((x) => x.mode === 'photo' && x.job === p.job && x.shot === p.shot && x.seq === p.seq)) { items = items.filter((x) => x !== old); d.drop(old.file); }
    }
    const x: QueuedPhoto = { ...p, id: `${p.job}-${p.seq}-${now()}-${Math.random().toString(36).slice(2, 7)}`, who, at: now(), state: 'waiting' };
    items = [...items, x];
    keep(); emit();
    return x.id;
  }
  /** A group is done with: its save and what arrived for it. */
  function forget(group: string) {
    saves = { finishes: saves.finishes.filter((f) => !(f.group === group && f.who === who)), arrived: saves.arrived.filter((a) => !(a.group === group && a.who === who)) };
    keepSaves(); emit();
  }
  return {
    forget,
    /** The save is given up; what arrived stays for the form, which is saved again without taking the photos again. */
    dropSave(group: string) { saves.finishes = saves.finishes.filter((f) => !(f.group === group && f.who === who)); keepSaves(); emit(); },
    /** While `run` puts a group's files in the queue, its save waits. */
    async hold<T>(group: string, run_: () => Promise<T>): Promise<T> {
      holds.set(group, (holds.get(group) ?? 0) + 1); emit();
      try { return await run_(); } finally {
        const n = holds.get(group)! - 1;
        if (n) holds.set(group, n); else holds.delete(group);
        emit(); void run();
      }
    },
    held: (group: string) => holds.has(group),
    went: (group: string) => went.get(group),
    /** REQ-1370: the save that waits for a group's files. It replaces any earlier one for the group. */
    finishWhenSent(group: string, kind: string, args: Record<string, unknown>, label?: string) {
      if (!who) return;
      saves.finishes = [...saves.finishes.filter((f) => !(f.group === group && f.who === who)), { group, who, kind, args, label }];
      keepSaves(); emit(); void run();
    },
    saveOf: (group: string) => saves.finishes.find((f) => f.group === group && f.who === who),
    arrivedOf: (group: string) => saves.arrived.filter((a) => a.group === group && a.who === who),
    /** Everything of this person, for the line that shows on any screen and for a list over several groups. */
    mine: () => ({ items: items.filter((x) => x.who === who), saves: saves.finishes.filter((f) => f.who === who), arrived: saves.arrived.filter((a) => a.who === who) }),
    /** What was refused is tried once more (the person asked for it). */
    retry(group: string) {
      for (const x of items) if (x.who === who && x.job === group && x.error) { x.error = undefined; x.state = 'waiting'; }
      for (const f of saves.finishes) if (f.who === who && f.group === group && !f.done) f.error = undefined;
      keep(); keepSaves(); emit(); void run();
    },
    /** Who is signed in; null (signed out, or previewing somebody): nothing is sent. */
    as(id: string | null) {
      // another person: what somebody waited for on a screen that is gone is not sent
      if (id !== who) for (const x of items.filter((i) => i.mode === 'raw')) leave(x, { ok: false, code: 'auth', message: 'Sign in first.' });
      who = id; emit(); if (id) void run();
    },
    run, load,
    /** A photo of a shot: kept, then sent in the background. */
    add(p: Omit<QueuedPhoto, 'id' | 'who' | 'at' | 'state'>): boolean { const kept = add(p) !== null; void run(); return kept; },
    /** A refused photo the person does not want any more. */
    remove(id: string) { const x = items.find((i) => i.id === id); if (x) { leave(x, GAVE_UP); keep(); emit(); void run(); } },
    /** One whose storage key is needed for the next step: answers when it has arrived, or was refused. */
    addAndWait(p: Omit<QueuedPhoto, 'id' | 'who' | 'at' | 'state' | 'mode'>): Promise<Sent> {
      return new Promise((res) => {
        const id = add({ ...p, mode: 'raw' });
        if (!id) { res({ ok: false, code: 'auth', message: 'Sign in first.' }); return; }
        const late = (ms: number) => setTimeout(() => {
          const x = items.find((i) => i.id === id);
          if (!x) return;
          if (x.state === 'sending') { timer = late(5000); return; }
          leave(x, GAVE_UP); emit();
        }, ms);
        let timer = late(WAIT_MS);
        waiters.set(id, (r) => { clearTimeout(timer); res(r); }); void run();
      });
    },
    waiting: (job?: string) => items.filter((x) => x.who === who && (!job || x.job === job)),
    arrived: (job: string, shot: string, seq: number) => arrived.has(`${job}:${shot}:${seq}`),
    /** The keys of the photos in no set order that arrived since the app started. */
    added: (job: string) => [...added].filter(([, j]) => j === job).map(([k]) => k),
    /** The shots of a job that need not be taken again: arrived, on their way, or waiting (not the refused ones). */
    has: (job: string, shot: string, seq: number) => arrived.has(`${job}:${shot}:${seq}`) || items.some((x) => x.who === who && x.mode === 'photo' && x.job === job && x.shot === shot && x.seq === seq && !x.error),
    on(l: () => void) { ls.add(l); return () => { ls.delete(l); }; },
    version: () => version
  };
}
