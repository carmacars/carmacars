// The non-refundable discount's week-ahead rule (migration 0241). No imports: Worker and `node --test`.
/** Whether the non-refundable discount may be chosen: the pickup is at least `minDays` days after today (0241). */
export function nonRefAllowed(fromIso: string, todayIso: string, minDays: number | undefined): boolean {
  if (!minDays || !fromIso) return true;
  const d = (Date.parse(`${fromIso}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86_400_000;
  return Number.isFinite(d) && d >= minDays;
}
/** The booking type a request is sent with: an insurance replacement (coverage '5') never takes the non-refundable
 *  discount (REQ-1442), and the discount needs the pickup far enough ahead (0241). */
export function bookingTypeFor(coverage: string, chosen: 'standard' | 'non_refundable', fromIso = '', todayIso = '', minDays?: number): 'standard' | 'non_refundable' {
  return coverage !== '5' && nonRefAllowed(fromIso, todayIso, minDays) ? chosen : 'standard';
}
