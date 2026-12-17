import { PERSON_PURPOSES } from './purposes.ts';

// REQ-732: the server's own model is the only AI of the site. It runs on CPU, so it answers one request at a time and may
// take minutes. This queue lets many callers share it: a person's request (chat, staff, a screen waiting) always goes before
// background work, each lane runs `concurrency` calls at once, and a breaker stops a dead container from making every call
// wait for its own timeout. Pure: time is passed in. In process, which is how the website runs on the server.
export type Priority = 'person' | 'background';
export const priorityOf = (purpose: string): Priority => (PERSON_PURPOSES.has(purpose) ? 'person' : 'background');

type Res = { ok: boolean; reason?: string };

export interface LaneOptions {
  concurrency?: number; breakAfter?: number; breakMs?: number; now?: () => number;
  /** Background calls of one kind (the `key` of run) that time out this many times in a row are skipped for a while. */
  timeoutsAfter?: number; backoffMs?: number; backoffMaxMs?: number;
  /** false: a person waits for a free slot instead of aborting background calls (a paid API bills an aborted call twice) */
  preempt?: boolean;
  /** what the lane serves, in its wait messages */
  label?: string;
}

export interface Lane {
  /** `key` names the kind of call (model and text or image): background calls of a kind that keep timing out are skipped
   *  with the backoff (10 min, doubling to 2 h, one success clears it), so a model too slow for photos stops burning the CPU
   *  for 90 s a photo (Dec 6: 3,353 photo_sort timeouts in 96 h). A person's call is never skipped. A person's call that finds
   *  every slot busy aborts the running background calls (their `signal`; a visitor must not wait minutes behind a photo): each
   *  aborted call goes back to the front of the background line and starts again (at most MAX_PREEMPTS times each). */
  run<R extends Res>(priority: Priority, call: (signal?: AbortSignal) => Promise<R>, down: (message: string) => R, key?: string): Promise<R>;
  /** For Settings and tests: calls running, waiting, and whether the breaker is open. */
  state(): { running: number; waiting: number; open: boolean };
}

export const MAX_PREEMPTS = 3;

export function createLane(o: LaneOptions = {}): Lane {
  const max = Math.max(1, o.concurrency ?? 1), breakAfter = o.breakAfter ?? 3, breakMs = o.breakMs ?? 60_000, now = o.now ?? Date.now;
  const timeoutsAfter = o.timeoutsAfter ?? 3, backoffMs = o.backoffMs ?? 600_000, backoffMaxMs = o.backoffMaxMs ?? 7_200_000;
  const preempt = o.preempt ?? true, label = o.label ?? 'The server\'s local model';
  const slow = new Map<string, { n: number; until: number; wait: number }>();
  let running = 0, fails = 0, openUntil = 0;
  const bg = new Set<{ ctl: AbortController; n: number; cut: boolean }>();
  const waiting: Record<Priority, Array<() => void>> = { person: [], background: [] };
  const next = () => {
    while (running < max) {
      const go = waiting.person.shift() ?? waiting.background.shift();
      if (!go) return;
      running++; go();
    }
  };
  return {
    state: () => ({ running, waiting: waiting.person.length + waiting.background.length, open: now() < openUntil }),
    async run(priority, call, down, key) {
      const k = key && priority === 'background' ? key : null;
      const sk = k ? slow.get(k) : undefined;
      if (sk && now() < sk.until) return down(`${label} timed out on the last ${sk.n} calls of this kind; the site tries again at ${new Date(sk.until).toISOString().slice(11, 16)} UTC`);
      if (now() < openUntil) return down(`${label} is not answering; the site tries it again shortly`);
      const me = { ctl: new AbortController(), n: 0, cut: false };
      for (;;) {
        if (preempt && priority === 'person' && running >= max) for (const b of bg) if (b.n < MAX_PREEMPTS) { b.cut = true; b.ctl.abort(); }
        await new Promise<void>((go) => { if (me.n && priority === 'background') waiting.background.unshift(go); else waiting[priority].push(go); next(); });
        me.ctl = new AbortController(); me.cut = false;
        if (priority === 'background') bg.add(me);
        try {
          // the breaker may have opened while this call waited; after it closes, one failed call opens it again at once
          if (now() < openUntil) return down(`${label} is not answering; the site tries it again shortly`);
          if (openUntil) fails = breakAfter - 1;
          const r = await call(me.ctl.signal);
          if (me.cut && !r.ok) { me.n++; continue; } // made way for a person: start again after them, not counted as a failure
          if (k) {
            const cur = slow.get(k) ?? { n: 0, until: 0, wait: 0 };
            if (!r.ok && r.reason === 'timeout') { cur.n++; if (cur.n >= timeoutsAfter) { cur.wait = Math.min(backoffMaxMs, cur.wait ? cur.wait * 2 : backoffMs); cur.until = now() + cur.wait; } slow.set(k, cur); }
            else if (r.ok) slow.delete(k);
          }
          // only "not reachable" counts: a slow model is a timeout, which is an answer, not an outage
          if (!r.ok && r.reason === 'unavailable') { if (++fails >= breakAfter) { openUntil = now() + breakMs; fails = 0; } }
          else { fails = 0; openUntil = 0; }
          return r;
        } finally { bg.delete(me); running--; next(); }
      }
    }
  };
}
