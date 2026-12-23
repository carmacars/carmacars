// The fleet's filters and sorts (/cars), once for the website's FleetBrowser and the app's Cars tab (REQ-844). No imports:
// the app reads this file as it is. The caller names a car's make, model family and colour (the website reads them with
// features/vin/car-identity; the mobile API sends them ready).
export interface FleetFilters { cls: string[]; seats: string; trans: string; inst: boolean; make: string; model: string; col: string[]; maxDollars: number; words: string[] }
export interface FleetCar { vehicle_id: string; make: string; model: string; year: number | null; trim: string | null; body_style: string | null; fuel: string; classes: string[];
  seats: number | null; transmission: string | null; instant_book?: boolean; is_sample?: boolean; daily_rate_cents: number;
  /** REQ-1017: pinned first by an Admin; `edited` (the app) or cover.generated (the website): the first photo is a studio (edited) one */
  pinned?: boolean; edited?: boolean; cover?: { url?: string; generated?: boolean } | null }
const lead = (c: FleetCar) => (c.pinned ? 2 : 0) + ((c.edited ?? c.cover?.generated) ? 1 : 0);
export interface Avail { vehicle_id: string; billable_days: number; rental_charge_cents: number; total_cents: number }
export interface FleetRow<C> { c: C; i: number; ok: boolean; busy: boolean; a: Avail | undefined; sortPrice: number }

export function fleetRows<C extends FleetCar>(cars: C[], f: FleetFilters, o: { avail: Map<string, Avail> | null; hasDates: boolean; sort: string; labels: Record<string, string>;
  makeOf: (c: C) => string; familyOf: (c: C) => string; colourOf: (c: C) => string;
  /** REQ-849: the which-car quiz's answers, when given: only cars that fit, best fit first in Featured */
  fits?: (c: C) => boolean; score?: (c: C) => number }): FleetRow<C>[] {
  const list = cars.map((c, i) => {
    let ok = true;
    if (f.cls.length && !f.cls.some((k) => c.classes.includes(k))) ok = false;
    const st = c.seats ?? 0;
    if (f.seats === '2' && st !== 2) ok = false; if (f.seats === '5' && st < 5) ok = false; if (f.seats === '7' && st < 7) ok = false;
    if (f.trans !== 'any' && c.transmission !== f.trans) ok = false;
    if (f.inst && !c.instant_book) ok = false;
    if (f.make && o.makeOf(c) !== f.make) ok = false;
    if (f.model && o.familyOf(c) !== f.model) ok = false;
    if (f.col.length && !f.col.includes(o.colourOf(c))) ok = false;
    if (c.daily_rate_cents / 100 > f.maxDollars) ok = false;
    if (o.fits && !o.fits(c)) ok = false;
    if (f.words.length) { const hay = [c.year, c.make, c.model, c.trim, c.body_style, c.fuel, ...c.classes.map((k) => o.labels[k] ?? k)].join(' ').toLowerCase(); if (!f.words.every((w) => hay.includes(w))) ok = false; }
    const a = o.avail?.get(c.vehicle_id);
    const busy = ok && o.hasDates && o.avail !== null && !a;
    const sortPrice = a ? a.rental_charge_cents : c.daily_rate_cents;
    return { c, i, ok, busy, a, sortPrice };
  });
  type R = (typeof list)[number];
  const by: Record<string, (x: R, y: R) => number> = {
    'price-asc': (x, y) => x.sortPrice - y.sortPrice, 'price-desc': (x, y) => y.sortPrice - x.sortPrice,
    name: (x, y) => `${x.c.make} ${x.c.model}`.localeCompare(`${y.c.make} ${y.c.model}`),
    seats: (x, y) => (y.c.seats ?? 0) - (x.c.seats ?? 0) || x.sortPrice - y.sortPrice, featured: (x, y) => (o.score ? o.score(y.c) - o.score(x.c) : 0) || lead(y.c) - lead(x.c) || x.i - y.i
  };
  // real cars always before the sample cars (0104), whatever the sort
  return list.sort((x, y) => Number(x.busy) - Number(y.busy) || Number(!!x.c.is_sample) - Number(!!y.c.is_sample) || (by[o.sort] ?? by.featured!)(x, y));
}

/** The price range of the daily rate slider, in whole dollars (tens). */
export function priceRange(cars: Array<{ daily_rate_cents: number }>): { minP: number; maxP: number } {
  const prices = cars.map((c) => c.daily_rate_cents / 100);
  return { minP: Math.floor(Math.min(...prices) / 10) * 10, maxP: Math.ceil(Math.max(...prices) / 10) * 10 };
}
