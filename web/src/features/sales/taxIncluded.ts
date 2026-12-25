// Amounts typed after tax (2026-10-27, migration 0175). Staff often know what the renter paid, HST included ("$270
// after tax for the rental, $50 for the Protection Plan, $320 in all"). The screens take those amounts and work each line
// back to its amount before tax, the way the database does it, so what is sent stays before-tax cents (or the rental
// charge with price_tax 'included', 0112) and the database logic is unchanged. Pure: the screens, the assistant and the
// unit tests share it. The HST rate always comes from the settings (the quote or the booking), never a constant here.

export type TaxMode = 'before' | 'after';
export const TAX_MODE_KEY = 'cc-amounts-typed';
export const TAX_MODE_OPTIONS: Array<[TaxMode, string]> = [['before', 'Before tax'], ['after', 'After tax (HST included)']];

/** amount x bps / 10000, rounded half away from zero (public.calc_bps, so public.calc_hst). */
export function bpsOf(amount: number, bps: number): number {
  const n = Math.abs(Math.trunc(amount)) * Math.max(0, Math.trunc(bps));
  const r = Math.floor((n + 5000) / 10000);
  return amount < 0 ? -r : r;
}
/** The HST on an amount before tax, as each price line carries it. */
export const hstOf = (beforeCents: number, bps: number) => bpsOf(beforeCents, bps);
/** The amount before tax inside an amount that includes HST: round(after / (1 + rate)), half away from zero
 *  (app.price_before_tax). */
export function beforeTax(afterCents: number, bps: number): number {
  const a = Math.abs(Math.trunc(afterCents));
  const den = 10000 + Math.max(0, Math.trunc(bps));
  const r = Math.floor((2 * a * 10000 + den) / (2 * den));
  return afterCents < 0 ? -r : r;
}
/** A line's amount with its HST (none when HST does not apply to it). */
export const withTax = (beforeCents: number, bps: number, hst = true) => beforeCents + (hst ? hstOf(beforeCents, bps) : 0);
/** The rental charge typed tax included, split as the database keeps it: the amount before tax, the HST what is left
 *  (so before + HST is exactly the amount typed). */
export function splitIncluded(withTaxCents: number, bps: number): { before: number; hst: number; with: number } {
  const before = beforeTax(withTaxCents, bps);
  return { before, hst: withTaxCents - before, with: withTaxCents };
}

/** A typed amount (cents) as the database takes it: before tax. After tax only changes lines HST applies to. */
export function toBeforeTax(typedCents: number, mode: TaxMode, hst: boolean, bps: number): number {
  return mode === 'after' && hst ? beforeTax(typedCents, bps) : typedCents;
}
/** What to show in a box after the toggle changes, so the box keeps meaning the same money. */
export function convertTyped(typedCents: number, from: TaxMode, to: TaxMode, hst: boolean, bps: number): number {
  if (from === to || !hst) return typedCents;
  return to === 'after' ? withTax(typedCents, bps) : beforeTax(typedCents, bps);
}

/** The boxes of a form moved from one mode to the other, each keeping the same money (a line without HST is left as it
 *  is), with price_tax following the mode. Empty or unreadable boxes stay as they are. Before, after and back is exact. */
export function convertBoxes<V extends Record<string, unknown>>(values: V, keys: Array<[string, boolean]>, from: TaxMode, to: TaxMode, bps: number): V {
  if (from === to) return values;
  const out: Record<string, unknown> = { ...values, price_tax: to === 'after' ? 'included' : 'plus' };
  for (const [k, hst] of keys) {
    const raw = String(values[k] ?? '').trim();
    if (!/^\$?[\d,]*(\.\d{0,2})?$/.test(raw) || !/\d/.test(raw)) continue;
    const c = Math.round(Number(raw.replace(/[$,]/g, '')) * 100);
    out[k] = (convertTyped(c, from, to, hst, bps) / 100).toFixed(2);
  }
  return out as V;
}

/** Lines typed after tax, worked back to before tax. A line typed after tax may land a cent away from the amount typed
 *  once its own HST is rounded (before + HST of before); residual is the sum of those cents, for the rental charge to
 *  take so the total is still what was typed. */
