'use client';
import { useEffect, useState } from 'react';
import { Outbox, type Entry, type Result, type Store } from './outbox-core';

// The one upload queue of the site, in the browser: files wait in IndexedDB (a reload or a closed tab loses nothing) and
// go out three at a time while the person carries on. What is kept is only what has not been sent or saved yet. Senders
// and finishers load on demand, so a public page that never uploads pays for none of them.
export { Refused } from './outbox-core';
export type { Job } from './outbox-core';

const DB = 'cc-outbox'; const STORE = 'entries'; const WEEK = 7 * 24 * 3600 * 1000;
type Row = Entry & { tab: string; at: number };

function open(): Promise<IDBDatabase | null> {
  return new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'key' });
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T | undefined> {
  const db = await open(); if (!db) return undefined;
  return new Promise((res) => {
    try {
      const t = db.transaction(STORE, mode); const q = fn(t.objectStore(STORE));
      t.oncomplete = () => res(q ? (q.result as T) : undefined); t.onerror = () => res(undefined); t.onabort = () => res(undefined);
    } catch { res(undefined); }
  });
}

// each open tab holds a lock under its own name, so a second tab never sends what the first is still sending
const tab = Math.random().toString(36).slice(2, 10);
const lockName = (t: string) => `cc-outbox-${t}`;
async function liveTabs(): Promise<Set<string>> {
  try { return new Set(((await navigator.locks.query()).held ?? []).map((l) => l.name ?? '')); } catch { return new Set(); }
}

const store: Store = {
  async all() {
    const rows = (await tx<Row[]>('readonly', (s) => s.getAll())) ?? [];
    const live = await liveTabs();
    const mine: Entry[] = [];
    for (const { tab: owner, at, ...e } of rows) {
      if (live.has(lockName(owner))) continue;
      if (Date.now() - at > WEEK) { await tx('readwrite', (s) => s.delete(e.key)); continue; }
      mine.push(e as Entry);
      await tx('readwrite', (s) => s.put({ ...e, tab, at }));
    }
    return mine;
  },
  async put(e) { await tx('readwrite', (s) => s.put({ ...e, tab, at: Date.now() })); },
  async del(key) { await tx('readwrite', (s) => s.delete(key)); }
};

// whose queue this is: asked of the server (kept 15 s); with no signal, the last answer
let asked = { at: 0, id: '' };
async function who(): Promise<string> {
  if (Date.now() - asked.at < 15_000 && asked.id) return asked.id;
  try {
    const r = await fetch('/api/outbox-who', { credentials: 'same-origin', cache: 'no-store' });
    const id = ((await r.json()) as { id: string }).id;
    asked = { at: Date.now(), id };
    localStorage.setItem('cc-outbox-who', id);
    return id;
  } catch {
    try { return localStorage.getItem('cc-outbox-who') ?? ''; } catch { return ''; }
  }
}

function make(): Outbox {
  const box = new Outbox(store, Date.now, () => typeof navigator === 'undefined' || navigator.onLine !== false, who);
  box.sender('form', async (j) => (await import('./senders')).sendForm(j));
  for (const name of ['evidence', 'claim-item', 'onboarding']) box.sender(name, async (j) => (await import('./senders')).sendAction(j));
  box.sender('owner-doc', async (j) => (await import('./senders')).sendOwnerDoc(j));
  // nothing to save after these: the page on screen is read again when they are all in
  box.finisher('sent', async () => {});
  for (const kind of ['handover', 'owner-handoff', 'returned', 'review', 'accident-media', 'field', 'checkin', 'listing-submit', 'job-photos']) box.finisher(kind, async (args, results, id) => (await import('./finishers')).finish(kind, args, results, id));
  if (typeof window !== 'undefined') {
    try { void navigator.locks.request(lockName(tab), () => new Promise<void>(() => {})); } catch { /* an old browser: one tab */ }
    window.addEventListener('online', () => box.run());
    setInterval(() => { if (box.jobs.length || box.finishes.length) void box.identify().then(() => box.run()); }, 2_000);
  }
  return box;
}

const g = (typeof window !== 'undefined' ? window : {}) as { __ccOutbox?: Outbox };
export const outbox: Outbox = (g.__ccOutbox ??= make());

/** Re-renders on every change of the queue. */
export function useOutbox(): Outbox {
  const [, tick] = useState(0);
  useEffect(() => { const off = outbox.on(() => tick((n) => n + 1)); void outbox.load(); return off; }, []);
  return outbox;
}

/** Puts photos in the queue for a form route: each is made a smaller JPEG on the device when its turn comes. */
export function sendPhotos(group: string, files: File[], url: string, fields: Record<string, string> = {}): void {
  for (const f of files) void outbox.add({ group, name: f.name, blob: f, sender: 'form', args: { url, ...fields } });
}
export type { Result };

/** Puts several files in the queue for a server action, one call each, and reads the page again when all are in. */
export function sendEach(sender: 'evidence' | 'claim-item' | 'onboarding', group: string, files: File[], args: Record<string, string>, label: string): void {
  for (const f of files) void outbox.add({ group, name: f.name, blob: f, sender, args });
  void outbox.finishWhenSent({ group, kind: 'sent', args: null, label, href: window.location.pathname + window.location.search });
}
