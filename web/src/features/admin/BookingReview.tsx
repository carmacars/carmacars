'use client';
import { Info } from '@/features/forms/Info';
import { useNow } from '@/lib/use-toronto-now';
import { PICKUP_PASSED, pickupPassed } from '@/features/offers/pickup-passed';
import { ClaimOff } from '@/features/offers/RequestClaim';
import { infoText } from '@/features/info/text';
import { lineHelp } from '@/features/offers/help';
import { createContext, useContext, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AddressInput } from '@/features/forms/AddressInput';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import { useDoor } from './door';
import { fromLocalInput, toLocalInput } from './Act';
import { SourcedChoice, type Choice } from '@/features/sales/SourcedChoice';
import { AddonPicker } from '@/features/addons/AddonPicker';
import { addonsPayload, type AddonChoice, type AddonOption, type BookingAddon } from '@/features/addons/model';
import { TaxModeToggle, useTaxMode } from '@/features/sales/TaxModeToggle';
import { hasMobile, lineLive, offerChannels, type LineChoices } from '@/features/offers/model';
import { beforeTax, convertBoxes, discountOrder, discountWords, toBeforeTax, newMemo, totalSendable, totalState, totalWords, withTax, type DiscountCut, type TaxMode, type TotalState } from '@/features/sales/taxIncluded';
import { offersDo } from '@/server/actions/offers';
import { DEPOSIT_PAY, RENTAL_PAY, describeRevision } from '@/features/offers/model';
import { prefillRate, rateCheck, rateLine, type SheetRate } from '@/features/insurers/rates';
import { InsurerFeesFields } from '@/features/insurers/InsurerFeesFields';
import { INSURER_FEES, insurerFeesPayload, insurerFeesRemoval, isInsurerFee, typedFrom } from '@/features/insurers/fees';
import { TypedInput } from '@/components/DateInput';
import type { Revert } from '@/features/request-history/model';

import { WhyDisabled } from '@/components/WhyDisabled';
import { moResult } from '@/portable/motion/runtime';
import type { PartnerCheck } from '@/features/partner/supply';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { ourPlace } from '@/features/portal/our-place';
// Review and adjust a booking request (03-admin.md section 4.2). Staff change the booking itself; every
// edit is priced by the database (adjust_booking and the pricing functions inside a rolled-back
// transaction) and shown as the renter will see the offer. r48: one form (car and dates, price, extras and fees, how
// it is paid, message; the rare choices under More options) and one main action: Send the offer (a request) or Send
// the update (an offer that is out, edited in place: never withdrawn first), with Save without sending beside it.
export interface Line { id: string; charge_type: string; description: string | null; amount_cents: number; hst_cents: number; hst_applies?: boolean; stage: string; charged_to_renter: boolean }
// 0177: the offer version this screen shows, sent with a change so a stale screen cannot overwrite a newer offer
const shownVersion = (b: B) => (b as B & { current_offer_version?: number | null }).current_offer_version ?? null;
export interface B {
  id: string; booking_number: string; status: string; vehicle_id: string; pickup_at: string; return_at: string; booking_type: string;
  daily_rate_cents: number; weekend_rate_cents: number; weekly_rate_cents: number; monthly_rate_cents: number; rental_charge_cents: number;
  discount_cents: number; staff_discount_cents: number; staff_discount_reason: string | null; promo_discount_cents: number; deposit_cents: number;
  km_allowance_per_day: number; km_allowance_total: number | null; overage_cents_per_km: number; billable_days: number; rate_applied: string | null;
  pickup_method: string; return_method: string; pickup_place: string | null; return_place: string | null;
  pickup_location_kind: string | null; return_location_kind: string | null; pickup_distance_km: number | null; return_distance_km: number | null;
  bill_to: string; insurer_id: string | null; insurer_claim_number: string | null; insurer_adjuster_name: string | null; insurer_adjuster_email: string | null;
  insurer_adjuster_phone: string | null; insurer_authorized_daily_rate_cents: number | null; insurer_authorized_days: number | null; insurer_authorized_until: string | null;
  dates_provisional: boolean; blocks_calendar: boolean; notes: string | null; hst_at_booking_cents: number; total_due_at_booking_cents: number;
  renter_due_at_booking_cents: number | null; insurer_share_cents: number | null; promo_code: string | null;
  vehicle: { id: string; name: string; plate: string | null } | null; lines: Line[];
  /** 0058: the choice, a claim, a price typed by hand */
  /** 0066 */
  addons?: BookingAddon[];
  sales_choice?: 'sourced' | 'for_carmacars' | null; sales_claim_by?: string | null; rate_sheet_rental_cents?: number | null; custom_price_reason?: string | null; price_flags?: string[];
  /** 0112: the price typed is plus tax or tax included (then the amount typed) */
  price_tax?: 'plus' | 'included' | null; price_with_tax_cents?: number | null;
  /** the renter's mobile (texts by default, 2026-11-01) */ renter?: { mobile: string | null } | null;
  /** 0129: how the rental and the deposit are paid */
  rental_pay_method?: string; deposit_pay_method?: string;
  /** the booking's HST rate (the settings' when it was priced) */
  hst_bps?: number;
  /** 0191: the charges to the insurer, a rate a day each ({code: cents}) */
  insurer_fees?: Record<string, number>;
  /** 5700 (REQ-705): a partner car's partner and whether its partner ID is on file */
  partner_check?: PartnerCheck | null;
  /** 0360: the lead-time adjustment locked on the booking (basis points; empty: none), from the request or set by staff */
  lead_time_bps?: number | null; lead_time_source?: 'auto' | 'staff' | null;
  /** 1205: an Admin allowed a price outside the car's price limits on this booking */
  price_limit_override?: boolean | null; price_limit_override_reason?: string | null;
}
type Opt = { id: string; name: string; plate: string | null; free: boolean; daily_rate_cents: number | null };
/** 0360: a locked adjustment as the percentage typed (1000 is "10"; none is empty) */
const leadPct = (bps: number | null | undefined) => (bps ? String(bps / 100) : '');

// the Protection Plan the renter buys is one line (coverage_sold): one price on this screen (0129), never a second "coverage" field
const COVERAGE_TYPES = ['coverage_sold', 'coverage', 'coverage_option', 'carmacars_coverage', 'coverage_daily'];
const MONEY_KEYS = ['daily_rate_cents', 'weekend_rate_cents', 'weekly_rate_cents', 'monthly_rate_cents', 'staff_discount_cents', 'deposit_cents', 'overage_cents_per_km', 'insurer_authorized_daily_rate_cents'] as const;
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
const cents = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return s.trim() === '' || !Number.isFinite(n) ? null : Math.round(n * 100); };
const lineLabel = (l: Line) => l.description || l.charge_type.replace(/_/g, ' ');

type CtxT = { v: Record<string, string | boolean>; set: (k: string) => (x: string | boolean) => void; changed: (k: string) => boolean; editable: boolean };
const Ctx = createContext<CtxT>({ v: {}, set: () => () => {}, changed: () => false, editable: false });
const F = ({ k, l, type = 'text', hint, money: m }: { k: string; l: string; type?: string; hint?: string; money?: boolean }) => { const { v, set, changed, editable } = useContext(Ctx); return (
  <div className={`field adm-field${changed(k) ? ' adm-diff' : ''}`}>
    <span className="label-line"><label className="label" htmlFor={`rv-${k}`}>{l}{m ? ' ($)' : ''}</label>{TIP[k] && <Info text={infoText(TIP[k])!} label={`About ${l}`} />}</span>
    <TypedInput className="input" id={`rv-${k}`} type={type} value={String(v[k] ?? '')} disabled={!editable} inputMode={m ? 'decimal' : undefined}
      onChange={(e) => set(k)(e.target.value)} aria-describedby={hint ? `rv-${k}-h` : undefined} />
    {hint && <p className="hint" id={`rv-${k}-h`}>{hint}</p>}
  </div>
); };
// an address with the lookup (0130); disabled when the booking cannot be edited
const A = ({ k, l }: { k: string; l: string }) => { const { v, set, changed, editable } = useContext(Ctx); return (
  <div className={`field adm-field${changed(k) ? ' adm-diff' : ''}`}>
    <label className="label" htmlFor={`rv-${k}`}>{l}</label>
    {editable ? <AddressInput id={`rv-${k}`} name={k} value={{ label: String(v[k] ?? ''), placeId: '' }} onChange={(x) => set(k)(x.label)} />
      : <input className="input" id={`rv-${k}`} value={String(v[k] ?? '')} disabled />}
  </div>
); };
// the "i" of a field of the review (Release 21b): the key of src/features/info/text.ts
const TIP: Record<string, string> = { bill_to: 'bill_to', insurer_claim_number: 'claim_number', insurer_adjuster_name: 'adjuster', insurer_adjuster_email: 'adjuster', insurer_authorized_daily_rate_cents: 'authorized_daily_rate',
  deposit_cents: 'deposit_cents', coverage: 'coverage', booking_type: 'non_refundable', overage_cents_per_km: 'mileage_overage', staff_discount_cents: 'discount_scope' };
