// The visitor pulse (migration 5680, REQ-677): what app.visitor_pulse returns. Anonymous: cities and counts only.
export interface PulsePlace { lat: number; lng: number; city: string | null; n: number; live: number }
export type EventKind = 'lead' | 'request' | 'booking';
/** Anonymous: what happened, when, and a city. */
export interface PulseEvent { kind: EventKind; at: string; city: string | null; lat: number | null; lng: number | null }
export const KIND: Record<EventKind, { label: string; plural: string; colour: string }> = {
  lead: { label: 'New lead', plural: 'Leads', colour: '#fbbf24' },
  request: { label: 'New request', plural: 'Requests', colour: '#a78bfa' },
  booking: { label: 'New booking', plural: 'Bookings', colour: '#34d399' }
};

/** "just now", "5 min ago", "3 h ago" (the list's times). */
export function ago(at: string, now: number): string {
  const m = Math.max(0, Math.floor((now - Date.parse(at)) / 60_000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}

export interface Pulse {
  /** green dots: rentals confirmed in 24 hours, at the renter's city */ orders: Array<{ lat: number; lng: number; city: string | null }>; hq: { lat: number; lng: number } | null;
  requests_today: number; bookings_today: number;
  at: string; live_now: number; today: number; yesterday: number | null; this_week: number; last_week: number | null;
  /** null: before the oldest kept visit (unknown, not zero) */ days: Array<{ day: string; n: number | null }>; weeks: Array<{ week_of: string; n: number | null }>;
  events: PulseEvent[]; places: PulsePlace[]; note: string;
}

/** "+12%" or "-5%" against the earlier figure; null when there is nothing to compare. */
export function change(now: number, before: number): string | null {
  if (!(before > 0)) return null;
  const p = Math.round(((now - before) / before) * 100);
  return `${p > 0 ? '+' : ''}${p}%`;
}

/** Bar heights in percent of the tallest (at least 4 for a day with visitors, 0 for none). */
export function bars(values: number[]): number[] {
  const max = Math.max(1, ...values);
  return values.map((v) => (v <= 0 ? 0 : Math.max(4, Math.round((v / max) * 100))));
}

/** The busiest cities, most visitors first (Shopify's "Top locations"). */
export function topLocations(places: PulsePlace[], max = 5): Array<{ city: string; n: number }> {
  const by = new Map<string, number>();
  for (const p of places) if (p.city) by.set(p.city, (by.get(p.city) ?? 0) + p.n);
  return [...by].map(([city, n]) => ({ city, n })).sort((a, b) => b.n - a.n || a.city.localeCompare(b.city)).slice(0, max);
}
