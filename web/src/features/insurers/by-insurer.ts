// REQ-577 (Dec 3, the owner: "what they've historically paid us, adjuster by adjuster and company by company"): the
// company overview of Admin > Insurers, from the billed rows by insurer and class (insurer_rate_sheet, 0234).
export type BilledRow = { insurer_id: string; insurer: string; bookings: number; days: number; average_rate_cents: number | null; billed_cents: number; paid_cents?: number; outstanding_cents: number };
// REQ-577: the insurer rows of the billed list added up (the average rate weighted by the days that had a rate)
export type ByInsurer = Record<string, unknown> & { insurer_id: string; insurer: string; bookings: number; days: number; average_rate_cents: number | null; billed_cents: number; paid_cents: number; outstanding_cents: number };
export function byInsurer(rows: BilledRow[]): ByInsurer[] {
  const m = new Map<string, ByInsurer & { rated_days: number; rate_sum: number }>();
  for (const r of rows) {
    const g = m.get(r.insurer_id) ?? { insurer_id: r.insurer_id, insurer: r.insurer, bookings: 0, days: 0, average_rate_cents: null, billed_cents: 0, paid_cents: 0, outstanding_cents: 0, rated_days: 0, rate_sum: 0 };
    g.bookings += r.bookings; g.days += r.days; g.billed_cents += r.billed_cents; g.paid_cents += r.paid_cents ?? 0; g.outstanding_cents += r.outstanding_cents;
    if (r.average_rate_cents != null && r.days > 0) { g.rated_days += r.days; g.rate_sum += r.average_rate_cents * r.days; }
    m.set(r.insurer_id, g);
  }
  return [...m.values()].map(({ rated_days, rate_sum, ...g }) => ({ ...g, average_rate_cents: rated_days > 0 ? Math.round(rate_sum / rated_days) : null }))
    .sort((a, b) => b.billed_cents - a.billed_cents);
}
