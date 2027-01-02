// REQ-1321: the photos of a field job wait on the phone and are sent one at a time; one that could not be sent is tried
// again when the connection is back (and every 10 seconds). The website's queue (web/src/features/field/queue.ts) for the
// phone: a retake replaces the photo of the same shot still waiting, a refusal of the server stops that photo and says why.
// Pure: the files, the clock and the upload are handed in (src/photo-queue.ts), so the unit test runs it in Node.
export interface QueuedPhoto {
  id: string; /** whose photo: sent only while the same person is signed in */ who: string; job: string; seq: number; shot: string; /** add: one more photo of the car, in no set order (REQ-1371); its `cid` field is its own */ mode: 'photo' | 'raw' | 'add';
  /** the photo's file: its name in the queue's folder */ file: string; type: string; fields: Record<string, string>; at: number; state: 'waiting' | 'sending' | 'failed'; error?: string;
}
export type Sent = { ok: true; key: string } | { ok: false; code: string; message: string };
export interface QueueDeps {
  load(): Promise<QueuedPhoto[]>; save(items: QueuedPhoto[]): void; drop(file: string): void;
  send(item: QueuedPhoto): Promise<Sent>; now?: () => number;
}
/** Not the photo's fault: sent again. 'auth' too, once the same person signs in again. */
const AGAIN = new Set(['offline', 'timeout', 'busy', 'error', 'auth', 'expired']);
export const KEEP_DAYS = 14;
/** How long a signature or a checklist answer waits for the signal before the person is told. */
export const WAIT_MS = 120_000;
const GAVE_UP: Sent = { ok: false, code: 'offline', message: 'No signal, so it was not sent. Do it again where there is signal.' };

export function createPhotoQueue(d: QueueDeps) {
  const now = d.now ?? Date.now;
  let items: QueuedPhoto[] = [];
  let version = 0; let who: string | null = null; let loaded: Promise<void> | null = null; let running = false;
  const arrived = new Map<string, string>(); const added = new Map<string, string>();
  const waiters = new Map<string, (r: Sent) => void>();
  const ls = new Set<() => void>();
  const emit = () => { version++; for (const l of ls) l(); };
  // a photo somebody waits for (a signature, a checklist answer) is worth nothing after a restart: only the others are kept
  const keep = () => d.save(items.filter((x) => x.mode !== 'raw').map((x) => ({ ...x, state: 'waiting' as const })));
  const load = () => (loaded ??= d.load().then((old) => {
    const known = new Set(items.map((x) => x.id));
    for (const x of old) {
      if (known.has(x.id)) continue;
      if (now() - x.at > KEEP_DAYS * 86_400_000) d.drop(x.file); else items.push({ ...x, state: 'waiting' });
    }
    keep(); emit();
  }).catch(() => undefined));

  async function run(): Promise<void> {
    await load();
    if (running) return;
    running = true;
    try {
      const tried = new Set<string>();
      for (;;) {
        const x = items.find((i) => i.who === who && !tried.has(i.id) && i.state !== 'sending' && !i.error);
        if (!x) return;
        tried.add(x.id);
        x.state = 'sending'; emit();
        const r = await d.send(x);
        // taken again, or dropped, while it was on its way
        if (!items.includes(x)) continue;
        if (r.ok) {
          items = items.filter((i) => i !== x);
          if (x.mode === 'photo') arrived.set(`${x.job}:${x.shot}:${x.seq}`, r.key);
          if (x.mode === 'add') added.set(r.key, x.job);
          d.drop(x.file); keep(); done(x.id, r); emit();
        } else if (AGAIN.has(r.code)) { x.state = 'failed'; emit(); if (r.code !== 'error') return; }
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
    if (p.mode === 'photo') {
      for (const old of items.filter((x) => x.mode === 'photo' && x.job === p.job && x.shot === p.shot && x.seq === p.seq)) { items = items.filter((x) => x !== old); d.drop(old.file); }
    }
    const x: QueuedPhoto = { ...p, id: `${p.job}-${p.seq}-${now()}-${Math.random().toString(36).slice(2, 7)}`, who, at: now(), state: 'waiting' };
    items = [...items, x];
    keep(); emit();
    return x.id;
  }
  return {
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
    remove(id: string) { const x = items.find((i) => i.id === id); if (x) { leave(x, GAVE_UP); keep(); emit(); } },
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
