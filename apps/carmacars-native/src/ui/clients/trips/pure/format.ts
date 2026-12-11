// Copied from the website's pure helpers (REQ-842 slice 2, trips), each marked with its source. No imports. Change both together.

/** web/src/lib/format.ts money: "$1,234" or "$1,234.50"; opts.cents always shows the cents. */
export function money(cents: number | null | undefined, opts: { cents?: boolean } = {}): string {
  if (cents === null || cents === undefined) return '';
  const v = cents / 100;
  const show = opts.cents || cents % 100 !== 0;
  const s = Math.abs(v).toLocaleString('en-CA', { minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: 2 });
  return (v < 0 ? '−$' : '$') + s;
}

/** web/src/lib/clock.ts torontoAt and clockTo. */
interface TorontoParts { year: number; month: number; day: number; hour: number; minute: number; weekday: number }
let tf: Intl.DateTimeFormat | null = null;
function torontoAt(t: string | number | Date): TorontoParts | null {
  const d = t instanceof Date ? t : new Date(t);
  if (Number.isNaN(d.getTime())) return null;
  tf ??= new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const n: Record<string, number> = {};
  for (const p of tf.formatToParts(d)) if (p.type !== 'literal') n[p.type] = Number(p.value);
  const year = n.year ?? 1970, month = n.month ?? 1, day = n.day ?? 1;
  return { year, month, day, hour: (n.hour ?? 0) % 24, minute: n.minute ?? 0, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay() };
}
const two = (n: number) => String(n).padStart(2, '0');
const clockTo = (t: string) => { const p = torontoAt(t); return p ? `${((p.hour + 11) % 12) + 1}:${two(p.minute)} ${p.hour < 12 ? 'a.m.' : 'p.m.'}` : ''; };
const W_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const W_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** web/src/features/agreement/model.ts when: "Sat, Nov 8, 2026, 3:05 p.m." in Toronto. */
export function agreementWhen(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '';
  const p = torontoAt(iso);
  if (!p) return '';
  const date = `${W_DAY[p.weekday]}, ${W_MON[p.month - 1]} ${p.day}, ${p.year}`;
  return withTime ? `${date}, ${clockTo(iso)}` : date;
}

/** web/src/lib/dates.ts torontoInstant: the instant of a Toronto date and time, with its offset. */
export function torontoInstant(iso: string, time: string): string {
  const guess = new Date(`${iso}T${time}:00Z`);
  const offsetMin = (d: Date) => {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Toronto', timeZoneName: 'longOffset' }).formatToParts(d).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT-05:00';
    const m = p.match(/GMT([+-])(\d{2}):?(\d{2})?/);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] ?? 0)) : -300;
  };
  let off = offsetMin(guess);
  off = offsetMin(new Date(guess.getTime() - off * 60000));
  const sign = off < 0 ? '-' : '+'; const a = Math.abs(off);
  return `${iso}T${time}:00${sign}${two(Math.floor(a / 60))}:${two(a % 60)}`;
}
/** web/src/lib/dates.ts torontoInputOf: "YYYY-MM-DDTHH:MM" in Toronto wall-clock time. */
export function torontoInputOf(instant: string | Date): string {
  const p = torontoAt(instant);
  return p ? `${p.year}-${two(p.month)}-${two(p.day)}T${two(p.hour)}:${two(p.minute)}` : '';
}
/** web/src/lib/dates.ts instantOfTorontoInput. */
export function instantOfTorontoInput(v: unknown): string | null {
  const m = typeof v === 'string' ? v.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/) : null;
  if (!m) return null;
  const d = new Date(torontoInstant(m[1]!, m[2]!));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** web/src/features/booking/profile-fill.ts: the renter's profile as staff see it, and its words. */
