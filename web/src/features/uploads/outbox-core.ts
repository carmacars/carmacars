// REQ (Dec 25): many photos at once, sent in the background. The engine behind every photo upload: a queue of files
// ("jobs") and of the saves that wait for them ("finishes"). The person goes on to the next step at once; a finish runs
// only when every file of its group has arrived, with only what arrived, so nothing is ever saved as having a photo that
// never got there. No browser or React code here (outbox.ts wires it to IndexedDB); tested in outbox.test.ts.

export type Result = Record<string, unknown>;
export interface Job {
  id: string; group: string; name: string; blob: Blob;
  /** which sender takes it, and what that sender needs */
  sender: string; args: Record<string, string>;
  state: 'waiting' | 'sending' | 'done' | 'failed';
  /** whose it is: nothing is sent or shown under anyone else's sign-in */
  user: string;
  /** a refused file stays failed until the person retries or removes it; a lost connection retries by itself */
  retry: boolean; tries: number; after: number; error?: string; result?: Result;
}
export interface Finish {
  /** the same on every try, so a save whose answer was lost is not made twice */
  id: string; user: string;
  group: string; kind: string; args: unknown;
  /** "Check-in CC-10001", and the page to go back to */
  label: string; href: string;
  state: 'waiting' | 'running' | 'failed'; retry: boolean; tries: number; after: number; error?: string;
}
export type Entry = (Job & { key: string }) | (Finish & { key: string });
export interface Store { all(): Promise<Entry[]>; put(e: Entry): Promise<void>; del(key: string): Promise<void> }

/** Thrown by a sender or a finisher when the server said no: trying again would get the same answer. */
export class Refused extends Error {}
export type Sender = (job: Job) => Promise<Result>;
export type Finisher = (args: unknown, results: Result[], id: string) => Promise<void>;