const S = ({ k, l, options }: { k: string; l: string; options: Array<[string, string]> }) => { const { v, set, changed, editable } = useContext(Ctx); return (
  <div className={`field adm-field${changed(k) ? ' adm-diff' : ''}`}>
    <span className="label-line"><label className="label" htmlFor={`rv-${k}`}>{l}</label>{TIP[k] && <Info text={infoText(TIP[k])!} label={`About ${l}`} />}</span>
    <select className="select" id={`rv-${k}`} value={String(v[k] ?? '')} disabled={!editable} onChange={(e) => set(k)(e.target.value)}>{options.map(([a, c]) => <option key={a} value={a}>{c}</option>)}</select>
  </div>
); };
const Place = ({ leg }: { leg: 'pickup' | 'return' }) => { const { v } = useContext(Ctx); return (
  <>
    <S k={`${leg}_kind`} l={leg === 'pickup' ? 'Pickup place' : 'Return place'} options={[['our_location', 'Our location'], ['delivery', leg === 'pickup' ? 'We deliver' : 'We collect'], ['airport', 'Airport'], ['owner_location', 'Owner\'s location']]} />
    {v[`${leg}_kind`] === 'airport' && <F k={`${leg}_address`} l="Airport code (YYZ, YTZ)" />}
    {v[`${leg}_kind`] === 'delivery' && <A k={`${leg}_address`} l="Address" />}
    {v[`${leg}_kind`] === 'delivery' && <F k={`${leg}_km`} l="Distance (km)" hint="From the delivery origin; prices the delivery fee" />}
  </>
); };

// BR-463: a send that meets a slow database tries once more, never twice over. The second try carries the same
// expected_version, so when the first one went through the database answers "changed" or "answered": that is shown as sent.
const BUSY = /\b50[234]\b|time(d)?[ -]?out|busy|gateway|failed to fetch|network|try again in a/i;
const WENT_THROUGH = /^Changed by |^Already answered|changed since you opened/i;
type Tried<T> = { ok: true; data: T } | { ok: false; message: string; code?: string; wentThrough?: boolean };
async function triedTwice<T>(call: () => Promise<{ ok: true; data: T } | { ok: false; message: string; code?: string }>): Promise<Tried<T>> {
  const go = async () => { try { return await call(); } catch (e) { return { ok: false as const, code: 'busy', message: e instanceof Error ? e.message : 'The server did not answer' }; } };
  let r = await go();
  if (r.ok || !BUSY.test(r.message)) return r;
  await new Promise((res) => setTimeout(res, 2000));
  r = await go();
  if (r.ok) return r;
  if (WENT_THROUGH.test(r.message)) return { ok: false, message: r.message, wentThrough: true };
  return { ok: false, code: r.code, message: BUSY.test(r.message) ? 'The server is busy and did not answer twice. Nothing was sent twice: wait a minute, then press the button once more.' : r.message };
}