export interface ProfileDriver { full_name: string; first: string; last: string; date_of_birth: string | null; email: string | null; licence_class: string | null }
export interface RenterProfile {
  renter_id: string; legal_name: string; first: string; last: string; date_of_birth: string | null; email: string | null; mobile: string | null;
  notify_channel: 'email' | 'text' | 'both' | null;
  address: { line1: string; line2: string | null; city: string | null; province: string | null; postal_code: string | null; country: string | null; updated_at: string | null } | null;
  licence: { class: string | null; issuer: string | null; expiry: string | null; number?: string | null; number_end: string | null } | null;
  drivers: ProfileDriver[];
  stale: { licence_expired: boolean; address_old: boolean; address_max_months: number };
}
const longDay = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso.slice(0, 10)}T12:00:00Z`));
export function profileFlags(p: RenterProfile, ctx: { todayIso: string; returnIso?: string | null; staff?: boolean }): Array<{ key: 'licence' | 'address'; message: string }> {
  const out: Array<{ key: 'licence' | 'address'; message: string }> = [];
  const your = ctx.staff ? 'The renter\'s' : 'Your';
  const where = ctx.staff ? 'Ask them for the new one.' : 'Update it in your profile before pickup.';
  const exp = p.licence?.expiry ?? null;
  if (exp && (p.stale.licence_expired || exp < ctx.todayIso)) out.push({ key: 'licence', message: `${your} licence on file expired on ${longDay(exp)}. ${where}` });
  else if (exp && ctx.returnIso && /^\d{4}-\d{2}-\d{2}$/.test(ctx.returnIso) && exp < ctx.returnIso) out.push({ key: 'licence', message: `${your} licence on file expires on ${longDay(exp)}, before the return. ${where}` });
  if (p.address && p.stale.address_old) out.push({ key: 'address', message: `${your} home address on file was last updated over ${p.stale.address_max_months} months ago. ${ctx.staff ? 'Check it with them.' : 'Check it in your profile.'}` });
  return out;
}
export function licenceWords(l: RenterProfile['licence'], full = false): string {
  if (!l) return '';
  return [l.class ? `Class ${l.class}` : '', l.issuer ?? '', full && l.number ? l.number : l.number_end ? `ending ${l.number_end}` : '', l.expiry ? `expires ${longDay(l.expiry)}` : ''].filter(Boolean).join(', ');
}
export function addressWords(a: RenterProfile['address']): string {
  if (!a) return '';
  return [a.line1, a.line2, a.city, a.province, a.postal_code].filter((x) => x && String(x).trim()).join(', ');
}

/** web/src/features/sales/priceTax.ts */
export type PriceTax = 'plus' | 'included';
export const PRICE_TAX_LABEL: Record<PriceTax, string> = { plus: 'Plus tax', included: 'Tax included' };
export type PriceTaxSplit = { tax: PriceTax; before_tax_cents: number; hst_cents: number; with_tax_cents: number };

/** web/src/features/sales/SourcedChoice.tsx priceFlags: what a price typed by hand would be flagged for. */
export type Choice = '' | 'sourced' | 'for_carmacars';
export function priceFlags(cents: number | undefined, rateSheet: number | null | undefined, days: number | null | undefined, floorDaily: number | null | undefined, maxDiscountBps: number | null | undefined): string[] {
  if (cents === undefined || !Number.isFinite(cents)) return [];
  const out: string[] = [];
  if (floorDaily !== null && floorDaily !== undefined && cents < floorDaily * Math.max(days ?? 1, 1)) out.push('under the price floor');
  if (rateSheet && maxDiscountBps !== null && maxDiscountBps !== undefined && (rateSheet - cents) * 10000 > rateSheet * maxDiscountBps) out.push(`more than ${maxDiscountBps / 100}% under the rate sheet`);
  return out;
}

/** web/src/features/supply/OwnerChoice.tsx: what the car's owner sees, and the owner deductions. */
export interface OwnerDefaults { default: string; visibility: string; may: boolean; may_deduct?: boolean; may_override?: boolean }
export interface OwnerChoiceValue { visibility: string; reason: string; exp_category: string; exp_amount: string; exp_reason: string; exp_receipt: string; share: string; share_reason: string; above: boolean }
export const ownerChoiceInitial = (d: OwnerDefaults | null | undefined, visibility?: string): OwnerChoiceValue => ({
  visibility: visibility ?? d?.visibility ?? 'shown', reason: '', exp_category: 'cleaning', exp_amount: '', exp_reason: '', exp_receipt: '', share: '', share_reason: '', above: false });
export const VISIBILITY: Array<[string, string]> = [
  ['shown', 'Show to the owner right away'], ['until_return', 'Hide from the owner until the return'],
  ['until_statement', 'Hide from the owner until the statement is approved'], ['never', 'Not shown to the owner (no owner revenue: shows as unavailable)']];
export const OWNER_CATS: Array<[string, string]> = [['cleaning', 'Cleaning'], ['repair', 'Repair'], ['fuel', 'Fuel'], ['platform_fee', 'Platform fee'], ['other', 'Other']];
const ownerCents = (v: string) => { const n = Number(v.replace(/[$,\s]/g, '')); return v.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * 100) : undefined; };
export function ownerChoicePayload(v: OwnerChoiceValue, d: OwnerDefaults | null | undefined, withDeductions = false): Record<string, unknown> {
  if (!d) return {};
  const out: Record<string, unknown> = {};
  if (d.may) { out.owner_visibility = v.visibility; if (v.reason.trim()) out.owner_visibility_reason = v.reason.trim(); }
  if (withDeductions && d.may_deduct) {
    const a = ownerCents(v.exp_amount);
    if (a) out.owner_expenses = [{ category: v.exp_category, amount_cents: a, reason: v.exp_reason.trim(), receipt_ref: v.exp_receipt.trim() || undefined }];
    const pct = Number(v.share.replace('%', ''));
    if (v.share.trim() && Number.isFinite(pct)) out.owner_share = { bps: Math.round(pct * 100), reason: v.share_reason.trim(), above_terms: v.above || undefined };
  }
  return out;
}

/** web/src/features/info/text.ts INFO.bill_to */
export const BILL_TO_INFO = 'Who pays the rental. Renter: the renter pays everything. An insurer: the insurer pays the rental (or everything) at the daily rate the adjuster authorized, and the renter owes only what it does not cover.';
