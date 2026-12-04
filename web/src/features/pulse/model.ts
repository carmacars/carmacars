// The visitor pulse (migration 5680, REQ-677): what app.visitor_pulse returns. Anonymous: cities and counts only.
export interface PulsePlace { lat: number; lng: number; city: string | null; n: number; live: number }
export interface Pulse {
  /** purple dots: rentals confirmed in 24 hours, at the renter's city */ orders: Array<{ lat: number; lng: number; city: string | null }>; hq: { lat: number; lng: number } | null;
  requests_today: number; bookings_today: number;
  at: string; live_now: number; today: number; yesterday: number; this_week: number; last_week: number;
  days: Array<{ day: string; n: number }>; weeks: Array<{ week_of: string; n: number }>; places: PulsePlace[]; note: string;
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
