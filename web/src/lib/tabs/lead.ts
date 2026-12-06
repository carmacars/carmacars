// REQ-763 (Dec 4): many staff tabs in one browser. One tab of the browser leads a job that must run once per browser
// (the phone that rings for incoming calls and its presence beat); the other tabs wait. The browser's Web Locks decide
// who leads: the lock is held while the leading tab lives and passes to a waiting tab the moment that tab closes, crashes
// or is discarded. Tabs talk over a BroadcastChannel of the same name. A browser without Web Locks (very old) runs the
// job in every tab, as before. No imports: unit tested in Node (lead.test.ts).

export type LeadMsg = Record<string, unknown> & { t: string };

export interface LocksLike {
  request(name: string, opts: { signal?: AbortSignal }, cb: () => Promise<unknown>): Promise<unknown>;
  query?(): Promise<{ held?: Array<{ name?: string }>; pending?: Array<{ name?: string }> }>;
}
export interface ChannelLike { postMessage(m: unknown): void; close(): void; onmessage: ((e: { data: unknown }) => void) | null }

export interface LeadDeps {
  locks: LocksLike | null | undefined;
  channel: ((name: string) => ChannelLike) | null | undefined;
}

export interface TabLead {
  /** 'lead': this tab runs the job; 'follow': another tab does; 'solo': no Web Locks, every tab runs it. */
  role(): 'lead' | 'follow' | 'solo';
  /** Whether other tabs of this browser wait for the lead (refreshed every few seconds; false when unknown). */
  others(): boolean;
  post(m: LeadMsg): void;
  close(): void;
}

export const OTHERS_EVERY_MS = 10_000;

/** Starts the election. onRole runs once with the first role and again when a waiting tab becomes the lead. */
export function tabLead(name: string, d: LeadDeps, onRole: (r: 'lead' | 'follow' | 'solo') => void, onMsg: (m: LeadMsg) => void): TabLead {
  let role: 'lead' | 'follow' | 'solo' = d.locks ? 'follow' : 'solo';
  let others = false;
  let release: (() => void) | null = null;
  let closed = false;
  let ch: ChannelLike | null = null;
  let closeAbort: (() => void) | null = null;
  try { ch = d.channel ? d.channel(name) : null; } catch { ch = null; }
  // a tab said hello or goodbye: the lead looks again at who waits
  if (ch) ch.onmessage = (e) => {
    const m = e.data as LeadMsg | null;
    if (!m || typeof m.t !== 'string') return;
    if (role === 'lead' && (m.t === 'hello' || m.t === 'gone')) void look();
    onMsg(m);
  };

  const look = async () => {
    try {
      const q = await d.locks?.query?.();
      others = (q?.pending ?? []).some((p) => p.name === name);
    } catch { /* unknown: keep the last answer */ }
  };
  let timer: ReturnType<typeof setInterval> | null = null;

  // the first role is told after the caller holds the returned object
  if (!d.locks) queueMicrotask(() => { if (!closed) onRole('solo'); });
  else {
    queueMicrotask(() => { if (!closed && role === 'follow') onRole('follow'); });
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    void d.locks.request(name, ac ? { signal: ac.signal } : {}, () => new Promise<void>((r) => {
      if (closed) { r(); return; }
      release = r;
      role = 'lead';
      void look();
      timer = setInterval(() => void look(), OTHERS_EVERY_MS);
      onRole('lead');
    })).catch(() => { /* aborted on close */ });
    closeAbort = () => ac?.abort();
  }

  return {
    role: () => role,
    others: () => others,
    post(m) { try { ch?.postMessage(m); } catch { /* closed */ } },
    close() {
      closed = true;
      if (timer) clearInterval(timer);
      release?.(); release = null;
      closeAbort?.();
      try { ch?.close(); } catch { /* closed */ }
      ch = null;
    }
  };
}
