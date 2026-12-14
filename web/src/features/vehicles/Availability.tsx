'use client';
import { useEffect, useState } from 'react';
import { browserRpc } from '@/lib/browser-rpc';
import { addDays, torontoInstant, torontoToday } from '@/lib/dates';

// Live availability under each car of a vehicle page's inventory block (migration 0097): one public.search_available
// call per page view, for a day from tomorrow at 10:00, shared by every card. The page itself stays static and cached.
let shared: Promise<Set<string> | null> | null = null;
function freeTomorrow(): Promise<Set<string> | null> {
  if (!shared) {
    const d = addDays(torontoToday(), 1);
    const p = torontoInstant(d, '10:00'), r = torontoInstant(addDays(d, 1), '10:00');
    type Row = { vehicle_id: string };
    // REQ-899: when the browser's own read fails, the website's shared read (/api/availability) answers
    const viaSite = () => fetch(`/api/availability?p=${encodeURIComponent(p)}&r=${encodeURIComponent(r)}`).then(async (x) => { if (!x.ok) throw new Error('busy'); return ((await x.json()) as { data: Row[] }).data; });
    shared = browserRpc<Row[]>('search_available', { p_pickup: p, p_return: r, p_filters: {} }).catch(viaSite)
      .then((rows) => new Set(rows.map((x) => x.vehicle_id))).catch(() => null);
  }
  return shared;
}

export function Availability({ id }: { id: string }) {
  const [free, setFree] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    void freeTomorrow().then((s) => { if (live && s) setFree(s.has(id)); });
    return () => { live = false; };
  }, [id]);
  return (
    <p className="vp-avail small" data-testid="vp-availability" aria-live="polite">
      {free === null ? <span className="muted">Checking tomorrow…</span> : free ? <span className="vp-avail__free">Free tomorrow</span> : <span className="muted">Booked tomorrow, other dates may be free</span>}
    </p>
  );
}
