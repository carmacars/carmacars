'use client';
import { useEffect, useMemo, useState } from 'react';
import type { CarFacts } from './model';
import { isWords, wordFacts } from './typed';

// The staff facts of every car (REQ-1078) and the car of a list's row (REQ-1356), read once and kept for the page.
export type CarIndex = ReadonlyMap<string, CarFacts>;
let loaded: Promise<CarIndex> | null = null;
export function loadIndex(): Promise<CarIndex> {
  loaded ??= fetch('/api/staff/car-index', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((j: { cars?: CarFacts[] }) => new Map((j.cars ?? []).map((c) => [c.id, c] as const))).catch(() => { loaded = null; return new Map<string, CarFacts>(); });
  return loaded;
}

// refs already asked for: the car's id, or null when the record names no car. Lists drawn together share one request.
const known = new Map<string, string | null>();
let waiting: Set<string> | null = null;
let asked: Promise<void> = Promise.resolve();
function ask(refs: string[]): Promise<void> {
  if (!waiting) {
    const batch = new Set<string>();
    waiting = batch;
    asked = Promise.resolve().then(async () => {
      waiting = null;
      const all = [...batch];
      // read with GET, a hundred to an address: a POST counts as a change and is refused while an Admin views as a person
      await Promise.all(Array.from({ length: Math.ceil(all.length / 100) }, async (_, n) => {
        const part = all.slice(n * 100, n * 100 + 100);
        const r = await fetch(`/api/staff/car-index?refs=${part.map(encodeURIComponent).join()}`, { credentials: 'same-origin' }).catch(() => null);
        if (!r?.ok) return; // asked again when the list is next drawn
        const cars = ((await r.json()) as { cars: Record<string, string> }).cars;
        for (const x of part) known.set(x, cars[x] ?? null);
      }));
    });
  }
  refs.forEach((x) => waiting!.add(x));
  return asked;
}

/** The facts of the car of each row, in the rows' order; null until they are read. */
export function useCarFacts(refs: ReadonlyArray<string | null> | null): Array<CarFacts | undefined> | null {
  const key = refs ? refs.join('\n') : '';
  const [read, setRead] = useState<{ key: string; index: CarIndex } | null>(null);
  useEffect(() => {
    if (!key.trim()) return;
    let on = true;
    void loadIndex().then(async (index) => {
      const open = [...new Set(key.split('\n'))].filter((r) => r && !isWords(r) && !index.has(r) && !known.has(r));
      if (open.length && index.size) await ask(open);
      if (on) setRead({ key, index });
    });
    return () => { on = false; };
  }, [key]);
  return useMemo(() => (read && read.key === key ? key.split('\n').map((r) => (isWords(r) ? wordFacts(r, read.index) : read.index.get(r) ?? read.index.get(known.get(r) ?? ''))) : null), [read, key]);
}
