import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Chip, Field, Line, Notice, Pair, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { money, when } from '@/logic/format';
import type { ClientComp } from '../types';
import { useAnchor } from '@/ui/screen/anchors';
import { Fold, Head, Hint, Label, Radios, Select, Small, Toggle, cents$, instantOf, localParts, useCall, type Res } from './parts';
import {
  DEPOSIT_PAY, INSURER_FEES, PICKUP_PASSED, RENTAL_PAY, TAX_MODE_OPTIONS, beforeTax, convertBoxes, describeRevision, feeForDays, hasMobile, insurerFeesPayload, insurerFeesRemoval,
  isInsurerFee, lineLive, offerChannels, pickupPassed, prefillRate, rateCheck, rateLine, rateProblem, solveRental, toBeforeTax, totalDifference, typedFrom, withTax,
  type LineChoices, type Revert, type SheetRate, type TaxMode
} from './rules';
import { CarPick } from '../common/car-pick';
import { ClaimOff } from './changes';

// The native counterpart of web/src/features/admin/BookingReview.tsx#BookingReview: review and adjust a booking request
// or an offer that is out, priced live by the database (adminPreview booking_preview), and one main action: Send the
// offer (send_offer) or Send the update (offersDo offer_revise), with Save without sending beside it. The same words,
// fields and steps as the website; laid out for a phone.
interface Line { id: string; charge_type: string; description: string | null; amount_cents: number; hst_cents: number; hst_applies?: boolean; stage: string; charged_to_renter: boolean }
interface AddonOption { id: string; code: string; name: string; pricing_unit: 'per_trip' | 'per_day' | 'per_hour'; unit_price_cents: number; max_per_booking: number; min_hours: number | null; notice_ok: boolean; available: number | null; max_days: number | null; cap_cents: number | null }
interface AddonChoice { code: string; quantity: number; hours?: number | null }
interface B {
  id: string; booking_number: string; status: string; vehicle_id: string; pickup_at: string; return_at: string; booking_type: string;
  daily_rate_cents: number; weekend_rate_cents: number; weekly_rate_cents: number; monthly_rate_cents: number; rental_charge_cents: number;
  staff_discount_cents: number; staff_discount_reason: string | null; deposit_cents: number; km_allowance_per_day: number; km_allowance_total: number | null; overage_cents_per_km: number;
  billable_days: number; rate_applied: string | null; pickup_method: string; return_method: string; pickup_place: string | null; return_place: string | null;
  pickup_location_kind: string | null; return_location_kind: string | null; pickup_distance_km: number | null; return_distance_km: number | null;
  bill_to: string; insurer_id: string | null; insurer_claim_number: string | null; insurer_adjuster_name: string | null; insurer_adjuster_email: string | null; insurer_adjuster_phone: string | null;
  insurer_authorized_daily_rate_cents: number | null; insurer_authorized_days: number | null; insurer_authorized_until: string | null; dates_provisional: boolean; blocks_calendar: boolean; notes: string | null;
  hst_at_booking_cents: number; total_due_at_booking_cents: number; renter_due_at_booking_cents: number | null; insurer_share_cents: number | null; promo_code: string | null;
  vehicle: { id: string; name: string; plate: string | null } | null; lines: Line[];
  addons?: Array<{ code: string; name: string; quantity: number; hours: number | null; status: string; after_booking: boolean }>;
  sales_choice?: 'sourced' | 'for_carmacars' | null; sales_claim_by?: string | null; rate_sheet_rental_cents?: number | null; custom_price_reason?: string | null; price_flags?: string[];
  price_tax?: 'plus' | 'included' | null; price_with_tax_cents?: number | null; renter?: { mobile: string | null } | null; rental_pay_method?: string; deposit_pay_method?: string; hst_bps?: number;
  insurer_fees?: Record<string, number>; lead_time_bps?: number | null; lead_time_source?: 'auto' | 'staff' | null; price_limit_override?: boolean | null; price_limit_override_reason?: string | null;
  current_offer_version?: number | null;
}
type Opt = { id: string; name: string; plate: string | null; free: boolean; daily_rate_cents: number | null };
type Choice = '' | 'sourced' | 'for_carmacars';
type V = Record<string, string | boolean>;

const leadPct = (bps: number | null | undefined) => (bps ? String(bps / 100) : '');
const COVERAGE_TYPES = ['coverage_sold', 'coverage', 'coverage_option', 'carmacars_coverage', 'coverage_daily'];
const RENTAL_TYPES = ['rental_charge', 'lead_time', 'price_limit', 'non_refundable_discount', 'staff_discount', 'promo_discount', 'discount'];
const MONEY_KEYS = ['daily_rate_cents', 'weekend_rate_cents', 'weekly_rate_cents', 'monthly_rate_cents', 'staff_discount_cents', 'deposit_cents', 'overage_cents_per_km', 'insurer_authorized_daily_rate_cents'] as const;
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
const cents = (s: string) => { const n = Number(String(s).replace(/[$,\s]/g, '')); return s.trim() === '' || !Number.isFinite(n) ? null : Math.round(n * 100); };
const lineLabel = (l: Line) => l.description || l.charge_type.replace(/_/g, ' ');
const localInput = (iso: string | null | undefined) => localParts(iso).join('T').replace(/^T$/, '');
const fromLocal = (s: unknown) => { const [d = '', t = ''] = String(s ?? '').split('T'); return instantOf(d, t); };
const addonsPayload = (list: AddonChoice[]) => list.filter((c) => c.quantity > 0).map((c) => ({ code: c.code, quantity: c.quantity, ...(c.hours ? { hours: c.hours } : {}) }));
const addonPrice = (o: AddonOption) => o.pricing_unit === 'per_day' ? [`${money(o.unit_price_cents)} a day`, o.max_days ? `at most ${o.max_days} days` : '', o.cap_cents != null ? `up to ${money(o.cap_cents)} a trip` : ''].filter(Boolean).join(', ')
  : o.pricing_unit === 'per_hour' ? [`${money(o.unit_price_cents)} an hour`, o.min_hours ? `${o.min_hours} hours minimum` : '', o.cap_cents != null ? `up to ${money(o.cap_cents)}` : ''].filter(Boolean).join(', ') : `${money(o.unit_price_cents)} a trip`;

// BR-463: a send that meets a slow database tries once more, never twice over (the same expected_version both times)
const BUSY = /\b50[234]\b|time(d)?[ -]?out|busy|gateway|failed to fetch|network|try again in a/i;
const WENT_THROUGH = /^Changed by |^Already answered|changed since you opened/i;
type Tried<T> = { ok: true; data: T } | { ok: false; message: string; wentThrough?: boolean };
async function triedTwice<T>(call: () => Promise<Res<T>>): Promise<Tried<T>> {
  let r = await call();
  if (r.ok || !BUSY.test(r.message)) return r;
  await new Promise((res) => setTimeout(res, 2000));
  r = await call();
  if (r.ok) return r;
  if (WENT_THROUGH.test(r.message)) return { ok: false, message: r.message, wentThrough: true };
  return { ok: false, message: BUSY.test(r.message) ? 'The server is busy and did not answer twice. Nothing was sent twice: wait a minute, then press the button once more.' : r.message };
}

