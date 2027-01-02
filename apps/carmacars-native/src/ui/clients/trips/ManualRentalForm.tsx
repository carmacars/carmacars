import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { color, font, radius, space, TOUCH, type } from '@/theme';
import { Button, Card, Check, Field, H2, Notice, Pair, Small } from '@/ui/kit';
import { usePortalAct, type ActResult } from '@/api/portal';
import { getFlag, setFlag } from '@/native';
import type { ClientComp } from '../types';
import { AddressInput, DateOnly, DateTime, Details, Info, Pick, Toggle } from './parts';
import { AddonPicker, InsurerFeesFields, OwnerChoice, RenterOnFile, ShortNoticeWaiver, SourcedChoice, TaxModeToggle, useTaxMode } from './rental-parts';
import { BILL_TO_INFO, PRICE_TAX_LABEL, instantOfTorontoInput, money, ownerChoiceInitial, ownerChoicePayload, priceFlags, type Choice, type OwnerDefaults, type PriceTaxSplit, torontoInputOf } from './pure/format';
import { beforeTax, convertTyped, linesBeforeTax, newMemo, shownAmount, totalDifference, totalSendable, totalState, totalWords, type TaxMode, type TotalState } from '../../../../../../web/src/features/sales/taxIncluded.ts';
import { FEE_LABEL, lineHelp } from '../../../../../../web/src/features/offers/help.ts';
import { addonsPayload, type AddonChoice, type AddonOption } from '../../../../../../web/src/features/addons/model.ts';
import { prefillRate, rateCheck, rateLine, type SheetRate } from '../../../../../../web/src/features/insurers/rates.ts';
import { INSURER_FEES, insurerFeesPayload, isInsurerFee, rateProblem } from '../../../../../../web/src/features/insurers/fees.ts';
import { DEPOSIT_PAY, PART_METHODS, RENTAL_LINE, RENTAL_PAID_BY, droppedByPrice, feeOverrides, lineKey, lineLive, liveFees, needsReference, paidSoFar, paymentOf, periodShares, youngBand,
  type DepositPay, type LineChoices, type PayPart, type RentalPaidBy } from '../../../../../../web/src/features/offers/model.ts';
import { CONTACT_OPTIONAL_NOTE, DOB_OPTIONAL_HINT, contactOptional, dobOptional, emailOptional, EMAIL_OPTIONAL_NOTE, renterProblem } from '../../../../../../web/src/features/supply/renter-contact.ts';
import { CarPick } from '../common/car-pick';
import { VoiceFill } from '@/ui/speak';

// Add a rental by hand (web/src/features/supply/ManualRentalForm.tsx): every field, step and check of the website's form,
// in the same order. The database decides what each person may do and refuses with the reason; the server actions are
// the website's (trips.* in web/src/server/mobile/portal/fns-trips.ts). The draft is saved as typed, on the server and on
// this phone as a fallback.
type Car = { id: string; name: string; plate: string | null; car_code?: string | null; supply_type: string; bookable: boolean; retired: boolean; daily_rate_cents: number | null;
  has_rates?: boolean; listing_finished?: boolean; listing_status?: string; needs_policy_confirm?: boolean; status?: string };
type Renter = { id: string; legal_name: string; email: string | null; mobile: string | null; date_of_birth: string | null; is_blocked: boolean; card: { brand: string; last4: string } | null; bookings: number };
type Line = { description: string; amount_cents: number; hst_cents: number; hst_applies?: boolean; custom?: boolean; charge_type: string; booking_addon_id?: string | null; detail?: { code?: string; addon_id?: string; set_by_hand?: boolean } | null; set_by_hand?: boolean };
type Period = { seq: number; starts_at: string; ends_at: string; days: number };
type Phase = 'upcoming' | 'in_progress' | 'past';
type Quote = { role: 'admin' | 'va' | 'field'; phase?: Phase | null; phase_note?: string; free: boolean; clashes: Array<{ kind: string; booking_number?: string; status?: string; starts_at: string; ends_at: string | null; renter?: string; reason?: string; overlaps: boolean }>;
  turnaround_minutes: number; payment_modes: string[]; may_override_price: boolean; rate_sheet_cents: number | null; billable_days: number | null;
  price_floor_daily_cents: number | null; price_max_discount_bps: number | null; choice_required: boolean; may_search_renters: boolean; may_override_clash: boolean; may_record_past: boolean; may_promo: boolean; single_limit_cents: number | null;
  card: { brand: string; last4: string } | null; vehicle: { name: string; supply_type: string; bookable: boolean; retired: boolean };
  insurers?: Array<{ id: string; name: string }>; insurer_rates?: SheetRate[]; may_edit_fees?: boolean; periods?: Period[];
  has_rates?: boolean; listing_finished?: boolean; needs_policy_confirm?: boolean; notes?: string[]; price_typed_cents?: number | null; price_tax?: PriceTaxSplit | null;
  quote: { lines: Line[]; total_due_at_booking_cents: number; deposit_cents: number; hst_bps?: number; km_allowance_total: number; billable_days: number; rate_rule: string; problems: Array<{ message: string }>; promo: { problem?: string } | null } };
interface ManualRentalResult { booking_id: string; booking_number: string; status: string; total_cents: number; due_cents: number; blocks_calendar: boolean; card?: { ok: boolean; message?: string };
  charge_on_sign?: boolean; sales_choice?: 'sourced' | 'for_carmacars' | null; sales_sourced?: boolean; price_flags?: string[]; rate_sheet_cents?: number | null; payment_mode?: string; open_cents?: number }
export interface MrDraft { f?: Record<string, string>; flags?: { do_not_email: boolean; new_renter: boolean; policy: boolean }; paid_by?: RentalPaidBy; deposit_by?: DepositPay;
  agreement?: 'send' | 'paper'; blocks?: boolean; fees?: Record<string, string>; parts?: PayPart[]; customs?: Array<{ label: string; amount: string; hst: boolean }>;
  rent_mode?: 'trip' | 'day'; rent_day?: string; renter?: Renter | null; renter_id?: string | null; drivers?: Array<{ full_name: string; date_of_birth: string; email: string }>; addons?: AddonChoice[]; choice?: Choice;
  tax_mode?: TaxMode; total?: string; insurer_fees?: Record<string, string> }
type P = { cars: Car[]; base: '/admin' | '/staff' | '/staff/field'; isAdmin: boolean; noCredit?: boolean; owner?: OwnerDefaults | null; draft?: { id: string; data: MrDraft; held: boolean; quick?: boolean } | null;
  adjusters?: Array<{ id: string; insurer_id: string; name: string | null; email: string | null; phone: string | null }> };

const LIVE_MODE: Record<string, string> = {
  link: 'The renter gets an email to sign the agreement, then pay online from their booking. The rental is on trip already.',
  card: 'The renter\'s card on file is charged when the renter signs the agreement (Accept and sign). The rental is on trip already.',
  unpaid: 'Recorded on trip now; the balance is collected later.'
};
const SOURCES: Array<[string, string]> = [['phone', 'Phone'], ['walk_in', 'Walk-in'], ['turo', 'Turo'], ['partner', 'Partner'], ['insurer', 'Insurer'], ['email', 'Email'], ['other', 'Other']];
// the date boxes are Toronto time, whatever the phone's own time zone is
const local = torontoInputOf;
const iso = (s: string | undefined) => instantOfTorontoInput(s) ?? '';
const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });
const cents = (s: string) => (s.trim() ? Math.round(Number(s.replace(/[$,\s]/g, '')) * 100) : undefined);
function phaseOf(pickup: string | undefined, ret: string | undefined, now = Date.now()): Phase | null {
  const a = pickup ? new Date(iso(pickup)).getTime() : NaN;
  const b = ret ? new Date(iso(ret)).getTime() : NaN;
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return null;
  return b <= now ? 'past' : a <= now ? 'in_progress' : 'upcoming';
}
const PHASE_NOTE: Record<Phase, string> = {
  upcoming: 'This rental starts in the future: it is confirmed now and the car is handed over at pickup as usual.',
  in_progress: 'This rental is already underway: it will be recorded as on trip, picked up at the time you entered. Anything still missing (signature, licence check, coverage proof, deposit, condition report) becomes a task.',
  past: 'This rental has already ended: it will be recorded as completed, for the history and the statements.'
};
const FUEL: Array<[string, string]> = [['100', 'Full'], ['88', '7/8'], ['75', '3/4'], ['63', '5/8'], ['50', '1/2'], ['38', '3/8'], ['25', '1/4'], ['13', '1/8'], ['0', 'Empty']];

