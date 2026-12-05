import { PERSON_PURPOSES } from './purposes.ts';

// REQ-732: the server's own model is the only AI of the site. It runs on CPU, so it answers one request at a time and may
// take minutes. This queue lets many callers share it: a person's request (chat, staff, a screen waiting) always goes before
// background work, each lane runs `concurrency` calls at once, and a breaker stops a dead container from making every call
// wait for its own timeout. Pure: time is passed in. In process, which is how the website runs on the server.
export type Priority = 'person' | 'background';
export const priorityOf = (purpose: string): Priority => (PERSON_PURPOSES.has(purpose) ? 'person' : 'background');

type Res = { ok: boolean; reason?: string };

export interface LaneOptions { concurrency?: number; breakAfter?: number; breakMs?: number; now?: () => number }

export interface Lane {
  run<R extends Res>(priority: Priority, call: () => Promise<R>, down: (message: string) => R): Promise<R>;
  /** For Settings and tests: calls running, waiting, and whether the breaker is open. */
  state(): { running: number; waiting: number; open: boolean };
}

export function createLane(o: LaneOptions = {}): Lane {
  const max = Math.max(1, o.concurrency ?? 1), breakAfter = o.breakAfter ?? 3, breakMs = o.breakMs ?? 60_000, now = o.now ?? Date.now;
  let running = 0, fails = 0, openUntil = 0;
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
    async run(priority, call, down) {
      if (now() < openUntil) return down('The server\'s local model is not answering; the site tries it again shortly');
      await new Promise<void>((go) => { waiting[priority].push(go); next(); });
      try {
        // the breaker may have opened while this call waited; after it closes, one failed call opens it again at once
        if (now() < openUntil) return down('The server\'s local model is not answering; the site tries it again shortly');
        if (openUntil) fails = breakAfter - 1;
        const r = await call();
        // only "not reachable" counts: a slow model is a timeout, which is an answer, not an outage
        if (!r.ok && r.reason === 'unavailable') { if (++fails >= breakAfter) { openUntil = now() + breakMs; fails = 0; } }
        else { fails = 0; openUntil = 0; }
        return r;
      } finally { running--; next(); }
    }
  };
}
