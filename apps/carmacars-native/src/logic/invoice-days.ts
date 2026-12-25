// One Days for every line a day (REQ-1207): the rule of web/src/features/insurance/InvoiceEditor.tsx.
import { lineAmount } from '../../../../web/src/features/insurance/model.ts';
export interface DayRow { description: string; quantity: string; rate: string; amount: string; taxable: boolean }

/** The lines with the days changed from `was` to `now`: a line with other days or a quantity keeps its own. */
export function setLineDays(rows: DayRow[], was: string, now: string): DayRow[] {
  const n = now.trim() ? Number(now) : NaN;
  if (!was.trim() || !Number.isFinite(n)) return rows;
  return rows.map((r) => {
    if (r.quantity.trim() !== was.trim()) return r;
    const rate = r.rate.replace(/[$,\s]/g, '');
    const a = rate ? lineAmount({ quantity: n, rate_cents: Math.round(Number(rate) * 100) }) : NaN;
    return { ...r, quantity: now, ...(Number.isFinite(a) ? { amount: (a / 100).toFixed(2) } : {}) };
  });
}
/** A fee from the list as a new line: a fee a day takes the invoice's days. */
export const feeRow = (o: { label: string; per_day: boolean }, days: string): DayRow => ({ description: o.label, quantity: o.per_day && days.trim() ? days : '', rate: '', amount: '', taxable: true });