export function BookingReview({ b, insurers, kmChoices, offerHours, editable, insurerRates = [], revert = null, ownerTrip = false, ourAddr = null, warnings = false, noCredit = false, folded = false }: { /** REQ-1430: not opened through "Edit the offer" */ folded?: boolean; /** REQ-1299: customer service earns no sales credit: "Entered for CarmaCars" is chosen already */ noCredit?: boolean; b: B; insurers: Array<{ id: string; name: string }>; kmChoices: number[]; offerHours: number; editable: boolean; ourAddr?: string | null;
  /** REQ-1289: the checks above the review have something to say */ warnings?: boolean;
  /** r35a (1300): an old offer version loaded back as a new offer to review and send (?revert=N) */
  revert?: Revert | null;
  /** r35a (1301): the owner's own trip ($0): nothing to price */
  ownerTrip?: boolean;
  /** 0163: each insurer's rate sheet for this car on the pickup day (the rate is filled from it when the insurer is chosen) */
  insurerRates?: SheetRate[] }) {
  const { act: adminAct, preview: adminPreview, kind } = useDoor();
  const va = kind === 'va';
  const router = useRouter();
  const coverageLine = b.lines.find((l) => COVERAGE_TYPES.includes(l.charge_type));
  const feeLines = b.lines.filter((l) => l.stage === 'booking' && !['rental_charge', 'lead_time', 'price_limit', 'non_refundable_discount', 'staff_discount', 'promo_discount', 'discount'].includes(l.charge_type) && !COVERAGE_TYPES.includes(l.charge_type)
    && !isInsurerFee(l.charge_type));   // 0191: the charges to the insurer are a rate a day, below
  const start = useMemo(() => ({
    vehicle_id: b.vehicle_id, pickup_at: toLocalInput(b.pickup_at), return_at: toLocalInput(b.return_at), booking_type: b.booking_type,
    ...Object.fromEntries(MONEY_KEYS.map((k) => [k, dollars(b[k] as number | null)])),
    // r48: a price typed by hand shows in its box (before tax) with its reason, after a save and a reload
    rental_charge_cents: b.custom_price_reason ? dollars(b.rental_charge_cents) : '', price_tax: b.price_tax === 'included' ? 'included' : 'plus', price_reason: b.custom_price_reason ?? '', lead_time_pct: leadPct(b.lead_time_bps), staff_discount_reason: b.staff_discount_reason ?? '', km_allowance_per_day: String(b.km_allowance_per_day ?? ''),
    pickup_kind: b.pickup_location_kind ?? (b.pickup_method === 'delivered' ? 'delivery' : 'our_location'), pickup_address: b.pickup_place ?? '', pickup_km: b.pickup_distance_km?.toString() ?? '',
    return_kind: b.return_location_kind ?? (b.return_method === 'picked_up' ? 'delivery' : 'our_location'), return_address: b.return_place ?? '', return_km: b.return_distance_km?.toString() ?? '',
    coverage: dollars(coverageLine?.amount_cents ?? null), promo_code: b.promo_code ?? '',
    bill_to: b.bill_to, insurer_id: b.insurer_id ?? '', insurer_claim_number: b.insurer_claim_number ?? '', insurer_adjuster_name: b.insurer_adjuster_name ?? '',
    insurer_adjuster_email: b.insurer_adjuster_email ?? '', insurer_adjuster_phone: b.insurer_adjuster_phone ?? '', insurer_authorized_days: b.insurer_authorized_days?.toString() ?? '',
    insurer_authorized_until: b.insurer_authorized_until ?? '', insurer_rate_reason: '', dates_provisional: b.dates_provisional, blocks_calendar: b.blocks_calendar, blocks_reason: '', price_limit_override: b.price_limit_override === true, price_limit_reason: '',
    ...Object.fromEntries(feeLines.map((l) => [`fee:${l.charge_type}`, dollars(l.amount_cents)])), fee_reason: '',
    ...Object.fromEntries(INSURER_FEES.map((x) => [`ifee:${x.code}`, typedFrom(b.insurer_fees)[x.code] ?? ''])),
    message: '', expires_hours: String(offerHours), note: b.notes ?? '',
    rental_pay: b.rental_pay_method ?? 'card', deposit_pay: b.deposit_pay_method ?? 'card', notify: true, by_email: !hasMobile(b.renter?.mobile), by_text: hasMobile(b.renter?.mobile)
  }) as Record<string, string | boolean>, [b, offerHours]); // eslint-disable-line react-hooks/exhaustive-deps
  const [v, setV] = useState(() => {
    const s0 = va && Number(start.expires_hours) > 48 ? { ...start, expires_hours: '48' } : start;
    return revert ? { ...s0, ...revertValues(revert, b, s0) } : s0;
  });
  // r35a: one save or send at a time (a double tap sent the offer twice)
  const busy = useRef(false);
  const [preview, setPreview] = useState<{ booking: B; available: boolean; blocker?: string | null } | null>(null);
  // the choice once per booking (0058): a request a staff member entered already carries it
  // REQ-1299: "Turn into offer" from another page (#rv-send): the browser looked for the form before the page had it
  useEffect(() => { if (window.location.hash === '#rv-send') requestAnimationFrame(() => document.getElementById('rv-send')?.scrollIntoView({ block: 'center' })); }, []);
  const needChoice = !b.sales_choice && !b.sales_claim_by;
  const [choice, setChoice] = useState<Choice>(noCredit && needChoice ? 'for_carmacars' : '');
  const [problem, setProblem] = useState<string | null>(null);
  // BR-463: an Admin sends past a refusal with a reason (kept in the history and the audit log)
  const [ovr, setOvr] = useState('');
  const ovrOn = useRef(false);
  const ovrBody = () => { const on = ovrOn.current; ovrOn.current = false; return kind === 'admin' && on && ovr.trim().length >= 3 ? { override_reason: ovr.trim() } : {}; };
  const [done, setDone] = useState<string | null>(null);
  // 0770: Book it now (no renter approval): an Admin's offer is approved at once; staff's waits for an Admin
  const [bookNow, setBookNow] = useState(false);
  const [pending, run] = useTransition();
  const [opts, setOpts] = useState<Opt[]>([]);
  // add-ons (0066): staff add, remove and confirm them here; the price below follows
  const addons0 = useMemo<AddonChoice[]>(() => (b.addons ?? []).filter((a) => !a.after_booking).map((a) => ({ code: a.code, quantity: a.quantity, hours: a.hours })), [b]);
  const [addons, setAddons] = useState<AddonChoice[]>(addons0);
  const [addonOptions, setAddonOptions] = useState<AddonOption[]>([]);
  const norm = (l: AddonChoice[]) => JSON.stringify(addonsPayload(l).sort((x, y) => x.code.localeCompare(y.code)));
  const addonsChanged = norm(addons) !== norm(addons0);
  // Release 24: choices drive charges. A place changed away from a delivery (or a collection): the fee box of that
  // leg goes back to the booking's amount and is hidden, so its charge is never sent on its own (the database drops a
  // fee set by hand whose choice is gone, migration 0250)
  const set = (k: string) => (x: string | boolean) => { setDone(null); setV((s) => {
    const n = { ...s, [k]: x };
    if (k === 'pickup_kind' || k === 'return_kind') {
      const c: LineChoices = { pickup_kind: String(n.pickup_kind), return_kind: String(n.return_kind) };
      for (const key of ['delivery', 'pickup']) if (!lineLive(key, c) && `fee:${key}` in n) n[`fee:${key}`] = start[`fee:${key}`] ?? '';
    }
    return n; }); };
  // 2026-10-27: amounts typed before or after tax (remembered on this device), and the total the renter pays (after tax).
  // The boxes start with the amounts before tax; after tax they show (and take) the amounts with HST, and what is sent is
  // always before tax (the rental charge tax included, 0112). The rate is the booking's.
  const [taxMode, setTaxMode] = useTaxMode();
  const [totalTyped, setTotalTyped] = useState('');
  const [solvedW, setSolvedW] = useState<number | null>(null);
  const bps = b.hst_bps ?? null;
  // the mode the boxes are in: they start before tax; the device's saved mode (read after hydration) or the toggle
  // converts them in one place (the effect below), so a box never changes meaning (2026-10-30: an "After tax" device
  // sent every fee and the coverage 11.5% low)
  const [boxMode, setBoxMode] = useState<TaxMode>('before');
  const conv = boxMode === 'after' && bps !== null ? 'after' : 'before';
  const hstOfKey = (k: string) => { if (k === 'rental_charge_cents') return true; const l = k === 'coverage' ? coverageLine : k.startsWith('fee:') ? [...feeLines, ...(preview?.booking.lines ?? [])].find((x) => `fee:${x.charge_type}` === k) : undefined; return l ? (l.hst_applies ?? l.hst_cents !== 0) : true; };
  const taxed = (k: string) => k === 'coverage' || k === 'rental_charge_cents' || k.startsWith('fee:');
  const beforeOf = (k: string) => { const c = cents(String(v[k] ?? '')); return c === null ? null : toBeforeTax(c, conv, hstOfKey(k), bps ?? 0); };
  const changed = (k: string) => (taxed(k) ? beforeOf(k) !== cents(String(start[k] ?? '')) : v[k] !== start[k]);
  const totalCents = /^\s*\$?[\d,]+(\.\d{0,2})?\s*$/.test(totalTyped) ? Math.round(Number(totalTyped.replace(/[$,\s]/g, '')) * 100) : null;
  // 0163: the insurer's rate sheet for this car: the daily rate authorized is filled from it when the insurer is chosen
  const sheetFor = (id: unknown) => insurerRates.find((r) => r.insurer_id === id) ?? null;
  const filled = useRef<string | null>((() => { const s0 = sheetFor(b.insurer_id); return s0 && s0.daily_rate_cents === b.insurer_authorized_daily_rate_cents ? dollars(s0.daily_rate_cents) : null; })());
  const firstInsurer = useRef(true);
  useEffect(() => {
    if (firstInsurer.current) { firstInsurer.current = false; return; }
    if (!editable || v.bill_to === 'renter') return;
    const sheet = sheetFor(v.insurer_id);
    const cur = String(v.insurer_authorized_daily_rate_cents ?? '');
    const next = prefillRate(cur, filled.current, sheet);
    filled.current = sheet?.daily_rate_cents != null && next === dollars(sheet.daily_rate_cents) && (!cur.trim() || cur === filled.current || cur === next) ? next : null;
    if (next !== v.insurer_authorized_daily_rate_cents) setV((x) => ({ ...x, insurer_authorized_daily_rate_cents: next }));
  }, [v.insurer_id, v.bill_to]); // eslint-disable-line react-hooks/exhaustive-deps
  const insurerSheet = sheetFor(v.insurer_id);
  const rateState = rateCheck(cents(String(v.insurer_authorized_daily_rate_cents ?? '')), insurerSheet, insurers.find((i) => i.id === v.insurer_id)?.name);

  // the choices that make fee lines, as typed now; a fee line whose choice is gone has no box and is never sent
  const choices: LineChoices = { pickup_kind: String(v.pickup_kind), return_kind: String(v.return_kind), addons: addons.map((a) => a.code) };
  const feeLive = (l: Line) => lineLive(l.charge_type, choices);
  // a fee line the change makes (a delivery chosen now): its box too, empty (the automatic amount)
  const newFeeLines = (preview?.booking.lines ?? []).filter((l) => l.stage === 'booking' && !['rental_charge', 'lead_time', 'price_limit', 'non_refundable_discount', 'staff_discount', 'promo_discount', 'discount'].includes(l.charge_type)
    && !COVERAGE_TYPES.includes(l.charge_type) && !isInsurerFee(l.charge_type) && !feeLines.some((x) => x.charge_type === l.charge_type));
  const boxLines = [...feeLines, ...newFeeLines].filter(feeLive);
  // what differs from the booking as stored, in the database's words
  const payload = useMemo(() => {
    const ch: Record<string, unknown> = {};
    if (changed('vehicle_id')) ch.vehicle_id = v.vehicle_id;
    if (changed('pickup_at') && fromLocalInput(v.pickup_at)) ch.pickup_at = fromLocalInput(v.pickup_at);
    if (changed('return_at') && fromLocalInput(v.return_at)) ch.return_at = fromLocalInput(v.return_at);
    if (changed('booking_type')) ch.booking_type = v.booking_type;
    for (const k of MONEY_KEYS) if (changed(k)) ch[k] = cents(String(v[k])) ?? (k === 'insurer_authorized_daily_rate_cents' ? null : 0);
    if ((changed('insurer_authorized_daily_rate_cents') || changed('insurer_id')) && String(v.insurer_rate_reason).trim()) ch.insurer_rate_reason = String(v.insurer_rate_reason).trim();
    // the cents a line typed after tax may leave (its own HST rounded), for the rental charge to take
    const residual = conv === 'after' ? [...(changed('coverage') && String(v.coverage).trim() ? ['coverage'] : []), ...boxLines.map((x) => `fee:${x.charge_type}`).filter((k) => changed(k))]
      .reduce((sum, k) => { const t = cents(String(v[k] ?? '')); return t === null || !hstOfKey(k) ? sum : sum + t - withTax(beforeTax(t, bps!), bps!); }, 0) : 0;
    if (totalCents !== null && solvedW !== null) { ch.rental_charge_cents = solvedW; ch.price_tax = 'included'; ch.price_reason = String(v.price_reason).trim() || 'Total agreed with the renter'; }
    else if (String(v.rental_charge_cents).trim() && (changed('rental_charge_cents') || changed('price_reason'))) { const c = cents(String(v.rental_charge_cents)); ch.rental_charge_cents = c === null ? null : conv === 'after' ? Math.max(0, c + residual) : c; ch.price_tax = conv === 'after' ? 'included' : 'plus'; ch.price_reason = String(v.price_reason).trim() || null; }
    if (changed('staff_discount_reason') || changed('staff_discount_cents')) ch.staff_discount_reason = String(v.staff_discount_reason).trim() || null;
    if (changed('km_allowance_per_day')) ch.km_allowance_per_day = Number(v.km_allowance_per_day);
    // 0360: the lead-time adjustment, a percentage of the rental charge (empty: the tier when the request came in)
    const ltp: Record<string, unknown> = {};
    if (changed('lead_time_pct')) { const t = String(v.lead_time_pct).trim().replace(/^\+/, '').replace('\u2212', '-'); Object.assign(ltp, t === '' ? { auto: true } : { bps: Math.round(Number(t) * 100) }); }
    for (const k of ['bill_to', 'insurer_id', 'insurer_claim_number', 'insurer_adjuster_name', 'insurer_adjuster_email', 'insurer_adjuster_phone', 'insurer_authorized_until']) if (changed(k)) ch[k] = String(v[k]).trim() || null;
    if (changed('insurer_authorized_days')) ch.insurer_authorized_days = v.insurer_authorized_days ? Number(v.insurer_authorized_days) : null;
    if (changed('dates_provisional')) ch.dates_provisional = v.dates_provisional;
    const p: Record<string, unknown> = { booking: b.id, changes: ch };
    const placeChanged = ['pickup_kind', 'pickup_address', 'pickup_km', 'return_kind', 'return_address', 'return_km'].some(changed);
    if (placeChanged) p.places = {
      pickup_location: { kind: v.pickup_kind, address: String(v.pickup_address).trim() || null, distance_km: v.pickup_km ? Number(v.pickup_km) : null, airport_code: v.pickup_kind === 'airport' ? String(v.pickup_address).trim() : null },
      return_location: { kind: v.return_kind, address: String(v.return_address).trim() || null, distance_km: v.return_km ? Number(v.return_km) : null, airport_code: v.return_kind === 'airport' ? String(v.return_address).trim() : null } };
    // 0132: each fee as its amount for the trip (it was a rate a day before: typing $50 for 3 days gave $150), the Protection Plan too
    const lines: Record<string, number> = {};
    if (changed('coverage') && String(v.coverage).trim()) lines.coverage_sold = beforeOf('coverage') ?? 0;
    if (changed('promo_code')) p.promo_code = String(v.promo_code).trim();
    if (Object.keys(ltp).length) p.lead_time = ltp;
    // 1205: an Admin allows a price outside the car's price limits on this booking (the reason is logged)
    if (changed('price_limit_override')) p.price_limit_override = { on: Boolean(v.price_limit_override), reason: String(v.price_limit_reason).trim() || null };
    for (const l of boxLines.filter((x) => changed(`fee:${x.charge_type}`))) lines[l.charge_type] = beforeOf(`fee:${l.charge_type}`) ?? 0;
    if (Object.keys(lines).length) { p.line_overrides = lines; p.fee_reason = String(v.fee_reason).trim() || 'Changed on the review screen'; }
    if (changed('blocks_calendar')) { p.blocks_calendar = v.blocks_calendar; p.blocks_calendar_reason = String(v.blocks_reason).trim() || null; }
    if (addonsChanged) p.addons = addonsPayload(addons);
    // 0191: the charges to the insurer, a rate a day each (removed with the rest when the booking goes back to the renter)
    const insBefore = b.insurer_fees ?? {};
    const ins = v.bill_to === 'renter' ? insurerFeesRemoval(insBefore)
      : insurerFeesPayload(Object.fromEntries(INSURER_FEES.map((x) => [x.code, String(v[`ifee:${x.code}`] ?? '')])), insBefore);
    if (Object.keys(ins).length) p.insurer_fees = ins;
    return p;
  }, [v, addons, conv, solvedW, totalTyped, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const payChanged = changed('rental_pay') || changed('deposit_pay');
  const dirty = Object.keys(payload.changes as object).length > 0 || Object.keys(payload).some((k) => !['booking', 'changes'].includes(k));
  // an offer that is out (offered, or approved and not paid): edited in place and sent again in one step (0129)
  const out = ['offered', 'pending_payment'].includes(b.status);
  const [revised, setRevised] = useState<string[] | null>(null);

  // live re-pricing, debounced; the payload the preview on screen was priced for
  const [previewKey, setPreviewKey] = useState('');
  const payloadKey = JSON.stringify(payload);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      if (!dirty) { setPreview(null); setProblem(null); return; }
      const r = await adminPreview<{ ok: boolean; error?: string; booking: B; available: boolean; blocker?: string | null }>('booking_preview', payload);
      if (n !== seq.current) return;
      if (!r.ok) { setProblem(r.message || 'The price could not be worked out: check the dates and the car.'); return; }
      if (!r.data.ok) { setProblem(r.data.error || 'The database refused this change.'); setPreview(null); return; }
      setProblem(null); setPreview({ booking: r.data.booking, available: r.data.available, blocker: r.data.blocker ?? null }); setPreviewKey(JSON.stringify(payload));
    }, 350);
    return () => clearTimeout(t);
  }, [payload, dirty, adminPreview]);

  // the add-ons offered for the car and dates (staff see every one; notice is theirs to judge)
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!v.vehicle_id) return;
      const r = await adminPreview<AddonOption[]>('addons_for_car', { vehicle_id: v.vehicle_id, booking: b.id,
        pickup_at: fromLocalInput(v.pickup_at), return_at: fromLocalInput(v.return_at) });
      if (r.ok) setAddonOptions(r.data ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [v.vehicle_id, v.pickup_at, v.return_at, b.id, adminPreview]);

  // the car picker: bookable cars with whether each is free for the dates
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!v.pickup_at || !v.return_at) return;
      const r = await adminPreview<Opt[]>('quote_vehicles', { booking: b.id, pickup_at: fromLocalInput(v.pickup_at), return_at: fromLocalInput(v.return_at) });
      if (r.ok) setOpts(r.data);
    }, 300);
    return () => clearTimeout(t);
  }, [v.pickup_at, v.return_at, b.id, adminPreview]);

  const shown = preview?.booking ?? b;
  // the price on screen is the one for what is typed now (no change: the booking as saved)
  const fresh = !dirty || (!!preview && previewKey === payloadKey);
  // 2026-10-27: the total the renter pays, typed: the rental charge (tax included) is worked out so the total priced is it
  // 2026-12-12 (REQ-1121, "It's just stuck on working"): plain arithmetic on the price on screen (totalState), in the
  // way of typing chosen; a total below the other lines, or held by a price limit, says so at once and cannot be sent
  // REQ-1189: a total typed under the price is cut from the fees first (the short notice fee goes with the typed price,
  // 0360; then the young driver fees, then the Protection Plan) and only then from the rental charge (the solver below).
  // Worked out once per total, from the price before the total; a new total puts the boxes back first.
  const [settled, setSettled] = useState(totalTyped);
  useEffect(() => { const t = setTimeout(() => setSettled(totalTyped), 600); return () => clearTimeout(t); }, [totalTyped]);
  const [autoCut, setAutoCut] = useState<{ total: string; words: string; before: Record<string, string | boolean> | null } | null>(null);
  const cutKey = (c: DiscountCut) => (c.kind === 'protection' ? 'coverage' : `fee:${c.charge_type}`);
  useEffect(() => {
    if (autoCut && autoCut.total !== settled) {
      const was = autoCut.before;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the boxes go back as they were before the cut
      if (was) setV((s) => ({ ...s, ...was }));
      setAutoCut(null); setSolvedW(null);
      return;
    }
    if (autoCut || totalCents === null || settled !== totalTyped) return;
    if (solvedW !== null) { setSolvedW(null); return; }   // the cuts are worked out from the price before the total
    if (!fresh) return;
    const plan = discountOrder(totalCents, conv, { total: shown.total_due_at_booking_cents, hst: shown.hst_at_booking_cents,
      lines: shown.lines.filter((l) => l.stage === 'booking' && l.charged_to_renter !== false) });
    const cuts = plan.cuts.filter((c) => c.kind !== 'short_notice' && cutKey(c) in v);
    const words = discountWords(plan, (c) => money(c, { cents: true }));
    if (!cuts.length) { setAutoCut({ total: settled, words, before: null }); return; }
    const before = Object.fromEntries(cuts.map((c) => [cutKey(c), v[cutKey(c)]!]));
    setV((s) => ({ ...s, ...Object.fromEntries(cuts.map((c) => [cutKey(c), (c.left / 100).toFixed(2)])) }));
    setAutoCut({ total: settled, words, before });
  }, [settled, shown, fresh, totalCents, conv, solvedW]); // eslint-disable-line react-hooks/exhaustive-deps
  const solveTried = useRef(newMemo());
  const [totalSt, setTotalSt] = useState<TotalState | null>(null);
  const othersKey = JSON.stringify({ ...payload, changes: { ...(payload.changes as object), rental_charge_cents: null, price_tax: null, price_reason: null } });
  useEffect(() => { solveTried.current = newMemo(); }, [totalTyped, othersKey, conv]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the state follows the price the database just returned
    if (totalCents === null || !fresh || autoCut?.total !== totalTyped) { setTotalSt(null); return; }   // REQ-1189: after the fee cuts
    const st = totalState(totalCents, conv, bps ?? 0, { total: shown.total_due_at_booking_cents, hst: shown.hst_at_booking_cents,
      lines: shown.lines.filter((l) => l.stage === 'booking' && l.charged_to_renter !== false) }, solveTried.current);
    setTotalSt(st);
    if ((st.kind === 'step' || st.kind === 'closest') && st.w !== solvedW) setSolvedW(st.w);
  }, [shown, fresh, totalTyped, conv, autoCut]); // eslint-disable-line react-hooks/exhaustive-deps
  // the toggle: every box keeps meaning the same money (a line without HST is left as it is)
  useEffect(() => {
    if (bps === null || taxMode === boxMode) return;
    const keys = ['coverage', ...boxLines.map((x) => `fee:${x.charge_type}`), 'rental_charge_cents'];
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the boxes follow the mode in one step
    setV((s) => convertBoxes(s, keys.map((k) => [k, k === 'rental_charge_cents' ? true : hstOfKey(k)] as [string, boolean]), boxMode, taxMode, bps));
    setBoxMode(taxMode);
  }, [taxMode, boxMode, bps]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1121: the total box means before or after tax as the toggle says, so a total typed is cleared, never re-read as the other
  const changeTaxMode = (m: TaxMode) => { if (m !== taxMode && totalTyped) { setTotalTyped(''); setSolvedW(null); } setTaxMode(m); };
  const tw = (k: string) => (conv === 'after' && hstOfKey(k) ? ', HST included' : ', before tax');
  const rentalBox = (hint: string) => totalCents !== null
    ? <p className="small adm-field--wide" data-testid="review-rent-from-total">Rental charge: {solvedW !== null ? `${money(solvedW, { cents: true })} with HST${bps !== null ? ` (${money(beforeTax(solvedW, bps), { cents: true })} before tax)` : ''}, worked out from the total.` : 'worked out from the total.'}</p>
    : <F k="rental_charge_cents" l={`Rental charge typed by hand${conv === 'after' ? ', HST included' : ', before tax'}`} money hint={hint} />;
  const lines = shown.lines.filter((l) => l.stage === 'booking' && l.charged_to_renter !== false && (l.amount_cents !== 0 || l.charge_type === 'rental_charge'));
  const total = shown.bill_to !== 'renter' && shown.renter_due_at_booking_cents !== null ? shown.renter_due_at_booking_cents : shown.total_due_at_booking_cents;
  const diffs: Array<[string, string, string]> = [];
  if (shown.pickup_at !== b.pickup_at) diffs.push(['Pickup', when(b.pickup_at), when(shown.pickup_at)]);
  if (shown.return_at !== b.return_at) diffs.push(['Return', when(b.return_at), when(shown.return_at)]);
  if (shown.vehicle_id !== b.vehicle_id) diffs.push(['Car', b.vehicle?.name ?? '', shown.vehicle?.name ?? '']);
  if (shown.total_due_at_booking_cents !== b.total_due_at_booking_cents) diffs.push(['Total', money(b.total_due_at_booking_cents, { cents: true }), money(shown.total_due_at_booking_cents, { cents: true })]);
  if (shown.deposit_cents !== b.deposit_cents) diffs.push(['Deposit', money(b.deposit_cents), money(shown.deposit_cents)]);
  // eslint-disable-next-line react-hooks/purity -- the expiry shown is from the clock at render, as before (the server sets it again on send)
  const expiresAt = () => new Date(Date.now() + Number(v.expires_hours || offerHours) * 3600_000).toISOString();


  const pays = () => ({ rental_pay_method: v.rental_pay, deposit_pay_method: v.deposit_pay });
  const channels = () => offerChannels({ by_email: Boolean(v.by_email), by_text: Boolean(v.by_text), mobile: b.renter?.mobile ?? '' });
  const tellRenter = Boolean(v.by_email) || Boolean(v.by_text);
  const passed = pickupPassed(String(v.pickup_at ?? ''), useNow());
  // r48: after a save the screen starts again from the booking as saved (the next render's b), so what shows is what the
  // database kept, never the boxes as typed (a box typed by hand stayed "changed" and was sent again with the next save)
  const saved = useRef(false);
  // r50 hotfix2: the button says Sent or Saved only when the database saved it, keeps it, and the confirmation is shown
  // and scrolled to; a refusal shows the database's words and the button stays as it was (never a Sent that was not)
  const pressed = useRef<HTMLElement | null>(null);
  const doneRef = useRef<HTMLParagraphElement>(null);
  const [doneLabel, setDoneLabel] = useState<string | null>(null);
  const answer = (ok: boolean, label?: string) => {
    if (!ok) { setDoneLabel(null); moResult(pressed.current, false); return; }
    setDoneLabel(label ?? 'Saved');
    requestAnimationFrame(() => { doneRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); doneRef.current?.focus({ preventScroll: true }); });
  };
  useEffect(() => {
    if (!saved.current) return;
    saved.current = false;
    setV((s) => {
      const n: Record<string, string | boolean> = { ...start, expires_hours: s.expires_hours ?? start.expires_hours ?? '', by_email: Boolean(s.by_email), by_text: Boolean(s.by_text) };
      return boxMode === 'after' && bps !== null ? convertBoxes(n, ['coverage', 'rental_charge_cents', ...feeLines.map((x) => `fee:${x.charge_type}`)].map((k) => [k, hstOfKey(k)] as [string, boolean]), 'before', 'after', bps) : n;
    });
    setAddons(addons0); setTotalTyped(''); setSolvedW(null); setPreview(null);
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps

  // an offer that is out: saved in place as its next version, sent to the renter or not (0129); no withdraw first
  const revise = (notify: boolean) => { if (busy.current) return; busy.current = true; run(async () => { try {
    setProblem(null); setDone(null);
    if (!fresh) { setProblem('The price is still updating for what you changed: check it, then save.'); return; }
    if (totalCents !== null && !totalSendable(totalSt)) { setProblem('The total typed does not add up yet: see the note under the total, or empty the total box.'); return; }
    if (!dirty && !payChanged && !String(v.message).trim() && !changed('note')) { setProblem('Nothing changed yet: change the offer first.'); return; }
    // set before the save: the action's own response can carry the refreshed booking, and the boxes must start from it
    saved.current = true;
    const body = { ...payload, ...pays(), internal_note: v.note, message: v.message, expires_at: expiresAt(), notify, channels: channels(), expected_version: shownVersion(b), ...ovrBody() };
    const r = await triedTwice(() => offersDo<{ version: number | null; before: Record<string, unknown>; after: Record<string, unknown>; text?: { ok: boolean; reason?: string } | null }>('offer_revise', body,
      [`/admin/bookings/${b.booking_number}`, `/staff/bookings/${b.booking_number}`]));
    if (!r.ok && r.wentThrough) { setDone('The first try went through: the offer is saved. The screen is refreshed.'); answer(true, 'Saved'); router.refresh(); return; }
    if (!r.ok) { saved.current = false; setProblem(r.message); ovrOn.current = false; answer(false); return; }
    setRevised(describeRevision(r.data.before as never, r.data.after as never, (c) => money(c, { cents: true }), when));
    setDone(r.data.version ? `Saved as offer version ${r.data.version}: ${notify ? 'the renter has the update' : 'the renter was not told'}.${r.data.text && !r.data.text.ok ? ` The text was not sent: ${r.data.text.reason}` : ''}` : 'Saved.');
    saved.current = true;
    answer(true, notify ? 'Sent' : 'Saved');
    router.refresh();
  } finally { busy.current = false; } }); };

  // a request: saved as it is (booking_save), or sent as the offer (send_offer)
  const act = (action: 'booking_save' | 'send_offer') => { if (busy.current) return; busy.current = true; run(async () => { try {
    setProblem(null); setDone(null);
    if (!fresh) { setProblem(`The price is still updating for what you changed: check it, then ${action === 'send_offer' ? 'send' : 'save'}.`); return; }
    if (totalCents !== null && !totalSendable(totalSt)) { setProblem('The total typed does not add up yet: see the note under the total, or empty the total box.'); return; }
    if (action === 'booking_save' && !dirty && !payChanged && !changed('note')) { setProblem('Nothing changed yet.'); return; }
    if (action === 'send_offer' && needChoice && !choice && va) { setProblem('Choose "I sourced this client" or "Entered for CarmaCars" (above Send the offer).'); return; }
    // how it is paid, kept before the save or the offer (the review screen's own action knows nothing of it)
    if (payChanged) {
      const p = await offersDo('offer_revise', { booking: b.id, changes: {}, ...pays() });
      if (!p.ok) { setProblem(p.message); return; }
    }
    const body: Record<string, unknown> = { ...payload, internal_note: v.note };
    if (action === 'send_offer') {
      body.message = v.message; body.expires_at = expiresAt(); body.expected_version = shownVersion(b); if (needChoice && choice) body.sales_choice = choice;
      if (bookNow) body.book_now = true;
    }
    saved.current = true;
    Object.assign(body, ovrBody());
    const r = await triedTwice(() => adminAct(action, body, va ? [] : [`/admin/bookings/${b.booking_number}`, '/admin/requests']));
    if (!r.ok && r.wentThrough) { setDone(action === 'send_offer' ? 'The first try went through: the offer is sent. The screen is refreshed.' : 'The first try went through: saved. The screen is refreshed.'); answer(true, action === 'send_offer' ? 'Sent' : 'Saved'); router.refresh(); return; }
    if (!r.ok) { saved.current = false; setProblem(r.message); ovrOn.current = false; answer(false); return; }
    const bn = action === 'send_offer' ? (r.data as { book_now?: { status?: string } } | null)?.book_now?.status : undefined;
    setDone(bn === 'approved' ? 'Booked without the renter\'s approval: the booking waits for payment (the car is taken once it is paid). The renter has one link to sign and pay; or have them sign and pay on this device.'
      : bn === 'requested' ? 'Offer sent. Book it now waits for an Admin\'s approval.'
      : action === 'send_offer' ? 'Offer sent. The renter has it by email and in their account.' : 'Saved. Nothing was sent to the renter.');
    saved.current = true;
    answer(true, action === 'send_offer' ? 'Sent' : 'Saved');
    router.refresh();
  } finally { busy.current = false; } }); };
  // the one main action and the one other action of the screen
  const primary = (e?: { currentTarget: EventTarget | null }) => { pressed.current = (e?.currentTarget as HTMLElement | null) ?? null; return out ? revise(tellRenter) : act('send_offer'); };
  const quiet = (el?: HTMLElement | null) => { pressed.current = el ?? null; return out ? revise(false) : act('booking_save'); };
  const primaryLabel = pending ? (out ? 'Saving' : 'Sending') : doneLabel ? `${doneLabel} ✓` : out ? (tellRenter ? 'Send the update' : 'Save the update (not sent)') : 'Send the offer';
  const sendable = editable && (out || b.status === 'requested');
  // REQ-819: a request a staff member can send starts with the form folded
  const quick = editable && b.status === 'requested' && !out;
  // opened by hand stays open (undoing a change must not fold the form shut under the person)
  const [userOpened, setUserOpened] = useState(false);
  const moreInUse = v.bill_to !== 'renter' || !v.blocks_calendar || String(v.expires_hours) !== String(va ? Math.min(offerHours, 48) : offerHours) || ['booking_type', 'bill_to', 'blocks_calendar', 'by_email', 'by_text', 'note',
    'daily_rate_cents', 'weekend_rate_cents', 'weekly_rate_cents', 'monthly_rate_cents', 'overage_cents_per_km', 'staff_discount_cents', 'staff_discount_reason', 'lead_time_pct', 'price_limit_override'].some(changed) || bookNow || (!!choice && !va);

  // REQ-1430: an offer already out stays folded on the booking page; "Edit the offer" (the review tab) opens it
  const changeOpen = (!quick && !(out && folded)) || !!revert || moreInUse || dirty || addonsChanged || userOpened;
  return (
    <Ctx.Provider value={{ v, set, changed, editable }}>
    <div className="adm-review" data-testid="booking-review" data-guide="review" id="booking-review">
      {/* r48: one form, one main action. Enter in a box saves without sending (never sends to the renter by itself) */}
      <form className="pt-card adm-card adm-form adm-form--narrow rv-form" aria-label={out ? 'Edit the offer' : 'Turn this request into an offer'} onSubmit={(e) => { e.preventDefault(); if (editable && !doneLabel) quiet((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null); }}
        onInputCapture={() => setDoneLabel(null)} onChangeCapture={() => setDoneLabel(null)}>
        <h2 className="d4">{out ? 'Edit the offer' : b.status === 'requested' ? 'Turn this request into an offer' : 'The booking'}</h2>
        {quick && <ol className="rv-steps small" data-testid="review-steps"><li>Check the price and the car on the right: it is filled in from the request and the rate sheet.</li><li>Change something only if you agreed it with the renter.</li><li>Add a message if you like, then press Send the offer.</li></ol>}
        {ownerTrip && <p className="alert alert--info small" role="note" data-testid="review-owner-trip"><span>Owner booking ($0): the owner books their own car. There is nothing to price; only the dates and places matter.</span></p>}
        {revert && <p className="alert alert--info small" role="status" data-testid="review-reverted"><span>Version {revert.version} is loaded as a new offer ({money(revert.total_cents, { cents: true })} when it was sent). The changes are highlighted: check the price, then send it. Nothing changes until you send.</span></p>}
        {out && editable && <p className="pt-note small" data-testid="review-edit-in-place">{b.status === 'pending_payment' ? 'The renter approved this offer and has not paid yet.' : 'This offer is out with the renter.'} To change it, open the car, dates and price below, then press Send the update. No need to withdraw it.</p>}
        {!editable && <p className="pt-note small">You cannot change this offer. Ask customer service or an Admin.</p>}

        {/* REQ-819 (the owner, Dec 6: sending back an offer "still seems rather difficult"): a request is already priced
            from the rate sheet, so the form starts folded. Check the price on the right, add a message, send. Change only
            what differs from the request; an offer that is out, a loaded old version or a change in progress opens it. */}
        <details className="oc-disclose rv-change" data-testid="review-change" open={changeOpen || undefined} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) setUserOpened(true); }}>
          <summary>{quick ? 'Change the car, dates, price or extras (only if needed)' : 'Car, dates, price and extras'}{dirty || addonsChanged ? ' (changed)' : ''}</summary>
          <div className="stack">
          <h3 className="oc-phase rv-sec" id="rv-phase-1"><span className="d4">Car and dates</span></h3>
          <fieldset className="adm-fields" disabled={!editable}>
            <legend className="vh">Car and dates</legend>
            <div className={`field adm-field adm-field--wide${changed('vehicle_id') ? ' adm-diff' : ''}`}>
              <CarPicker id="rv-vehicle_id" value={String(v.vehicle_id)} onChange={set('vehicle_id')} testId="review-car"
                cars={[...(opts.some((o) => o.id === b.vehicle_id) ? [] : [{ id: b.vehicle_id, label: `${b.vehicle?.name} ${b.vehicle?.plate}` }]),
                  ...opts.map((o) => ({ id: o.id, label: `${o.name} ${o.plate ?? ''}${o.free ? '' : ' (not available)'}${o.daily_rate_cents ? `, ${money(o.daily_rate_cents)} a day` : ''}` }))]} />
            </div>
            <F k="pickup_at" l="Pickup" type="datetime-local" />
            <F k="return_at" l="Return" type="datetime-local" />
            <Place leg="pickup" />
            <Place leg="return" />
          </fieldset>

          <h3 className="oc-phase rv-sec" id="rv-phase-2"><span className="d4">Price</span></h3>
          <p className="small muted">Filled in from the rate sheet. Change it only if you agreed another price with the renter.</p>
          <fieldset className="adm-fields" disabled={!editable}>
            <legend className="vh">Price</legend>
            <div className="adm-field--wide">
              <TaxModeToggle value={taxMode} onChange={changeTaxMode} idPrefix="rv" bps={bps}>
                <div className="adm-taxtotal">
                  <div className="field"><label className="label" htmlFor="rv-total-typed">{conv === 'after' ? 'Total the renter pays (after tax, $)' : 'Total before tax ($): HST is added'}</label>
                    <input className="input input--sm" id="rv-total-typed" inputMode="decimal" placeholder={dollars(conv === 'after' ? shown.total_due_at_booking_cents : shown.total_due_at_booking_cents - shown.hst_at_booking_cents)} value={totalTyped} disabled={!editable} onChange={(e) => { setDone(null); setTotalTyped(e.target.value); if (!e.target.value.trim()) setSolvedW(null); }} data-testid="review-total-typed" aria-describedby="rv-total-typed-h" /></div>
                </div>
                <p className="hint" id="rv-total-typed-h" data-testid="review-total-breakdown" aria-live="polite">{totalCents === null ? 'Optional: type the total. Under the price, the short notice fee, the young driver fee and the Protection Plan are cut first, the rental charge last. Empty it to go back.'
                  : problem && !fresh ? `The price could not be worked out: ${problem}`
                  : !fresh || !totalSt || totalSt.kind !== 'match' ? totalWords(totalSt ?? { kind: 'step', w: 0 }, conv, totalCents, (c) => money(c, { cents: true }), (l) => lineLabel(l as Line))
                  : `Before tax: ${shown.lines.filter((l) => l.stage === 'booking' && l.amount_cents !== 0).map((l) => `${lineLabel(l)} ${money(l.amount_cents, { cents: true })}`).join(' + ')}; HST ${money(shown.hst_at_booking_cents, { cents: true })}; total ${money(shown.total_due_at_booking_cents, { cents: true })}.`}</p>
                {totalCents !== null && autoCut?.words ? <p className="hint" data-testid="review-discount-order">{autoCut.words}</p> : null}
              </TaxModeToggle>
            </div>
            {va && <p className="hint adm-field--wide">Rates, fees, discounts and the deposit are set by an Admin. You may type the rental charge with its reason: a price far under the rate sheet is flagged for an Admin.</p>}
            {b.custom_price_reason && <p className="small adm-field--wide" data-testid="review-custom-price">Price typed by hand: {b.price_tax === 'included'
              ? <>{money(b.price_with_tax_cents ?? 0, { cents: true })} tax included ({money(b.rental_charge_cents, { cents: true })} before tax; rate sheet {money(b.rate_sheet_rental_cents ?? 0, { cents: true })})</>
              : <>{money(b.rental_charge_cents, { cents: true })} plus tax (rate sheet {money(b.rate_sheet_rental_cents ?? 0, { cents: true })})</>}. {b.custom_price_reason}{b.price_flags?.length ? ' Flagged for an Admin.' : ''}</p>}
            {rentalBox(b.custom_price_reason ? 'The price typed by hand, as saved: change it here' : va ? 'Leave empty to use the rate sheet' : 'Leave empty to use the rates')}
            <F k="price_reason" l="Reason for the price" />
            {!va && <F k="deposit_cents" l="Deposit" money />}
            <S k="km_allowance_per_day" l="Kilometres a day" options={[...new Set([...kmChoices, b.km_allowance_per_day])].sort((a, z) => a - z).map((k) => [String(k), k === 0 ? 'Unlimited' : `${k} km`])} />
            <F k="coverage" l={`Protection Plan price${tw('coverage')}`} money hint={coverageLine ? 'What the renter pays for the Protection Plan' : 'Only when the renter chose the Protection Plan (option 3)'} />
            <F k="promo_code" l="Promo code" />
          </fieldset>

          <h3 className="oc-phase rv-sec" id="rv-phase-extras"><span className="d4">Extras and fees</span></h3>
          <fieldset className="adm-fields" disabled={!editable} data-testid="review-addons">
            <legend className="vh">Extras and fees</legend>
            <div className={`adm-field--wide${addonsChanged ? ' adm-diff' : ''}`}>
              {(b.addons ?? []).some((a) => a.status === 'pending') && <p className="small"><b>Waiting for confirmation:</b> {(b.addons ?? []).filter((a) => a.status === 'pending').map((a) => a.name).join(', ')}. Keep it to confirm it with the offer, or remove it.</p>}
              <AddonPicker idPrefix="rv" staff compact options={addonOptions} value={addons} onChange={(x) => { setDone(null); setAddons(x); }} />
            </div>
            {boxLines.map((l) => { const k = `fee:${l.charge_type}`; return <div key={l.id} className="adm-field" data-testid={`review-fee-${l.charge_type}`}>
              <F k={k} l={`${lineLabel(l)} (for the trip${tw(k)})`} money hint={start[k] === undefined ? 'Empty: the automatic amount' : undefined} />
              {changed(k) && <p className="small oc-feenote"><span className="adm-b adm-b--amber">Set by hand</span> <button className="btn btn--quiet btn--sm" type="button" onClick={() => set(k)(String(start[k] ?? ''))} data-testid={`review-reset-${l.charge_type}`}>Reset</button></p>}</div>; })}
            {(boxLines.some((l) => changed(`fee:${l.charge_type}`)) || changed('coverage')) && <F k="fee_reason" l="Reason for the fee change (optional)" />}
          </fieldset>

          <h3 className="oc-phase rv-sec" id="rv-phase-pay"><span className="d4">How it is paid</span></h3>
          <fieldset className="adm-fields" disabled={!editable}>
            <legend className="vh">How it is paid</legend>
            <S k="rental_pay" l="The rental is paid by" options={RENTAL_PAY.map(([a, c]) => [a, c])} />
            <S k="deposit_pay" l="The deposit is taken by" options={DEPOSIT_PAY.filter(([a]) => !va || a !== 'none').map(([a, c]) => [a, c])} />
          </fieldset>

          <details className="oc-disclose oc-more" data-testid="review-more-options" open={moreInUse || undefined}>
            <summary>More options{moreInUse ? ' (in use)' : ''}</summary>
            <div className="stack">
              {sendable && <div className="adm-fields">
                <div className="field adm-field"><label className="label" htmlFor="rv-exp">Offer open for</label>
                  <select className="select" id="rv-exp" value={String(v.expires_hours)} onChange={(e) => set('expires_hours')(e.target.value)} data-testid="review-expiry">
                    {[...new Set([6, 12, 24, 48, 72, offerHours])].filter((h) => !va || h <= 48).sort((a, z) => a - z).map((h) => <option key={h} value={h}>{h} hours</option>)}</select></div>
                <div className="field adm-field"><span className="label">Send it by</span>
                  <label className="check" htmlFor="rv-by-email"><input id="rv-by-email" type="checkbox" role="switch" className="switch" checked={Boolean(v.by_email)} onChange={(e) => set('by_email')(e.target.checked)} data-testid="review-by-email" /> <span>Email</span></label>
                  <label className="check" htmlFor="rv-by-text"><input id="rv-by-text" type="checkbox" role="switch" className="switch" checked={Boolean(v.by_text)} onChange={(e) => set('by_text')(e.target.checked)} data-testid="review-by-text" /> <span>Text</span></label>
                  {Boolean(v.by_text) && !hasMobile(b.renter?.mobile) && <p className="small adm-flag" role="note" data-testid="rv-no-mobile">No mobile number for this renter: it goes by email instead.</p>}</div>
              </div>}
              {sendable && !out && needChoice && !va && <SourcedChoice id="rv" value={choice} onChange={setChoice} optional />}
              {sendable && !needChoice && <p className="small muted" data-testid="review-choice">{b.sales_claim_by ? 'Someone said they sourced this client: an Admin decides.' : b.sales_choice === 'sourced' ? 'Marked "I sourced this client".' : 'Entered for CarmaCars.'}</p>}
              {sendable && !out && <div className="field adm-field" data-testid="review-book-now-field"><label className="check" htmlFor="rv-book-now"><input id="rv-book-now" type="checkbox" role="switch" className="switch" checked={bookNow} onChange={(e) => setBookNow(e.target.checked)} data-testid="review-book-now" /> <span>{va ? 'Book it now (no renter approval): an Admin approves first' : 'Book it now (no renter approval)'}</span></label>
                <p className="hint">{va ? 'An Admin approves it in one tap; then the booking waits for payment and the renter gets the link to sign and pay.' : 'The offer is approved at once, the car is taken once it is paid, and the renter gets one link to sign and pay (or signs and pays on this device).'}</p></div>}
              <fieldset className="adm-fields" disabled={!editable}>
                <legend className="pt-kicker">Rates and discounts</legend>
                <S k="booking_type" l="Rate type" options={[['standard', 'Standard'], ['non_refundable', 'Non-refundable']]} />
                {!va && <>
                  <F k="daily_rate_cents" l="Daily" money /><F k="weekend_rate_cents" l="Weekend" money />
                  <F k="weekly_rate_cents" l="Weekly" money /><F k="monthly_rate_cents" l="Monthly" money />
                  <F k="overage_cents_per_km" l="Extra kilometre price" money />
                  <F k="staff_discount_cents" l="Discount" money />
                  <F k="staff_discount_reason" l="Why the discount" />
                  <F k="lead_time_pct" l="Lead-time pricing (%)" hint={`Of the rental charge: 10 for short notice, -5 for booked ahead, 0 for none. Empty: the tier when the request came in.${b.lead_time_source === 'staff' ? ' Set by staff now.' : ''} A price typed by hand replaces it.`} />
                  <div className={`field adm-field adm-field--wide${changed('price_limit_override') ? ' adm-diff' : ''}`} data-testid="review-price-limit"><label className="check"><input type="checkbox" role="switch" className="switch" checked={Boolean(v.price_limit_override)} onChange={(e) => set('price_limit_override')(e.target.checked)} /> <span>Allow a price outside the car&apos;s price limits (Admin only)</span></label>
                    <p className="hint">Off: the rental stays between the owner&apos;s lowest and highest daily rate whatever the discount, promo code or lead-time pricing.{b.price_limit_override && b.price_limit_override_reason ? ` Allowed: ${b.price_limit_override_reason}` : ''}</p></div>
                  {changed('price_limit_override') && Boolean(v.price_limit_override) && <F k="price_limit_reason" l="Why outside the limits (kept in the log)" />}
                </>}
              </fieldset>
              <fieldset className="adm-fields" disabled={!editable}>
                <legend className="pt-kicker">Billing and calendar</legend>
                <S k="bill_to" l="Bill to" options={[['renter', 'Renter'], ['insurer', 'Insurer pays rental and fees'], ['split', 'Insurer pays the rental only']]} />
                {v.bill_to !== 'renter' && <>
                  <S k="insurer_id" l="Insurer" options={[['', 'Choose'], ...insurers.map((i) => [i.id, i.name] as [string, string])]} />
                  <F k="insurer_claim_number" l="Claim number" /><F k="insurer_adjuster_name" l="Adjuster" />
                  <F k="insurer_adjuster_email" l="Adjuster email" type="email" /><F k="insurer_adjuster_phone" l="Adjuster phone" type="tel" />
                  <F k="insurer_authorized_daily_rate_cents" l="Authorized daily rate" money hint={insurerSheet ? `Rate sheet (${insurerSheet.class_label ?? insurerSheet.class_code}): ${rateLine(insurerSheet)}. Empty takes the sheet's.` : undefined} /><F k="insurer_authorized_days" l="Authorized days" />
                  {rateState.state === 'differs' && <><p className="small adm-field--wide" role="note" data-testid="review-rate-differs"><span className="adm-flag">Differs from the rate sheet</span> {rateState.message}</p>
                    <F k="insurer_rate_reason" l="Reason for a different rate" /></>}
                  <F k="insurer_authorized_until" l="Authorized until" type="date" />
                  <div className="field adm-field"><label className="check"><input type="checkbox" role="switch" className="switch" checked={Boolean(v.dates_provisional)} onChange={(e) => set('dates_provisional')(e.target.checked)} /> <span>Dates are provisional</span></label></div>
                  <InsurerFeesFields idPrefix="rv" days={shown.billable_days} disabled={!editable}
                    value={Object.fromEntries(INSURER_FEES.map((x) => [x.code, String(v[`ifee:${x.code}`] ?? '')]))} onChange={(k, x) => set(`ifee:${k}`)(x)} />
                </>}
                {!va && <div className={`field adm-field${changed('blocks_calendar') ? ' adm-diff' : ''}`}><label className="check"><input type="checkbox" role="switch" className="switch" checked={Boolean(v.blocks_calendar)} onChange={(e) => set('blocks_calendar')(e.target.checked)} /> <span>Blocks the calendar</span></label></div>}
                {changed('blocks_calendar') && <F k="blocks_reason" l="Reason for the calendar switch" />}
              </fieldset>
              <div className="field adm-field"><label className="label" htmlFor="rv-note">Internal note (staff only)</label><textarea className="input adm-textarea" id="rv-note" value={String(v.note)} disabled={!editable} onChange={(e) => set('note')(e.target.value)} /></div>
            </div>
          </details>
          </div>
        </details>

        {sendable && <>
          <h3 className="oc-phase rv-sec" id="rv-phase-3"><span className="d4">Message</span></h3>
          <div className="field adm-field"><label className="label" htmlFor="rv-msg">Message to the renter (optional)</label>
            <textarea className="input adm-textarea" id="rv-msg" maxLength={1000} value={String(v.message)} onChange={(e) => set('message')(e.target.value)} placeholder={out || diffs.length ? 'What changed and why' : ''} data-testid="review-message" data-guide="review-message" /></div>
          {va && needChoice && !out && <SourcedChoice id="rv" value={choice} onChange={setChoice} optional={false} />}
        </>}


        {editable && <div className="stack rv-send" id="rv-send" data-testid="review-revise" data-mo-explicit>
          {diffs.length > 0 && <ul className="pt-changes small" aria-label="What changes" data-testid="review-send-diffs">{diffs.map(([k, a, z]) => <li key={k}><span className="small muted">{k}</span><span><del>{a}</del> <span className="vh">changed to</span> <ins>{z}</ins></span></li>)}</ul>}
          {sendable && !out && fresh && <p className="small" data-testid="review-check">The renter gets: {shown.vehicle?.name ?? 'the car'}, {when(shown.pickup_at)} to {when(shown.return_at)}, {money(total, { cents: true })} due at booking. {(preview?.available ?? true) ? 'The car is available.' : <b className="adm-late">The car is not available for these dates.</b>}</p>}
          {!fresh && <p className="small muted" role="status" data-testid="review-updating">Updating the price for what you changed…</p>}
          {sendable && passed && <p className="alert alert--error" role="alert" data-testid="review-pickup-passed"><span>{PICKUP_PASSED}</span></p>}
          {problem && <p className="alert alert--error" role="alert" data-testid="review-problem"><span>{problem}</span></p>}
          {problem && kind === 'admin' && sendable && !pending && /not (open|available)|Exit Date|Being answered|answered by|blocked by/i.test(problem) && (
            <div className="alert alert--warn stack" data-testid="review-override">
              <span>As an Admin you can send this offer anyway. The reason is kept in the booking&apos;s history.</span>
              <div className="field"><label className="label" htmlFor="rv-override-why">Why send it anyway</label>
                <input className="input" id="rv-override-why" value={ovr} maxLength={500} onChange={(e) => setOvr(e.target.value)} data-testid="review-override-reason" /></div>
              <p className="row"><button type="button" className="btn btn--primary" disabled={ovr.trim().length < 3} aria-describedby="why-override-go" data-testid="review-override-go"
                onClick={(e) => { ovrOn.current = true; setProblem(null); const el = e.currentTarget; queueMicrotask(() => { void primary({ currentTarget: el }); }); }}>Send anyway</button><WhyDisabled id="why-override-go" why={ovr.trim().length < 3 ? 'Write why you are sending it anyway first' : null} /></p>
            </div>)}
          {sendable && warnings && <p className="alert alert--warn small" data-testid="review-warnings"><a className="link" href="#send-checks">Check the warnings above before you send</a></p>}
          <ClaimOff />
          <div className="oc-actions">
            {sendable && <><button className="btn btn--primary" type="button" disabled={pending || !fresh || passed || !!doneLabel} onClick={primary} data-testid="review-send" data-guide="review-send" aria-describedby="why-bookingreview-554">{primaryLabel}</button><WhyDisabled id="why-bookingreview-554" why={((!fresh) || (passed)) ? (passed ? 'The pickup time has passed: choose a later pickup first' : 'Refresh the price first') : null} /></>}
            <><button className={sendable ? 'btn btn--quiet' : 'btn btn--primary'} type="submit" disabled={pending || !fresh} data-testid="review-save" aria-describedby="why-bookingreview-555">{pending && !sendable ? 'Saving' : doneLabel && !sendable ? `${doneLabel} ✓` : 'Save without sending'}</button><WhyDisabled id="why-bookingreview-555" why={((!fresh)) ? 'Refresh the reading first' : null} /></>
          </div>
          {done && <p ref={doneRef} tabIndex={-1} className="alert alert--ok" role="status" data-testid="review-done" data-guide="review-done"><span>{done}</span></p>}
          {revised && revised.length > 0 && <ul className="small" data-testid="review-revised">{revised.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>}
      </form>

      <section className="stack" aria-label="Price">
        <div className="pt-card adm-card" data-testid="review-price">
          <div className="pt-card__head"><h2 className="d4">Price {preview ? <span className="adm-b adm-b--amber">Re-priced, not saved</span> : null}</h2><span className="small muted">{shown.billable_days} days · {shown.rate_applied?.replace(/_/g, ' ')}</span></div>
          <dl className="pt-dl pt-dl--money">
            {shown.lines.filter((l) => l.stage === 'booking').map((l) => <div key={l.id}><dt>{lineLabel(l)}</dt><dd>{money(l.amount_cents, { cents: true })}</dd></div>)}
            <div><dt>HST <Info text={lineHelp('hst')} label="What is HST?" /></dt><dd>{money(shown.hst_at_booking_cents, { cents: true })}</dd></div>
            {shown.bill_to !== 'renter' && shown.insurer_share_cents ? <div><dt>Insurer pays</dt><dd>{money(shown.insurer_share_cents, { cents: true })}</dd></div> : null}
            <div><dt><b>Due at booking</b></dt><dd className="pt-total" data-testid="review-total">{money(total, { cents: true })}{!fresh && <span className="small muted"> updating</span>}</dd></div>
          </dl>
          <p className="small" data-testid="review-free">{(preview?.available ?? true) ? 'The car is available for these dates.' : <b className="adm-late">The car is not available for these dates{preview?.blocker ? `: blocked by ${preview.blocker}` : ''}.</b>}</p>
        </div>
        <aside className="adm-renter-view" aria-label="The offer as the renter sees it" data-testid="renter-preview">
          <p className="pt-kicker">The offer as the renter sees it</p>
          <h3 className="d4">Your offer for the {shown.vehicle?.name}</h3>
          <p className="pt-note small"><b>The car is yours once your payment is in. First to pay gets it.</b> Approve, sign the agreement and pay before pickup.</p>
          {String(v.message).trim() && <div><b className="small">Message from our team</b><p className="small">{String(v.message)}</p></div>}
          {diffs.length > 0 && <ul className="pt-changes">{diffs.map(([k, a, z]) => <li key={k}><span className="small muted">{k}</span><span><del>{a}</del> <span className="vh">changed to</span> <ins>{z}</ins></span></li>)}</ul>}
          <dl className="pt-dl small">
            <div><dt>Pickup</dt><dd>{when(shown.pickup_at)}, {ourPlace(shown.pickup_place, ourAddr) ?? 'our location'}</dd></div>
            <div><dt>Return</dt><dd>{when(shown.return_at)}, {ourPlace(shown.return_place, ourAddr) ?? 'our location'}</dd></div>
            <div><dt>Deposit at pickup</dt><dd>{v.deposit_pay === 'none' ? 'No deposit' : money(shown.deposit_cents)}{['cash', 'e_transfer'].includes(String(v.deposit_pay)) && shown.deposit_cents > 0 && <span className="small muted" data-testid="offer-deposit-offline"> on a credit card; by e-Transfer or cash it is the multiple set in Program settings (2x by default), shown to the renter before they pay and on the Money tab</span>}</dd></div>
            {shown.km_allowance_total ? <div><dt>Kilometres</dt><dd>{shown.km_allowance_total} km included, then {money(shown.overage_cents_per_km, { cents: true })} per km</dd></div> : null}
          </dl>
          <dl className="pt-dl pt-dl--money small">
            {lines.map((l) => <div key={l.id}><dt>{lineLabel(l)} <Info text={lineHelp(l.charge_type)} label={`What is ${lineLabel(l)}?`} /></dt><dd>{money(l.amount_cents, { cents: true })}</dd></div>)}
            <div><dt>HST</dt><dd>{money(shown.hst_at_booking_cents, { cents: true })}</dd></div>
            <div><dt><b>Total due at booking</b></dt><dd><b>{money(total, { cents: true })}</b></dd></div>
          </dl>
          {/* from the clock: the server and the browser can be a minute apart, so the text may differ on hydration */}
          <p className="small muted" suppressHydrationWarning>Open until {when(expiresAt())}</p>
        </aside>
      </section>

    </div>
    </Ctx.Provider>
  );
}


/** r35a (1300): the review's boxes for an old offer version (ops_read offer_revert): car, dates, rate type, rates, deposit,
 *  km, discount, the fee lines and the Protection Plan price, the promo code and the message. The rental charge is typed
 *  only when it differs from the booking's now (else the rate sheet prices it the same). */
export function revertValues(r: Revert, b: B, start: Record<string, string | boolean>): Record<string, string | boolean> {
  const c = r.changes as Record<string, unknown>;
  const out: Record<string, string | boolean> = {};
  const money2 = (x: unknown) => (typeof x === 'number' ? (x / 100).toFixed(2) : null);
  if (typeof c.vehicle_id === 'string') out.vehicle_id = c.vehicle_id;
  if (typeof c.pickup_at === 'string') out.pickup_at = toLocalInput(c.pickup_at);
  if (typeof c.return_at === 'string') out.return_at = toLocalInput(c.return_at);
  if (typeof c.booking_type === 'string') out.booking_type = c.booking_type;
  for (const k of MONEY_KEYS) { const m = money2(c[k]); if (m !== null && k !== 'insurer_authorized_daily_rate_cents') out[k] = m; }
  if (typeof c.km_allowance_per_day === 'number') out.km_allowance_per_day = String(c.km_allowance_per_day);
  if (typeof c.staff_discount_reason === 'string') out.staff_discount_reason = c.staff_discount_reason;
  if (typeof c.rental_charge_cents === 'number' && c.rental_charge_cents !== b.rental_charge_cents) {
    out.rental_charge_cents = (c.rental_charge_cents / 100).toFixed(2); out.price_tax = 'plus'; out.price_reason = `Back to offer version ${r.version}`;
  }
  for (const [k, cents0] of Object.entries(r.lines)) {
    if (k === 'coverage_sold') out.coverage = (cents0 / 100).toFixed(2);
    else if (`fee:${k}` in start) out[`fee:${k}`] = (cents0 / 100).toFixed(2);
  }
  if (r.promo_code !== String(start.promo_code ?? '')) out.promo_code = r.promo_code;
  out.message = r.message;
  return out;
}
