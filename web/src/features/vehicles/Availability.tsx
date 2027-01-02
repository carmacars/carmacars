'use client';
import { useEffect, useState } from 'react';
import { addDays, torontoInstant, torontoToday } from '@/lib/dates';

// Live availability under each car of a vehicle page's inventory block (migration 0097): one read per page view, for a day
// from tomorrow at 10:00, shared by every card. The page itself stays static and cached.
// REQ-1059 (Dec 14): the read goes to the website's shared copy (/api/availability: one database call a minute for every
// visitor), never straight to the database. A scraper opened about 400 vehicle pages a minute and each view priced every
// car in the database (search_available, 0.7 to 5 s); those calls took the database from the pages' own reads, and 608
// renders failed "the database is busy" in two minutes.
let shared: Promise<Set<string> | null> | null = null;
const availabilityUrl = (p: string, r: string) => `/api/availability?p=${encodeURIComponent(p)}&r=${encodeURIComponent(r)}`;
function freeTomorrow(): Promise<Set<string> | null> {
  if (!shared) {
    const d = addDays(torontoToday(), 1);
    const p = torontoInstant(d, '10:00'), r = torontoInstant(addDays(d, 1), '10:00');
    type Row = { vehicle_id: string };
    shared = fetch(availabilityUrl(p, r)).then(async (x) => { if (!x.ok) throw new Error('busy'); return ((await x.json()) as { data: Row[] }).data; })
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
      {free === null ? <span className="muted">Checking tomorrow…</span> : free ? <span className="vp-avail__free">Available tomorrow</span> : <span className="muted">Booked tomorrow, other dates may be available</span>}
    </p>
  );
}
