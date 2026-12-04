// REQ-763: a stand-in for the browser's Web Locks and BroadcastChannel, shared by the "tabs" of one test. Tests only.
import type { ChannelLike, LocksLike } from './lead.ts';

export function fakeBrowser(): { locks: LocksLike & { query(): Promise<{ held: Array<{ name: string }>; pending: Array<{ name: string }> }> }; channel: (name: string) => ChannelLike } {
  const held = new Map<string, true>();
  const queue = new Map<string, Array<{ run: () => void; signal?: AbortSignal }>>();
  const grant = (name: string) => {
    if (held.has(name)) return;
    const q = queue.get(name) ?? [];
    let next = q.shift();
    while (next && next.signal?.aborted) next = q.shift();
    if (next) next.run();
  };
  const locks = {
    request(name: string, opts: { signal?: AbortSignal }, cb: () => Promise<unknown>) {
      return new Promise<unknown>((resolve, reject) => {
        const run = () => {
          held.set(name, true);
          void cb().then(resolve, reject).finally(() => { held.delete(name); setTimeout(() => grant(name), 0); });
        };
        opts.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        const q = queue.get(name) ?? [];
        q.push({ run, signal: opts.signal });
        queue.set(name, q);
        setTimeout(() => grant(name), 0);
      });
    },
    async query() {
      return { held: [...held.keys()].map((name) => ({ name })),
        pending: [...queue.entries()].flatMap(([name, q]) => q.filter((x) => !x.signal?.aborted).map(() => ({ name }))) };
    }
  };
  const members = new Map<string, Set<ChannelLike>>();
  const channel = (name: string): ChannelLike => {
    const set = members.get(name) ?? new Set();
    members.set(name, set);
    const me: ChannelLike = {
      onmessage: null,
      postMessage(m) { for (const o of set) if (o !== me) setTimeout(() => o.onmessage?.({ data: structuredClone(m) }), 0); },
      close() { set.delete(me); }
    };
    set.add(me);
    return me;
  };
  return { locks, channel };
}