export function linesBeforeTax(lines: Array<{ key: string; typed: number; hst: boolean }>, mode: TaxMode, bps: number): { cents: Record<string, number>; residual: number } {
  const out: Record<string, number> = {};
  let residual = 0;
  for (const l of lines) {
    const before = toBeforeTax(l.typed, mode, l.hst, bps);
    out[l.key] = before;
    if (mode === 'after' && l.hst) residual += l.typed - withTax(before, bps);
  }
  return { cents: out, residual };
}

/** The rental charge (tax included) that makes the total come to the target: the other lines are kept as they are and
 *  the rounding goes on the rental line. totalNow: the total priced with rentalWithTaxNow as the rental line (its amount
 *  plus its HST). The lines that follow the rental charge (a non-refundable discount, a promo code) move with it, so a
 *  second step may be needed: call it again with the new total until the difference is 0. null: the target is below the
 *  other lines (no rental charge can make it). */
export function solveRental(target: number, totalNow: number, rentalWithTaxNow: number): number | null {
  const w = rentalWithTaxNow + (target - totalNow);
  return w < 0 ? null : w;
}

/** A line's amount as the price step shows it in the way of typing chosen (2026-11-11, "the toggle does nothing"): with
 *  its HST after tax, before tax otherwise; a line without HST is the same either way. */
export function shownAmount(amountCents: number, hstCents: number, mode: TaxMode): number {
  return mode === 'after' ? amountCents + hstCents : amountCents;
}
/** The words beside an amount in the way of typing chosen. */
export const taxWords = (mode: TaxMode) => (mode === 'after' ? 'HST included' : 'before tax');

/** The price lines' before-tax breakdown, for the live summary under the total typed. */
export function breakdown(lines: Array<{ amount_cents: number; hst_cents: number }>): { subtotal: number; hst: number; total: number } {
  const subtotal = lines.reduce((s, l) => s + l.amount_cents, 0);
  const hst = lines.reduce((s, l) => s + l.hst_cents, 0);
  return { subtotal, hst, total: subtotal + hst };
}