type CtxT = { v: V; set: (k: string) => (x: string | boolean) => void; changed: (k: string) => boolean; editable: boolean };
const Ctx = createContext<CtxT>({ v: {}, set: () => () => {}, changed: () => false, editable: false });
/** A box of the form; a box changed from the booking is marked (the web's adm-diff). */
function F({ k, l, hint, money: m, kb }: { k: string; l: string; hint?: string; money?: boolean; kb?: 'email' | 'tel' | 'num' }) {
  const { v, set, changed, editable } = useContext(Ctx);
  return (
    <View style={changed(k) ? { borderLeftWidth: 3, borderLeftColor: color.warn, paddingLeft: space.sm } : undefined}>
      <Field label={`${l}${m ? ' ($)' : ''}`} value={String(v[k] ?? '')} editable={editable} onChangeText={set(k)} help={hint} testID={`rv-${k}`}
        keyboardType={m ? 'decimal-pad' : kb === 'email' ? 'email-address' : kb === 'tel' ? 'phone-pad' : kb === 'num' ? 'number-pad' : 'default'} autoCapitalize={kb === 'email' ? 'none' : 'sentences'} />
    </View>
  );
}
/** A date and time box: the phone's own pickers, the value Toronto wall-clock ("2026-11-20T10:00"). */
function DT({ k, l }: { k: string; l: string }) {
  const { v, set, changed, editable } = useContext(Ctx);
  const [d = '', t = ''] = String(v[k] ?? '').split('T');
  return (
    <View pointerEvents={editable ? 'auto' : 'none'} style={[{ flexDirection: 'row', gap: space.sm }, changed(k) && { borderLeftWidth: 3, borderLeftColor: color.warn, paddingLeft: space.sm }]}>
      <WhenField label={`${l}: day`} mode="date" value={d} onChange={(x) => set(k)(`${x}T${t || '10:00'}`)} testID={`rv-${k}-day`} />
      <WhenField label="Time" mode="time" value={t} onChange={(x) => set(k)(`${d}T${x}`)} testID={`rv-${k}-time`} />
    </View>
  );
}
function S({ k, l, options }: { k: string; l: string; options: Array<[string, string]> }) {
  const { v, set, editable } = useContext(Ctx);
  return <Select label={l} value={String(v[k] ?? '')} options={options} onChange={set(k)} disabled={!editable} testID={`rv-${k}`} />;
}
function T({ k, l, hint }: { k: string; l: string; hint?: string }) {
  const { v, set, editable } = useContext(Ctx);
  return <Toggle label={l} on={Boolean(v[k])} onChange={set(k)} hint={hint} disabled={!editable} testID={`rv-${k}`} />;
}
function Place({ leg }: { leg: 'pickup' | 'return' }) {
  const { v } = useContext(Ctx);
  return (
    <>
      <S k={`${leg}_kind`} l={leg === 'pickup' ? 'Pickup place' : 'Return place'} options={[['our_location', 'Our location'], ['delivery', leg === 'pickup' ? 'We deliver' : 'We collect'], ['airport', 'Airport'], ['owner_location', 'Owner\'s location']]} />
      {v[`${leg}_kind`] === 'airport' ? <F k={`${leg}_address`} l="Airport code (YYZ, YTZ)" /> : null}
      {v[`${leg}_kind`] === 'delivery' ? <F k={`${leg}_address`} l="Address" /> : null}
      {v[`${leg}_kind`] === 'delivery' ? <F k={`${leg}_km`} l="Distance (km)" hint="From the delivery origin; prices the delivery fee" kb="num" /> : null}
    </>
  );
}
const Sec = ({ t }: { t: string }) => <Text accessibilityRole="header" style={[type.h3, { marginTop: space.lg, marginBottom: space.sm }]}>{t}</Text>;
const Diffs = ({ diffs }: { diffs: Array<[string, string, string]> }) => (
  <View accessibilityLabel="What changes" style={{ marginBottom: space.sm }}>
    {diffs.map(([k, a, z]) => (
      <View key={k} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingVertical: 3 }} accessible accessibilityLabel={`${k}: ${a} changed to ${z}`}>
        <Small>{k}</Small><Text style={[type.small, { textDecorationLine: 'line-through' }]}>{a}</Text><Text style={[type.small, { color: color.ink, fontFamily: font.semi }]}>{z}</Text>
      </View>))}
  </View>
);

