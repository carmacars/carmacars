'use client';
import { useEffect } from 'react';
import { afterReset, RESET } from './model';
import { newlyUsed } from './use-counts';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

// r32: the last filters of a list are remembered for this person on this device (a convenience: nothing else depends
// on it). Opening the list with no filter brings them back; Clear (?clear=1) forgets them.
export function RememberFilters({ id, names, kept = [] }: { id: string; names: string[]; /** parameters that come from links (Mine, a lead type): never remembered, BR-454 */ kept?: string[] }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  useEffect(() => {
    const key = `lf:${id}`;
    try {
      if (sp.get('clear') === '1') {
        localStorage.removeItem(key);
        const q = new URLSearchParams(sp.toString());
        q.delete('clear'); for (const n of names) q.delete(n);
        router.replace(q.toString() ? `${path}?${q}` : path, { scroll: false });
        return;
      }
      const reset = sp.get(RESET);
      if (reset) { // the default chip was chosen: forget the remembered choice of that filter, then show the list without the marker
        const left = afterReset(JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string, string> | null, reset);
        if (left) localStorage.setItem(key, JSON.stringify(left)); else localStorage.removeItem(key);
        const q = new URLSearchParams(sp.toString());
        q.delete(RESET);
        router.replace(q.toString() ? `${path}?${q}` : path, { scroll: false });
        return;
      }
      const mine = names.filter((n) => sp.get(n) && !kept.includes(n));
      // REQ-453: count each filter when its value is new on this list (names only), once per change
      try {
        const lk = `lfu:${id}`;
        // a filter remembered from an earlier visit and put back by this component is not a new use
        const last = JSON.parse(sessionStorage.getItem(lk) ?? localStorage.getItem(key) ?? '{}') as Record<string, string>;
        const used = newlyUsed([...names.filter((n) => !kept.includes(n)), 'q'], (n) => sp.get(n), last);
        if (used.length) {
          sessionStorage.setItem(lk, JSON.stringify(Object.fromEntries([...names, 'q'].map((n) => [n, sp.get(n) ?? '']))));
          void fetch('/api/filter-use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ list: id.toLowerCase().replace(/[^a-z0-9_.:-]/g, '-').slice(0, 60), filters: used.map((n) => n.toLowerCase().replace(/[^a-z0-9_.-]/g, '-')) }), keepalive: true }).catch(() => undefined);
        }
      } catch { /* a count never blocks a click */ }
      if (mine.length) {
        localStorage.setItem(key, JSON.stringify(Object.fromEntries(mine.map((n) => [n, sp.get(n)]))));
        return;
      }
      // REQ-1559: a link to one record (an alert's ?task=, ?invoice=) shows that record: a remembered filter would hide it
      if ([...sp.entries()].some(([k, v]) => !names.includes(k) && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v))) return;
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Record<string, string> | null;
      if (saved && Object.keys(saved).length) {
        const q = new URLSearchParams(sp.toString());
        for (const [k, v] of Object.entries(saved)) if (names.includes(k) && !kept.includes(k) && v) q.set(k, v);
        router.replace(`${path}?${q}`, { scroll: false });
      }
    } catch { /* private window or blocked storage: the list works without it */ }
  }, [id, names, kept, path, router, sp]);
  return null;
}