/** Dollars typed as cents ("$1,250.50" is 125050); empty or not a number: null. */
export function dollarsToCents(s: string | null | undefined): number | null {
  const t = String(s ?? '').replace(/[$,\s]/g, '');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** The staff member's last choice on this device (a private window or blocked storage: before tax). */
export function readTaxMode(): TaxMode {
  try { return globalThis.localStorage?.getItem(TAX_MODE_KEY) === 'after' ? 'after' : 'before'; } catch { return 'before'; }
}
export function saveTaxMode(m: TaxMode): void {
  try { globalThis.localStorage?.setItem(TAX_MODE_KEY, m); } catch { /* private window */ }
}

/** The difference between the total the database priced and the total typed, in words ('' when they match). */
export function totalDifference(serverTotal: number, typedTotal: number | null, money: (c: number) => string): string {
  if (typedTotal === null) return '';
  const d = serverTotal - typedTotal;
  if (d === 0) return '';
  return `The total priced is ${money(serverTotal)}: ${money(Math.abs(d))} ${d > 0 ? 'more' : 'less'} than the ${money(typedTotal)} typed.`;
}

/** The lines the database prices as a share of the rental charge: they move with it (lead time, discounts). */
export const FOLLOWS_RENTAL = ['lead_time', 'occasion_discount', 'non_refundable_discount', 'promo_discount'];
export type PricedLine = { charge_type: string; amount_cents: number; hst_cents: number; description?: string | null };
/** Where a typed total stands against the price on screen (2026-12-12, "stuck on Working out the rental charge"):
 *  match: the price is the total; step: price again with this rental charge (tax included); impossible: the other lines
 *  alone come to more (others: their sum); closest: the price cannot get nearer (a price limit, or the cents of rounding).
 *  Plain arithmetic, no model: the rental charge needed is (target - others) / k, where k is how the lines that follow the
 *  rental charge scale it, so one step lands it (a few more only for single cents). In mode 'before' the target and
 *  every amount are before tax; in 'after' they include HST. */
export type TotalState = { kind: 'match' } | { kind: 'step'; w: number } | { kind: 'impossible'; others: number; lines: PricedLine[] } | { kind: 'closest'; off: number; limited: boolean; w: number };
/** What one typed total has tried: the rental charge (tax included) each price had, with the amount it came to; and the
 *  rental charges asked for (the database may keep one a cent away). Make a new one when the total typed changes. */
export type SolveMemo = { priced: Map<number, number>; asked: Set<number> };
export const newMemo = (): SolveMemo => ({ priced: new Map(), asked: new Set() });
export function totalState(target: number, mode: TaxMode, bps: number, priced: { total: number; hst: number; lines: PricedLine[] }, memo: SolveMemo, maxSteps = 12): TotalState {
  const m = (l: PricedLine) => (mode === 'after' ? l.amount_cents + l.hst_cents : l.amount_cents);
  const measured = mode === 'after' ? priced.total : priced.total - priced.hst;
  if (measured === target) return { kind: 'match' };
  const rl = priced.lines.find((l) => l.charge_type === 'rental_charge');
  const follow = priced.lines.filter((l) => FOLLOWS_RENTAL.includes(l.charge_type));
  const limit = priced.lines.filter((l) => l.charge_type === 'price_limit');
  const rentalM = rl ? m(rl) : 0;
  const followM = follow.reduce((s, l) => s + m(l), 0);
  const limitM = limit.reduce((s, l) => s + m(l), 0);
  const others = measured - rentalM - followM - limitM;
  if (target < others) return { kind: 'impossible', others, lines: priced.lines.filter((l) => l !== rl && !follow.includes(l) && !limit.includes(l) && m(l) !== 0) };
  const now = rl ? rl.amount_cents + rl.hst_cents : 0;
  memo.priced.set(now, measured);
  // the nearest total priced so far, with its rental charge (the screen goes back to it)
  const closest = () => { let bw = now; for (const [kw, v] of memo.priced) if (Math.abs(v - target) < Math.abs((memo.priced.get(bw) as number) - target)) bw = kw; return { kind: 'closest' as const, off: (memo.priced.get(bw) as number) - target, limited: limitM !== 0, w: bw }; };
  if (memo.asked.size >= maxSteps) return closest();
  const seen = (w: number) => memo.asked.has(w) || memo.priced.has(w);
  let w: number;
  if (memo.asked.size > 0 && Math.abs(closest().off) <= 3) {
    // the cents of rounding (REQ-895: the total lands to the cent where any rental charge can make it). Two rental
    // charges a cent apart priced either side of the target: none makes it exactly. Else a cent or two from the nearest.
    for (const [kw, v] of memo.priced) { const u = memo.priced.get(kw + 1); if (u !== undefined && (v - target) * (u - target) < 0) return closest(); }
    const near = [...memo.priced].filter(([, v]) => Math.abs(v - target) <= 3).sort((x, y) => Math.abs(x[1] - target) - Math.abs(y[1] - target));
    const next = [1, 2, 3].flatMap((d) => near.map(([kw, v]) => kw - Math.sign(v - target) * d)).find((c) => c >= 0 && !seen(c));
    if (next === undefined) return closest();
    w = next;
  } else {
    const k = rentalM > 0 ? (rentalM + followM) / rentalM : 1;
    const need = Math.max(0, Math.round((target - others) / k));
    w = mode === 'after' ? need : withTax(need, bps);
    // asked already: a price limit holds the rental charge (or the database kept another): the nearest is the answer
    if (seen(w)) return closest();
  }
  memo.asked.add(w);
  return { kind: 'step', w };
}
/** The words under the total box for a state (match: the caller shows its breakdown). */
export function totalWords(s: TotalState, mode: TaxMode, target: number, money: (c: number) => string, label: (l: PricedLine) => string): string {
  const tax = mode === 'after' ? 'with HST' : 'before tax';
  if (s.kind === 'impossible') return `The other lines already come to ${money(s.others)} ${tax} (${s.lines.map((l) => `${label(l)} ${money(mode === 'after' ? l.amount_cents + l.hst_cents : l.amount_cents)}`).join(', ')}), more than the ${money(target)} typed. Lower or remove one of them, or type a higher total. Nothing is sent until the total adds up.`;
  if (s.kind === 'closest') return s.limited ? `The car's price limits stop the total at ${money(target + s.off)} ${tax}: ${money(Math.abs(s.off))} ${s.off > 0 ? 'more' : 'less'} than typed. An Admin can allow a price outside the limits, or type a total the limits allow.`
    : `The nearest total the price can make is ${money(target + s.off)} ${tax} (${money(Math.abs(s.off))} off, from rounding).`;
  return 'Working out the rental charge…';
}
/** A typed total may be sent: it matches, or rounding leaves it at most 2 cents off (null: not priced yet, never sent). */
export const totalSendable = (s: TotalState | null) => !!s && (s.kind === 'match' || (s.kind === 'closest' && !s.limited && Math.abs(s.off) <= 2));

/** REQ-1189 (owner Dec 15: "the daily rates are just dropping too low where the owners are unhappy"): a total typed under
 *  the price on screen is cut in his order: 1) the short notice fee (a price typed by hand drops the lead-time line
 *  whole, 0360: the rental charge takes back any part not needed), 2) the young driver fees, 3) the Protection Plan, 4) the rental charge last (the solver above does
 *  that part). The owner's minimum daily rate still holds: the database adds its price_limit line (1205) unless an
 *  Admin overrides it. Amounts are measured as totalState measures them (with HST in 'after', before tax in 'before'),
 *  so the fee boxes are typed in the same units. feesEditable false (staff the settings do not let change fees): only
 *  the short notice fee is cut. Pure: the offer screens and the unit tests share it. */
export const PLAN_LINES = ['coverage_sold', 'coverage', 'coverage_option', 'carmacars_coverage', 'coverage_daily'];
export type DiscountCut = { kind: 'short_notice' | 'young_driver' | 'protection'; charge_type: string; cut: number; left: number };
export type DiscountPlan = { cuts: DiscountCut[]; rentalCut: number };
export function discountOrder(target: number, mode: TaxMode, priced: { total: number; hst: number; lines: PricedLine[] }, feesEditable = true, planEditable = true): DiscountPlan {
  const m = (l: PricedLine) => (mode === 'after' ? l.amount_cents + l.hst_cents : l.amount_cents);
  const measured = mode === 'after' ? priced.total : priced.total - priced.hst;
  let rest = measured - target;
  const plan: DiscountPlan = { cuts: [], rentalCut: 0 };
  if (rest <= 0) return plan;
  const take = (kind: DiscountCut['kind'], l: PricedLine, whole = false) => {
    const have = m(l);
    if (have <= 0 || rest <= 0) return;
    const cut = whole ? have : Math.min(have, rest);
    plan.cuts.push({ kind, charge_type: l.charge_type, cut, left: have - cut });
    rest -= cut;
  };
  const sn = priced.lines.find((l) => l.charge_type === 'lead_time' && l.amount_cents > 0);
  if (sn) take('short_notice', sn, true);
  if (feesEditable) {
    for (const l of priced.lines.filter((x) => x.charge_type === 'young_driver_18_20' || x.charge_type === 'young_driver_21_25')) take('young_driver', l);
    // the form can only set a Protection Plan price on its own plan option (offers/model.ts: plan_price with option 3), and
    // only one plan line is ever sold: the first priced one is cut (fresh-eyes review, Dec 18)
    const planLine = planEditable ? priced.lines.find((x) => PLAN_LINES.includes(x.charge_type) && x.amount_cents > 0) : undefined;
    if (planLine) take('protection', planLine);
  }
  plan.rentalCut = Math.max(0, rest);
  return plan;
}
/** The cuts in words, for under the total box ('' when nothing is cut from a fee). */
export function discountWords(p: DiscountPlan, money: (c: number) => string): string {
  if (!p.cuts.length) return '';
  const name = { short_notice: 'short notice fee', young_driver: 'young driver fee', protection: 'Protection Plan' } as const;
  const parts = p.cuts.map((c) => `${name[c.kind]} ${money(c.cut)}`);
  return `Cut first from the fees: ${parts.join(', ')}${p.rentalCut > 0 ? `; the rest (${money(p.rentalCut)}) from the rental charge` : '; the daily rate stays'}.`;
}
