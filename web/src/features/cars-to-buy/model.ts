// REQ-858: which cars to buy next. app.cars_to_buy (6330) returns the counts per make and model; the ranking is here.

export type CarTypeRow = { make: string; model: string; class: string; cars: number; views: number; requests: number; offers: number; bookings: number; calls: number; messages: number; emails: number; leads: number; days: number };
export interface CarsToBuyData { days: number; since: string; rows: CarTypeRow[] }
export type Verdict = 'buy' | 'hold' | 'pass' | 'few';

/** Points per signal: a booking says more than a view. */
export const WEIGHTS = { views: 1, requests: 8, offers: 10, bookings: 15, calls: 6, messages: 4, emails: 4, leads: 8 } as const;
export const BUY_UTILISATION = 0.7;
export const PASS_UTILISATION = 0.3;
export const BUY_RATIO = 1.5;
export const PASS_RATIO = 0.5;
/** A type with less demand than this has too little data to judge. */
export const MIN_DEMAND = 20;

export type Ranked = CarTypeRow & { demand: number; perCar: number; utilisation: number; verdict: Verdict; reason: string };

export const demandOf = (r: CarTypeRow): number =>
  (Object.keys(WEIGHTS) as Array<keyof typeof WEIGHTS>).reduce((s, k) => s + r[k] * WEIGHTS[k], 0);

function judge(perCar: number, avg: number, util: number, demand: number): { verdict: Verdict; reason: string } {
  if (demand < MIN_DEMAND) return { verdict: 'few', reason: 'Too little demand to judge' };
  if (util >= BUY_UTILISATION && perCar >= avg) return { verdict: 'buy', reason: `Rented ${Math.round(util * 100)}% of days and demand per car is at or above average` };
  // views with almost no rentals point to price or photos, not a missing car
  if (avg > 0 && perCar >= avg * BUY_RATIO && util >= PASS_UTILISATION) return { verdict: 'buy', reason: `Demand per car is ${(perCar / avg).toFixed(1)} times the fleet average` };
  if (util < PASS_UTILISATION && (avg === 0 || perCar < avg * PASS_RATIO)) return { verdict: 'pass', reason: 'Low demand per car and cars sit idle' };
  return { verdict: 'hold', reason: 'Demand matches the cars we have' };
}

/** Rank by demand per car (best first); utilisation is days rented over cars times the window. */
export function rankCarTypes(rows: CarTypeRow[], days: number): Ranked[] {
  const cars = rows.reduce((s, r) => s + r.cars, 0);
  const total = rows.reduce((s, r) => s + demandOf(r), 0);
  const avg = cars > 0 ? total / cars : 0;
  return rows.map((r) => {
    const demand = demandOf(r);
    const perCar = r.cars > 0 ? demand / r.cars : 0;
    const utilisation = r.cars > 0 && days > 0 ? Math.min(1, r.days / (r.cars * days)) : 0;
    return { ...r, demand, perCar, utilisation, ...judge(perCar, avg, utilisation, demand) };
  }).sort((a, b) => b.perCar - a.perCar || a.make.localeCompare(b.make) || a.model.localeCompare(b.model));
}

/** The same ranking for a whole class (SUV, economy ...): the rows of its types added up. */
export function rankClasses(rows: CarTypeRow[], days: number): Ranked[] {
  const by = new Map<string, CarTypeRow>();
  for (const r of rows) {
    const c = by.get(r.class) ?? { make: r.class, model: '', class: r.class, cars: 0, views: 0, requests: 0, offers: 0, bookings: 0, calls: 0, messages: 0, emails: 0, leads: 0, days: 0 };
    for (const k of ['cars', 'views', 'requests', 'offers', 'bookings', 'calls', 'messages', 'emails', 'leads', 'days'] as const) c[k] += r[k];
    by.set(r.class, c);
  }
  return rankCarTypes([...by.values()], days);
}
