// The weekly funnel (REQ-659, migration 5760): the steps from a visit to a booking, week by week, and the biggest drop.
// No imports, so the unit tests run it as it is.

export interface FunnelWeek {
  week_of: string; in_progress: boolean;
  visits: number; pages2: number; car: number; quote: number | null; started: number | null; sent: number; made_booking: number;
  requests: number; offered: number; approved: number; booked: number; lost: number; open: number;
}
export interface FunnelData { weeks: FunnelWeek[]; events_kept_since: string }
export interface Step { key: string; label: string; of: 'visit' | 'request'; get: (w: FunnelWeek) => number | null }

/** The steps in order. A step's share is of the step before it, so a drop names the step that lost people. */
export const STEPS: readonly Step[] = [
  { key: 'visits', label: 'Visits', of: 'visit', get: (w) => w.visits },
  { key: 'car', label: 'Looked at a car', of: 'visit', get: (w) => w.car },
  { key: 'quote', label: 'Saw a price', of: 'visit', get: (w) => w.quote },
  { key: 'started', label: 'Started the request form', of: 'visit', get: (w) => w.started },
  { key: 'sent', label: 'Sent a request', of: 'visit', get: (w) => w.sent },
  { key: 'requests', label: 'Requests received', of: 'request', get: (w) => w.requests },
  { key: 'offered', label: 'Offer sent', of: 'request', get: (w) => w.offered },
  { key: 'approved', label: 'Offer approved', of: 'request', get: (w) => w.approved },
  { key: 'booked', label: 'Booked', of: 'request', get: (w) => w.booked }
];

/** Share of the previous step in the same chain, as a whole percent; null when either figure is missing or the base is 0. */
export function share(prev: number | null | undefined, n: number | null | undefined): number | null {
  if (prev == null || n == null || prev <= 0) return null;
  return Math.round((n / prev) * 100);
}

/** The last `n` finished weeks added up (a week still running is left out so it cannot look like a collapse). */
export function totalOf(weeks: FunnelWeek[], n = 4): FunnelWeek | null {
  const done = weeks.filter((w) => !w.in_progress).slice(0, n);
  if (!done.length) return null;
  const sum = (f: (w: FunnelWeek) => number | null) => (done.some((w) => f(w) == null) ? null : done.reduce((a, w) => a + (f(w) ?? 0), 0));
  return {
    week_of: done[0]!.week_of, in_progress: false,
    visits: sum((w) => w.visits)!, pages2: sum((w) => w.pages2)!, car: sum((w) => w.car)!, quote: sum((w) => w.quote), started: sum((w) => w.started),
    sent: sum((w) => w.sent)!, made_booking: sum((w) => w.made_booking)!, requests: sum((w) => w.requests)!, offered: sum((w) => w.offered)!,
    approved: sum((w) => w.approved)!, booked: sum((w) => w.booked)!, lost: sum((w) => w.lost)!, open: sum((w) => w.open)!
  };
}

/** The step that lost the largest share of the step before it, within each chain (visits, then requests). Needs a base of 20+ so
 *  a tiny number cannot win. Returns null when no step has figures. */
export function biggestDrops(t: FunnelWeek | null): Array<{ chain: 'visit' | 'request'; from: string; to: string; lost: number; pct: number }> {
  if (!t) return [];
  const out: Array<{ chain: 'visit' | 'request'; from: string; to: string; lost: number; pct: number }> = [];
  for (const chain of ['visit', 'request'] as const) {
    const steps = STEPS.filter((s) => s.of === chain).filter((s) => s.get(t) != null);
    let worst: (typeof out)[number] | null = null;
    for (let i = 1; i < steps.length; i++) {
      const a = steps[i - 1]!.get(t)!, b = steps[i]!.get(t)!;
      if (a < 20) continue;
      const pct = Math.round(((a - b) / a) * 100);
      if (!worst || pct > worst.pct) worst = { chain, from: steps[i - 1]!.label, to: steps[i]!.label, lost: a - b, pct };
    }
    if (worst) out.push(worst);
  }
  return out;
}