export const ManualRentalForm: ClientComp<P> = ({ p, ctx }) => {
  const { cars, base, isAdmin, noCredit = false, draft = null, owner = null, adjusters = [] } = p;
  const act = usePortalAct();
  const fn = <T,>(name: string, body: Record<string, unknown>) => act<T>('fn', name, body).catch((): ActResult<T> => ({ ok: false, code: 'net', message: 'Not saved: no connection. Try again.' }));
  const supplyRead = <T,>(what: string, q: Record<string, unknown>) => fn<T>('trips.supplyRead', { what, p: q });
  const field = base === '/staff/field';
  const [ownerChoice, setOwnerChoice] = useState(() => ownerChoiceInitial(owner));
  const [choice, setChoice] = useState<Choice>(isAdmin || noCredit ? 'for_carmacars' : '');
  const start0 = useMemo(() => { return new Date(iso(`${local(new Date(Date.now() + 86_400_000)).slice(0, 10)}T10:00`)); }, []);
  const [f, setF] = useState<Record<string, string>>({ vehicle_id: '', pickup_at: local(start0), return_at: local(new Date(start0.getTime() + 3 * 86_400_000)),
    pickup_method: 'collected', return_method: 'returned', booking_type: 'standard', coverage_option: '1', price_tax: 'plus', source: 'phone', mode: field ? 'link' : 'other_way', method: 'e_transfer',
    received_on: new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Toronto' }) });
  const [flags, setFlags] = useState({ do_not_email: false, new_renter: field, policy: false });
  const [paidBy, setPaidBy] = useState<RentalPaidBy>(field ? 'link' : 'e_transfer');
  const [depositBy, setDepositBy] = useState<DepositPay>('card');
  const agreement = 'send' as const;
  const [blocks, setBlocks] = useState(true);
  const placeholder = isAdmin && f.source === 'other' && (f.source_note ?? '').startsWith('Placeholder');
  const contactFree = contactOptional({ paidBy, blocks, placeholder });
  const [fees, setFees] = useState<Record<string, string>>({});
  const [parts, setParts] = useState<PayPart[]>([]);
  const [rentMode, setRentMode] = useState<'trip' | 'day'>('trip');
  const [rentDay, setRentDay] = useState('');
  const [customs, setCustoms] = useState<Array<{ label: string; amount: string; hst: boolean }>>([]);
  const [insFees, setInsFees] = useState<Record<string, string>>({});
  const insSent = paidBy === 'insurer' ? Object.fromEntries(Object.entries(insurerFeesPayload(insFees)).filter(([, c]) => c)) as Record<string, number> : {};
  const offline = ['e_transfer', 'cash', 'cheque', 'bank_transfer'].includes(paidBy);
  const [addons, setAddons] = useState<AddonChoice[]>([]);
  const [addonOptions, setAddonOptions] = useState<AddonOption[]>([]);
  useEffect(() => {
    if (!f.vehicle_id) return;
    let live = true;
    void supplyRead<AddonOption[]>('addons_for_car', { vehicle_id: f.vehicle_id, pickup_at: iso(f.pickup_at), return_at: iso(f.return_at) }).then((r) => { if (live && r.ok) setAddonOptions(r.data ?? []); });
    return () => { live = false; };
  }, [f.vehicle_id, f.pickup_at, f.return_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Renter[]>([]);
  const [renter, setRenter] = useState<Renter | null>(null);
  const [drivers, setDrivers] = useState<Array<{ full_name: string; date_of_birth: string; email: string }>>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoteKey, setQuoteKey] = useState('');
  const [taxMode, setTaxMode] = useTaxMode();
  const [waive, setWaive] = useState(false);
  const [countsOwner, setCountsOwner] = useState(true);
  const [waiveReason, setWaiveReason] = useState('');
  const [totalTyped, setTotalTyped] = useState('');
  const [solvedW, setSolvedW] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<ManualRentalResult | null>(null);
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [hold, setHold] = useState<boolean>(draft?.held ?? false);
  const [quick, setQuick] = useState<boolean>(draft?.quick ?? false);
  const [quickDone, setQuickDone] = useState<boolean>(draft?.quick ?? false);
  const [busy, setBusy] = useState(0);
  const pending = busy > 0;
  const start = (work: () => Promise<void>) => { setBusy((n) => n + 1); void work().finally(() => setBusy((n) => n - 1)); };
  const mrChoices = (x: Record<string, string>, codes: string[] = addons.map((a) => a.code)): LineChoices => ({
    pickup_kind: x.pickup_method === 'delivered' ? 'delivery' : 'our_location', return_kind: x.return_method === 'picked_up' ? 'delivery' : 'our_location', coverage_option: x.coverage_option, addons: codes });
  const set = (k: string) => (v: string) => { setF((s) => ({ ...s, [k]: v }));
    if (['pickup_method', 'return_method', 'coverage_option'].includes(k)) setFees((x) => liveFees(x, mrChoices({ ...f, [k]: v })));
    if (['vehicle_id', 'pickup_at', 'return_at', 'booking_type', 'promo_code', 'coverage_option', 'pickup_method', 'return_method', 'date_of_birth'].includes(k)) setQuote(null); };
  const flag = (k: keyof typeof flags) => (v: boolean) => { setFlags((s) => ({ ...s, [k]: v })); };
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const phase = phaseOf(f.pickup_at, f.return_at, now);
  const past = phase === 'past';
  const emailFree = emailOptional({ paidBy, blocks, placeholder, past, doNotEmail: flags.do_not_email });
  const hasOwner = ['program_owner', 'partner'].includes(cars.find((c) => c.id === f.vehicle_id)?.supply_type ?? '');
  const bps = quote?.quote.hst_bps ?? null;
  const conv = bps !== null && taxMode === 'after' ? 'after' : 'before';
  const hstFor = (k: string) => { const l = quote?.quote.lines.find((x) => lineKey(x) === k); return l ? (l.hst_applies ?? l.hst_cents !== 0) : true; };
  const typedFees = feeOverrides(fees);
  const feesSent = linesBeforeTax(Object.entries(typedFees).map(([key, typed]) => ({ key, typed, hst: hstFor(key) })), conv, bps ?? 0);
  const customsTyped = customs.filter((c) => c.label.trim() && cents(c.amount));
  const customsConv = linesBeforeTax(customsTyped.map((c, i) => ({ key: String(i), typed: cents(c.amount)!, hst: c.hst })), conv, bps ?? 0);
  const customsSent = customsTyped.map((c, i) => ({ label: c.label.trim(), amount_cents: customsConv.cents[String(i)], hst: c.hst }));
  const totalCents = cents(totalTyped);
  const typedRental = cents(f.rental_charge ?? '');
  const rentalSent: { cents: number; tax: 'plus' | 'included' } | undefined = totalCents !== undefined && solvedW !== null ? { cents: solvedW, tax: 'included' }
    : typedRental === undefined ? undefined
    : taxMode === 'after' ? { cents: Math.max(0, typedRental + feesSent.residual + customsConv.residual), tax: 'included' }
    : { cents: typedRental, tax: 'plus' };
  const priceChanged = rentalSent !== undefined || totalCents !== undefined;
  const split = quote?.price_tax && rentalSent && quote.price_tax.tax === rentalSent.tax
    && (rentalSent.tax === 'included' ? quote.price_tax.with_tax_cents : quote.price_tax.before_tax_cents) === rentalSent.cents ? quote.price_tax : null;
  const typedBeforeTax = !rentalSent ? undefined : rentalSent.tax === 'included' ? split?.before_tax_cents ?? (bps !== null ? beforeTax(rentalSent.cents, bps) : undefined) : rentalSent.cents;
  const insurerSheet = paidBy === 'insurer' ? quote?.insurer_rates?.find((r) => r.insurer_id === f.insurer_id) ?? null : null;
  const rateFilled = useRef<string | null>(null);
  useEffect(() => {
    if (paidBy !== 'insurer' || !quote) return;
    const cur = f.authorized_rate ?? '';
    const next = prefillRate(cur, rateFilled.current, insurerSheet);
    rateFilled.current = insurerSheet?.daily_rate_cents != null && next === (insurerSheet.daily_rate_cents / 100).toFixed(2) && (!cur.trim() || cur === rateFilled.current || cur === next) ? next : null;
    if (next !== cur) setF((x) => ({ ...x, authorized_rate: next }));
  }, [f.insurer_id, quote, paidBy]); // eslint-disable-line react-hooks/exhaustive-deps
  const insurerName = f.insurer_id === 'new' ? (f.insurer_name ?? '') : quote?.insurers?.find((x) => x.id === f.insurer_id)?.name;
  const rateState = rateCheck(cents(f.authorized_rate ?? ''), insurerSheet, insurerName || undefined);

  // the website's text(), select() and addr() helpers
  const text = (k: string, label: string, o: { type?: 'datetime-local' | 'date' | 'email' | 'text'; hint?: string; inputMode?: 'decimal' | 'numeric' | 'tel' | 'email' } = {}) => {
    if (o.type === 'datetime-local') return <DateTime key={k} label={label} value={f[k] ?? ''} onChange={set(k)} hint={o.hint} testID={`mr-${k}`} />;
    if (o.type === 'date') return <DateOnly key={k} label={label} value={f[k] ?? ''} onChange={set(k)} hint={o.hint} testID={`mr-${k}`} />;
    const kb = o.inputMode === 'decimal' ? 'decimal-pad' : o.inputMode === 'numeric' ? 'number-pad' : o.inputMode === 'tel' ? 'phone-pad' : o.inputMode === 'email' || o.type === 'email' ? 'email-address' : 'default';
    return <Field key={k} label={label} value={f[k] ?? ''} onChangeText={set(k)} keyboardType={kb} autoCapitalize={kb === 'email-address' ? 'none' : undefined} help={o.hint} testID={`mr-${k}`} />;
  };
  const addr = (k: string, label: string) => {
    const kmKey = k === 'pickup_place' ? 'pickup_km' : k === 'return_place' ? 'return_km' : null;
    return (
      <View key={k}>
        <AddressInput label={label} value={{ label: f[k] ?? '', placeId: '' }} testID={`mr-${k}`} onChange={(x) => {
          setF((s) => ({ ...s, [k]: x.label, ...(kmKey && !x.placeId ? { [kmKey]: '' } : {}) }));
          if (kmKey && x.placeId) void fn<{ km: number | null }>('trips.deliveryDistance', { placeId: x.placeId, session: x.session }).then((r) => { if (r.ok && r.data.km !== null) { setF((s) => ({ ...s, [kmKey]: String(r.data.km) })); setQuote(null); } });
        }} />
        {kmKey && f[kmKey] ? <Small style={{ marginTop: -space.sm, marginBottom: space.md }} >{f[kmKey]} km from our location: the fee follows the distance.</Small> : null}
      </View>);
  };
  const select = (k: string, label: string, options: Array<[string, string]>) => <Pick key={k} label={label} value={f[k] ?? ''} onChange={set(k)} options={options} testID={`mr-${k}`} />;
  const qtext = (k: string, label: string, mode?: 'numeric' | 'tel') => <Field key={`q-${k}`} label={label} value={f[k] ?? ''} onChangeText={set(k)} keyboardType={mode === 'numeric' ? 'number-pad' : mode === 'tel' ? 'phone-pad' : 'default'} testID={`mr-q-${k}`} />;
  const spec = () => ({ vehicle_id: f.vehicle_id, pickup_at: iso(f.pickup_at), return_at: iso(f.return_at), booking_type: f.booking_type, coverage_option: Number(f.coverage_option),
    pickup_method: f.pickup_method, return_method: f.return_method, promo_code: f.promo_code || undefined,
    ...(f.pickup_method === 'delivered' && f.pickup_km ? { pickup_location: { kind: 'delivery', address: f.pickup_place || undefined, distance_km: Number(f.pickup_km) } } : {}),
    ...(f.return_method === 'picked_up' && f.return_km ? { return_location: { kind: 'delivery', address: f.return_place || undefined, distance_km: Number(f.return_km) } } : {}), renter_id: renter?.id, rental_charge_cents: rentalSent?.cents,
    price_tax: rentalSent?.tax,
    addons: addonsPayload(addons),
    ...(Object.keys(feesSent.cents).length ? { line_overrides: feesSent.cents, fee_reason: f.price_reason || f.fee_reason || undefined } : {}),
    ...(customsSent.length ? { custom_fees: customsSent } : {}),
    ...(Object.keys(insSent).length ? { insurer_fees: insSent, bill_to_insurer: true } : {}),
    ...(f.km && /^\d+$/.test(f.km.trim()) ? { km_allowance_per_day: Number(f.km) } : {}),
    ...(waive && waiveReason.trim().length >= 3 ? { waive_short_notice: true, short_notice_waive_reason: waiveReason.trim() } : {}),
    drivers: [{ role: 'renter', date_of_birth: renter?.date_of_birth ?? (f.date_of_birth || undefined) }, ...drivers.filter((d) => d.date_of_birth).map((d) => ({ role: 'additional', date_of_birth: d.date_of_birth }))] });
  const specNow = useRef('');
  specNow.current = JSON.stringify(spec());
  const priceKey = (x: Record<string, unknown>) => JSON.stringify({ ...x, fee_reason: undefined });
  const fresh = !!quote && quoteKey === priceKey(spec());
  const [recheck, setRecheck] = useState(0);
  const check = () => start(async () => {
    setErr(null);
    if (!f.vehicle_id) { setErr('Choose the car.'); return; }
    if (!f.pickup_at || !f.return_at) { setErr('Enter the pickup and the return, each with a date and a time.'); return; }
    if (!phase) { setErr('The return must be after the pickup: check both dates and times.'); return; }
    if (past && !isAdmin) { setErr('This rental has already ended. Only an Admin can record it: check the return date and time, or ask an Admin to add it.'); return; }
    const key = JSON.stringify(spec());
    const r = await supplyRead<Quote>('manual_rental_quote', spec());
    if (key !== specNow.current) { setRecheck((n) => n + 1); return; }
    if (!r.ok) { setErr(r.message); setQuote(null); return; }
    setQuote(r.data);
    setQuoteKey(priceKey(JSON.parse(key) as Record<string, unknown>));
    if (!field && !['platform_payout', 'insurer'].includes(paidBy) && !r.data.payment_modes.includes(paymentOf(paidBy).mode)) setPaidBy(r.data.payment_modes.includes('other_way') ? 'e_transfer' : r.data.payment_modes.includes('link') ? 'link' : 'unpaid');
  });
  const search = () => start(async () => {
    const r = await supplyRead<Renter[]>('manual_rental_renters', { q });
    if (r.ok) setFound(r.data); else setErr(r.message);
  });
  useEffect(() => {
    if (renter || flags.new_renter || q.trim().length < 3) return;
    const t = setTimeout(async () => { const r = await supplyRead<Renter[]>('manual_rental_renters', { q }); if (r.ok) setFound(r.data); }, 350);
    return () => clearTimeout(t);
  }, [q, renter, flags.new_renter]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = useRef(0);
  useEffect(() => {
    if (!f.vehicle_id || !phase || (past && !isAdmin) || quote) return;
    const n = ++auto.current;
    const t = setTimeout(() => { if (n === auto.current) check(); }, 500);
    return () => clearTimeout(t);
  }, [f.vehicle_id, f.pickup_at, f.return_at, f.booking_type, f.promo_code, f.coverage_option, f.pickup_method, f.return_method, f.pickup_km, f.return_km, f.date_of_birth, renter, addons, quote]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (rentMode !== 'day' || !quote) return; const c = cents(rentDay); const t = c === undefined ? '' : ((c * (quote.quote.billable_days || 1)) / 100).toFixed(2); if (t !== (f.rental_charge ?? '')) setF((x) => ({ ...x, rental_charge: t })); }, [quote?.quote.billable_days]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!recheck) return; const t = setTimeout(() => check(), 250); return () => clearTimeout(t); }, [recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!fresh || !quote) return;
    const gone = droppedByPrice(feesSent.cents, quote.quote.lines);
    if (gone.length) setFees((x) => { const y = { ...x }; for (const k of gone) delete y[k]; return y; });
  }, [quote, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const feeKey = JSON.stringify([feesSent.cents, rentalSent ?? null, f.deposit ?? '', customsSent, f.km ?? '', customs.length, drivers.map((d) => d.date_of_birth), insSent]);
  const firstFees = useRef(true);
  useEffect(() => {
    if (firstFees.current) { firstFees.current = false; return; }
    if (!quote) return;
    const t = setTimeout(() => check(), 600);
    return () => clearTimeout(t);
  }, [feeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const solveTried = useRef(newMemo());
  const othersKey = JSON.stringify({ ...spec(), rental_charge_cents: null, price_tax: null });
  useEffect(() => { solveTried.current = newMemo(); if (totalCents === undefined) setSolvedW(null); }, [totalTyped, othersKey, taxMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1121: an impossible total or a price limit says so at once
  const [totalSt, setTotalSt] = useState<TotalState | null>(null);
  useEffect(() => {
    if (totalCents === undefined || !quote || !fresh) { setTotalSt(null); return; }
    const q = quote.quote;
    const s1 = totalState(totalCents, taxMode, bps ?? 0, { total: q.total_due_at_booking_cents, hst: q.lines.reduce((x, l) => x + l.hst_cents, 0), lines: q.lines }, solveTried.current);
    setTotalSt(s1);
    if ((s1.kind === 'step' || s1.kind === 'closest') && s1.w !== solvedW) setSolvedW(s1.w);
  }, [quote, fresh, totalTyped, taxMode]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeTaxMode = (m: TaxMode) => {
    if (m === taxMode) return;
    const conv1 = (s: string, hst: boolean) => { const c = cents(s); return c === undefined || bps === null ? s : (convertTyped(c, taxMode, m, hst, bps) / 100).toFixed(2); };
    const days = quote?.quote.billable_days || 1;
    if (rentMode === 'day' && rentDay.trim()) { const d = conv1(rentDay, true); setRentDay(d); const c = cents(d); setF((x) => ({ ...x, rental_charge: c === undefined ? '' : ((c * days) / 100).toFixed(2) })); }
    else if ((f.rental_charge ?? '').trim()) setF((x) => ({ ...x, rental_charge: conv1(x.rental_charge ?? '', true) }));
    setFees((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.trim() ? conv1(v, hstFor(k)) : v])));
    setCustoms((a) => a.map((c) => (c.amount.trim() && c.hst ? { ...c, amount: conv1(c.amount, true) } : c)));
    if (totalTyped) { setTotalTyped(''); setSolvedW(null); }   // the total box changes meaning with the toggle
    setTaxMode(m);
  };
  const expectedTotal = (() => {
    if (!quote) return null;
    if (totalCents !== undefined) return totalCents;
    if (taxMode !== 'after' || bps === null) return null;
    const lines = quote.quote.lines;
    let t = quote.quote.total_due_at_booking_cents;
    let any = false;
    for (const [k, typed] of Object.entries(typedFees)) { const l = lines.find((x) => lineKey(x) === k); if (!l || !hstFor(k)) continue; t += typed - (l.amount_cents + l.hst_cents); any = true; }
    const cl = lines.filter((l) => l.charge_type === 'custom_fee');
    if (cl.length === customsTyped.length) customsTyped.forEach((c, i) => { if (c.hst) { t += cents(c.amount)! - (cl[i]!.amount_cents + cl[i]!.hst_cents); any = true; } });
    if (typedRental !== undefined) { const rl = lines.find((l) => l.charge_type === 'rental_charge'); t += typedRental - (rl ? rl.amount_cents + rl.hst_cents : 0); any = true; }
    return any ? t : null;
  })();
  const difference = quote && fresh && totalCents === undefined ? totalDifference(quote.quote.total_due_at_booking_cents, expectedTotal, fmt) : '';

  const preset = (k: 'phone' | 'walk_in' | 'turo' | 'insurer' | 'owner' | 'dummy') => {
    setQuote(null);
    if (k === 'phone' || k === 'walk_in') { setF((x) => ({ ...x, source: k })); setPaidBy(field ? 'link' : 'e_transfer'); setBlocks(true); }
    if (k === 'turo') { setF((x) => ({ ...x, source: 'turo' })); setPaidBy('platform_payout'); setBlocks(true); }
    if (k === 'insurer') { setF((x) => ({ ...x, source: 'insurer' })); setPaidBy('insurer'); setBlocks(true); }
    if (k === 'owner') { setF((x) => ({ ...x, source: 'other', source_note: 'The owner using their own car', rental_charge: '0', price_reason: 'Owner using their own car' })); setPaidBy(isAdmin ? 'unpaid' : 'e_transfer'); if (isAdmin) setDepositBy('none'); setFlags((x) => ({ ...x, do_not_email: true })); setBlocks(true); }
    if (k === 'dummy') { setOwnerChoice((x) => ({ ...x, visibility: 'never' })); setF((x) => ({ ...x, source: 'other', source_note: 'Placeholder booking (insurance or a hold)', rental_charge: '0', price_reason: 'Placeholder booking', blocks_reason: 'Placeholder booking (insurance or a hold)' })); setPaidBy(isAdmin ? 'unpaid' : 'e_transfer'); if (isAdmin) setDepositBy('none'); setFlags((x) => ({ ...x, do_not_email: true })); setBlocks(false); }
  };

  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !draft) return;
    restored.current = true;
    const d = draft.data;
    if (d.f) setF((x) => ({ ...x, ...d.f }));
    if (d.flags) setFlags(d.flags);
    if (d.paid_by) setPaidBy(d.paid_by);
    if (d.deposit_by) setDepositBy(d.deposit_by);
    if (typeof d.blocks === 'boolean') setBlocks(d.blocks);
    if (d.fees) setFees(d.fees);
    if (d.parts) setParts(d.parts);
    if (d.customs) setCustoms(d.customs);
    if (d.rent_mode) setRentMode(d.rent_mode);
    if (d.rent_day) setRentDay(d.rent_day);
    if (d.renter) setRenter(d.renter);
    if (d.drivers) setDrivers(d.drivers);
    if (d.addons) setAddons(d.addons);
    if (d.choice) setChoice(d.choice);
    setTaxMode(d.tax_mode ?? (d.f?.price_tax === 'included' ? 'after' : 'before'));
    if (d.total) setTotalTyped(d.total);
    if (d.insurer_fees) setInsFees(d.insurer_fees);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const snapshot: MrDraft = { f, flags, paid_by: paidBy, deposit_by: depositBy, agreement, blocks, fees, parts, customs, rent_mode: rentMode, rent_day: rentDay, renter, renter_id: renter?.id ?? null, drivers, addons, choice, tax_mode: taxMode, total: totalTyped, insurer_fees: insFees };
  const snapKey = JSON.stringify(snapshot);
  const localKey = `draft-rental${base.replace(/\//g, '_')}`;
  const firstSnap = useRef(snapKey);
  const idRef = useRef<string | null>(draft?.id ?? null);
  const holdRef = useRef(hold);
  const quickRef = useRef<boolean>(draft?.quick ?? false);
  useEffect(() => { holdRef.current = hold; }, [hold]);
  useEffect(() => { if (quickDone) quickRef.current = true; }, [quickDone]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const saveDraft = (opts: { hold?: boolean; quick?: boolean } = {}) => {
    if (opts.hold !== undefined) holdRef.current = opts.hold;
    if (opts.quick !== undefined) quickRef.current = opts.quick;
    const title = [renter?.legal_name ?? f.full_name, cars.find((c) => c.id === f.vehicle_id)?.name].filter(Boolean).join(', ');
    const data = snapshot as Record<string, unknown>;
    const run = queue.current.then(async () => {
      await setFlag(localKey, JSON.stringify({ id: idRef.current, data, at: Date.now() })).catch(() => undefined);
      const r = await fn<{ id: string; updated_at: string }>('trips.draftSave', { id: idRef.current, kind: 'rental', data, title, hold: holdRef.current, quick: quickRef.current });
      if (r.ok) { idRef.current = r.data.id; setDraftId(r.data.id); setSavedAt(r.data.updated_at); setSaveErr(null); } else setSaveErr(r.message);
      return r;
    });
    queue.current = run.catch(() => undefined);
    return run;
  };
  useEffect(() => {
    if (done || snapKey === firstSnap.current) return;
    if (!f.vehicle_id && !(f.full_name ?? '').trim() && !(f.mobile ?? '').trim() && !renter) return;
    const t = setTimeout(() => { void saveDraft(); }, 1500);
    return () => clearTimeout(t);
  }, [snapKey, hold]); // eslint-disable-line react-hooks/exhaustive-deps
  const [localDraft, setLocalDraft] = useState<{ id: string | null; data: MrDraft; at: number } | null>(null);
  useEffect(() => { if (draft) return; void getFlag(localKey).then((raw) => { try { if (raw) { const x = JSON.parse(raw) as { id: string | null; data: MrDraft; at: number }; if (x?.data && Date.now() - x.at < 86_400_000) setLocalDraft(x); } } catch { /* none */ } }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const startQuick = () => start(async () => {
    setErr(null);
    if (!f.vehicle_id) { setErr('Choose the car.'); return; }
    if (!(f.full_name ?? '').trim() && !renter) { setErr('Type the renter\'s name.'); return; }
    const r = await saveDraft({ hold: true, quick: true });
    if (r.ok) { setHold(true); setQuickDone(true); }
  });

  const submit = () => start(async () => {
    if (paidBy === 'insurer' && !(f.insurer_id && (f.insurer_id !== 'new' || (f.insurer_name ?? '').trim()))) { setErr('Insurance replacement: choose the insurer (or Not listed, and type its name).'); return; }
    if (paidBy === 'insurer' && INSURER_FEES.some((x) => rateProblem(insFees[x.code]))) { setErr('Charges to the insurer: type each rate a day in dollars and cents, or leave it empty.'); return; }
    if (paidBy === 'insurer' && rateState.state === 'differs' && !(f.rate_reason ?? '').trim()) { setErr(`${rateState.message.replace(/: say why\.$/, '')}: type the reason for the different rate, or empty the field to take the sheet's.`); return; }
    setErr(null);
    if (totalCents !== undefined && !totalSendable(totalSt)) { setErr('The total typed does not add up yet: see the note under the total, or clear it.'); return; }
    if (!blocks && !(f.blocks_reason ?? '').trim()) { setErr('Say why it does not block the calendar (for example: insurance replacement, dates not known yet).'); return; }
    if (!renter) { const bad = renterProblem(f, { paidBy, blocks, placeholder, past, doNotEmail: flags.do_not_email }); if (bad) { setErr(bad); return; } }
    if (needsReference(paidBy) && !(f.reference ?? '').trim()) { setErr('Enter the reference of the payment (the e-Transfer, cheque or transfer number).'); return; }
    if (!choice) { setErr('Choose "I sourced this client" or "Entered for CarmaCars".'); return; }
    if (quote && quote.has_rates === false && rentalSent === undefined) { setErr('This car has no rates yet: type the rental charge for the whole rental and the reason.'); return; }
    if (quote?.needs_policy_confirm && !past && !flags.policy) { setErr('This car is not on the fleet insurance policy yet: tick the confirmation that it is insured for this rental.'); return; }
    if (waive && waiveReason.trim().length < 3) { setErr('Type why the short-notice upcharge is waived, or switch it off.'); return; }
    if (paidBy === 'insurer' && hasOwner && !countsOwner && (f.counts_owner_reason ?? '').trim().length < 3) { setErr('Type why the rental does not count toward the owner\'s revenue, or switch it back on.'); return; }
    if (parts.length) {
      if (cents(f.amount ?? '') === undefined) { setErr('With more than one payment, enter the amount of the first one too.'); return; }
      const bad = parts.findIndex((x) => !cents(x.amount) || (needsReference(x.method) && x.reference.trim().length < 3));
      if (bad >= 0) { setErr(`Payment ${bad + 2}: enter the amount${needsReference(parts[bad]!.method) ? ' and the reference' : ''}.`); return; }
    }
    const body = { ...spec(), sales_choice: choice, pickup_place: f.pickup_place || undefined, return_place: f.return_place || undefined, source: f.source, source_note: f.source_note || undefined, referral_code: (f.referral_code ?? '').trim().toUpperCase() || undefined, note: f.note || undefined,
      do_not_email: flags.do_not_email, additional_drivers: drivers.filter((d) => d.full_name.trim()),
      renter: renter ? undefined : { full_name: f.full_name, email: f.email, mobile: f.mobile, date_of_birth: f.date_of_birth, licence_number: f.licence_number, licence_class: f.licence_class || 'G',
        licence_issuer: f.licence_issuer || 'ON', licence_expiry: f.licence_expiry || undefined, address_line1: f.address_line1 || undefined, city: f.city || undefined, postal_code: f.postal_code || undefined },
      price_reason: f.price_reason || f.fee_reason || (rentalSent !== undefined ? (totalCents !== undefined ? 'Total agreed with the renter' : 'Agreed with the renter') : undefined), fleet_policy_confirmed: flags.policy || undefined,
      deposit_cents: isAdmin ? cents(f.deposit ?? '') : undefined, clash_reason: isAdmin ? f.clash_reason || undefined : undefined,
      payment: { ...paymentOf(paidBy), reference: f.reference || undefined, received_on: f.received_on, amount_cents: cents(f.amount ?? ''), note: f.payment_note || undefined },
      ...(parts.length && offline ? { more_payments: parts.map((x) => ({ method: x.method, amount_cents: cents(x.amount), reference: x.reference.trim() || undefined, received_on: f.received_on })) } : {}),
      deposit: { method: depositBy, reference: f.deposit_reference || undefined, received_on: f.deposit_received_on || f.received_on }, agreement, ...(blocks && !placeholder ? {} : { blocks_calendar: false, blocks_calendar_reason: f.blocks_reason || 'Placeholder booking (insurance or a hold)' }),
      ...(placeholder ? { placeholder: true, placeholder_reason: (f.placeholder_reason ?? '').trim() || undefined } : {}),
      ...(paidBy === 'insurer' ? { insurance: { insurer_id: f.insurer_id && f.insurer_id !== 'new' ? f.insurer_id : undefined, insurer_name: f.insurer_id === 'new' ? (f.insurer_name ?? '').trim() : undefined,
        claim_number: f.claim_number || undefined, adjuster_name: f.adjuster_name || undefined, adjuster_email: f.adjuster_email || undefined, adjuster_phone: f.adjuster_phone || undefined,
        authorized_days: f.authorized_days ? Number(f.authorized_days) : undefined, authorized_daily_rate_cents: cents(f.authorized_rate ?? ''), authorized_until: f.authorized_until || undefined, rate_reason: rateState.state === 'differs' ? (f.rate_reason ?? '').trim() || undefined : undefined,
        dates_provisional: f.dates_provisional === 'yes', pays: f.insurer_pays === 'rental' ? 'split' : 'insurer' } } : {}),
      ...(draftId ? { draft_id: draftId } : {}), ...(f.odometer_out ? { odometer_out_km: Number(f.odometer_out.replace(/\D/g, '')) } : {}), ...(f.fuel_out ? { fuel_out_pct: Number(f.fuel_out) } : {}),
      ...(hasOwner ? ownerChoicePayload(ownerChoice, owner, true) : {}),
      ...(paidBy === 'insurer' && hasOwner && !countsOwner ? { counts_for_owner: false, counts_for_owner_reason: (f.counts_owner_reason ?? '').trim() } : {}) };
    const r = await fn<ManualRentalResult>('trips.createManualRental', { p: body });
    if (!r.ok) { setErr(r.message); return; }
    setDone(r.data);
    await setFlag(localKey, null).catch(() => undefined);
  });

  if (done) {
    return (
      <Card testID="mr-done">
        <Text accessibilityRole="header" style={[type.h2, { marginBottom: space.sm }]}>Rental {done.booking_number} added</Text>
        <Text style={[type.body, { marginBottom: space.sm }]}>{done.status === 'confirmed' ? 'Confirmed and on the calendar.' : done.status === 'pending_payment' ? 'The renter has the email to sign and pay online; the rental is confirmed once they pay.' : done.status === 'closed' ? 'Recorded as a completed past rental. It counts on the owner\'s or partner\'s statement and the company statement.' : done.status === 'on_rent' ? 'Recorded as on trip from the pickup you entered, and on the calendar until the return. Anything still missing (signature, licence check, coverage proof, deposit, condition report) is a task under To do.' : done.status}
          {!done.blocks_calendar && done.status === 'confirmed' ? ' It was added over a clash, so it does not block the calendar: resolve the clash before the handover.' : ''}</Text>
        <Small>{done.sales_sourced ? 'Marked as sourced by you: your commission is counted once the rental is completed and paid in full.' : 'Entered for CarmaCars: no commission.'}{done.price_flags?.length ? ' The price you typed is flagged for an Admin to review.' : ''}</Small>
        {done.status === 'on_rent' && done.payment_mode === 'link' ? <Notice tone="ok">The renter has the email to sign the agreement, then pay online from their booking.</Notice> : null}
        {done.charge_on_sign ? <Notice tone="ok">Awaiting signature. The saved card is charged when the renter signs the rental agreement (Accept and sign), not before.</Notice> : null}
        {done.card ? <Notice tone={done.card.ok ? 'ok' : 'warn'}>{done.card.ok ? 'The saved card was charged.' : `The saved card was not charged: ${done.card.message ?? 'declined'}. Finance has a task; send a payment link or record a payment received another way.`}</Notice> : null}
        {totalCents !== undefined && done.total_cents !== totalCents ? <Notice tone="warn">{`${totalDifference(done.total_cents, totalCents, fmt)} Check the booking's price.`}</Notice> : null}
        <Small style={{ marginVertical: space.sm }}>Total {fmt(done.total_cents)}.{done.open_cents ? ` Still to collect: ${fmt(done.open_cents)} (the booking's Money tab).` : ''} The renter signs the rental agreement in their portal (the e-signature; never on paper).</Small>
        {field ? <Button label="Open My sales" onPress={() => ctx.open('/staff/field/sales')} testID="mr-open" /> : <Button label="Open the booking" onPress={() => ctx.open(`${base}/bookings/${done.booking_number}`)} testID="mr-open" />}
        <Button label="Add another" variant="outline" onPress={() => { setDone(null); setQuote(null); setRenter(null); setChoice(isAdmin ? 'for_carmacars' : ''); }} />
      </Card>
    );
  }
  const modes = (quote?.payment_modes ?? (isAdmin ? ['other_way', 'link', 'card', 'unpaid'] : field ? ['link', 'card'] : ['other_way', 'link', 'card'])).filter((m) => !past || m === 'other_way' || m === 'unpaid');
  const paidByOptions = RENTAL_PAID_BY.filter(([v]) => {
    const m = paymentOf(v).mode;
    if (field) return m === 'link' || m === 'card';
    if (v === 'platform_payout' || v === 'insurer') return true;
    return modes.includes(m);
  });
  const car = cars.find((x) => x.id === f.vehicle_id);
  const card = renter?.card ?? quote?.card ?? null;
  const carOption = (c: Car): [string, string] => [c.id, `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''} · ${c.supply_type === 'company' ? 'CarmaCars-owned' : c.supply_type === 'partner' ? 'partner' : 'owner'}${c.daily_rate_cents ? ` · ${fmt(c.daily_rate_cents)} a day` : ' · no rates yet'}${c.retired ? ' · retired' : !c.bookable ? ' · closed to new bookings' : c.listing_finished === false ? ' · Listing not finished' : ''}`];
  const discard = () => Alert.alert('Discard this unfinished rental?', 'You can restore it from its link afterwards.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Discard', style: 'destructive', onPress: () => start(async () => {
    await fn('trips.draftClose', { id: draftId, status: 'discarded' }); await setFlag(localKey, null).catch(() => undefined);
    ctx.open(field ? '/staff/field/rentals/new' : `${base}/bookings/new`);
  }) }]);

  return (
    <View testID="manual-rental">
      <View testID="mr-draft-bar" accessibilityLiveRegion="polite" style={{ marginBottom: space.md }}>
        <Small>{saveErr ? `Not saved: ${saveErr}. Kept on this device.` : savedAt ? `Saved as a draft at ${new Date(savedAt).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}. Finish it any time from Unfinished rentals.` : 'Saved as a draft as you type: nothing is required to save.'}</Small>
        <View style={[st.row, { marginTop: space.sm }]}>
          <Button label="Save draft" variant="outline" disabled={pending} onPress={() => start(async () => { await saveDraft(); })} testID="mr-save-draft" style={st.sm} />
          {draftId ? <Button label="Discard" variant="outline" onPress={discard} testID="mr-discard-draft" style={st.sm} /> : null}
        </View>
        {localDraft && !draftId ? <Button label="Restore what you were typing on this device" variant="outline" testID="mr-restore-local" onPress={() => { const d = localDraft.data; if (d.f) setF((x) => ({ ...x, ...d.f })); if (d.renter) setRenter(d.renter); if (d.fees) setFees(d.fees); if (d.parts) setParts(d.parts); if (d.paid_by) setPaidBy(d.paid_by); if (d.deposit_by) setDepositBy(d.deposit_by); if (d.customs) setCustoms(d.customs); setTaxMode(d.tax_mode ?? (d.f?.price_tax === 'included' ? 'after' : 'before')); if (d.total) setTotalTyped(d.total); setLocalDraft(null); }} /> : null}
      </View>

      <VoiceFill testID="mr-voice" onApply={(v) => {
        if (v.name && !renter && !flags.new_renter) setQ(v.phone ?? v.name);
        setF((x) => ({ ...x, ...(renter ? {} : { full_name: v.name ?? x.full_name ?? '', email: v.email ?? x.email ?? '', mobile: v.phone ?? x.mobile ?? '' }),
          pickup_at: v.pickup ?? x.pickup_at ?? '', return_at: v.ret ?? x.return_at ?? '', note: [x.note, v.text].filter(Boolean).join('\n').slice(0, 2000) }));
        if (v.pickup || v.ret) setQuote(null);
        if (v.amount !== null) setTotalTyped(v.amount.toFixed(2));
      }} />
      <Card testID="mr-quick" style={quick ? { borderColor: color.red, borderWidth: 1.5 } : undefined}>
        <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Quick start at pickup</Text>
        {!quick ? <>
          <Small>Standing with the renter? Take the name, phone, car, kilometres and fuel now; the car is held and you finish the rest later (you get a task).</Small>
          <Button label="Start at pickup" variant="outline" style={{ marginTop: space.sm }} testID="mr-quick-open" onPress={() => { setQuick(true); setFlags((x) => ({ ...x, new_renter: true })); const n = new Date(); n.setSeconds(0, 0); setF((x) => ({ ...x, pickup_at: local(n), return_at: local(new Date(n.getTime() + 86_400_000)), source: 'walk_in' })); setQuote(null); }} />
        </> : quickDone ? (
          <View testID="mr-quick-done"><Notice tone="ok">{`Started and saved${f.odometer_out ? `: ${f.odometer_out} km` : ''}${f.fuel_out ? `, fuel ${FUEL.find(([v]) => v === f.fuel_out)?.[1] ?? f.fuel_out}` : ''}. The car is held for 2 hours (renewed while you work on it) and you have a task to finish it. Finish now below, or later from Unfinished rentals on any device.`}</Notice></View>
        ) : (<>
          {qtext('full_name', 'Renter\'s name')}{qtext('mobile', 'Renter\'s phone', 'tel')}
          <CarPick label="Car" value={f.vehicle_id ?? ''} onChange={set('vehicle_id')} testID="mr-quick-car" options={[['', 'Choose the car'], ...cars.filter((c) => !c.retired).map((c) => [c.id, `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''}`] as [string, string])]} />
          {qtext('odometer_out', 'Kilometres on the odometer', 'numeric')}
          <Pick label="Fuel" value={f.fuel_out ?? ''} onChange={set('fuel_out')} testID="mr-q-fuel_out" options={[['', 'Choose'], ...FUEL]} />
          <Small style={{ marginBottom: space.sm }}>The pickup is now; the return is set to tomorrow (change it when you finish).</Small>
          <Button label="Hold the car and finish later" disabled={pending} onPress={startQuick} testID="mr-quick-save" />
        </>)}
      </Card>

      <View accessibilityLabel="Quick start" testID="mr-presets" style={{ marginBottom: space.md }}>
        <Text style={[type.label, { marginBottom: space.xs }]}>Quick start:</Text>
        <View style={st.wrap}>
          {([['phone', 'Phone'], ['walk_in', 'Walk-in'], ['turo', 'Turo or another platform'], ['insurer', 'Insurance replacement'], ...(isAdmin ? [['owner', 'Owner using own car'], ['dummy', 'Placeholder']] : [])] as Array<[Parameters<typeof preset>[0], string]>).map(([k, l]) => {
            const on = k === f.source || (k === 'owner' && !!f.source_note?.startsWith('The owner')) || (k === 'dummy' && !!f.source_note?.startsWith('Placeholder'));
            return <Button key={k} label={l} variant={on ? 'primary' : 'outline'} onPress={() => preset(k)} testID={`mr-preset-${k}`} style={st.sm} />;
          })}
        </View>
      </View>
      {placeholder ? <View testID="mr-placeholder-note"><Notice tone="warn"><Text style={[type.small, { color: color.warn }]}><Text style={{ fontFamily: font.semi }}>Placeholder booking.</Text> It never blocks the calendar, is never handed over, sends the renter nothing and is never matched to a toll or ticket: those go to the real rental.</Text></Notice></View> : null}

      <Step title="1. The car and the dates">
        <Text style={[type.label, { marginBottom: space.xs }]}>Car</Text>
        <TextInput accessibilityLabel="Find the car by its car code or plate" placeholder="Car code (CC-7F3A) or plate" placeholderTextColor={color.muted} autoCapitalize="characters" autoCorrect={false} testID="mr-car-find" style={st.input}
          onChangeText={(v) => { const k = v.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (k.length < 4) return;
            const hit = cars.find((c) => { const code = (c.car_code ?? '').replace(/[^A-Z0-9]/g, ''); const plate = (c.plate ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return code === k || code === `CC${k}` || plate === k; });
            if (hit) set('vehicle_id')(hit.id); }} />
        <CarPick label="Car" hideLabel value={f.vehicle_id ?? ''} onChange={set('vehicle_id')} testID="mr-vehicle_id" options={[['', 'Choose the car'], ...cars.filter((c) => past || !c.retired || c.id === f.vehicle_id).map(carOption)]} />
        {f.vehicle_id ? <Toggle label="Hold the car while I finish (2 hours, renewed as I save)" on={hold} onChange={setHold} testID="mr-hold" /> : null}
        {car && !car.bookable && !car.retired && phase === 'upcoming' ? <Small style={{ marginBottom: space.sm }}>This car is closed to new bookings: it takes a rental already underway (pickup in the past), not an upcoming one.</Small> : null}
        {car && car.listing_finished === false ? <Text testID="mr-unlisted-tag" style={[type.small, { marginBottom: space.sm }]}><Text style={{ color: color.red, fontFamily: font.semi }}>Listing not finished</Text> The car stays off the public site. {car.has_rates === false ? 'It has no rates yet: you type the rental charge with the reason. ' : ''}{car.needs_policy_confirm ? (isAdmin ? 'It is not on the fleet insurance policy yet: you confirm it is insured before adding the rental.' : 'It is not on the fleet insurance policy yet: only an Admin can add its rentals.') : ''}</Text> : null}
        {text('pickup_at', 'Pickup date and time', { type: 'datetime-local', hint: 'In the past for a rental already underway' })}
        {text('return_at', 'Return date and time', { type: 'datetime-local', hint: 'Any length: longer than 30 days is priced at the monthly rate' })}
        {select('pickup_method', 'How the renter gets the car', [['collected', 'Collected from us'], ['delivered', 'We deliver it']])}
        {f.pickup_method === 'delivered' ? addr('pickup_place', 'Delivery address') : null}
        {select('return_method', 'How the car comes back', [['returned', 'Returned to us'], ['picked_up', 'We pick it up']])}
        {f.return_method === 'picked_up' ? addr('return_place', 'Pickup address') : null}
        {phase ? <View testID="mr-phase"><Notice tone={past && !isAdmin ? 'warn' : 'ok'}>{past && !isAdmin ? 'This rental has already ended. Only an Admin can record it: check the dates, or ask an Admin to add it.' : PHASE_NOTE[phase]}</Notice></View> : null}
      </Step>

      <Step title="2. The renter">
        {renter ? (<>
          <View testID="mr-renter-chosen" style={{ marginBottom: space.sm }}>
            <Text style={type.body}><Text style={{ fontFamily: font.semi, color: color.ink }}>{renter.legal_name}</Text> {renter.email} {renter.mobile} {renter.card ? `· card ${renter.card.brand} ending ${renter.card.last4}` : '· no saved card'}</Text>
            <Button label="Change" variant="outline" onPress={() => { setRenter(null); setQuote(null); }} style={st.sm} />
          </View>
          <RenterOnFile renterId={renter.id} returnIso={f.return_at} testId="mr-on-file"
            onDrivers={(ds) => setDrivers((s) => [...s, ...ds.filter((x) => !s.some((y) => y.full_name.trim().toLowerCase() === x.full_name.trim().toLowerCase())).map((x) => ({ full_name: x.full_name, date_of_birth: x.date_of_birth ?? '', email: x.email ?? '' }))])} />
        </>) : (<>
          {field ? <Small style={{ marginBottom: space.sm }}>Type the renter&apos;s details. A renter already on file is found by their email.</Small>
            : <Toggle label="A new renter (not on file)" on={flags.new_renter} onChange={flag('new_renter')} testID="mr-new-renter" />}
          {!flags.new_renter ? (
            <View>
              <Field label="Find a renter" placeholder="Name, email or phone" value={q} onChangeText={setQ} returnKeyType="search" onSubmitEditing={search} autoCapitalize="none" testID="mr-renter-q" />
              <Button label="Find" variant="outline" onPress={search} disabled={pending || q.trim().length < 3} hint={q.trim().length < 3 ? 'Type what to look for first (3 characters or more)' : undefined} testID="mr-renter-search" />
              {found.length === 0 && q.trim().length >= 3 ? <View><Small>No renter found.</Small><Button label="Add them as a new renter" variant="outline" testID="mr-new-from-search" onPress={() => { const t = q.trim();
                setFlags((x) => ({ ...x, new_renter: true })); setF((x) => ({ ...x, email: t.includes('@') ? t : x.email ?? '', mobile: /^[\d\s()+-]{7,}$/.test(t) ? t : x.mobile ?? '', full_name: !t.includes('@') && !/\d/.test(t) ? t : x.full_name ?? '' })); }} /></View> : null}
              {found.length > 0 ? <View testID="mr-renter-results">{found.map((r) => (
                <View key={r.id} style={{ marginBottom: space.sm }}>
                  <Button label={r.legal_name} variant="outline" disabled={r.is_blocked} hint={r.is_blocked ? 'This renter is blocked: see the note on them' : undefined} onPress={() => { setRenter(r); setQuote(null); }} style={st.sm} />
                  <Small>{r.email} {r.mobile} {'·'} {r.bookings} booking(s){r.is_blocked ? ' · blocked' : ''}</Small>
                </View>))}</View> : null}
            </View>
          ) : (
            <View>
              {text('full_name', 'Full legal name')}{text('email', contactFree || emailFree ? 'Email (optional)' : 'Email', { type: 'email', inputMode: 'email' })}{text('mobile', contactFree ? 'Phone (optional)' : 'Phone', { inputMode: 'tel' })}
              {text('date_of_birth', dobOptional({ paidBy, blocks, placeholder }) ? 'Date of birth (optional)' : 'Date of birth', { type: 'date', hint: dobOptional({ paidBy, blocks, placeholder }) ? DOB_OPTIONAL_HINT : 'Decides the young driver fee' })}
              {text('licence_number', 'Licence number')}{text('licence_expiry', 'Licence expiry', { type: 'date' })}
              {contactFree ? <Small style={{ marginBottom: space.sm }}>{CONTACT_OPTIONAL_NOTE}</Small> : null}
              {!contactFree && emailFree ? <Small style={{ marginBottom: space.sm }}>{EMAIL_OPTIONAL_NOTE}</Small> : null}
              <Details summary="Licence class and home address (optional now: the agreement asks the renter)" testID="mr-renter-more">
                {text('licence_class', 'Licence class', { hint: 'G unless another class' })}{text('licence_issuer', 'Licence issued by', { hint: 'ON unless another province or country' })}
                <HomeLookup onParts={(pp) => setF((s) => ({ ...s, ...(pp.street ? { address_line1: pp.street + (pp.unit ? `, Unit ${pp.unit}` : '') } : {}), ...(pp.city ? { city: pp.city } : {}), ...(pp.postal_code ? { postal_code: pp.postal_code } : {}) }))} />
                {text('address_line1', 'Home address')}{text('city', 'City')}{text('postal_code', 'Postal code')}
              </Details>
            </View>)}
        </>)}
        <Text style={[type.label, { marginTop: space.sm, marginBottom: space.xs }]}>Additional drivers</Text>
        {drivers.map((d, i) => (
          <View key={i} style={st.sub}>
            <Field label="Name" value={d.full_name} onChangeText={(v) => setDrivers((s) => s.map((x, j) => (j === i ? { ...x, full_name: v } : x)))} />
            <DateOnly label="Date of birth" value={d.date_of_birth} onChange={(v) => setDrivers((s) => s.map((x, j) => (j === i ? { ...x, date_of_birth: v } : x)))} />
            <Field label="Email" value={d.email} keyboardType="email-address" autoCapitalize="none" onChangeText={(v) => setDrivers((s) => s.map((x, j) => (j === i ? { ...x, email: v } : x)))} />
            <Button label="Remove" variant="outline" onPress={() => setDrivers((s) => s.filter((_, j) => j !== i))} style={st.sm} />
          </View>))}
        <Button label="Add a driver" variant="outline" onPress={() => setDrivers((s) => [...s, { full_name: '', date_of_birth: '', email: '' }])} />
      </Step>

      <Step title="3. The rental">
        {select('coverage_option', 'How damage to the car is covered', [['1', 'Option 1: the renter\'s own insurance'], ['2', 'Option 2: credit card coverage'], ['3', 'Option 3: the Protection Plan']])}
        {select('source', 'Where it came from', SOURCES)}
        {f.source === 'other' ? text('source_note', 'Say where') : null}
        {text('referral_code', 'Referred by (partner code)', { hint: 'A body shop or tow truck partner\'s code, if one sent this renter. Leave empty if none.' })}
        {text('note', 'Note (on the booking)')}
        <Details summary="Non-refundable booking or a promo code" testID="mr-more">
          {select('booking_type', 'Booking', [['standard', 'Standard'], ['non_refundable', 'Non-refundable (fixed discount)']])}{text('promo_code', 'Promo code')}
        </Details>
        {f.vehicle_id && addonOptions.length > 0 ? <Details summary={`Add-ons (${addons.length ? `${addons.length} chosen` : 'optional'})`} start={addons.length > 0} testID="mr-addons-block">
          <AddonPicker idPrefix="mr" staff options={addonOptions} value={addons} onChange={(v) => { setAddons(v); setFees((x) => liveFees(x, { addons: v.map((a) => a.code) })); setQuote(null); }} />
        </Details> : null}
        <Button label={pending ? 'Checking' : quote ? 'Check again' : 'Check the calendar and the price'} variant="outline" onPress={check} disabled={pending} testID="mr-check" />
        {quote ? <View testID="mr-quote">
          {quote.free ? <View testID="mr-free"><Notice tone="ok">{`${quote.vehicle.name} is available for these dates (with ${quote.turnaround_minutes} minutes between trips).`}</Notice></View>
            : <View testID="mr-clash"><Notice tone="warn">{`Not available: ${quote.clashes.map((c) => c.kind === 'booking' ? `${c.booking_number}${c.renter ? ` (${c.renter})` : ''}${c.overlaps ? '' : ', turnaround'}` : `calendar block (${c.reason})`).join('; ')}.${quote.may_override_clash ? ' You may still add it, with the reason.' : ' Choose other dates or another car.'}`}</Notice></View>}
          {!quote.free && quote.may_override_clash ? text('clash_reason', 'Reason to add it over the clash') : null}
          {quote.notes?.length ? <View testID="mr-notes"><Notice tone="warn">{quote.notes.join(' ')}</Notice></View> : null}
          {quote.needs_policy_confirm && !past && quote.role === 'admin' ? <Check label="I checked that this car is insured for this rental" on={flags.policy} onChange={flag('policy')} testID="mr-policy-confirm" /> : null}
          {quote.may_override_price || quote.may_edit_fees ? (() => {
            const t = quote.quote.total_due_at_booking_cents;
            const shown = quote.quote.lines.filter((l) => l.amount_cents !== 0);
            const words = `Before tax: ${shown.map((l) => `${l.charge_type === 'rental_charge' ? 'Rental charge' : l.description} ${fmt(l.amount_cents)}`).join(' + ')}; HST ${fmt(shown.reduce((x, l) => x + l.hst_cents, 0))}; total ${fmt(t)}.`;
            return <TaxModeToggle value={taxMode} onChange={changeTaxMode} idPrefix="mr" bps={bps}>
              <Field label={taxMode === 'after' ? 'Total the renter pays (after tax, $)' : 'Total before tax ($): HST is added'} keyboardType="decimal-pad" placeholder={((taxMode === 'after' ? t : t - shown.reduce((x, l) => x + l.hst_cents, 0)) / 100).toFixed(2)} value={totalTyped} onChangeText={setTotalTyped} testID="mr-total-typed" />
              {totalTyped.trim() ? <Button label="Clear the total" variant="ghost" onPress={() => setTotalTyped('')} testID="mr-total-clear" style={st.sm} /> : null}
              <Text testID="mr-total-breakdown" accessibilityLiveRegion="polite" style={type.small}>{totalCents === undefined ? 'Optional: type the total and the rental charge is worked out so the total comes to it exactly; the other lines stay as they are.'
                : !fresh || !totalSt || totalSt.kind !== 'match' ? totalWords(totalSt ?? { kind: 'step', w: 0 }, taxMode, totalCents, fmt, (l) => (l.charge_type === 'rental_charge' ? 'Rental charge' : l.description ?? l.charge_type)) : words}</Text>
            </TaxModeToggle>; })() : null}
          {quote.has_rates === false && quote.price_typed_cents == null ? null : (() => {
            const days = quote.quote.billable_days || 1;
            const keys = new Set(quote.quote.lines.map((l) => lineKey(l)));
            const waiting = Object.keys(fees).filter((k) => !keys.has(k) && !RENTAL_LINE.has(k));
            const edit = !!quote.may_edit_fees;
            const dobs = [renter?.date_of_birth ?? f.date_of_birth, ...drivers.map((d) => d.date_of_birth)];
            const addable: LineChoices = { ...mrChoices(f), additional_driver: drivers.some((d) => d.date_of_birth),
              young_bands: dobs.some((d) => d) ? dobs.map((d) => youngBand(d, f.pickup_at)).filter((x): x is '18_20' | '21_25' => !!x) : undefined };
            const box = (k: string, label: string, ph: number) => <TextInput accessibilityLabel={`${label}: amount for the trip, ${taxMode === 'after' && hstFor(k) ? 'HST included' : 'before tax'} ($)`} placeholder={(ph / 100).toFixed(2)} placeholderTextColor={color.muted}
              keyboardType="decimal-pad" value={fees[k] ?? ''} onChangeText={(v) => setFees((x) => ({ ...x, [k]: v }))} testID={`mr-fee-${k}`} style={[st.input, { flex: 1 }]} />;
            const remove = (k: string) => <Button label="Remove" variant="outline" onPress={() => setFees((x) => ({ ...x, [k]: '0' }))} testID={`mr-remove-${k}`} hint="Remove this line" style={st.sm} />;
            const addOpts: Array<[string, string]> = [['', '+ Add a line (a fee from the list, or a charge of its own)'], ...Object.entries(FEE_LABEL).filter(([k]) => !keys.has(k) && !(k in fees) && lineLive(k, addable)), ['custom', 'A charge of its own']];
            return <View testID="mr-price" accessibilityLabel="Price" style={st.price}>
              <Text style={[type.label, { color: color.muted, marginBottom: space.sm }]}>{taxMode === 'after' ? 'Amount (HST included)' : 'Amount (before tax)'}{edit ? ` · Change it ($, ${taxMode === 'after' ? 'after tax' : 'before tax'})` : ''}</Text>
              {quote.quote.lines.map((l, i) => { const k = lineKey(l); const rent = l.charge_type === 'rental_charge'; const editable = edit && !RENTAL_LINE.has(l.charge_type) && !isInsurerFee(l.charge_type);
                return <PriceRow key={i} testID={`mr-line-${k}`} name={rent ? `Rental charge (${days} day${days === 1 ? '' : 's'})` : l.description} info={lineHelp(l.charge_type)} changed={!!(l.set_by_hand || l.detail?.set_by_hand)} amount={fmt(shownAmount(l.amount_cents, l.hst_cents, taxMode))}>
                  {edit ? editable ? <View style={st.row}>{box(k, l.description, l.amount_cents + (taxMode === 'after' ? l.hst_cents : 0))}{remove(k)}</View>
                    : rent && quote.may_override_price && quote.has_rates !== false ? totalCents !== undefined ? <Small>{solvedW !== null ? `From the total: ${fmt(solvedW)} with HST (${fmt(bps !== null ? beforeTax(solvedW, bps) : l.amount_cents)} before tax)` : 'From the total'}</Small> : <View>
                      <View style={st.row}>
                        <TextInput keyboardType="decimal-pad" accessibilityLabel={rentMode === 'day' ? `Rental rate a day, ${taxMode === 'after' ? 'HST included' : 'before tax'} ($)` : `Rental charge for the whole trip, ${taxMode === 'after' ? 'HST included' : 'before fees and tax'} ($)`}
                          placeholder={(((rentMode === 'day' ? Math.round(l.amount_cents / days) : l.amount_cents) + (taxMode === 'after' ? (rentMode === 'day' ? Math.round(l.hst_cents / days) : l.hst_cents) : 0)) / 100).toFixed(2)} placeholderTextColor={color.muted}
                          value={rentMode === 'day' ? rentDay : f.rental_charge ?? ''} testID="mr-rental_charge" style={[st.input, { flex: 1 }]}
                          onChangeText={(v) => { if (rentMode === 'day') { setRentDay(v); const c = cents(v); setF((x) => ({ ...x, rental_charge: c === undefined ? '' : ((c * days) / 100).toFixed(2) })); } else set('rental_charge')(v); }} />
                        <Pick label="The amount typed is" hideLabel value={rentMode} onChange={(v) => { setRentMode(v as 'trip' | 'day'); setRentDay(''); setF((x) => ({ ...x, rental_charge: '' })); }} options={[['trip', 'for the trip'], ['day', 'a day']]} testID="mr-rent-mode" style={{ marginBottom: 0, flex: 1 }} />
                      </View>
                      {cents(f.rental_charge ?? '') !== undefined ? <Small>{rentMode === 'day' ? `= ${fmt(cents(f.rental_charge ?? '') ?? 0)} for ${days} days` : `= ${fmt(Math.round((cents(f.rental_charge ?? '') ?? 0) / days))} a day`}</Small> : null}
                    </View> : null : null}
                </PriceRow>; })}
              {edit ? waiting.map((k) => <PriceRow key={k} testID={`mr-line-${k}`} name={FEE_LABEL[k] ?? k} info={lineHelp(k)} amount={fmt(cents(fees[k] ?? '') ?? 0)}>
                <View style={st.row}>{box(k, FEE_LABEL[k] ?? k, 0)}<Button label="Remove" variant="outline" onPress={() => setFees((x) => { const y = { ...x }; delete y[k]; return y; })} style={st.sm} /></View></PriceRow>) : null}
              {edit ? customs.map((c, i) => <View key={`c${i}`} testID={`mr-custom-${i}`} style={st.line}>
                <View style={st.row}><TextInput accessibilityLabel="What the charge is for" placeholder="What it is for" placeholderTextColor={color.muted} value={c.label} onChangeText={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, label: v } : y)))} testID={`mr-custom-${i}-label`} style={[st.input, { flex: 1 }]} /><Info text={lineHelp('custom_fee')} /></View>
                <Toggle label="+ HST" on={c.hst} onChange={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, hst: v } : y)))} />
                <View style={st.row}><TextInput keyboardType="decimal-pad" accessibilityLabel={`Amount ${c.hst && taxMode === 'after' ? 'with HST' : 'before HST'} ($)`} placeholder="0.00" placeholderTextColor={color.muted} value={c.amount} onChangeText={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, amount: v } : y)))} testID={`mr-custom-${i}-amount`} style={[st.input, { flex: 1 }]} />
                  <Button label="Remove" variant="outline" onPress={() => setCustoms((a) => a.filter((_, j) => j !== i))} style={st.sm} /></View>
              </View>) : null}
              {edit ? <Pick label="Add a line to the price" hideLabel value="" testID="mr-add-line" options={addOpts} onChange={(k) => { if (k === 'custom') setCustoms((a) => [...a, { label: '', amount: '', hst: true }]); else if (k) setFees((x) => ({ ...x, [k]: '' })); }} /> : null}
              <PriceRow name={taxMode === 'after' ? 'HST (included in the amounts above)' : 'HST'} info={lineHelp('hst')} amount={fmt(quote.quote.lines.reduce((sum, l) => sum + l.hst_cents, 0))}>{edit ? <Small>worked out for you</Small> : null}</PriceRow>
              <View style={[st.line, { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }]}>
                <Text style={[type.body, { fontFamily: font.semi, color: color.ink, flexShrink: 1 }]}>{quote.has_rates === false ? 'Total with the price you typed' : Object.keys(feeOverrides(fees)).length || customs.length || priceChanged ? 'Total with your changes' : 'Total from the rate sheet'}</Text>
                <Text testID="mr-total" style={[type.h3, { fontVariant: ['tabular-nums'] }]}>{fmt(quote.quote.total_due_at_booking_cents)}{!fresh ? <Text testID="mr-total-updating" style={type.small}> updating</Text> : null}</Text>
              </View>
              <PriceRow name="Deposit at pickup" info={lineHelp('deposit')} amount={fmt(quote.quote.deposit_cents)}>
                {edit && isAdmin ? <TextInput keyboardType="decimal-pad" accessibilityLabel="Deposit: change it to ($)" placeholder={(quote.quote.deposit_cents / 100).toFixed(2)} placeholderTextColor={color.muted} value={f.deposit ?? ''} onChangeText={set('deposit')} testID="mr-deposit-inline" style={st.input} /> : null}</PriceRow>
              <PriceRow name="Kilometres included" info={lineHelp('km')} amount={`${quote.quote.km_allowance_total} km`}>
                {edit ? <View style={st.row}><TextInput keyboardType="number-pad" accessibilityLabel="Kilometres a day" placeholder={String(Math.round(quote.quote.km_allowance_total / days))} placeholderTextColor={color.muted} value={f.km ?? ''} onChangeText={set('km')} testID="mr-km-inline" style={[st.input, { flex: 1 }]} /><Small>a day</Small></View> : null}</PriceRow>
            </View>; })()}
          {difference ? <View testID="mr-total-diff"><Notice tone="warn">{`${difference} Check the amounts before you save.`}</Notice></View> : null}
          {Object.keys(feeOverrides(fees)).length > 0 || customs.length > 0 || priceChanged ? text('price_reason', 'Reason for the changes (optional)', { hint: 'Kept on the booking. A price far under the rate sheet is flagged for an Admin, never refused.' }) : null}
          {(quote.periods?.length ?? 0) > 1 ? (() => { const ps = quote.periods!; const shares = periodShares(quote.quote.total_due_at_booking_cents, ps.map((x) => x.days));
            const d = (s0: string) => new Date(s0).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric' });
            return <View testID="mr-periods" style={{ marginBottom: space.md }}><Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{ps.length} monthly periods</Text> of 30 days (the last one shorter), each priced at the monthly rate. The amounts are each period&apos;s share of the total.</Text>
              {ps.map((x, i) => <Pair key={x.seq} k={`Period ${x.seq}: ${d(x.starts_at)} to ${d(x.ends_at)}, ${x.days} days`} v={`About ${fmt(shares[i])}`} />)}</View>; })() : null}
          <Small style={{ marginBottom: space.md }}>Rental charge: {quote.quote.rate_rule}; {quote.quote.km_allowance_total} km included. Type a new amount in any line to change it ({taxMode === 'after' ? 'amounts with HST, as the renter pays them' : 'amounts before HST'}).{quote.quote.problems.length ? ` ${quote.quote.problems.map((x) => x.message).join(' ')}` : ''}{quote.quote.promo?.problem ? ` Promo code: ${quote.quote.promo.problem}` : ''}</Small>
          {waive || quote.quote.lines.some((l) => l.charge_type === 'lead_time' && l.amount_cents > 0) ? <ShortNoticeWaiver idPrefix="mr" on={waive} reason={waiveReason}
            onChange={(on, r) => { setWaive(on); setWaiveReason(r); }} amount={quote.quote.lines.find((l) => l.charge_type === 'lead_time')} fmt={fmt} /> : null}
          {quote.may_override_price ? <View testID="mr-custom-price">
            {quote.has_rates === false ? <Small>This car has no rates yet. Type the rental charge for the whole rental.</Small>
              : <Text style={type.small}>Rental charge from the rate sheet: <Text style={{ fontFamily: font.semi, color: color.ink }}>{fmt(quote.rate_sheet_cents)}</Text>. To charge another price, type it {quote.may_edit_fees ? 'in the Rental charge line of the price above' : 'below'}. The rate-sheet price stays on the booking for an Admin to see.</Text>}
            {(quote.has_rates === false || !quote.may_edit_fees) && totalCents === undefined ? <View style={{ marginTop: space.sm }}>
              {text('rental_charge', `${quote.has_rates === false ? 'Rental charge for the whole rental' : 'Rental charge typed by hand'} (${taxMode === 'after' ? 'HST included' : 'before tax'}, $${quote.has_rates === false ? '' : ', empty: the rate sheet'})`, { inputMode: 'decimal' })}
              {isAdmin && !quote.may_edit_fees ? text('deposit', 'Deposit ($, empty: the rate sheet)', { inputMode: 'decimal' }) : null}</View> : null}
            {split ? <Small>{PRICE_TAX_LABEL[split.tax]}: {fmt(split.before_tax_cents)} before tax and {fmt(split.hst_cents)} HST, {fmt(split.with_tax_cents)} in all.</Small> : null}
            {(() => { const fl = priceFlags(typedBeforeTax, quote.rate_sheet_cents, quote.billable_days, quote.price_floor_daily_cents, quote.price_max_discount_bps);
              return fl.length ? <View testID="mr-price-flag"><Notice tone="warn">{`This price is ${fl.join(' and ')}. You can still add the rental: it is flagged for an Admin to review.`}</Notice></View> : null; })()}
          </View> : null}
        </View> : null}
      </Step>

      <Step title="4. How it was paid (rent, then deposit), the agreement">
        <Pick label="The rent is paid by" value={paidBy} onChange={(v) => setPaidBy(v as RentalPaidBy)} testID="mr-paid-by"
          options={paidByOptions.map(([v, l]) => [v, `${l}${v === 'card_on_file' ? (card ? ` (${card.brand} ${card.last4})` : ' (no saved card)') : ''}`, v === 'card_on_file' && !card])}
          hint={`${RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[2] ?? ''}${phase === 'in_progress' && (paidBy === 'link' || paidBy === 'card_on_file') ? ` ${LIVE_MODE[paidBy === 'link' ? 'link' : 'card']}` : ''}`} />
        {paidBy === 'insurer' ? <View testID="mr-insurance" style={st.sub}>
          <View style={st.row}><Text style={[type.label, { flex: 1 }]}>Insurance replacement</Text><Info text={BILL_TO_INFO} label="About insurer-billed rentals" /></View>
          <Pick label="Insurer" value={f.insurer_id ?? ''} onChange={set('insurer_id')} testID="mr-insurer" options={[['', 'Choose the insurer'], ...(quote?.insurers ?? []).map((x) => [x.id, x.name] as [string, string]), ['new', 'Not listed: type its name']]} />
          {f.insurer_id === 'new' ? text('insurer_name', 'Insurer\'s name') : null}
          {text('claim_number', 'Claim number')}
          {adjusters.some((a) => a.insurer_id === f.insurer_id) ? <Pick label="Saved adjuster" value="" testID="mr-adjuster-pick" onChange={(v) => { const a = adjusters.find((x) => x.id === v); if (a) setF((x) => ({ ...x, adjuster_name: a.name ?? '', adjuster_email: a.email ?? '', adjuster_phone: a.phone ?? '' })); }}
            options={[['', 'Pick one to fill the fields, or type a new one'], ...adjusters.filter((a) => a.insurer_id === f.insurer_id).map((a) => [a.id, `${a.name ?? a.email ?? ''}${a.name && a.email ? ` (${a.email})` : ''}`] as [string, string])]} /> : null}
          {text('adjuster_name', 'Adjuster')}{text('adjuster_email', 'Adjuster\'s email', { type: 'email', inputMode: 'email' })}{text('adjuster_phone', 'Adjuster\'s phone', { inputMode: 'tel' })}
          {text('authorized_days', 'Days authorized', { inputMode: 'numeric' })}
          {text('authorized_rate', 'Daily rate authorized ($)', { inputMode: 'decimal', hint: insurerSheet ? `${insurerName}'s rate sheet for ${insurerSheet.class_label ?? insurerSheet.class_code}: ${rateLine(insurerSheet)}. Empty takes the sheet's.` : 'The insurer pays up to this a day; the rest is the renter\'s.' })}
          {rateState.state === 'differs' ? <><Text testID="mr-rate-differs" style={[type.small, { marginBottom: space.sm }]}><Text style={{ color: color.red, fontFamily: font.semi }}>Differs from the rate sheet</Text> {rateState.message}</Text>
            {text('rate_reason', 'Reason for a different rate')}</> : null}
          {insurerSheet?.taxes_note ? <Small style={{ marginBottom: space.sm }}>Taxes: {insurerSheet.taxes_note}</Small> : null}
          {text('authorized_until', 'Authorized until (provisional end)', { type: 'date' })}
          {select('insurer_pays', 'The insurer pays', [['all', 'The rental and the fees'], ['rental', 'The rental only (the renter pays the other fees)']])}
          <InsurerFeesFields idPrefix="mr" value={insFees} onChange={(k, x) => setInsFees((y) => ({ ...y, [k]: x }))} days={quote?.quote.billable_days ?? 0} />
          {hasOwner ? <View testID="mr-owner-revenue">
            <Toggle label="Counts toward the owner's revenue" on={countsOwner} onChange={setCountsOwner} testID="mr-counts-owner"
              hint="Off: left out of the car owner's statements, payouts and earnings (they see the car as unavailable). It stays company revenue and on the insurer invoice." />
            {!countsOwner ? text('counts_owner_reason', 'Why it does not count toward the owner\'s revenue (required)') : null}
          </View> : null}
          <Toggle label="The return date is provisional (the repair is not finished)" on={f.dates_provisional === 'yes'} onChange={(v) => setF((x) => ({ ...x, dates_provisional: v ? 'yes' : '' }))} />
        </View> : null}
        {['e_transfer', 'cash', 'cheque', 'bank_transfer', 'platform_payout'].includes(paidBy) ? <>
          {needsReference(paidBy) || paidBy === 'platform_payout' ? text('reference', paidBy === 'platform_payout' ? 'Trip or payout reference (optional)' : 'Reference (e-Transfer, cheque or transfer number)') : null}
          {text('received_on', 'Date received', { type: 'date' })}
          {text('amount', parts.length ? 'Amount of this payment ($)' : 'Amount ($, empty: the total)', { inputMode: 'decimal', hint: quote?.role === 'va' && quote.single_limit_cents != null ? `Your single limit is ${fmt(quote.single_limit_cents)}.` : undefined })}
        </> : null}
        {offline ? parts.map((x, i) => (
          <View key={i} testID={`mr-part-${i}`} style={st.sub}>
            <Text style={[type.label, { marginBottom: space.xs }]}>Payment {i + 2}</Text>
            <Pick label={`Payment ${i + 2}: how`} hideLabel value={x.method} onChange={(v) => setParts((a) => a.map((y, j) => (j === i ? { ...y, method: v as PayPart['method'] } : y)))} options={PART_METHODS} testID={`mr-part-${i}-method`} />
            <Field label={`Payment ${i + 2}: amount ($)`} placeholder="Amount ($)" keyboardType="decimal-pad" value={x.amount} onChangeText={(v) => setParts((a) => a.map((y, j) => (j === i ? { ...y, amount: v } : y)))} testID={`mr-part-${i}-amount`} />
            {needsReference(x.method) ? <Field label={`Payment ${i + 2}: reference`} placeholder="Reference" value={x.reference} onChangeText={(v) => setParts((a) => a.map((y, j) => (j === i ? { ...y, reference: v } : y)))} testID={`mr-part-${i}-reference`} /> : null}
            <Button label="Remove" variant="outline" onPress={() => setParts((a) => a.filter((_, j) => j !== i))} style={st.sm} />
          </View>)) : null}
        {offline ? <Button label="Add another payment (paid in parts)" variant="outline" testID="mr-add-payment" onPress={() => setParts((a) => [...a, { method: paidBy === 'cash' ? 'e_transfer' : 'cash', amount: '', reference: '' }])} /> : null}
        <Pick label="The deposit is paid by" value={depositBy} onChange={(v) => setDepositBy(v as DepositPay)} testID="mr-deposit-by" options={DEPOSIT_PAY.filter(([v]) => isAdmin || v !== 'none').map(([v, l]) => [v, l])} hint={DEPOSIT_PAY.find(([v]) => v === depositBy)?.[2]} />
        {depositBy === 'e_transfer' ? text('deposit_reference', 'Deposit e-Transfer reference') : null}
        {depositBy === 'e_transfer' || depositBy === 'cash' ? text('deposit_received_on', 'Deposit received on', { type: 'date', hint: 'Empty: the same day as the rental payment' }) : null}
        <Text style={[type.label, { marginBottom: space.xs }]}>The rental agreement</Text>
        <Small style={{ marginBottom: space.md }}>Sent to the renter to sign online (the e-signature). A rental agreement signed on paper is not accepted.{(contactFree || emailFree) && !renter && !(f.email ?? '').trim() ? ' With no email, nothing is sent now: add the renter\'s email when the dates are known.' : ''}</Small>
        <Text style={[type.label, { marginBottom: space.xs }]}>The calendar</Text>
        <Toggle label="Blocks the car's calendar" on={blocks && !placeholder} disabled={placeholder} onChange={setBlocks} testID="mr-blocks"
          hint={placeholder ? 'A placeholder never blocks the calendar.' : !blocks ? 'For dates not known yet (an insurance replacement) or a trip another calendar holds.' : undefined} />
        {!blocks && !placeholder ? text('blocks_reason', 'Why it does not block the calendar') : null}
        {placeholder ? text('placeholder_reason', 'What the placeholder is for', { hint: 'For example: the insurer asked for a booking on file. Empty: insurance or a hold.' }) : null}
        <Toggle label="Do not email the renter" on={flags.do_not_email} onChange={flag('do_not_email')} testID="mr-do-not-email" />
      </Step>

      <Step title="5. Who found this client">
        <SourcedChoice id="mr" value={choice} onChange={setChoice} optional={isAdmin} />
      </Step>

      {hasOwner && owner && (owner.may || owner.may_deduct) ? <Step title="6. The car's owner">
        <OwnerChoice d={owner} value={ownerChoice} onChange={setOwnerChoice} withDeductions testPrefix="mr" />
      </Step> : null}

      {quote ? (() => { const total = quote.quote.total_due_at_booking_cents; const first = offline ? (cents(f.amount ?? '') ?? (parts.length ? 0 : total)) : 0;
        const { paid, left } = paidSoFar(first, offline ? parts : [], total); const ps = quote.periods ?? [];
        const payWords = offline ? [`${RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[1]} ${fmt(first)}`, ...parts.map((x) => `${PART_METHODS.find(([v]) => v === x.method)?.[1]} ${fmt(cents(x.amount) ?? 0)}`)].join(' + ') : RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[1] ?? '';
        return <Card testID="mr-summary">
          <Text accessibilityRole="header" style={[type.h3, { marginBottom: space.sm }]}>Before you save</Text>
          <Pair k="Renter" v={renter?.legal_name ?? (f.full_name || 'not entered yet')} />
          <Pair k="Car" v={quote.vehicle.name} />
          <Pair k="Dates" v={`${quote.quote.billable_days} days${phase === 'in_progress' ? ', already underway (on trip from the pickup entered)' : phase === 'past' ? ', already ended' : ''}${ps.length > 1 ? `, ${ps.length} monthly periods` : ''}`} />
          <Pair k="Total" v={`${fmt(total)}${Object.keys(feeOverrides(fees)).length ? ' (with the fees you changed)' : ''}${!fresh ? ' (updating)' : ''}`} />
          {difference ? <Pair k="Check" v={difference} strong /> : null}
          <Pair k="Rental paid" v={`${payWords}${offline ? `: ${fmt(paid)} received${left > 0 ? `, ${fmt(left)} still to collect` : ''}` : ''}`} />
          <Pair k="Deposit" v={depositBy === 'none' ? 'No deposit' : `${fmt(cents(f.deposit ?? '') ?? quote.quote.deposit_cents)} by ${DEPOSIT_PAY.find(([v]) => v === depositBy)?.[1].toLowerCase()}${f.deposit_reference ? ` (${f.deposit_reference})` : ''}`} />
          <Pair k="Agreement" v="Sent to sign online" />
        </Card>; })() : null}
      {err ? <View testID="mr-error"><Notice tone="bad">{err}</Notice></View> : null}
      <Button label={pending ? 'Working' : past ? 'Record the past rental' : phase === 'in_progress' ? 'Add the rental already underway' : 'Add the rental'} busy={pending} disabled={!quote} hint={!quote ? 'Pick a quote first' : undefined} onPress={submit} testID="mr-submit" />
      {!quote ? <Small>{pending ? 'Checking the calendar and the price…' : 'The calendar and the price are checked once the car and the dates are in.'}</Small> : null}
    </View>
  );
};