export const BookingReview: ClientComp<{ b: B; insurers: Array<{ id: string; name: string }>; kmChoices: number[]; offerHours: number; editable: boolean; insurerRates?: SheetRate[]; revert?: Revert | null; ownerTrip?: boolean; warnings?: boolean; noCredit?: boolean }> = ({ p, ctx }) => {
  const { b, insurers, kmChoices, offerHours, editable, insurerRates = [], revert = null, ownerTrip = false, warnings = false } = p;
  const { act } = useCall();
  const va = false; // the app is the Admin's door (useDoor kind admin)
  const coverageLine = b.lines.find((l) => COVERAGE_TYPES.includes(l.charge_type));
  const feeLines = b.lines.filter((l) => l.stage === 'booking' && !RENTAL_TYPES.includes(l.charge_type) && !COVERAGE_TYPES.includes(l.charge_type) && !isInsurerFee(l.charge_type));
  const start = useMemo(() => ({
    vehicle_id: b.vehicle_id, pickup_at: localInput(b.pickup_at), return_at: localInput(b.return_at), booking_type: b.booking_type,
    ...Object.fromEntries(MONEY_KEYS.map((k) => [k, dollars(b[k] as number | null)])),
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
  }) as V, [b, offerHours]); // eslint-disable-line react-hooks/exhaustive-deps
  const [v, setV] = useState<V>(() => (revert ? { ...start, ...revertValues(revert, b, start) } : start));
  const [preview, setPreview] = useState<{ booking: B; available: boolean; blocker?: string | null } | null>(null);
  const needChoice = !b.sales_choice && !b.sales_claim_by;
  const [choice, setChoice] = useState<Choice>(p.noCredit && needChoice ? 'for_carmacars' : '');
  const [problem, setProblem] = useState<string | null>(null);
  const [ovr, setOvr] = useState('');
  const ovrOn = useRef(false);
  const ovrBody = () => { const on = ovrOn.current; ovrOn.current = false; return on && ovr.trim().length >= 3 ? { override_reason: ovr.trim() } : {}; };
  const [done, setDone] = useState<string | null>(null);
  const [bookNow, setBookNow] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [opts, setOpts] = useState<Opt[]>([]);
  const addons0 = useMemo<AddonChoice[]>(() => (b.addons ?? []).filter((a) => !a.after_booking).map((a) => ({ code: a.code, quantity: a.quantity, hours: a.hours })), [b]);
  const [addons, setAddons] = useState<AddonChoice[]>(addons0);
  const [addonOptions, setAddonOptions] = useState<AddonOption[]>([]);
  const norm = (l: AddonChoice[]) => JSON.stringify(addonsPayload(l).sort((x, y) => x.code.localeCompare(y.code)));
  const addonsChanged = norm(addons) !== norm(addons0);
  const set = (k: string) => (x: string | boolean) => { setDone(null); setDoneLabel(null); setV((s) => {
    const n = { ...s, [k]: x };
    if (k === 'pickup_kind' || k === 'return_kind') {
      const c: LineChoices = { pickup_kind: String(n.pickup_kind), return_kind: String(n.return_kind) };
      for (const key of ['delivery', 'pickup']) if (!lineLive(key, c) && `fee:${key}` in n) n[`fee:${key}`] = start[`fee:${key}`] ?? '';
    }
    return n; }); };
  const [taxMode, setTaxMode] = useState<TaxMode>('before');
  const [totalTyped, setTotalTyped] = useState('');
  const [solvedW, setSolvedW] = useState<number | null>(null);
  const bps = b.hst_bps ?? null;
  const [boxMode, setBoxMode] = useState<TaxMode>('before');
  const conv = boxMode === 'after' && bps !== null ? 'after' : 'before';
  const hstOfKey = (k: string) => { if (k === 'rental_charge_cents') return true; const l = k === 'coverage' ? coverageLine : k.startsWith('fee:') ? [...feeLines, ...(preview?.booking.lines ?? [])].find((x) => `fee:${x.charge_type}` === k) : undefined; return l ? (l.hst_applies ?? l.hst_cents !== 0) : true; };
  const taxed = (k: string) => k === 'coverage' || k === 'rental_charge_cents' || k.startsWith('fee:');
  const beforeOf = (k: string) => { const c = cents(String(v[k] ?? '')); return c === null ? null : toBeforeTax(c, conv, hstOfKey(k), bps ?? 0); };
  const changed = (k: string) => (taxed(k) ? beforeOf(k) !== cents(String(start[k] ?? '')) : v[k] !== start[k]);
  const totalCents = /^\s*\$?[\d,]+(\.\d{0,2})?\s*$/.test(totalTyped) ? Math.round(Number(totalTyped.replace(/[$,\s]/g, '')) * 100) : null;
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

  const choices: LineChoices = { pickup_kind: String(v.pickup_kind), return_kind: String(v.return_kind), addons: addons.map((a) => a.code) };
  const newFeeLines = (preview?.booking.lines ?? []).filter((l) => l.stage === 'booking' && !RENTAL_TYPES.includes(l.charge_type) && !COVERAGE_TYPES.includes(l.charge_type) && !isInsurerFee(l.charge_type) && !feeLines.some((x) => x.charge_type === l.charge_type));
  const boxLines = [...feeLines, ...newFeeLines].filter((l) => lineLive(l.charge_type, choices));
  const payload = useMemo(() => {
    const ch: Record<string, unknown> = {};
    if (changed('vehicle_id')) ch.vehicle_id = v.vehicle_id;
    if (changed('pickup_at') && fromLocal(v.pickup_at)) ch.pickup_at = fromLocal(v.pickup_at);
    if (changed('return_at') && fromLocal(v.return_at)) ch.return_at = fromLocal(v.return_at);
    if (changed('booking_type')) ch.booking_type = v.booking_type;
    for (const k of MONEY_KEYS) if (changed(k)) ch[k] = cents(String(v[k])) ?? (k === 'insurer_authorized_daily_rate_cents' ? null : 0);
    if ((changed('insurer_authorized_daily_rate_cents') || changed('insurer_id')) && String(v.insurer_rate_reason).trim()) ch.insurer_rate_reason = String(v.insurer_rate_reason).trim();
    const residual = conv === 'after' ? [...(changed('coverage') && String(v.coverage).trim() ? ['coverage'] : []), ...boxLines.map((x) => `fee:${x.charge_type}`).filter((k) => changed(k))]
      .reduce((sum, k) => { const t = cents(String(v[k] ?? '')); return t === null || !hstOfKey(k) ? sum : sum + t - withTax(beforeTax(t, bps!), bps!); }, 0) : 0;
    if (totalCents !== null && solvedW !== null) { ch.rental_charge_cents = solvedW; ch.price_tax = 'included'; ch.price_reason = String(v.price_reason).trim() || 'Total agreed with the renter'; }
    else if (String(v.rental_charge_cents).trim() && (changed('rental_charge_cents') || changed('price_reason'))) { const c = cents(String(v.rental_charge_cents)); ch.rental_charge_cents = c === null ? null : conv === 'after' ? Math.max(0, c + residual) : c; ch.price_tax = conv === 'after' ? 'included' : 'plus'; ch.price_reason = String(v.price_reason).trim() || null; }
    if (changed('staff_discount_reason') || changed('staff_discount_cents')) ch.staff_discount_reason = String(v.staff_discount_reason).trim() || null;
    if (changed('km_allowance_per_day')) ch.km_allowance_per_day = Number(v.km_allowance_per_day);
    const ltp: Record<string, unknown> = {};
    if (changed('lead_time_pct')) { const t = String(v.lead_time_pct).trim().replace(/^\+/, '').replace('−', '-'); Object.assign(ltp, t === '' ? { auto: true } : { bps: Math.round(Number(t) * 100) }); }
    for (const k of ['bill_to', 'insurer_id', 'insurer_claim_number', 'insurer_adjuster_name', 'insurer_adjuster_email', 'insurer_adjuster_phone', 'insurer_authorized_until']) if (changed(k)) ch[k] = String(v[k]).trim() || null;
    if (changed('insurer_authorized_days')) ch.insurer_authorized_days = v.insurer_authorized_days ? Number(v.insurer_authorized_days) : null;
    if (changed('dates_provisional')) ch.dates_provisional = v.dates_provisional;
    const out: Record<string, unknown> = { booking: b.id, changes: ch };
    if (['pickup_kind', 'pickup_address', 'pickup_km', 'return_kind', 'return_address', 'return_km'].some(changed)) out.places = {
      pickup_location: { kind: v.pickup_kind, address: String(v.pickup_address).trim() || null, distance_km: v.pickup_km ? Number(v.pickup_km) : null, airport_code: v.pickup_kind === 'airport' ? String(v.pickup_address).trim() : null },
      return_location: { kind: v.return_kind, address: String(v.return_address).trim() || null, distance_km: v.return_km ? Number(v.return_km) : null, airport_code: v.return_kind === 'airport' ? String(v.return_address).trim() : null } };
    const lines: Record<string, number> = {};
    if (changed('coverage') && String(v.coverage).trim()) lines.coverage_sold = beforeOf('coverage') ?? 0;
    if (changed('promo_code')) out.promo_code = String(v.promo_code).trim();
    if (Object.keys(ltp).length) out.lead_time = ltp;
    if (changed('price_limit_override')) out.price_limit_override = { on: Boolean(v.price_limit_override), reason: String(v.price_limit_reason).trim() || null };
    for (const l of boxLines.filter((x) => changed(`fee:${x.charge_type}`))) lines[l.charge_type] = beforeOf(`fee:${l.charge_type}`) ?? 0;
    if (Object.keys(lines).length) { out.line_overrides = lines; out.fee_reason = String(v.fee_reason).trim() || 'Changed on the review screen'; }
    if (changed('blocks_calendar')) { out.blocks_calendar = v.blocks_calendar; out.blocks_calendar_reason = String(v.blocks_reason).trim() || null; }
    if (addonsChanged) out.addons = addonsPayload(addons);
    const insBefore = b.insurer_fees ?? {};
    const ins = v.bill_to === 'renter' ? insurerFeesRemoval(insBefore) : insurerFeesPayload(Object.fromEntries(INSURER_FEES.map((x) => [x.code, String(v[`ifee:${x.code}`] ?? '')])), insBefore);
    if (Object.keys(ins).length) out.insurer_fees = ins;
    return out;
  }, [v, addons, conv, solvedW, totalTyped, preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const payChanged = changed('rental_pay') || changed('deposit_pay');
  const dirty = Object.keys(payload.changes as object).length > 0 || Object.keys(payload).some((k) => !['booking', 'changes'].includes(k));
  const out = ['offered', 'pending_payment'].includes(b.status);
  const [revised, setRevised] = useState<string[] | null>(null);

  // live re-pricing, a moment after the last change
  const [previewKey, setPreviewKey] = useState('');
  const payloadKey = JSON.stringify(payload);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const t = setTimeout(async () => {
      if (!dirty) { setPreview(null); setProblem(null); return; }
      const r = await act<{ ok: boolean; error?: string; booking: B; available: boolean; blocker?: string | null }>('preview', 'booking_preview', payload);
      if (n !== seq.current) return;
      if (!r.ok) { setProblem(r.message || 'The price could not be worked out: check the dates and the car.'); return; }
      if (!r.data.ok) { setProblem(r.data.error || 'The database refused this change.'); setPreview(null); return; }
      setProblem(null); setPreview({ booking: r.data.booking, available: r.data.available, blocker: r.data.blocker ?? null }); setPreviewKey(JSON.stringify(payload));
    }, 350);
    return () => clearTimeout(t);
  }, [payloadKey, dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!v.vehicle_id) return;
      const r = await act<AddonOption[]>('preview', 'addons_for_car', { vehicle_id: v.vehicle_id, booking: b.id, pickup_at: fromLocal(v.pickup_at), return_at: fromLocal(v.return_at) });
      if (r.ok) setAddonOptions(r.data ?? []);
    }, 300);
    return () => clearTimeout(t);
  }, [v.vehicle_id, v.pickup_at, v.return_at, b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(async () => {
      if (!v.pickup_at || !v.return_at) return;
      const r = await act<Opt[]>('preview', 'quote_vehicles', { booking: b.id, pickup_at: fromLocal(v.pickup_at), return_at: fromLocal(v.return_at) });
      if (r.ok) setOpts(r.data);
    }, 300);
    return () => clearTimeout(t);
  }, [v.pickup_at, v.return_at, b.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = preview?.booking ?? b;
  const fresh = !dirty || (!!preview && previewKey === payloadKey);
  const solveSteps = useRef(0);
  const othersKey = JSON.stringify({ ...payload, changes: { ...(payload.changes as object), rental_charge_cents: null, price_tax: null, price_reason: null } });
  useEffect(() => { solveSteps.current = 0; }, [totalTyped, othersKey]);
  useEffect(() => {
    if (totalCents === null || !fresh) return;
    const t = shown.total_due_at_booking_cents;
    if (t === totalCents || solveSteps.current >= 6) return;
    const rl = shown.lines.find((l) => l.stage === 'booking' && l.charge_type === 'rental_charge');
    const w = solveRental(totalCents, t, rl ? rl.amount_cents + rl.hst_cents : 0);
    if (w === null || w === solvedW) return;
    solveSteps.current += 1;
    setSolvedW(w);
  }, [shown, fresh, totalTyped]); // eslint-disable-line react-hooks/exhaustive-deps
  const difference = fresh ? totalDifference(shown.total_due_at_booking_cents, totalCents, cents$) : '';
  useEffect(() => {
    if (bps === null || taxMode === boxMode) return;
    const keys = ['coverage', ...boxLines.map((x) => `fee:${x.charge_type}`), 'rental_charge_cents'];
    setV((s) => convertBoxes(s, keys.map((k) => [k, k === 'rental_charge_cents' ? true : hstOfKey(k)] as [string, boolean]), boxMode, taxMode, bps));
    setBoxMode(taxMode);
  }, [taxMode, boxMode, bps]); // eslint-disable-line react-hooks/exhaustive-deps
  const tw = (k: string) => (conv === 'after' && hstOfKey(k) ? ', HST included' : ', before tax');
  const lines = shown.lines.filter((l) => l.stage === 'booking' && l.charged_to_renter !== false && (l.amount_cents !== 0 || l.charge_type === 'rental_charge'));
  const total = shown.bill_to !== 'renter' && shown.renter_due_at_booking_cents !== null ? shown.renter_due_at_booking_cents : shown.total_due_at_booking_cents;
  const diffs: Array<[string, string, string]> = [];
  if (shown.pickup_at !== b.pickup_at) diffs.push(['Pickup', when(b.pickup_at), when(shown.pickup_at)]);
  if (shown.return_at !== b.return_at) diffs.push(['Return', when(b.return_at), when(shown.return_at)]);
  if (shown.vehicle_id !== b.vehicle_id) diffs.push(['Car', b.vehicle?.name ?? '', shown.vehicle?.name ?? '']);
  if (shown.total_due_at_booking_cents !== b.total_due_at_booking_cents) diffs.push(['Total', cents$(b.total_due_at_booking_cents), cents$(shown.total_due_at_booking_cents)]);
  if (shown.deposit_cents !== b.deposit_cents) diffs.push(['Deposit', money(b.deposit_cents), money(shown.deposit_cents)]);
  const expiresAt = () => new Date(Date.now() + Number(v.expires_hours || offerHours) * 3600_000).toISOString();
  const pays = () => ({ rental_pay_method: v.rental_pay, deposit_pay_method: v.deposit_pay });
  const channels = () => offerChannels({ by_email: Boolean(v.by_email), by_text: Boolean(v.by_text), mobile: b.renter?.mobile ?? '' });
  const tellRenter = Boolean(v.by_email) || Boolean(v.by_text);
  const passed = pickupPassed(String(v.pickup_at ?? ''));
  const [doneLabel, setDoneLabel] = useState<string | null>(null);
  // after a save the screen starts again from the booking as saved (the next p.b), never the boxes as typed
  const saved = useRef(false);
  useEffect(() => {
    if (!saved.current) return;
    saved.current = false;
    setV((s) => {
      const n: V = { ...start, expires_hours: s.expires_hours ?? start.expires_hours ?? '', by_email: Boolean(s.by_email), by_text: Boolean(s.by_text) };
      return boxMode === 'after' && bps !== null ? convertBoxes(n, ['coverage', 'rental_charge_cents', ...feeLines.map((x) => `fee:${x.charge_type}`)].map((k) => [k, hstOfKey(k)] as [string, boolean]), 'before', 'after', bps) : n;
    });
    setAddons(addons0); setTotalTyped(''); setSolvedW(null); setPreview(null);
  }, [start]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = (f: () => Promise<void>) => { if (busy.current) return; busy.current = true; setPending(true); void f().finally(() => { busy.current = false; setPending(false); }); };

  const revise = (notify: boolean) => step(async () => {
    setProblem(null); setDone(null);
    if (!fresh) { setProblem('The price is still updating for what you changed: check it, then save.'); return; }
    if (!dirty && !payChanged && !String(v.message).trim() && !changed('note')) { setProblem('Nothing changed yet: change the offer first.'); return; }
    saved.current = true;
    const body = { ...payload, ...pays(), internal_note: v.note, message: v.message, expires_at: expiresAt(), notify, channels: channels(), expected_version: b.current_offer_version ?? null, ...ovrBody() };
    const r = await triedTwice(() => act<{ version: number | null; before: Record<string, unknown>; after: Record<string, unknown>; text?: { ok: boolean; reason?: string } | null }>('fn', 'booking.offersDo', { action: 'offer_revise', p: body }));
    if (!r.ok && r.wentThrough) { setDone('The first try went through: the offer is saved. The screen is refreshed.'); setDoneLabel('Saved'); ctx.reload(); return; }
    if (!r.ok) { saved.current = false; setProblem(r.message); ovrOn.current = false; setDoneLabel(null); return; }
    setRevised(describeRevision(r.data.before as never, r.data.after as never, cents$, (x: string | null | undefined) => when(x)));
    setDone(r.data.version ? `Saved as offer version ${r.data.version}: ${notify ? 'the renter has the update' : 'the renter was not told'}.${r.data.text && !r.data.text.ok ? ` The text was not sent: ${r.data.text.reason}` : ''}` : 'Saved.');
    setDoneLabel(notify ? 'Sent' : 'Saved');
    ctx.reload();
  });
  const send = (action: 'booking_save' | 'send_offer') => step(async () => {
    setProblem(null); setDone(null);
    if (!fresh) { setProblem(`The price is still updating for what you changed: check it, then ${action === 'send_offer' ? 'send' : 'save'}.`); return; }
    if (action === 'booking_save' && !dirty && !payChanged && !changed('note')) { setProblem('Nothing changed yet.'); return; }
    if (payChanged) {
      const x = await act('fn', 'booking.offersDo', { action: 'offer_revise', p: { booking: b.id, changes: {}, ...pays() } });
      if (!x.ok) { setProblem(x.message); return; }
    }
    const body: Record<string, unknown> = { ...payload, internal_note: v.note };
    if (action === 'send_offer') {
      body.message = v.message; body.expires_at = expiresAt(); body.expected_version = b.current_offer_version ?? null; if (needChoice && choice) body.sales_choice = choice;
      if (bookNow) body.book_now = true;
    }
    saved.current = true;
    Object.assign(body, ovrBody());
    const r = await triedTwice(() => act('admin', action, body));
    if (!r.ok && r.wentThrough) { setDone(action === 'send_offer' ? 'The first try went through: the offer is sent. The screen is refreshed.' : 'The first try went through: saved. The screen is refreshed.'); setDoneLabel(action === 'send_offer' ? 'Sent' : 'Saved'); ctx.reload(); return; }
    if (!r.ok) { saved.current = false; setProblem(r.message); ovrOn.current = false; setDoneLabel(null); return; }
    const bn = action === 'send_offer' ? (r.data as { book_now?: { status?: string } } | null)?.book_now?.status : undefined;
    setDone(bn === 'approved' ? 'Booked without the renter\'s approval: the car is held and the booking waits for payment. The renter has one link to sign and pay; or have them sign and pay on this device.'
      : bn === 'requested' ? 'Offer sent. Book it now waits for an Admin\'s approval.'
      : action === 'send_offer' ? 'Offer sent. The renter has it by email and in their account.' : 'Saved. Nothing was sent to the renter.');
    setDoneLabel(action === 'send_offer' ? 'Sent' : 'Saved');
    ctx.reload();
  });
  const sendPart = useAnchor('rv-send');
  const primary = () => (out ? revise(tellRenter) : send('send_offer'));
  const quiet = () => (out ? revise(false) : send('booking_save'));
  const primaryLabel = pending ? (out ? 'Saving' : 'Sending') : doneLabel ? `${doneLabel} ✓` : out ? (tellRenter ? 'Send the update' : 'Save the update (not sent)') : 'Send the offer';
  const sendable = editable && (out || b.status === 'requested');
  const quick = editable && b.status === 'requested' && !out;
  const moreInUse = v.bill_to !== 'renter' || !v.blocks_calendar || String(v.expires_hours) !== String(offerHours) || ['booking_type', 'bill_to', 'blocks_calendar', 'by_email', 'by_text', 'note',
    'daily_rate_cents', 'weekend_rate_cents', 'weekly_rate_cents', 'monthly_rate_cents', 'overage_cents_per_km', 'staff_discount_cents', 'staff_discount_reason', 'lead_time_pct', 'price_limit_override'].some(changed) || bookNow || !!choice;
  const changeOpen = !quick || !!revert || moreInUse || dirty || addonsChanged;
  const kmOptions = [...new Set([...kmChoices, b.km_allowance_per_day])].sort((a, z) => a - z).map((k) => [String(k), k === 0 ? 'Unlimited' : `${k} km`] as [string, string]);
  const putAddon = (code: string, next: AddonChoice | null) => { setDone(null); const rest = addons.filter((c) => c.code !== code); setAddons(next && next.quantity > 0 ? [...rest, next] : rest); };

  return (
    <Ctx.Provider value={{ v, set, changed, editable }}>
      <View testID="booking-review">
        <Card>
          <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>{out ? 'Edit the offer' : b.status === 'requested' ? 'Turn this request into an offer' : 'The booking'}</Text>
          {quick ? <View testID="review-steps" style={{ marginBottom: space.sm }}>
            {['Check the price and the car on the right: it is filled in from the request and the rate sheet.', 'Change something only if you agreed it with the renter.', 'Add a message if you like, then press Send the offer.']
              .map((x, i) => <Small key={i}>{i + 1}. {x}</Small>)}</View> : null}
          {ownerTrip ? <Notice>Owner booking ($0): the owner books their own car. There is nothing to price; only the dates and places matter.</Notice> : null}
          {revert ? <Notice>{`Version ${revert.version} is loaded as a new offer (${cents$(revert.total_cents)} when it was sent). The changes are highlighted: check the price, then send it. Nothing changes until you send.`}</Notice> : null}
          {out && editable ? <Small style={{ marginBottom: space.sm }}>{b.status === 'pending_payment' ? 'The renter approved this offer and has not paid yet.' : 'This offer is out with the renter.'} Change anything below, then press Send the update. No need to withdraw it.</Small> : null}
          {!editable ? <Small style={{ marginBottom: space.sm }}>You cannot change this offer. Ask customer service or an Admin.</Small> : null}

          <Fold summary={`${quick ? 'Change the car, dates, price or extras (only if needed)' : 'Car, dates, price and extras'}${dirty || addonsChanged ? ' (changed)' : ''}`} open={changeOpen} testID="review-change">
            <Sec t="Car and dates" />
            <CarPick label="Car" value={String(v.vehicle_id)} disabled={!editable} onChange={set('vehicle_id')} testID="review-car"
              options={[...(!opts.some((o) => o.id === b.vehicle_id) ? [[b.vehicle_id, `${b.vehicle?.name ?? ''} ${b.vehicle?.plate ?? ''}`] as [string, string]] : []),
                ...opts.map((o) => [o.id, `${o.name} ${o.plate ?? ''}${o.free ? '' : ' (not available)'}${o.daily_rate_cents ? `, ${money(o.daily_rate_cents)} a day` : ''}`] as [string, string])]} />
            <DT k="pickup_at" l="Pickup" />
            <DT k="return_at" l="Return" />
            <Place leg="pickup" />
            <Place leg="return" />

            <Sec t="Price" />
            <Hint>Filled in from the rate sheet. Change it only if you agreed another price with the renter.</Hint>
            {bps !== null ? <Radios label="Amounts I type" value={taxMode} options={TAX_MODE_OPTIONS.map(([a, l]) => [a, l] as [TaxMode, string])} onChange={setTaxMode} testID="rv-tax-mode" /> : null}
            <Field label="Total the renter pays (after tax, $)" keyboardType="decimal-pad" placeholder={dollars(shown.total_due_at_booking_cents)} value={totalTyped} editable={editable} testID="review-total-typed"
              onChangeText={(x) => { setDone(null); setTotalTyped(x); if (!x.trim()) setSolvedW(null); }}
              help={totalCents === null ? 'Optional: type the total and the rental charge is worked out so the total comes to it exactly. Empty it to go back.'
                : !fresh || shown.total_due_at_booking_cents !== totalCents ? 'Working out the rental charge…'
                : `Before tax: ${shown.lines.filter((l) => l.stage === 'booking' && l.amount_cents !== 0).map((l) => `${lineLabel(l)} ${cents$(l.amount_cents)}`).join(' + ')}; HST ${cents$(shown.hst_at_booking_cents)}; total ${cents$(shown.total_due_at_booking_cents)}.`} />
            {b.custom_price_reason ? <Small testID="review-custom-price" style={{ marginBottom: space.sm }}>Price typed by hand: {b.price_tax === 'included'
              ? `${cents$(b.price_with_tax_cents ?? 0)} tax included (${cents$(b.rental_charge_cents)} before tax; rate sheet ${cents$(b.rate_sheet_rental_cents ?? 0)})`
              : `${cents$(b.rental_charge_cents)} plus tax (rate sheet ${cents$(b.rate_sheet_rental_cents ?? 0)})`}. {b.custom_price_reason}{b.price_flags?.length ? ' Flagged for an Admin.' : ''}</Small> : null}
            {totalCents !== null
              ? <Small testID="review-rent-from-total" style={{ marginBottom: space.sm }}>Rental charge: {solvedW !== null ? `${cents$(solvedW)} with HST${bps !== null ? ` (${cents$(beforeTax(solvedW, bps))} before tax)` : ''}, worked out from the total.` : 'worked out from the total.'}</Small>
              : <F k="rental_charge_cents" l={`Rental charge typed by hand${conv === 'after' ? ', HST included' : ', before tax'}`} money hint={b.custom_price_reason ? 'The price typed by hand, as saved: change it here' : 'Leave empty to use the rates'} />}
            <F k="price_reason" l="Reason for the price" />
            <F k="deposit_cents" l="Deposit" money />
            <S k="km_allowance_per_day" l="Kilometres a day" options={kmOptions} />
            <F k="coverage" l={`Protection Plan price${tw('coverage')}`} money hint={coverageLine ? 'What the renter pays for the Protection Plan' : 'Only when the renter chose the Protection Plan (option 3)'} />
            <F k="promo_code" l="Promo code" />

            <Sec t="Extras and fees" />
            <View testID="review-addons" style={addonsChanged ? { borderLeftWidth: 3, borderLeftColor: color.warn, paddingLeft: space.sm } : undefined}>
              {(b.addons ?? []).some((a) => a.status === 'pending') ? <Small style={{ marginBottom: space.sm }}><Text style={{ fontFamily: font.semi }}>Waiting for confirmation:</Text> {(b.addons ?? []).filter((a) => a.status === 'pending').map((a) => a.name).join(', ')}. Keep it to confirm it with the offer, or remove it.</Small> : null}
              {!addonOptions.length ? <Hint>No add-ons are offered for this car.</Hint> : addonOptions.map((o) => {
                const c = addons.find((x) => x.code === o.code) ?? null;
                return (
                  <View key={o.code} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 }}>
                    <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{o.name}</Text><Small>{addonPrice(o)}</Small></View>
                    {o.max_per_booking > 1 ? <>
                      <Chip label="−" on={false} onPress={() => { if (c) putAddon(o.code, { ...c, quantity: c.quantity - 1 }); }} />
                      <Text accessibilityLabel={`${o.name}: ${c?.quantity ?? 0}`} style={[type.body, { minWidth: 20, textAlign: 'center' }]}>{c?.quantity ?? 0}</Text>
                      <Chip label="+" on={false} onPress={() => { if (editable && (c?.quantity ?? 0) < o.max_per_booking) putAddon(o.code, { code: o.code, quantity: (c?.quantity ?? 0) + 1, hours: null }); }} />
                    </> : <Chip label={c ? 'Added' : 'Add'} on={!!c} onPress={() => { if (editable) putAddon(o.code, c ? null : { code: o.code, quantity: 1, hours: o.pricing_unit === 'per_hour' ? (o.min_hours ?? 1) : null }); }} />}
                  </View>);
              })}
            </View>
            {boxLines.map((l) => { const k = `fee:${l.charge_type}`; return (
              <View key={l.id} testID={`review-fee-${l.charge_type}`}>
                <F k={k} l={`${lineLabel(l)} (for the trip${tw(k)})`} money hint={start[k] === undefined ? 'Empty: the automatic amount' : undefined} />
                {changed(k) ? <Wrap style={{ alignItems: 'center', marginBottom: space.sm }}><Badge label="Set by hand" tone="muted" /><Button label="Reset" variant="outline" onPress={() => set(k)(String(start[k] ?? ''))} testID={`review-reset-${l.charge_type}`} /></Wrap> : null}
              </View>); })}
            {boxLines.some((l) => changed(`fee:${l.charge_type}`)) || changed('coverage') ? <F k="fee_reason" l="Reason for the fee change (optional)" /> : null}

            <Sec t="How it is paid" />
            <S k="rental_pay" l="The rental is paid by" options={RENTAL_PAY.map(([a, c]) => [a, c] as [string, string])} />
            <S k="deposit_pay" l="The deposit is taken by" options={DEPOSIT_PAY.map(([a, c]) => [a, c] as [string, string])} />

            <Fold summary={`More options${moreInUse ? ' (in use)' : ''}`} open={moreInUse} testID="review-more-options">
              {sendable ? <>
                <Select label="Offer open for" value={String(v.expires_hours)} onChange={set('expires_hours')} testID="review-expiry"
                  options={[...new Set([6, 12, 24, 48, 72, offerHours])].sort((a, z) => a - z).map((h) => [String(h), `${h} hours`] as [string, string])} />
                <Label>Send it by</Label>
                <T k="by_email" l="Email" />
                <T k="by_text" l="Text" />
                {Boolean(v.by_text) && !hasMobile(b.renter?.mobile) ? <Hint tone="bad">No mobile number for this renter: it goes by email instead.</Hint> : null}
              </> : null}
              {sendable && !out && needChoice ? <Radios label="Who found this client? (optional for an Admin)" value={choice} onChange={setChoice} testID="rv-choice" options={[
                ['sourced', 'I sourced this client', 'You found this renter yourself. You earn your commission when the rental is completed and paid in full, after an Admin approves it.'],
                ['for_carmacars', 'Entered for CarmaCars', 'The renter came to CarmaCars (the website, the phone line, a walk-in, a partner). No commission.']]} /> : null}
              {sendable && !out && needChoice ? <Hint>Customer service, Fleet and Finance staff earn no sales credit or commission, whichever you choose here. Your help is credited on the booking and on your scorecard.</Hint> : null}
              {sendable && !needChoice ? <Hint>{b.sales_claim_by ? 'Someone said they sourced this client: an Admin decides.' : b.sales_choice === 'sourced' ? 'Marked "I sourced this client".' : 'Entered for CarmaCars.'}</Hint> : null}
              {sendable && !out ? <Toggle label="Book it now (no renter approval)" on={bookNow} onChange={setBookNow} testID="review-book-now"
                hint="The offer becomes the booking at once: the car is held, and the renter gets one link to sign and pay (or signs and pays on this device)." /> : null}
              <Text style={[type.eyebrow, { color: color.muted, marginTop: space.md, marginBottom: space.sm }]}>Rates and discounts</Text>
              <S k="booking_type" l="Rate type" options={[['standard', 'Standard'], ['non_refundable', 'Non-refundable']]} />
              <F k="daily_rate_cents" l="Daily" money /><F k="weekend_rate_cents" l="Weekend" money />
              <F k="weekly_rate_cents" l="Weekly" money /><F k="monthly_rate_cents" l="Monthly" money />
              <F k="overage_cents_per_km" l="Extra kilometre price" money />
              <F k="staff_discount_cents" l="Discount" money />
              <F k="staff_discount_reason" l="Why the discount" />
              <F k="lead_time_pct" l="Lead-time pricing (%)" hint={`Of the rental charge: 10 for short notice, -5 for booked ahead, 0 for none. Empty: the tier when the request came in.${b.lead_time_source === 'staff' ? ' Set by staff now.' : ''} A price typed by hand replaces it.`} />
              <T k="price_limit_override" l="Allow a price outside the car's price limits (Admin only)"
                hint={`Off: the rental stays between the owner's lowest and highest daily rate whatever the discount, promo code or lead-time pricing.${b.price_limit_override && b.price_limit_override_reason ? ` Allowed: ${b.price_limit_override_reason}` : ''}`} />
              {changed('price_limit_override') && Boolean(v.price_limit_override) ? <F k="price_limit_reason" l="Why outside the limits (kept in the log)" /> : null}
              <Text style={[type.eyebrow, { color: color.muted, marginTop: space.md, marginBottom: space.sm }]}>Billing and calendar</Text>
              <S k="bill_to" l="Bill to" options={[['renter', 'Renter'], ['insurer', 'Insurer pays rental and fees'], ['split', 'Insurer pays the rental only']]} />
              {v.bill_to !== 'renter' ? <>
                <S k="insurer_id" l="Insurer" options={[['', 'Choose'], ...insurers.map((i) => [i.id, i.name] as [string, string])]} />
                <F k="insurer_claim_number" l="Claim number" /><F k="insurer_adjuster_name" l="Adjuster" />
                <F k="insurer_adjuster_email" l="Adjuster email" kb="email" /><F k="insurer_adjuster_phone" l="Adjuster phone" kb="tel" />
                <F k="insurer_authorized_daily_rate_cents" l="Authorized daily rate" money hint={insurerSheet ? `Rate sheet (${insurerSheet.class_label ?? insurerSheet.class_code}): ${rateLine(insurerSheet)}. Empty takes the sheet's.` : undefined} />
                <F k="insurer_authorized_days" l="Authorized days" kb="num" />
                {rateState.state === 'differs' ? <><Notice tone="warn" title="Differs from the rate sheet">{rateState.message}</Notice><F k="insurer_rate_reason" l="Reason for a different rate" /></> : null}
                <View pointerEvents={editable ? 'auto' : 'none'}><WhenField label="Authorized until" mode="date" value={String(v.insurer_authorized_until ?? '')} onChange={set('insurer_authorized_until')} /></View>
                <T k="dates_provisional" l="Dates are provisional" />
                <Label>Charges to the insurer (rate a day, before HST)</Label>
                <Hint>Only what the insurer authorized. Each is the rate times the rental days, plus HST, and prints in its box on Blind Spot&apos;s agreement. Leave empty for none.</Hint>
                {INSURER_FEES.map((x) => { const val = String(v[`ifee:${x.code}`] ?? ''); const bad = rateProblem(val); return (
                  <Field key={x.code} label={`${x.label} ($ a day)`} value={val} editable={editable} keyboardType="decimal-pad" placeholder="0.00" onChangeText={set(`ifee:${x.code}`)} error={bad}
                    help={feeForDays(cents(val), shown.billable_days, cents$) || undefined} testID={`rv-fee-${x.code}`} />); })}
              </> : null}
              <T k="blocks_calendar" l="Blocks the calendar" />
              {changed('blocks_calendar') ? <F k="blocks_reason" l="Reason for the calendar switch" /> : null}
              <Field label="Internal note (staff only)" value={String(v.note)} editable={editable} onChangeText={set('note')} multiline testID="rv-note" />
            </Fold>
          </Fold>

          {sendable ? <>
            <Sec t="Message" />
            <Field label="Message to the renter (optional)" maxLength={1000} value={String(v.message)} onChangeText={set('message')} multiline placeholder={out || diffs.length ? 'What changed and why' : ''} testID="review-message" />
          </> : null}

          {editable ? <View testID="review-revise" ref={sendPart} collapsable={false}>
            {diffs.length > 0 ? <Diffs diffs={diffs} /> : null}
            {sendable && !out && fresh ? <Small testID="review-check" style={{ marginBottom: space.sm }}>The renter gets: {shown.vehicle?.name ?? 'the car'}, {when(shown.pickup_at)} to {when(shown.return_at)}, {cents$(total)} due at booking. {(preview?.available ?? true) ? 'The car is available.' : <Text style={{ color: color.red, fontFamily: font.semi }}>The car is not available for these dates.</Text>}</Small> : null}
            {!fresh ? <Small testID="review-updating" style={{ marginBottom: space.sm }}>Updating the price for what you changed…</Small> : null}
            {sendable && passed ? <Notice tone="bad">{PICKUP_PASSED}</Notice> : null}
            {problem ? <Appear><Notice tone="bad">{problem}</Notice></Appear> : null}
            {problem && sendable && !pending && /not (open|available)|Exit Date|Being answered|answered by|blocked by/i.test(problem) ? (
              <View testID="review-override"><Notice tone="warn">As an Admin you can send this offer anyway. The reason is kept in the booking&apos;s history.</Notice>
                <Field label="Why send it anyway" value={ovr} maxLength={500} onChangeText={setOvr} testID="review-override-reason" />
                <Button label="Send anyway" disabled={ovr.trim().length < 3} hint={ovr.trim().length < 3 ? 'Write why you are sending it anyway first' : undefined} testID="review-override-go"
                  onPress={() => { ovrOn.current = true; setProblem(null); setTimeout(primary, 0); }} /></View>) : null}
            {sendable && warnings ? <Notice>Check the warnings above before you send.</Notice> : null}
            <ClaimOff />
            {sendable ? <Button label={primaryLabel} busy={pending} disabled={!fresh || passed || !!doneLabel} onPress={primary} testID="review-send"
              hint={passed ? 'The pickup time has passed: choose a later pickup first' : !fresh ? 'Refresh the price first' : undefined} /> : null}
            <Button label={pending && !sendable ? 'Saving' : doneLabel && !sendable ? `${doneLabel} ✓` : 'Save without sending'} variant={sendable ? 'ghost' : 'primary'} busy={pending && !sendable} disabled={pending || !fresh || !!doneLabel} onPress={quiet} testID="review-save" />
            {done ? <Appear><Notice tone="ok">{done}</Notice></Appear> : null}
            {revised && revised.length > 0 ? <View testID="review-revised">{revised.map((x) => <Small key={x}>{x}</Small>)}</View> : null}
          </View> : null}
        </Card>

        <Card testID="review-price">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
            <Text accessibilityRole="header" style={type.h3}>Price</Text>{preview ? <Badge label="Re-priced, not saved" tone="muted" /> : null}
          </View>
          <Small>{shown.billable_days} days · {shown.rate_applied?.replace(/_/g, ' ')}</Small>
          <Line />
          {shown.lines.filter((l) => l.stage === 'booking').map((l) => <Pair key={l.id} k={lineLabel(l)} v={cents$(l.amount_cents)} />)}
          <Pair k="HST" v={cents$(shown.hst_at_booking_cents)} />
          {shown.bill_to !== 'renter' && shown.insurer_share_cents ? <Pair k="Insurer pays" v={cents$(shown.insurer_share_cents)} /> : null}
          <Pair k="Due at booking" v={`${cents$(total)}${!fresh ? ' updating' : ''}`} strong />
          {difference ? <Notice tone="warn">{`${difference} Check the amounts before you save.`}</Notice> : null}
          <Small testID="review-free">{(preview?.available ?? true) ? 'The car is available for these dates.' : `The car is not available for these dates${preview?.blocker ? `: blocked by ${preview.blocker}` : ''}.`}</Small>
        </Card>
        <Card testID="renter-preview" style={{ backgroundColor: color.field }}>
          <Text style={[type.eyebrow, { color: color.muted }]}>The offer as the renter sees it</Text>
          <Head title={`Your offer for the ${shown.vehicle?.name ?? ''}`} />
          <Small style={{ marginBottom: space.sm }}><Text style={{ fontFamily: font.semi }}>This offer does not hold the car until you approve it.</Text> Once you approve, the car is booked for you; sign the agreement and pay before pickup.</Small>
          {String(v.message).trim() ? <View style={{ marginBottom: space.sm }}><Text style={[type.small, { fontFamily: font.semi, color: color.ink }]}>Message from our team</Text><Small>{String(v.message)}</Small></View> : null}
          {diffs.length > 0 ? <Diffs diffs={diffs} /> : null}
          <Pair k="Pickup" v={`${when(shown.pickup_at)}, ${shown.pickup_place ?? 'our location'}`} />
          <Pair k="Return" v={`${when(shown.return_at)}, ${shown.return_place ?? 'our location'}`} />
          <Pair k="Deposit at pickup" v={v.deposit_pay === 'none' ? 'No deposit' : money(shown.deposit_cents)} />
          {['cash', 'e_transfer'].includes(String(v.deposit_pay)) && shown.deposit_cents > 0 ? <Small testID="offer-deposit-offline">on a credit card; by e-Transfer or cash it is the multiple set in Program settings (2x by default), shown to the renter before they pay and on the Money tab</Small> : null}
          {shown.km_allowance_total ? <Pair k="Kilometres" v={`${shown.km_allowance_total} km included, then ${cents$(shown.overage_cents_per_km)} per km`} /> : null}
          <Line />
          {lines.map((l) => <Pair key={l.id} k={lineLabel(l)} v={cents$(l.amount_cents)} />)}
          <Pair k="HST" v={cents$(shown.hst_at_booking_cents)} />
          <Pair k="Total due at booking" v={cents$(total)} strong />
          <Small>Open until {when(expiresAt())}</Small>
        </Card>
      </View>
    </Ctx.Provider>
  );
};