const PARALLEL = 3;
export const backoff = (tries: number): number => Math.min(60_000, 2_000 * 2 ** Math.max(0, tries - 1));
const jobKey = (id: string) => `job:${id}`;
const finishKey = (group: string) => `finish:${group}`;
const newId = (at: number) => `${at.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export class Outbox {
  jobs: Job[] = [];
  finishes: Finish[] = [];
  private senders = new Map<string, Sender>();
  private finishers = new Map<string, Finisher>();
  private listeners = new Set<() => void>();
  private loading: Promise<void> | null = null;
  private active = 0;
  private running = new Set<string>();
  /** who is signed in, '' until known */
  private me = '';
  private who: () => Promise<string>;
  private store: Store; private now: () => number; private online: () => boolean;
  constructor(store: Store, now: () => number = Date.now, online: () => boolean = () => true, who: () => Promise<string> = async () => 'u') {
    this.store = store; this.now = now; this.online = online; this.who = who;
  }

  sender(name: string, fn: Sender): void { this.senders.set(name, fn); }
  finisher(kind: string, fn: Finisher): void { this.finishers.set(kind, fn); }
  on(l: () => void): () => void { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit(): void { for (const l of this.listeners) l(); }

  /** Asks who is signed in; what was just added here becomes theirs. */
  async identify(): Promise<void> {
    const id = await this.who().catch(() => '');
    if (!id) return;
    const changed = id !== this.me;
    this.me = id;
    for (const x of [...this.jobs, ...this.finishes]) if (!x.user) x.user = id;
    if (changed) this.emit();
  }
  private mine(x: Job | Finish): boolean { return !x.user || x.user === this.me; }

  /** What an earlier visit left joins the queue (a reload or a closed tab loses nothing). */
  load(): Promise<void> {
    return (this.loading ??= (async () => {
      await this.identify();
      for (const e of await this.store.all()) {
        const { key, ...rest } = e;
        if (key.startsWith('job:')) {
          const j = rest as Job;
          if (!this.jobs.some((x) => x.id === j.id)) this.jobs.push({ ...j, state: j.state === 'sending' ? 'waiting' : j.state });
        } else {
          const f = rest as Finish;
          if (!this.finishes.some((x) => x.group === f.group)) this.finishes.push({ ...f, state: f.state === 'running' ? 'waiting' : f.state });
        }
      }
      this.emit(); this.run();
    })());
  }

  async add(i: { group: string; name: string; blob: Blob; sender: string; args: Record<string, string> }): Promise<string> {
    const id = newId(this.now());
    const job: Job = { ...i, id, user: this.me, state: 'waiting', retry: true, tries: 0, after: 0 };
    this.jobs.push(job);
    this.emit();
    await this.identify();
    await this.store.put({ ...job, key: jobKey(id) });
    this.run();
    return id;
  }

  /** The save that waits for a group's files. It replaces any earlier one for the group. */
  async finishWhenSent(i: { group: string; kind: string; args: unknown; label: string; href: string }): Promise<void> {
    const f: Finish = { ...i, id: newId(this.now()), user: this.me, state: 'waiting', retry: true, tries: 0, after: 0 };
    this.finishes = [...this.finishes.filter((x) => x.group !== i.group), f];
    this.emit();
    await this.identify();
    await this.store.put({ ...f, key: finishKey(f.group) });
    this.run();
  }

  group(group: string): Job[] { return this.jobs.filter((j) => j.group === group && this.mine(j)); }
  waiting(group: string): Finish | undefined { return this.finishes.find((f) => f.group === group && this.mine(f)); }
  /** this person's, for the line at the bottom */
  own(): { jobs: Job[]; finishes: Finish[] } { return { jobs: this.jobs.filter((j) => this.mine(j)), finishes: this.finishes.filter((f) => this.mine(f)) }; }
  results(group: string): Result[] { return this.group(group).flatMap((j) => (j.state === 'done' && j.result ? [j.result] : [])); }
  unsent(group: string): number { return this.group(group).filter((j) => j.state !== 'done').length; }

  async remove(id: string): Promise<void> {
    this.jobs = this.jobs.filter((j) => j.id !== id);
    this.emit();
    await this.store.del(jobKey(id));
    this.run();
  }

  /** The form that owns a group is done with it (saved, or thrown away). */
  async clear(group: string): Promise<void> {
    const gone = this.group(group);
    const had = this.finishes.some((f) => f.group === group);
    this.jobs = this.jobs.filter((j) => j.group !== group);
    this.finishes = this.finishes.filter((f) => f.group !== group);
    this.emit();
    for (const j of gone) await this.store.del(jobKey(j.id));
    if (had) await this.store.del(finishKey(group));
  }

  retry(group?: string): void {
    for (const x of [...this.jobs, ...this.finishes]) {
      if (x.state === 'failed' && this.mine(x) && (group === undefined || x.group === group)) { x.state = 'waiting'; x.after = 0; x.error = undefined; }
    }
    this.emit(); this.run();
  }

  private due(x: Job | Finish): boolean {
    return !!x.user && x.user === this.me && (x.state === 'waiting' || (x.state === 'failed' && x.retry)) && x.after <= this.now();
  }

  /** Starts whatever can start. Safe to call at any time (a timer and the "online" event both do). */
  run(): void {
    if (!this.online() || !this.me) return;
    for (const j of this.jobs) {
      if (this.active >= PARALLEL) break;
      // 'serial': the server files each by what is already there (a listing's angles), so a group's go one at a time
      if (j.args.serial && this.jobs.some((x) => x !== j && x.group === j.group && x.state === 'sending')) continue;
      if (this.due(j) && this.senders.has(j.sender)) void this.send(j);
    }
    for (const f of this.finishes) {
      if (this.due(f) && !this.running.has(f.group) && this.finishers.has(f.kind) && this.unsent(f.group) === 0) void this.finish(f);
    }
  }

  private fail(x: Job | Finish, e: unknown): void {
    x.state = 'failed'; x.tries += 1; x.retry = !(e instanceof Refused); x.after = this.now() + backoff(x.tries);
    x.error = e instanceof Refused ? e.message : 'No connection: it will be sent again.';
  }

  private async send(j: Job): Promise<void> {
    this.active += 1; j.state = 'sending'; this.emit();
    await this.identify();
    if (j.user !== this.me) j.state = 'waiting';
    else {
      try { j.result = await this.senders.get(j.sender)!(j); j.state = 'done'; j.error = undefined; } catch (e) { this.fail(j, e); }
    }
    this.active -= 1;
    // removed while it was on its way: it stays removed
    if (this.jobs.includes(j)) await this.store.put({ ...j, key: jobKey(j.id) });
    this.emit(); this.run();
  }

  private async finish(f: Finish): Promise<void> {
    this.running.add(f.group); f.state = 'running'; this.emit();
    await this.identify();
    if (f.user !== this.me) f.state = 'waiting';
    else {
      // only what this save was given goes: files picked and a save pressed while it ran stay for the next one
      const used = this.group(f.group).filter((j) => j.state === 'done');
      try {
        await this.finishers.get(f.kind)!(f.args, used.flatMap((j) => (j.result ? [j.result] : [])), f.id);
        this.jobs = this.jobs.filter((j) => !used.includes(j));
        const current = this.finishes.includes(f);
        if (current) this.finishes = this.finishes.filter((x) => x !== f);
        for (const j of used) await this.store.del(jobKey(j.id));
        if (current) await this.store.del(finishKey(f.group));
      } catch (e) {
        this.fail(f, e);
        if (this.finishes.includes(f)) await this.store.put({ ...f, key: finishKey(f.group) });
      }
    }
    this.running.delete(f.group);
    this.emit(); this.run();
  }
}
