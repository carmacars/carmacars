import { money } from '@/lib/format';
import type { CarRow } from '@/lib/types';

// The rows of /compare (REQ-658): the website's table and the app's compare (REQ-844) read the same rows.
export const COMPARE_ROWS: Array<[string, (c: CarRow, l: Record<string, string>) => string]> = [
  ['Price a day', (c) => money(c.daily_rate_cents)],
  ['Weekend rate', (c) => money(c.weekend_rate_cents)],
  ['Weekly rate', (c) => money(c.weekly_rate_cents)],
  ['Deposit', (c) => money(c.deposit_cents)],
  ['Type', (c, l) => c.classes.map((k) => l[k] ?? k).join(', ')],
  ['Seats', (c) => (c.seats ? String(c.seats) : 'n/a')],
  ['Gearbox', (c) => c.transmission ?? 'n/a'],
  ['Kilometres a day', (c) => String(c.km_allowance_per_day)],
  ['Insurance included', (c) => (c.insurance_included ? 'Yes' : 'No')]
];