/** The review's boxes for an old offer version (the web's revertValues). */
function revertValues(r: Revert, b: B, start: V): V {
  const c = r.changes as Record<string, unknown>;
  const o: V = {};
  const m2 = (x: unknown) => (typeof x === 'number' ? (x / 100).toFixed(2) : null);
  if (typeof c.vehicle_id === 'string') o.vehicle_id = c.vehicle_id;
  if (typeof c.pickup_at === 'string') o.pickup_at = localInput(c.pickup_at);
  if (typeof c.return_at === 'string') o.return_at = localInput(c.return_at);
  if (typeof c.booking_type === 'string') o.booking_type = c.booking_type;
  for (const k of MONEY_KEYS) { const m = m2(c[k]); if (m !== null && k !== 'insurer_authorized_daily_rate_cents') o[k] = m; }
  if (typeof c.km_allowance_per_day === 'number') o.km_allowance_per_day = String(c.km_allowance_per_day);
  if (typeof c.staff_discount_reason === 'string') o.staff_discount_reason = c.staff_discount_reason;
  if (typeof c.rental_charge_cents === 'number' && c.rental_charge_cents !== b.rental_charge_cents) { o.rental_charge_cents = (c.rental_charge_cents / 100).toFixed(2); o.price_tax = 'plus'; o.price_reason = `Back to offer version ${r.version}`; }
  for (const [k, c0] of Object.entries(r.lines)) { if (k === 'coverage_sold') o.coverage = (c0 / 100).toFixed(2); else if (`fee:${k}` in start) o[`fee:${k}`] = (c0 / 100).toFixed(2); }
  if (r.promo_code !== String(start.promo_code ?? '')) o.promo_code = r.promo_code;
  o.message = r.message;
  return o;
}