function Step({ title, children }: { title: string; children: ReactNode }) {
  return <View style={{ marginBottom: space.lg }}><H2 style={{ marginTop: space.md }}>{title}</H2>{children}</View>;
}
function PriceRow({ name, info, amount, changed, children, testID }: { name: string; info: string; amount: string; changed?: boolean; children?: ReactNode; testID?: string }) {
  return (
    <View testID={testID} style={st.line}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.sm }}>
        <View style={{ flex: 1 }}><Text style={type.body}>{name}{changed ? <Text style={type.small}> (changed)</Text> : null}</Text></View>
        <Text style={[type.body, { fontFamily: font.medium, color: color.ink, fontVariant: ['tabular-nums'] }]}>{amount}</Text>
        <Info text={info} />
      </View>
      {children ? <View style={{ marginTop: space.xs }}>{children}</View> : null}
    </View>
  );
}
/** web/src/features/forms/AddressFields.tsx AddressLookup: the lookup line alone above the address fields. */
function HomeLookup({ onParts }: { onParts: (p: { street?: string; unit?: string; city?: string; postal_code?: string }) => void }) {
  const [look, setLook] = useState({ label: '', placeId: '' });
  return <View testID="mr-home-lookup-field"><AddressInput label="Find the renter's home address" value={look} onChange={setLook} onParts={onParts} placeholder="Start typing the street address" testID="mr-home-lookup" />
    <Small style={{ marginTop: -space.sm, marginBottom: space.md }}>Start typing and choose it: the address fields fill in. Check them.</Small></View>;
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sm: { minHeight: TOUCH, paddingHorizontal: space.md, marginBottom: 0 },
  sub: { borderLeftWidth: 3, borderLeftColor: color.line, paddingLeft: space.md, marginBottom: space.md },
  input: { minHeight: TOUCH, borderRadius: radius.sm, fontFamily: font.text, borderWidth: 1.5, borderColor: color.line, backgroundColor: color.field, paddingHorizontal: space.md, fontSize: 16, color: color.ink, marginBottom: space.sm },
  price: { borderWidth: 1, borderColor: color.line, borderRadius: radius.md, padding: space.md, marginBottom: space.md },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, paddingVertical: space.sm }
});
