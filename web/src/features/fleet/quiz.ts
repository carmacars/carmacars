// The which-car quiz (owner request, Dec 9 2026): a few questions on the fleet filters. Plain code, no model.
// The answers turn into hard limits (budget, seats, gearbox, age rule, fuel) and a score that orders the rest.
// The app's Cars tab reads this file as it is (REQ-844, APP+WEB rule).
import { gearboxOf } from './car-search.ts';

/** What the quiz reads of a car (the website's CarRow and the app's CardCar both have it). */
export interface QuizCar { daily_rate_cents: number; allows_18_to_20: boolean; seats: number | null; transmission: string | null; fuel: string;
  body_style: string | null; classes: string[]; is_featured: boolean }

export type Quiz = {
  budget: number;                                  // most a day in dollars; 0 = any
  age: 'u21' | 'u25' | '25';                       // 18 to 20, 21 to 24, 25 and over
  seats: 'any' | '5' | '7';                        // 5 = five or more, 7 = six or more
  fuel: 'any' | 'efficient' | 'electric' | 'gas';  // efficient = hybrid, plug-in or electric
  trans: 'any' | 'Automatic' | 'Manual';
  use: 'any' | 'city' | 'highway' | 'family' | 'cargo' | 'treat';
};

export const EMPTY: Quiz = { budget: 0, age: '25', seats: 'any', fuel: 'any', trans: 'any', use: 'any' };

const GREEN = new Set(['hybrid', 'plug_in_hybrid', 'electric']);
const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/[\s-]+/g, '_');
const bodyIs = (c: QuizCar, ...w: string[]) => w.some((x) => norm(c.body_style).includes(x));

/** The cars the answers rule out (never shown as a pick). */
export function fits(c: QuizCar, a: Quiz): boolean {
  if (a.budget && c.daily_rate_cents / 100 > a.budget) return false;
  if (a.age === 'u21' && !c.allows_18_to_20) return false;
  const st = c.seats ?? 0;
  if (a.seats === '5' && st < 5) return false;
  if (a.seats === '7' && st < 6) return false;
  if (a.trans !== 'any' && gearboxOf(c.transmission) !== a.trans) return false;
  const f = norm(c.fuel);
  if (a.fuel === 'efficient' && !GREEN.has(f)) return false;
  if (a.fuel === 'electric' && f !== 'electric') return false;
  if (a.fuel === 'gas' && GREEN.has(f)) return false;
  return true;
}

/** Higher is a better match; only meaningful for cars that fit. */
export function score(c: QuizCar, a: Quiz): number {
  let s = 0; const f = norm(c.fuel); const st = c.seats ?? 0; const day = c.daily_rate_cents / 100;
  if (GREEN.has(f)) s += a.fuel === 'efficient' || a.use === 'city' || a.use === 'highway' ? 3 : 1;
  if (a.use === 'city' && st <= 5 && !bodyIs(c, 'truck', 'pickup', 'van')) s += 2;
  if (a.use === 'highway' && (bodyIs(c, 'sedan', 'suv', 'crossover') || GREEN.has(f))) s += 2;
  if (a.use === 'family' && st >= 5) s += 2 + (st >= 7 ? 1 : 0);
  if (a.use === 'cargo' && bodyIs(c, 'van', 'pickup', 'truck', 'suv', 'wagon', 'hatch')) s += 3;
  if (a.use === 'treat' && (c.classes.some((k) => /lux|conv|sport|premium/.test(k)) || bodyIs(c, 'convertible', 'coupe'))) s += 3;
  if (a.budget) s += 1 - day / a.budget; // the cheaper beneath the budget, the better
  if (c.is_featured) s += 0.25;
  return s;
}

/** Fits, then best match first. */
export function pick<C extends QuizCar>(cars: C[], a: Quiz): C[] {
  return cars.filter((c) => fits(c, a)).map((c, i) => ({ c, i, s: score(c, a) }))
    .sort((x, y) => y.s - x.s || x.i - y.i).map((x) => x.c);
}

/** The words for the chip. */
export function summary(a: Quiz): string {
  const bits = [a.budget ? `up to $${a.budget} a day` : '', a.seats === '7' ? '6 or more seats' : a.seats === '5' ? '5 or more seats' : '',
    a.fuel === 'efficient' ? 'fuel efficient' : a.fuel === 'electric' ? 'electric' : a.fuel === 'gas' ? 'gas' : '', a.trans === 'any' ? '' : a.trans.toLowerCase()].filter(Boolean);
  return `Quiz: ${bits.join(', ') || 'your answers'}`;
}

/** The address form (one parameter, six parts) and back; a bad value gives null. */
export const toParam = (a: Quiz) => [a.budget, a.age, a.seats, a.fuel, a.trans, a.use].join('|');
export function fromParam(v: string | null): Quiz | null {
  const [b, age, seats, fuel, trans, use] = (v ?? '').split('|');
  const has = <T extends string>(list: readonly T[], x: string | undefined): x is T => list.includes(x as T);
  if (!has(['u21', 'u25', '25'], age) || !has(['any', '5', '7'], seats) || !has(['any', 'efficient', 'electric', 'gas'], fuel)
    || !has(['any', 'Automatic', 'Manual'], trans) || !has(['any', 'city', 'highway', 'family', 'cargo', 'treat'], use)) return null;
  const budget = Number(b);
  return Number.isInteger(budget) && budget >= 0 && budget <= 2000 ? { budget, age, seats, fuel, trans, use } : null;
}
