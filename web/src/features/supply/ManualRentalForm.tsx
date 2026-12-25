'use client';
import { RenterOnFile } from '@/features/booking/RenterOnFile';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { AddressInput } from '@/features/forms/AddressInput';
import { AddressLookup } from '@/features/forms/AddressFields';
import Link from '@/components/Link';
import { createManualRental, deliveryDistance, draftClose, draftSave, supplyRead, type ManualRentalResult } from '@/server/actions/supply';
import { OwnerChoice, ownerChoiceInitial, ownerChoicePayload, type OwnerDefaults } from './OwnerChoice';
import { money } from '@/lib/format';
import { SourcedChoice, priceFlags, type Choice } from '@/features/sales/SourcedChoice';
import { PRICE_TAX_LABEL, type PriceTaxSplit } from '@/features/sales/priceTax';
import { TaxModeToggle, useTaxMode } from '@/features/sales/TaxModeToggle';
import { ShortNoticeWaiver } from '@/features/sales/ShortNoticeWaiver';
import { beforeTax, convertTyped, linesBeforeTax, shownAmount, totalDifference, newMemo, totalSendable, totalState, totalWords, type TaxMode, type TotalState } from '@/features/sales/taxIncluded';
import { AddonPicker } from '@/features/addons/AddonPicker';
import { Info } from '@/features/forms/Info';
import { infoText } from '@/features/info/text';
const lineHelpInfo = (k: string) => infoText(k) ?? '';
import { FEE_LABEL, lineHelp } from '@/features/offers/help';
import { addonsPayload, type AddonChoice, type AddonOption } from '@/features/addons/model';
import { prefillRate, rateCheck, rateLine, type SheetRate } from '@/features/insurers/rates';
import { InsurerFeesFields } from '@/features/insurers/InsurerFeesFields';
import { INSURER_FEES, insurerFeesPayload, isInsurerFee, rateProblem } from '@/features/insurers/fees';
import { DEPOSIT_PAY, PART_METHODS, RENTAL_LINE, RENTAL_PAID_BY, droppedByPrice, feeOverrides, lineKey, lineLive, liveFees, needsReference, paidSoFar, paymentOf, periodShares, youngBand, type DepositPay, type LineChoices, type PayPart, type RentalPaidBy } from '@/features/offers/model';
import { TypedInput } from '@/components/DateInput';
import { CONTACT_OPTIONAL_NOTE, DOB_OPTIONAL_HINT, contactOptional, dobOptional, emailOptional, EMAIL_OPTIONAL_NOTE, renterProblem } from '@/features/supply/renter-contact';

import { WhyDisabled } from '@/components/WhyDisabled';
import { CarPicker } from '@/features/car-picker/CarPicker';
import { addDays, instantOfTorontoInput, torontoInputOf, torontoInstant, torontoToday } from '@/lib/dates';
import { VoiceFill } from '@/features/dictation/VoiceFill';
// Add a rental by hand (migration 0046): Admin > Bookings > Add a rental, the same screen for every assistant function
// and for field staff (0058). The database decides what each may do (staff: the rate sheet or a price typed with its
// reason, the promo codes and ways of payment the settings allow, never over a clash, never a past rental; field staff:
// a payment link or the saved card, the renter's details typed) and refuses with the reason. Staff choose "I sourced
// this client" or "Entered for CarmaCars". The dates decide the case (0074): upcoming, already underway (recorded as on
// trip) or past (an Admin's, kept as completed); the form says which, with nothing to tick.
type Car = { id: string; name: string; plate: string | null; car_code?: string | null; supply_type: string; bookable: boolean; retired: boolean; daily_rate_cents: number | null;
  has_rates?: boolean; listing_finished?: boolean; listing_status?: string; needs_policy_confirm?: boolean; status?: string };
type Renter = { id: string; legal_name: string; email: string | null; mobile: string | null; date_of_birth: string | null; is_blocked: boolean; card: { brand: string; last4: string } | null; bookings: number };
type Line = { description: string; amount_cents: number; hst_cents: number; hst_applies?: boolean; custom?: boolean; charge_type: string; booking_addon_id?: string | null; detail?: { code?: string; addon_id?: string; set_by_hand?: boolean } | null; set_by_hand?: boolean };
type Period = { seq: number; starts_at: string; ends_at: string; days: number };
type Quote = { role: 'admin' | 'va' | 'field'; phase?: Phase | null; phase_note?: string; free: boolean; clashes: Array<{ kind: string; booking_number?: string; status?: string; starts_at: string; ends_at: string | null; renter?: string; reason?: string; overlaps: boolean }>;
  turnaround_minutes: number; payment_modes: string[]; may_override_price: boolean; rate_sheet_cents: number | null; billable_days: number | null;
  price_floor_daily_cents: number | null; price_max_discount_bps: number | null; choice_required: boolean; may_search_renters: boolean; may_override_clash: boolean; may_record_past: boolean; may_promo: boolean; single_limit_cents: number | null;
  card: { brand: string; last4: string } | null; vehicle: { name: string; supply_type: string; bookable: boolean; retired: boolean };
  /** 0148: the insurers an insurance replacement can bill. */
  insurers?: Array<{ id: string; name: string }>;
  /** 0163: each insurer's rate sheet for this car on the pickup day (the daily rate authorized is filled from it). */
  insurer_rates?: SheetRate[];
  /** 0132: fee lines this person may set by hand; the monthly periods of a long rental. */
  may_edit_fees?: boolean; periods?: Period[];
  has_rates?: boolean; listing_finished?: boolean; needs_policy_confirm?: boolean; notes?: string[]; price_typed_cents?: number | null;
  /** The price typed, split by the database (0112): plus tax or tax included. */
  price_tax?: PriceTaxSplit | null;
  quote: { lines: Line[]; total_due_at_booking_cents: number; deposit_cents: number; hst_bps?: number; km_allowance_total: number; billable_days: number; rate_rule: string; problems: Array<{ message: string }>; promo: { problem?: string } | null } };

// what each way means for a rental already underway (0074): it is on trip from the start
const LIVE_MODE: Record<string, string> = {
  link: 'The renter gets an email to sign the agreement, then pay online from their booking. The rental is on trip already.',
  card: 'The renter\'s card on file is charged when the renter signs the agreement (Accept and sign). The rental is on trip already.',
  unpaid: 'Recorded on trip now; the balance is collected later.'
};
const SOURCES: Array<[string, string]> = [['phone', 'Phone'], ['walk_in', 'Walk-in'], ['turo', 'Turo'], ['partner', 'Partner'], ['insurer', 'Insurer'], ['email', 'Email'], ['other', 'Other']];
// REQ-1297: the date and time boxes are Toronto time, never the browser's own zone
const local = torontoInputOf;
const iso = (s: string | undefined) => instantOfTorontoInput(s) ?? '';
const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });
const cents = (s: string) => (s.trim() ? Math.round(Number(s.replace(/[$,\s]/g, '')) * 100) : undefined);

export type Phase = 'upcoming' | 'in_progress' | 'past';
/** The case the dates make, as the database decides it (app.manual_rental_phase, 0074). */
export function phaseOf(pickup: string | undefined, ret: string | undefined, now = Date.now()): Phase | null {
  const a = new Date(iso(pickup) || NaN).getTime();
  const b = new Date(iso(ret) || NaN).getTime();
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) return null;
  return b <= now ? 'past' : a <= now ? 'in_progress' : 'upcoming';
}
const PHASE_NOTE: Record<Phase, string> = {
  upcoming: 'This rental starts in the future: it is confirmed now and the car is handed over at pickup as usual.',
  in_progress: 'This rental is already underway: it will be recorded as on trip, picked up at the time you entered. Anything still missing (signature, licence check, coverage proof, deposit, condition report) becomes a task.',
  past: 'This rental has already ended: it will be recorded as completed, for the history and the statements.'
};

/** What a draft keeps (0148): every field of the form as typed. */
export interface MrDraft { f?: Record<string, string>; flags?: { do_not_email: boolean; new_renter: boolean; policy: boolean }; paid_by?: RentalPaidBy; deposit_by?: DepositPay;
  /** 'paper': a draft saved before 0720 (read as 'send') */ agreement?: 'send' | 'paper'; blocks?: boolean; fees?: Record<string, string>; parts?: PayPart[]; customs?: Array<{ label: string; amount: string; hst: boolean }>;
  rent_mode?: 'trip' | 'day'; rent_day?: string; renter?: Renter | null; renter_id?: string | null; drivers?: Array<{ full_name: string; date_of_birth: string; email: string }>; addons?: AddonChoice[]; choice?: Choice;
  /** 2026-10-27: how the amounts were typed (before or after tax), and the total the renter pays typed */
  tax_mode?: TaxMode; total?: string;
  /** 0191: the charges to the insurer, a rate a day each ({code: dollars}) */
  insurer_fees?: Record<string, string> }
const FUEL: Array<[string, string]> = [['100', 'Full'], ['88', '7/8'], ['75', '3/4'], ['63', '5/8'], ['50', '1/2'], ['38', '3/8'], ['25', '1/4'], ['13', '1/8'], ['0', 'Empty']];

export function ManualRentalForm({ cars, base, isAdmin, draft = null, owner = null, adjusters = [], noCredit = false }: { /** REQ-1299: only Sales earns credit */ noCredit?: boolean; cars: Car[]; base: '/admin' | '/staff' | '/staff/field'; isAdmin: boolean; owner?: OwnerDefaults | null; draft?: { id: string; data: MrDraft; held: boolean; quick?: boolean } | null;
  /** 0234: the insurers' saved adjusters: picking one fills the adjuster's fields (a new one typed is saved with the insurer) */
  adjusters?: Array<{ id: string; insurer_id: string; name: string | null; email: string | null; phone: string | null }> }) {
  const field = base === '/staff/field';
  // 0156: what the car's owner sees of this rental, and its documented owner deductions
  const [ownerChoice, setOwnerChoice] = useState(() => ownerChoiceInitial(owner));
  const [choice, setChoice] = useState<Choice>(isAdmin || noCredit ? 'for_carmacars' : '');
  const start0 = useMemo(() => new Date(torontoInstant(addDays(torontoToday(), 1), '10:00')), []);
  const [f, setF] = useState<Record<string, string>>({ vehicle_id: '', pickup_at: local(start0), return_at: local(new Date(start0.getTime() + 3 * 86_400_000)),
    pickup_method: 'collected', return_method: 'returned', booking_type: 'standard', coverage_option: '1', price_tax: 'plus', source: 'phone', mode: base === '/staff/field' ? 'link' : 'other_way', method: 'e_transfer',
    received_on: new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' }) });
  const [flags, setFlags] = useState({ do_not_email: false, new_renter: field, policy: false });
  // 0129: the rental and the deposit each paid its own way, paper or online signing, the calendar switch
  const [paidBy, setPaidBy] = useState<RentalPaidBy>(field ? 'link' : 'e_transfer');
  const [depositBy, setDepositBy] = useState<DepositPay>('card');
  const agreement = 'send' as const; // 0720: every rental agreement is signed online
  const [blocks, setBlocks] = useState(true);
  // 0283: the Placeholder quick start (the source says so, so a draft opened again keeps it)
  const placeholder = isAdmin && f.source === 'other' && (f.source_note ?? '').startsWith('Placeholder');
  // 2310: billed to an insurer and off the calendar, the renter needs only a name: no email, phone or account
  const contactFree = contactOptional({ paidBy, blocks, placeholder });
  // 0132: fee lines typed by hand ({key: dollars}), the rental paid in more than one part
  const [fees, setFees] = useState<Record<string, string>>({});
  const [parts, setParts] = useState<PayPart[]>([]);
  const [rentMode, setRentMode] = useState<'trip' | 'day'>('trip');
  const [rentDay, setRentDay] = useState('');
  const [customs, setCustoms] = useState<Array<{ label: string; amount: string; hst: boolean }>>([]);
  // 0191: the charges to the insurer (VLF, LDW, T&LDW, PAP/PEC, Waiver Saver), a rate a day each: an insurance replacement only
  const [insFees, setInsFees] = useState<Record<string, string>>({});
  const insSent = paidBy === 'insurer' ? Object.fromEntries(Object.entries(insurerFeesPayload(insFees)).filter(([, c]) => c)) as Record<string, number> : {};
  const offline = ['e_transfer', 'cash', 'cheque', 'bank_transfer'].includes(paidBy);
  // add-ons (0066): the car's, with what is left for the dates; priced in the check below
  const [addons, setAddons] = useState<AddonChoice[]>([]);
  const [addonOptions, setAddonOptions] = useState<AddonOption[]>([]);
  useEffect(() => {
    if (!f.vehicle_id) return;
    let live = true;
    supplyRead<AddonOption[]>('addons_for_car', { vehicle_id: f.vehicle_id, pickup_at: iso(f.pickup_at), return_at: iso(f.return_at) })
      .then((r) => { if (live && r.ok) setAddonOptions(r.data ?? []); });
    return () => { live = false; };
  }, [f.vehicle_id, f.pickup_at, f.return_at]);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Renter[]>([]);
  const [renter, setRenter] = useState<Renter | null>(null);
  const [drivers, setDrivers] = useState<Array<{ full_name: string; date_of_birth: string; email: string }>>([]);
  const [quote, setQuote] = useState<Quote | null>(null);
  // the spec the quote on screen was priced for (a quote for an older spec is shown as updating)
  const [quoteKey, setQuoteKey] = useState('');
  // 2026-10-27: amounts typed before or after tax (remembered on this device), and the total the renter pays (after tax)
  const [taxMode, setTaxMode] = useTaxMode();
  // 2370: the short-notice upcharge waived for this rental, with its reason
  const [waive, setWaive] = useState(false);
  // 2371: an insurer-billed rental may be left out of the car owner's revenue (with the reason)
  const [countsOwner, setCountsOwner] = useState(true);
  const [waiveReason, setWaiveReason] = useState('');
  const [totalTyped, setTotalTyped] = useState('');
  const [solvedW, setSolvedW] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<ManualRentalResult | null>(null);
  // 0148: the draft, saved as typed (server, and this device as a fallback); Hold the car; Quick start at pickup
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [hold, setHold] = useState<boolean>(draft?.held ?? false);
  const [quick, setQuick] = useState<boolean>(draft?.quick ?? false);
  const [quickDone, setQuickDone] = useState<boolean>(draft?.quick ?? false);
  const [pending, start] = useTransition();
  // Release 24: choices drive charges: the car handed over at our location, the coverage changed: the fee set by hand for
  // the choice gone goes with it (the database drops it too, migration 0250)
  const mrChoices = (x: Record<string, string>, codes: string[] = addons.map((a) => a.code)): LineChoices => ({
    pickup_kind: x.pickup_method === 'delivered' ? 'delivery' : 'our_location', return_kind: x.return_method === 'picked_up' ? 'delivery' : 'our_location', coverage_option: x.coverage_option, addons: codes });
  const set = (k: string) => (e: { target: { value: string } }) => { setF((s) => ({ ...s, [k]: e.target.value }));
    if (['pickup_method', 'return_method', 'coverage_option'].includes(k)) setFees((x) => liveFees(x, mrChoices({ ...f, [k]: e.target.value })));
    if (['vehicle_id', 'pickup_at', 'return_at', 'booking_type', 'promo_code', 'coverage_option', 'pickup_method', 'return_method', 'date_of_birth'].includes(k)) setQuote(null); };
  const flag = (k: keyof typeof flags) => (e: { target: { checked: boolean } }) => { setFlags((s) => ({ ...s, [k]: e.target.checked })); };
  // the case the dates make, kept current while the dates are typed (the clock moves too)
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const phase = phaseOf(f.pickup_at, f.return_at, now);
  const past = phase === 'past';
  // 2740: the email is optional when the rental has ended, is billed to an insurer, or "Do not email the renter" is ticked
  const emailFree = emailOptional({ paidBy, blocks, placeholder, past, doNotEmail: flags.do_not_email });
  const hasOwner = ['program_owner', 'partner'].includes(cars.find((c) => c.id === f.vehicle_id)?.supply_type ?? '');
  // 2026-10-27: what is sent is always before tax (or the rental charge tax included, 0112), whatever the way of typing.
  // The HST rate is the settings' (the quote carries it); each line's own HST flag decides whether it is converted.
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
  // the rental charge sent: from the total typed (tax included, the rounding on it), or as typed; typed after tax it
  // takes the cent a fee line typed after tax may leave, so the total is what was typed
  const rentalSent: { cents: number; tax: 'plus' | 'included' } | undefined = totalCents !== undefined && solvedW !== null ? { cents: solvedW, tax: 'included' }
    : typedRental === undefined ? undefined
    : taxMode === 'after' ? { cents: Math.max(0, typedRental + feesSent.residual + customsConv.residual), tax: 'included' }
    : { cents: typedRental, tax: 'plus' };
  const priceChanged = rentalSent !== undefined || totalCents !== undefined;
  // the price typed, as the database split it at the last check (0112); tax included: flagged on its amount before tax
  const split = quote?.price_tax && rentalSent && quote.price_tax.tax === rentalSent.tax
    && (rentalSent.tax === 'included' ? quote.price_tax.with_tax_cents : quote.price_tax.before_tax_cents) === rentalSent.cents ? quote.price_tax : null;
  const typedBeforeTax = !rentalSent ? undefined : rentalSent.tax === 'included' ? split?.before_tax_cents ?? (bps !== null ? beforeTax(rentalSent.cents, bps) : undefined) : rentalSent.cents;
  const id = (k: string) => `mr-${k}`;
  // 0163: the insurer's rate sheet for the car fills the daily rate authorized (staff may type another, with the reason)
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
  const text = (k: string, label: string, o: { type?: string; hint?: string; inputMode?: 'decimal' | 'numeric' | 'tel' | 'email'; wide?: boolean } = {}) => (
    <div className={`field adm-field${o.wide ? ' adm-field--wide' : ''}`}><label className="label" htmlFor={id(k)}>{label}</label>
      <TypedInput className="input" id={id(k)} type={o.type ?? 'text'} inputMode={o.inputMode} value={f[k] ?? ''} onChange={set(k)} data-testid={`mr-${k}`} aria-describedby={o.hint ? `${id(k)}-h` : undefined} />
      {o.hint && <p className="hint" id={`${id(k)}-h`}>{o.hint}</p>}</div>);
  // a place or an address, with the address lookup (0130): the suggestion fills it, typing works too
  const addr = (k: string, label: string) => (
    <div className="field adm-field"><label className="label" htmlFor={id(k)}>{label}</label>
      <AddressInput id={id(k)} name={k} value={{ label: f[k] ?? '', placeId: '' }} onChange={(x) => {
        // 0148: an address picked from the suggestions is measured from our location and prices the delivery (as the offer screen)
        const km = k === 'pickup_place' ? 'pickup_km' : k === 'return_place' ? 'return_km' : null;
        setF((s) => ({ ...s, [k]: x.label, ...(km && !x.placeId ? { [km]: '' } : {}) }));
        if (km && x.placeId) void deliveryDistance(x.placeId, x.session).then((r) => { if (r.ok && r.data.km !== null) { setF((s) => ({ ...s, [km]: String(r.data.km) })); setQuote(null); } });
      }} testId={`mr-${k}`} />
      {(k === 'pickup_place' || k === 'return_place') && f[k === 'pickup_place' ? 'pickup_km' : 'return_km'] ? <p className="hint" data-testid={`mr-${k}-km`}>{f[k === 'pickup_place' ? 'pickup_km' : 'return_km']} km from our location: the fee follows the distance.</p> : null}</div>);
  const select = (k: string, label: string, options: Array<[string, string]>) => (
    <div className="field adm-field"><label className="label" htmlFor={id(k)}>{label}</label>
      <select className="select" id={id(k)} value={f[k] ?? ''} onChange={set(k)} data-testid={`mr-${k}`}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>);

  // Quick start at pickup: its own fields (the same values as the full form below)
  const qtext = (k: string, label: string, mode?: 'numeric' | 'tel') => (
    <div className="field adm-field"><label className="label" htmlFor={id(`q-${k}`)}>{label}</label>
      <input className="input" id={id(`q-${k}`)} type="text" inputMode={mode} value={f[k] ?? ''} onChange={set(k)} data-testid={`mr-q-${k}`} /></div>);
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
  // the price follows everything but the reason typed for it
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
    // the form changed while this check was out (a date of birth typed, the coverage changed): check again, never keep a stale price
    if (key !== specNow.current) { setRecheck((n) => n + 1); return; }
    if (!r.ok) { setErr(r.message); setQuote(null); return; }
    setQuote(r.data);
    setQuoteKey(priceKey(JSON.parse(key)));
    if (!field && !['platform_payout', 'insurer'].includes(paidBy) && !r.data.payment_modes.includes(paymentOf(paidBy).mode)) setPaidBy(r.data.payment_modes.includes('other_way') ? 'e_transfer' : r.data.payment_modes.includes('link') ? 'link' : 'unpaid');
  });
  const search = () => start(async () => {
    const r = await supplyRead<Renter[]>('manual_rental_renters', { q });
    if (r.ok) setFound(r.data); else setErr(r.message);
  });
  // the renter search as you type (0129): name, email or phone, no button to press
  useEffect(() => {
    if (renter || flags.new_renter || q.trim().length < 3) return;
    const t = setTimeout(async () => { const r = await supplyRead<Renter[]>('manual_rental_renters', { q }); if (r.ok) setFound(r.data); }, 350);
    return () => clearTimeout(t);
  }, [q, renter, flags.new_renter]);
  // the calendar and the price, checked by themselves once the car and the dates are in (0129: no button to press first)
  const auto = useRef(0);
  useEffect(() => {
    if (!f.vehicle_id || !phase || (past && !isAdmin) || quote) return;
    const n = ++auto.current;
    const t = setTimeout(() => { if (n === auto.current) check(); }, 500);
    return () => clearTimeout(t);
  }, [f.vehicle_id, f.pickup_at, f.return_at, f.booking_type, f.promo_code, f.coverage_option, f.pickup_method, f.return_method, f.pickup_km, f.return_km, f.date_of_birth, renter, addons, quote]); // eslint-disable-line react-hooks/exhaustive-deps

  // a rate a day typed: the trip's total follows the days
  useEffect(() => { if (rentMode !== 'day' || !quote) return; const c = cents(rentDay); const t = c === undefined ? '' : ((c * (quote.quote.billable_days || 1)) / 100).toFixed(2); if (t !== (f.rental_charge ?? '')) setF((x) => ({ ...x, rental_charge: t })); }, [quote?.quote.billable_days]); // eslint-disable-line react-hooks/exhaustive-deps
  // a check that came back stale: once more with the form as it is now
  useEffect(() => { if (!recheck) return; const t = setTimeout(() => check(), 250); return () => clearTimeout(t); }, [recheck]); // eslint-disable-line react-hooks/exhaustive-deps
  // Release 24: a fee set by hand the database priced away (its choice is gone: a young driver fee once the dates of
  // birth are not young) is dropped from the boxes too
  useEffect(() => {
    if (!fresh || !quote) return;
    const gone = droppedByPrice(feesSent.cents, quote.quote.lines);
    if (gone.length) setFees((x) => { const y = { ...x }; for (const k of gone) delete y[k]; return y; });
  }, [quote, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  // a fee typed by hand: the price again, with the table kept on screen while typing (0132)
  const feeKey = JSON.stringify([feesSent.cents, rentalSent ?? null, f.deposit ?? '', customsSent, f.km ?? '', customs.length, drivers.map((d) => d.date_of_birth), insSent]);
  const firstFees = useRef(true);
  useEffect(() => {
    if (firstFees.current) { firstFees.current = false; return; }
    if (!quote) return;
    const t = setTimeout(() => check(), 600);
    return () => clearTimeout(t);
  }, [feeKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // 2026-10-27: the total the renter pays, typed: the rental charge (tax included) is worked out so the total priced is
  // exactly it, the other lines kept; a line that follows the rental charge (a discount) may need a second step
  const solveTried = useRef(newMemo());
  const othersKey = JSON.stringify({ ...spec(), rental_charge_cents: null, price_tax: null });
  useEffect(() => { solveTried.current = newMemo(); if (totalCents === undefined) setSolvedW(null); }, [totalTyped, othersKey, taxMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1121: plain arithmetic in the way of typing chosen; an impossible total or a price limit says so at once
  const [totalSt, setTotalSt] = useState<TotalState | null>(null);
  useEffect(() => {
    if (totalCents === undefined || !quote || !fresh) { setTotalSt(null); return; }
    const q = quote.quote;
    const st = totalState(totalCents, taxMode, bps ?? 0, { total: q.total_due_at_booking_cents, hst: q.lines.reduce((x, l) => x + l.hst_cents, 0), lines: q.lines }, solveTried.current);
    setTotalSt(st);
    if ((st.kind === 'step' || st.kind === 'closest') && st.w !== solvedW) setSolvedW(st.w);
  }, [quote, fresh, totalTyped, taxMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // the toggle: every box typed keeps meaning the same money (a line without HST is left as it is)
  const changeTaxMode = (m: TaxMode) => {
    if (m === taxMode) return;
    const conv1 = (s: string, hst: boolean) => { const c = cents(s); return c === undefined || bps === null ? s : (convertTyped(c, taxMode, m, hst, bps) / 100).toFixed(2); };
    const days = quote?.quote.billable_days || 1;
    if (rentMode === 'day' && rentDay.trim()) { const d = conv1(rentDay, true); setRentDay(d); const c = cents(d); setF((x) => ({ ...x, rental_charge: c === undefined ? '' : ((c * days) / 100).toFixed(2) })); }
    else if ((f.rental_charge ?? '').trim()) setF((x) => ({ ...x, rental_charge: conv1(x.rental_charge ?? '', true) }));
    setFees((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v.trim() ? conv1(v, hstFor(k)) : v])));
    setCustoms((a) => a.map((c) => (c.amount.trim() && c.hst ? { ...c, amount: conv1(c.amount, true) } : c)));
    if (totalTyped) { setTotalTyped(''); setSolvedW(null); }   // REQ-1121: the total box changes meaning with the toggle
    setTaxMode(m);
  };
  // what the database priced against what was typed after tax: the total typed, or each line typed after tax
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

  // a quick start for the common cases (0129): where it came from and what goes with it
  const preset = (k: 'phone' | 'walk_in' | 'turo' | 'insurer' | 'owner' | 'dummy') => {
    setQuote(null);
    if (k === 'phone' || k === 'walk_in') { setF((x) => ({ ...x, source: k })); setPaidBy(field ? 'link' : 'e_transfer'); setBlocks(true); }
    if (k === 'turo') { setF((x) => ({ ...x, source: 'turo' })); setPaidBy('platform_payout'); setBlocks(true); }
    if (k === 'insurer') { setF((x) => ({ ...x, source: 'insurer' })); setPaidBy('insurer'); setBlocks(true); }
    if (k === 'owner') { setF((x) => ({ ...x, source: 'other', source_note: 'The owner using their own car', rental_charge: '0', price_reason: 'Owner using their own car' })); setPaidBy(isAdmin ? 'unpaid' : 'e_transfer'); if (isAdmin) setDepositBy('none'); setFlags((x) => ({ ...x, do_not_email: true })); setBlocks(true); }
    // 0283: a placeholder never blocks the calendar, is never handed over and is never matched to a toll or ticket
    if (k === 'dummy') { setOwnerChoice((x) => ({ ...x, visibility: 'never' })); setF((x) => ({ ...x, source: 'other', source_note: 'Placeholder booking (insurance or a hold)', rental_charge: '0', price_reason: 'Placeholder booking', blocks_reason: 'Placeholder booking (insurance or a hold)' })); setPaidBy(isAdmin ? 'unpaid' : 'e_transfer'); if (isAdmin) setDepositBy('none'); setFlags((x) => ({ ...x, do_not_email: true })); setBlocks(false); }
  };

  // a draft opened again: every field as it was left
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
    // the boxes of the draft are in the draft's mode: the device's saved mode never reinterprets them
    setTaxMode(d.tax_mode ?? (d.f?.price_tax === 'included' ? 'after' : 'before'));
    if (d.total) setTotalTyped(d.total);
    if (d.insurer_fees) setInsFees(d.insurer_fees);
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const snapshot: MrDraft = { f, flags, paid_by: paidBy, deposit_by: depositBy, agreement, blocks, fees, parts, customs, rent_mode: rentMode, rent_day: rentDay, renter, renter_id: renter?.id ?? null, drivers, addons, choice, tax_mode: taxMode, total: totalTyped, insurer_fees: insFees };
  const snapKey = JSON.stringify(snapshot);
  const localKey = `cc-draft-rental${base}`;
  const firstSnap = useRef(snapKey);
  // one save at a time, in order, each with the latest id, hold and quick (an earlier save landing late never undoes a later one)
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
      try { localStorage.setItem(localKey, JSON.stringify({ id: idRef.current, data, at: Date.now() })); } catch { /* private window */ }
      const r = await draftSave({ id: idRef.current, kind: 'rental', data, title, hold: holdRef.current, quick: quickRef.current });
      if (r.ok) { idRef.current = r.data.id; setDraftId(r.data.id); setSavedAt(r.data.updated_at); setSaveErr(null); } else setSaveErr(r.message);
      return r;
    });
    queue.current = run.catch(() => undefined);
    return run;
  };
  useEffect(() => {
    if (done || snapKey === firstSnap.current) return;
    if (!f.vehicle_id && !(f.full_name ?? '').trim() && !(f.mobile ?? '').trim() && !renter) return;   // nothing worth keeping yet
    const t = setTimeout(() => { void saveDraft(); }, 1500);
    return () => clearTimeout(t);
  }, [snapKey, hold]); // eslint-disable-line react-hooks/exhaustive-deps
  // what this device kept when the last save could not reach the server
  const [localDraft, setLocalDraft] = useState<{ id: string | null; data: MrDraft; at: number } | null>(null);
  useEffect(() => { if (draft) return; try { const raw = localStorage.getItem(localKey); if (raw) { const x = JSON.parse(raw); if (x?.data && Date.now() - x.at < 86_400_000) setLocalDraft(x); } } catch { /* none */ } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Quick start at pickup: the renter's name and phone, the car, the readings; the pickup now; the car held; a task to finish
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
    const p = { ...spec(), sales_choice: choice, pickup_place: f.pickup_place || undefined, return_place: f.return_place || undefined, source: f.source, source_note: f.source_note || undefined, referral_code: (f.referral_code ?? '').trim().toUpperCase() || undefined, note: f.note || undefined,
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
    const r = await createManualRental(p);
    if (!r.ok) { setErr(r.message); return; }
    setDone(r.data);
    try { localStorage.removeItem(localKey); } catch { /* none */ }
  });

  if (done) {
    return (
      <section className="pt-card stack" aria-labelledby="mr-done" data-testid="mr-done">
        <h2 className="d3" id="mr-done">Rental {done.booking_number} added</h2>
        <p>{done.status === 'confirmed' ? 'Confirmed and on the calendar.' : done.status === 'pending_payment' ? 'The renter has the email to sign and pay online; the rental is confirmed once they pay.' : done.status === 'closed' ? 'Recorded as a completed past rental. It counts on the owner\'s or partner\'s statement and the company statement.' : done.status === 'on_rent' ? 'Recorded as on trip from the pickup you entered, and on the calendar until the return. Anything still missing (signature, licence check, coverage proof, deposit, condition report) is a task under To do.' : done.status}
          {!done.blocks_calendar && done.status === 'confirmed' ? ' It was added over a clash, so it does not block the calendar: resolve the clash before the handover.' : ''}</p>
        <p className="small" data-testid="mr-done-choice">{done.sales_sourced ? 'Marked as sourced by you: your commission is counted once the rental is completed and paid in full.' : 'Entered for CarmaCars: no commission.'}
          {done.price_flags?.length ? ' The price you typed is flagged for an Admin to review.' : ''}</p>
        {done.status === 'on_rent' && done.payment_mode === 'link' && <p className="alert alert--ok" role="status" data-testid="mr-pay-online"><span>The renter has the email to sign the agreement, then pay online from their booking.</span></p>}
        {done.charge_on_sign && <p className="alert alert--ok" role="status" data-testid="mr-charge-on-sign"><span>Awaiting signature. The saved card is charged when the renter signs the rental agreement (Accept and sign), not before.</span></p>}
        {done.card && <p className={`alert ${done.card.ok ? 'alert--ok' : 'alert--warn'}`} role="status"><span>{done.card.ok ? 'The saved card was charged.' : `The saved card was not charged: ${done.card.message ?? 'declined'}. Finance has a task; send a payment link or record a payment received another way.`}</span></p>}
        {totalCents !== undefined && done.total_cents !== totalCents && <p className="alert alert--warn" role="status" data-testid="mr-done-diff"><span>{totalDifference(done.total_cents, totalCents, fmt)} Check the booking&apos;s price.</span></p>}
        <p className="small" data-testid="mr-done-total">Total {fmt(done.total_cents)}.{done.open_cents ? ` Still to collect: ${fmt(done.open_cents)} (the booking's Money tab).` : ''} The renter signs the rental agreement in their portal (the e-signature; never on paper).</p>
        <p className="row">{field ? <Link prefetch={false} className="btn btn--primary" href="/staff/field/sales" data-testid="mr-open">Open My sales</Link>
          : <Link prefetch={false} className="btn btn--primary" href={`${base}/bookings/${done.booking_number}`} data-testid="mr-open">Open the booking</Link>}
          <button className="btn btn--ghost" type="button" onClick={() => { setDone(null); setQuote(null); setRenter(null); setChoice(isAdmin ? 'for_carmacars' : ''); }}>Add another</button></p>
      </section>
    );
  }
  const modes = (quote?.payment_modes ?? (isAdmin ? ['other_way', 'link', 'card', 'unpaid'] : field ? ['link', 'card'] : ['other_way', 'link', 'card'])).filter((m) => !past || m === 'other_way' || m === 'unpaid');
  // what this person may choose (the database says the same): a payout or the insurer is no money taken here
  const paidByOptions = RENTAL_PAID_BY.filter(([v]) => {
    const m = paymentOf(v).mode;
    if (field) return m === 'link' || m === 'card';
    if (v === 'platform_payout' || v === 'insurer') return true;
    return modes.includes(m);
  });
  const car = cars.find((x) => x.id === f.vehicle_id);
  const card = renter?.card ?? quote?.card ?? null;
  return (
    <form className="adm-form stack" noValidate data-testid="manual-rental" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div className="row" style={{ flexWrap: 'wrap' }} data-testid="mr-draft-bar" role="status" aria-live="polite">
        <span className="small muted">{saveErr ? `Not saved: ${saveErr}. Kept on this device.` : savedAt ? `Saved as a draft at ${new Date(savedAt).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}. Finish it any time from Unfinished rentals.` : 'Saved as a draft as you type: nothing is required to save.'}</span>
        <button className="btn btn--ghost btn--sm" type="button" disabled={pending} onClick={() => start(async () => { await saveDraft(); })} data-testid="mr-save-draft">Save draft</button>
        {draftId && <button className="btn btn--quiet btn--sm" type="button" onClick={() => start(async () => { if (!window.confirm('Discard this unfinished rental? You can restore it from its link afterwards.')) return; await draftClose(draftId, 'discarded'); try { localStorage.removeItem(localKey); } catch { /* none */ } window.location.href = base === '/staff/field' ? '/staff/field/rentals/new' : `${base}/bookings/new`; })} data-testid="mr-discard-draft">Discard</button>}
        {localDraft && !draftId && <button className="btn btn--quiet btn--sm" type="button" onClick={() => { const d = localDraft.data; if (d.f) setF((x) => ({ ...x, ...d.f })); if (d.renter) setRenter(d.renter); if (d.fees) setFees(d.fees); if (d.parts) setParts(d.parts); if (d.paid_by) setPaidBy(d.paid_by); if (d.deposit_by) setDepositBy(d.deposit_by); if (d.customs) setCustoms(d.customs); setTaxMode(d.tax_mode ?? (d.f?.price_tax === 'included' ? 'after' : 'before')); if (d.total) setTotalTyped(d.total); setLocalDraft(null); /* 5120: never adopts the device copy's draft id: that draft may be finished, discarded or open elsewhere; this saves as a new draft */ }} data-testid="mr-restore-local">Restore what you were typing on this device</button>}
      </div>
      {/* REQ-1190: say the rental; each find is reviewed before it goes into the form (as the offer) */}
      <VoiceFill testId="mr-voice" onApply={(v) => {
        if (v.name && !renter && !flags.new_renter) setQ(v.phone ?? v.name);
        setF((x) => ({ ...x, ...(renter ? {} : { full_name: v.name ?? x.full_name ?? '', email: v.email ?? x.email ?? '', mobile: v.phone ?? x.mobile ?? '' }),
          pickup_at: v.pickup ?? x.pickup_at ?? '', return_at: v.ret ?? x.return_at ?? '', note: [x.note, v.text].filter(Boolean).join('\n').slice(0, 2000) }));
        if (v.pickup || v.ret) setQuote(null);
        if (v.amount !== null) setTotalTyped(v.amount.toFixed(2));
      }} />
      <section className={`pt-card adm-card stack${quick ? ' pt-card--next' : ''}`} aria-labelledby="mr-quick-h" data-testid="mr-quick">
        <div className="pt-card__head"><h2 className="d4" id="mr-quick-h">Quick start at pickup</h2>
          {!quick && <button className="btn btn--ghost btn--sm" type="button" onClick={() => { setQuick(true); setFlags((x) => ({ ...x, new_renter: true })); const n = new Date(); n.setSeconds(0, 0); setF((x) => ({ ...x, pickup_at: local(n), return_at: local(new Date(n.getTime() + 86_400_000)), source: 'walk_in' })); setQuote(null); }} data-testid="mr-quick-open">Start at pickup</button>}</div>
        {!quick ? <p className="small muted">Standing with the renter? Take the name, phone, car, kilometres and fuel now; the car is held and you finish the rest later (you get a task).</p> : quickDone ? (
          <p className="alert alert--ok" role="status" data-testid="mr-quick-done"><span>Started and saved{f.odometer_out ? `: ${f.odometer_out} km` : ''}{f.fuel_out ? `, fuel ${FUEL.find(([v]) => v === f.fuel_out)?.[1] ?? f.fuel_out}` : ''}. The car is held for 2 hours (renewed while you work on it) and you have a task to finish it. Finish now below, or later from Unfinished rentals on any device.</span></p>
        ) : (<>
          <div className="adm-fields">
            {qtext('full_name', 'Renter\'s name')}{qtext('mobile', 'Renter\'s phone', 'tel')}
            <div className="field adm-field"><CarPicker id={id('quick-car')} testId="mr-quick-car" value={f.vehicle_id} onChange={(v) => set('vehicle_id')({ target: { value: v } })} cars={cars.filter((c) => !c.retired).map((c) => ({ id: c.id, label: `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''}` }))} /></div>
            {qtext('odometer_out', 'Kilometres on the odometer', 'numeric')}
            <div className="field adm-field"><label className="label" htmlFor={id('q-fuel_out')}>Fuel</label>
              <select className="select" id={id('q-fuel_out')} value={f.fuel_out ?? ''} onChange={set('fuel_out')} data-testid="mr-q-fuel_out">{[['', 'Choose'], ...FUEL].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
          </div>
          <p className="small muted">The pickup is now; the return is set to tomorrow (change it when you finish).</p>
          <p><button className="btn btn--primary" type="button" disabled={pending} onClick={startQuick} data-testid="mr-quick-save">Hold the car and finish later</button></p>
        </>)}
      </section>
      <div className="row" role="group" aria-label="Quick start" data-testid="mr-presets">
        <span className="small"><b>Quick start:</b></span>
        {([['phone', 'Phone'], ['walk_in', 'Walk-in'], ['turo', 'Turo or another platform'], ['insurer', 'Insurance replacement'], ...(isAdmin ? [['owner', 'Owner using own car'], ['dummy', 'Placeholder']] : [])] as Array<[Parameters<typeof preset>[0], string]>).map(([k, l]) => (
          <button key={k} className={`btn btn--sm ${(k === f.source || (k === 'owner' && f.source_note?.startsWith('The owner')) || (k === 'dummy' && f.source_note?.startsWith('Placeholder'))) ? 'btn--primary' : 'btn--ghost'}`} type="button" onClick={() => preset(k)} data-testid={`mr-preset-${k}`}>{l}</button>))}
      </div>
      {placeholder && <p className="pt-note small" data-testid="mr-placeholder-note"><b>Placeholder booking.</b> It never blocks the calendar, is never handed over, sends the renter nothing and is never matched to a toll or ticket: those go to the real rental.</p>}
      <fieldset className="stack"><legend className="d4">1. The car and the dates</legend>
        <div className="adm-fields">
          <div className="field adm-field adm-field--wide"><CarPicker id={id('vehicle_id')} testId="mr-vehicle_id" value={f.vehicle_id} onChange={(v) => set('vehicle_id')({ target: { value: v } })}
              cars={cars.filter((c) => past || !c.retired || c.id === f.vehicle_id).map((c) => ({ id: c.id, label: `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''} · ${c.supply_type === 'company' ? 'CarmaCars-owned' : c.supply_type === 'partner' ? 'partner' : 'owner'}${c.daily_rate_cents ? ` · ${fmt(c.daily_rate_cents)} a day` : ' · no rates yet'}${c.retired ? ' · retired' : !c.bookable ? ' · closed to new bookings' : c.listing_finished === false ? ' · Listing not finished' : ''}` }))} />
            {f.vehicle_id && <label className="check" htmlFor={id('hold')}><input id={id('hold')} type="checkbox" role="switch" className="switch" checked={hold} onChange={(e) => setHold(e.target.checked)} data-testid="mr-hold" /> <span>Hold the car while I finish (2 hours, renewed as I save)</span></label>}
            {car && !car.bookable && !car.retired && phase === 'upcoming' && <p className="hint" data-testid="mr-closed-car">This car is closed to new bookings: it takes a rental already underway (pickup in the past), not an upcoming one.</p>}
            {(() => { const c = cars.find((x) => x.id === f.vehicle_id); return c && c.listing_finished === false ? <p className="hint" data-testid="mr-unlisted-tag"><span className="adm-flag">Listing not finished</span> The car stays off the public site. {c.has_rates === false ? 'It has no rates yet: you type the rental charge with the reason. ' : ''}{c.needs_policy_confirm ? (isAdmin ? 'It is not on the fleet insurance policy yet: you confirm it is insured before adding the rental.' : 'It is not on the fleet insurance policy yet: only an Admin can add its rentals.') : ''}</p> : null; })()}</div>
          {text('pickup_at', 'Pickup date and time', { type: 'datetime-local', hint: 'In the past for a rental already underway' })}
          {text('return_at', 'Return date and time', { type: 'datetime-local', hint: 'Any length: longer than 30 days is priced at the monthly rate' })}
          {select('pickup_method', 'How the renter gets the car', [['collected', 'Collected from us'], ['delivered', 'We deliver it']])}
          {f.pickup_method === 'delivered' && addr('pickup_place', 'Delivery address')}
          {select('return_method', 'How the car comes back', [['returned', 'Returned to us'], ['picked_up', 'We pick it up']])}
          {f.return_method === 'picked_up' && addr('return_place', 'Pickup address')}
        </div>
        {phase && <p className={`alert ${past && !isAdmin ? 'alert--warn' : 'alert--ok'}`} role="status" aria-live="polite" data-testid="mr-phase" data-phase={phase}>
          <span>{past && !isAdmin ? 'This rental has already ended. Only an Admin can record it: check the dates, or ask an Admin to add it.' : PHASE_NOTE[phase]}</span></p>}
      </fieldset>

      <fieldset className="stack"><legend className="d4">2. The renter</legend>
        {renter ? (
<>
          <p data-testid="mr-renter-chosen"><b>{renter.legal_name}</b> {renter.email} {renter.mobile} {renter.card ? `· card ${renter.card.brand} ending ${renter.card.last4}` : '· no saved card'} <button className="btn btn--quiet btn--sm" type="button" onClick={() => { setRenter(null); setQuote(null); }}>Change</button></p>
          <RenterOnFile renterId={renter.id} returnIso={f.return_at} testId="mr-on-file"
            onDrivers={(ds) => setDrivers((s) => [...s, ...ds.filter((x) => !s.some((y) => y.full_name.trim().toLowerCase() === x.full_name.trim().toLowerCase())).map((x) => ({ full_name: x.full_name, date_of_birth: x.date_of_birth ?? '', email: x.email ?? '' }))])} />
        </>) : (<>
          {field ? <p className="small muted">Type the renter&apos;s details. A renter already on file is found by their email.</p>
            : <label className="check" htmlFor={id('new')}><input id={id('new')} type="checkbox" role="switch" className="switch" checked={flags.new_renter} onChange={flag('new_renter')} data-testid="mr-new-renter" /> <span>A new renter (not on file)</span></label>}
          {!flags.new_renter ? (
            <div className="stack">
              <div className="row"><label className="sr-only" htmlFor={id('q')}>Find a renter</label>
                <input className="input" id={id('q')} placeholder="Name, email or phone" value={q} onChange={(e) => setQ(e.target.value)} data-testid="mr-renter-q" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } }} />
                <><button className="btn btn--ghost btn--sm" type="button" onClick={search} disabled={pending || q.trim().length < 3} data-testid="mr-renter-search" aria-describedby="why-manualrentalform-565">Find</button><WhyDisabled id="why-manualrentalform-565" why={((q.trim().length < 3)) ? 'Type what to look for first (3 characters or more)' : null} /></></div>
              {found.length === 0 && q.trim().length >= 3 && <p className="small">No renter found. <button className="btn btn--quiet btn--sm" type="button" data-testid="mr-new-from-search" onClick={() => { const t = q.trim();
                setFlags((x) => ({ ...x, new_renter: true })); setF((x) => ({ ...x, email: t.includes('@') ? t : x.email ?? '', mobile: /^[\d\s()+-]{7,}$/.test(t) ? t : x.mobile ?? '', full_name: !t.includes('@') && !/\d/.test(t) ? t : x.full_name ?? '' })); }}>Add them as a new renter</button></p>}
              {found.length > 0 && <ul className="stack" data-testid="mr-renter-results">{found.map((r) => (
                <li key={r.id}><><button className="btn btn--quiet btn--sm" type="button" disabled={r.is_blocked} onClick={() => { setRenter(r); setQuote(null); }} aria-describedby="why-manualrentalform-569">{r.legal_name}</button><WhyDisabled id="why-manualrentalform-569" why={((r.is_blocked)) ? 'This renter is blocked: see the note on them' : null} /></> <span className="small">{r.email} {r.mobile} · {r.bookings} booking(s){r.is_blocked ? ' · blocked' : ''}</span></li>))}</ul>}
            </div>
          ) : (
            <div className="adm-fields">
              {text('full_name', 'Full legal name')}{text('email', contactFree || emailFree ? 'Email (optional)' : 'Email', { type: 'email', inputMode: 'email' })}{text('mobile', contactFree ? 'Phone (optional)' : 'Phone', { inputMode: 'tel' })}{text('date_of_birth', dobOptional({ paidBy, blocks, placeholder }) ? 'Date of birth (optional)' : 'Date of birth', { type: 'date', hint: dobOptional({ paidBy, blocks, placeholder }) ? DOB_OPTIONAL_HINT : 'Decides the young driver fee' })}
              {text('licence_number', 'Licence number')}{text('licence_expiry', 'Licence expiry', { type: 'date' })}
              {contactFree && <p className="hint adm-field--wide" data-testid="mr-contact-optional">{CONTACT_OPTIONAL_NOTE}</p>}
              {!contactFree && emailFree && <p className="hint adm-field--wide" data-testid="mr-email-optional">{EMAIL_OPTIONAL_NOTE}</p>}
              <details className="adm-field adm-field--wide" data-testid="mr-renter-more"><summary className="link small">Licence class and home address (optional now: the agreement asks the renter)</summary>
                <div className="adm-fields">
                  {text('licence_class', 'Licence class', { hint: 'G unless another class' })}{text('licence_issuer', 'Licence issued by', { hint: 'ON unless another province or country' })}
                  <AddressLookup idp="mr-home" label="Find the renter's home address" onParts={(p) => setF((s) => ({ ...s, ...(p.street ? { address_line1: p.street + (p.unit ? `, Unit ${p.unit}` : '') } : {}), ...(p.city ? { city: p.city } : {}), ...(p.postal_code ? { postal_code: p.postal_code } : {}) }))} />
                  {text('address_line1', 'Home address')}{text('city', 'City')}{text('postal_code', 'Postal code')}
                </div></details>
            </div>)}
        </>)}
        <div className="stack"><p className="small"><b>Additional drivers</b></p>
          {drivers.map((d, i) => (
            <div className="adm-fields" key={i}>
              {(['full_name', 'date_of_birth', 'email'] as const).map((k) => (
                <div className="field adm-field" key={k}><label className="label" htmlFor={`mr-d${i}-${k}`}>{k === 'full_name' ? 'Name' : k === 'date_of_birth' ? 'Date of birth' : 'Email'}</label>
                  <TypedInput className="input" id={`mr-d${i}-${k}`} type={k === 'date_of_birth' ? 'date' : k === 'email' ? 'email' : 'text'} value={d[k]} onChange={(e) => setDrivers((s) => s.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></div>))}
              <button className="btn btn--quiet btn--sm" type="button" onClick={() => setDrivers((s) => s.filter((_, j) => j !== i))}>Remove</button>
            </div>))}
          <p><button className="btn btn--ghost btn--sm" type="button" onClick={() => setDrivers((s) => [...s, { full_name: '', date_of_birth: '', email: '' }])}>Add a driver</button></p>
        </div>
      </fieldset>

      <fieldset className="stack"><legend className="d4">3. The rental</legend>
        <div className="adm-fields">
          {select('coverage_option', 'How damage to the car is covered', [['1', 'Option 1: the renter\'s own insurance'], ['2', 'Option 2: credit card coverage'], ['3', 'Option 3: the Protection Plan']])}
          {select('source', 'Where it came from', SOURCES)}
          {f.source === 'other' && text('source_note', 'Say where')}
          {text('referral_code', 'Referred by (partner code)', { hint: 'A body shop or tow truck partner\'s code, if one sent this renter. Leave empty if none.' })}
          {text('note', 'Note (on the booking)', { wide: true })}
        </div>
        <details data-testid="mr-more"><summary className="link small">Non-refundable booking or a promo code</summary>
          <div className="adm-fields">{select('booking_type', 'Booking', [['standard', 'Standard'], ['non_refundable', 'Non-refundable (fixed discount)']])}{text('promo_code', 'Promo code')}</div></details>
        {f.vehicle_id && addonOptions.length > 0 && (
          <details className="stack" data-testid="mr-addons-block" open={addons.length > 0}><summary className="link small">Add-ons ({addons.length ? `${addons.length} chosen` : 'optional'})</summary>
            <AddonPicker idPrefix="mr" staff compact options={addonOptions} value={addons} onChange={(v) => { setAddons(v); setFees((x) => liveFees(x, { addons: v.map((a) => a.code) })); setQuote(null); }} /></details>)}
        <p><button className="btn btn--ghost btn--sm" type="button" onClick={check} disabled={pending} data-testid="mr-check">{pending ? 'Checking' : quote ? 'Check again' : 'Check the calendar and the price'}</button></p>
        {quote && (
          <div className="stack" data-testid="mr-quote">
            {quote.free ? <p className="alert alert--ok" role="status" data-testid="mr-free"><span>{quote.vehicle.name} is free for these dates (with {quote.turnaround_minutes} minutes between trips).</span></p>
              : <div className="alert alert--warn" role="alert" data-testid="mr-clash"><span>Not free: {quote.clashes.map((c) => c.kind === 'booking' ? `${c.booking_number}${c.renter ? ` (${c.renter})` : ''}${c.overlaps ? '' : ', turnaround'}` : `calendar block (${c.reason})`).join('; ')}.
                {quote.may_override_clash ? ' You may still add it, with the reason.' : ' Choose other dates or another car.'}</span></div>}
            {!quote.free && quote.may_override_clash && text('clash_reason', 'Reason to add it over the clash', { wide: true })}
            {quote.notes?.length ? <div className="alert alert--warn" role="note" data-testid="mr-notes"><span>{quote.notes.join(' ')}</span></div> : null}
            {quote.needs_policy_confirm && !past && quote.role === 'admin' && <label className="check" htmlFor={id('policy')}><input id={id('policy')} type="checkbox" checked={flags.policy} onChange={flag('policy')} data-testid="mr-policy-confirm" /> <span>I checked that this car is insured for this rental</span></label>}
            {(quote.may_override_price || quote.may_edit_fees) && (() => {
              // 2026-10-27: the toggle, and the total the renter pays with its before-tax breakdown as priced
              const t = quote.quote.total_due_at_booking_cents;
              const shown = quote.quote.lines.filter((l) => l.amount_cents !== 0);
              const words = `Before tax: ${shown.map((l) => `${l.charge_type === 'rental_charge' ? 'Rental charge' : l.description} ${fmt(l.amount_cents)}`).join(' + ')}; HST ${fmt(shown.reduce((x, l) => x + l.hst_cents, 0))}; total ${fmt(t)}.`;
              return <TaxModeToggle value={taxMode} onChange={changeTaxMode} idPrefix="mr" bps={bps}>
                <div className="adm-taxtotal">
                  <div className="field"><label className="label" htmlFor="mr-total-typed">{taxMode === 'after' ? 'Total the renter pays (after tax, $)' : 'Total before tax ($): HST is added'}</label>
                    <input className="input input--sm" id="mr-total-typed" inputMode="decimal" placeholder={((taxMode === 'after' ? t : t - shown.reduce((x, l) => x + l.hst_cents, 0)) / 100).toFixed(2)} value={totalTyped} onChange={(e) => setTotalTyped(e.target.value)} data-testid="mr-total-typed" aria-describedby="mr-total-typed-h" /></div>
                  {totalTyped.trim() && <button className="btn btn--quiet btn--sm" type="button" onClick={() => setTotalTyped('')} data-testid="mr-total-clear">Clear the total</button>}
                </div>
                <p className="hint" id="mr-total-typed-h" data-testid="mr-total-breakdown" aria-live="polite">{totalCents === undefined ? 'Optional: type the total and the rental charge is worked out so the total comes to it exactly; the other lines stay as they are.'
                  : !fresh || !totalSt || totalSt.kind !== 'match' ? totalWords(totalSt ?? { kind: 'step', w: 0 }, taxMode, totalCents, fmt, (l) => (l.charge_type === 'rental_charge' ? 'Rental charge' : l.description ?? l.charge_type)) : words}</p>
              </TaxModeToggle>; })()}
            {quote.has_rates === false && quote.price_typed_cents == null ? null : (() => {
              const days = quote.quote.billable_days || 1;
              const keys = new Set(quote.quote.lines.map((l) => lineKey(l)));
              const pending = Object.keys(fees).filter((k) => !keys.has(k) && !RENTAL_LINE.has(k));
              const edit = !!quote.may_edit_fees;
              // only a line whose choice is chosen may be added by hand (a delivery fee with a delivery, a young driver fee
              // with a young driver): Release 24, no charge without its choice
              const dobs = [renter?.date_of_birth ?? f.date_of_birth, ...drivers.map((d) => d.date_of_birth)];
              const addable: LineChoices = { ...mrChoices(f), additional_driver: drivers.some((d) => d.date_of_birth),
                // no date of birth known yet: a young driver fee may still be typed (the database keeps it too)
                young_bands: dobs.some((d) => d) ? dobs.map((d) => youngBand(d, f.pickup_at)).filter((x): x is '18_20' | '21_25' => !!x) : undefined };
              const box = (k: string, label: string, ph: number) => <input className="input input--sm" inputMode="decimal" aria-label={`${label}: amount for the trip, ${taxMode === 'after' && hstFor(k) ? 'HST included' : 'before tax'} ($)`} placeholder={(ph / 100).toFixed(2)}
                value={fees[k] ?? ''} onChange={(e) => setFees((x) => ({ ...x, [k]: e.target.value }))} data-testid={`mr-fee-${k}`} />;
              const remove = (k: string) => <button className="btn btn--quiet btn--sm" type="button" onClick={() => setFees((x) => ({ ...x, [k]: '0' }))} data-testid={`mr-remove-${k}`} aria-label="Remove this line">Remove</button>;
              return <table className="adm-table" data-testid="mr-price"><caption className="sr-only">Price</caption>
              <thead><tr><th scope="col">Line</th><th scope="col" className="num">{taxMode === 'after' ? 'Amount (HST included)' : 'Amount (before tax)'}</th>{edit && <th scope="col">Change it ($, {taxMode === 'after' ? 'after tax' : 'before tax'})</th>}</tr></thead><tbody>
              {quote.quote.lines.map((l, i) => { const k = lineKey(l); const rent = l.charge_type === 'rental_charge'; const editable = edit && !RENTAL_LINE.has(l.charge_type) && !isInsurerFee(l.charge_type);
                return <tr key={i} data-testid={`mr-line-${k}`}><td>{rent ? `Rental charge (${days} day${days === 1 ? '' : 's'})` : l.description}<Info text={lineHelp(l.charge_type)} />
                  {l.set_by_hand || l.detail?.set_by_hand ? <span className="small muted"> (changed)</span> : null}</td><td className="num" data-tax={taxMode}>{fmt(shownAmount(l.amount_cents, l.hst_cents, taxMode))}</td>
                  {edit && <td>{editable ? <span className="row">{box(k, l.description, l.amount_cents + (taxMode === 'after' ? l.hst_cents : 0))}{remove(k)}</span>
                    : rent && quote.may_override_price && quote.has_rates !== false ? totalCents !== undefined ? <span className="small" data-testid="mr-rent-from-total">{solvedW !== null ? `From the total: ${fmt(solvedW)} with HST (${fmt(bps !== null ? beforeTax(solvedW, bps) : l.amount_cents)} before tax)` : 'From the total'}</span> : <span className="stack">
                      <span className="row"><input className="input input--sm" inputMode="decimal" aria-label={rentMode === 'day' ? `Rental rate a day, ${taxMode === 'after' ? 'HST included' : 'before tax'} ($)` : `Rental charge for the whole trip, ${taxMode === 'after' ? 'HST included' : 'before fees and tax'} ($)`}
                        placeholder={(((rentMode === 'day' ? Math.round(l.amount_cents / days) : l.amount_cents) + (taxMode === 'after' ? (rentMode === 'day' ? Math.round(l.hst_cents / days) : l.hst_cents) : 0)) / 100).toFixed(2)}
                        value={rentMode === 'day' ? rentDay : f.rental_charge ?? ''} data-testid="mr-rental_charge"
                        onChange={(e) => { const v = e.target.value; if (rentMode === 'day') { setRentDay(v); const c = cents(v); setF((x) => ({ ...x, rental_charge: c === undefined ? '' : ((c * days) / 100).toFixed(2) })); } else set('rental_charge')(e); }} />
                        <select className="select select--sm" aria-label="The amount typed is" value={rentMode} onChange={(e) => { setRentMode(e.target.value as 'trip' | 'day'); setRentDay(''); setF((x) => ({ ...x, rental_charge: '' })); }} data-testid="mr-rent-mode">
                          <option value="trip">for the trip</option><option value="day">a day</option></select></span>
                      {cents(f.rental_charge ?? '') !== undefined && <span className="small muted" data-testid="mr-rent-other">{rentMode === 'day' ? `= ${fmt(cents(f.rental_charge ?? '') ?? 0)} for ${days} days` : `= ${fmt(Math.round((cents(f.rental_charge ?? '') ?? 0) / days))} a day`}</span>}</span> : null}</td>}</tr>; })}
              {edit && pending.map((k) => <tr key={k} data-testid={`mr-line-${k}`}><td>{FEE_LABEL[k] ?? k}<Info text={lineHelp(k)} /></td><td className="num">{fmt(cents(fees[k] ?? '') ?? 0)}</td><td><span className="row">{box(k, FEE_LABEL[k] ?? k, 0)}<button className="btn btn--quiet btn--sm" type="button" onClick={() => setFees((x) => { const y = { ...x }; delete y[k]; return y; })}>Remove</button></span></td></tr>)}
              {edit && customs.map((c, i) => <tr key={`c${i}`} data-testid={`mr-custom-${i}`}><td><input className="input input--sm" aria-label="What the charge is for" placeholder="What it is for" value={c.label} onChange={(e) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} data-testid={`mr-custom-${i}-label`} /><Info text={lineHelp('custom_fee')} /></td>
                <td className="num"><label className="check small"><input type="checkbox" role="switch" className="switch" checked={c.hst} onChange={(e) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, hst: e.target.checked } : y)))} /> <span>+ HST</span></label></td>
                <td><span className="row"><input className="input input--sm" inputMode="decimal" aria-label={`Amount ${c.hst && taxMode === 'after' ? 'with HST' : 'before HST'} ($)`} placeholder="0.00" value={c.amount} onChange={(e) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} data-testid={`mr-custom-${i}-amount`} />
                  <button className="btn btn--quiet btn--sm" type="button" onClick={() => setCustoms((a) => a.filter((_, j) => j !== i))}>Remove</button></span></td></tr>)}
              {edit && <tr><td colSpan={3}>
                <select className="select select--sm" id="mr-add-line" aria-label="Add a line to the price" value="" data-testid="mr-add-line" onChange={(e) => { const k = e.target.value; if (k === 'custom') setCustoms((a) => [...a, { label: '', amount: '', hst: true }]); else if (k) setFees((x) => ({ ...x, [k]: '' })); }}>
                  <option value="">+ Add a line (a fee from the list, or a charge of its own)</option>
                  {Object.entries(FEE_LABEL).filter(([k]) => !keys.has(k) && !(k in fees) && lineLive(k, addable)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  <option value="custom">A charge of its own</option></select></td></tr>}
              <tr><td>{taxMode === 'after' ? 'HST (included in the amounts above)' : 'HST'}<Info text={lineHelp('hst')} /></td><td className="num">{fmt(quote.quote.lines.reduce((sum, l) => sum + l.hst_cents, 0))}</td>{edit && <td><span className="small muted">worked out for you</span></td>}</tr>
              <tr><th scope="row">{quote.has_rates === false ? 'Total with the price you typed' : Object.keys(feeOverrides(fees)).length || customs.length || priceChanged ? 'Total with your changes' : 'Total from the rate sheet'}</th><td className="num"><b data-testid="mr-total" data-fresh={fresh ? 'yes' : 'no'}>{fmt(quote.quote.total_due_at_booking_cents)}</b>{!fresh && <span className="small muted" data-testid="mr-total-updating"> updating</span>}</td>{edit && <td />}</tr>
              <tr><td>Deposit at pickup<Info text={lineHelp('deposit')} /></td><td className="num">{fmt(quote.quote.deposit_cents)}</td>{edit && <td>{isAdmin ? <input className="input input--sm" inputMode="decimal" aria-label="Deposit: change it to ($)" placeholder={(quote.quote.deposit_cents / 100).toFixed(2)} value={f.deposit ?? ''} onChange={set('deposit')} data-testid="mr-deposit-inline" /> : null}</td>}</tr>
              <tr><td>Kilometres included<Info text={lineHelp('km')} /></td><td className="num">{quote.quote.km_allowance_total} km</td>{edit && <td><span className="row"><input className="input input--sm" inputMode="numeric" aria-label="Kilometres a day" placeholder={String(Math.round(quote.quote.km_allowance_total / days))} value={f.km ?? ''} onChange={set('km')} data-testid="mr-km-inline" /><span className="small muted">a day</span></span></td>}</tr>
            </tbody></table>; })()}
            {difference && <p className="alert alert--warn" role="alert" data-testid="mr-total-diff"><span>{difference} Check the amounts before you save.</span></p>}
            {(Object.keys(feeOverrides(fees)).length > 0 || customs.length > 0 || priceChanged) && <div className="adm-fields">{text('price_reason', 'Reason for the changes (optional)', { wide: true, hint: 'Kept on the booking. A price far under the rate sheet is flagged for an Admin, never refused.' })}</div>}
            {(quote.periods?.length ?? 0) > 1 && (() => { const ps = quote.periods!; const shares = periodShares(quote.quote.total_due_at_booking_cents, ps.map((x) => x.days));
              return <div className="stack" data-testid="mr-periods"><p className="small"><b>{ps.length} monthly periods</b> of 30 days (the last one shorter), each priced at the monthly rate. The amounts are each period&apos;s share of the total.</p>
                <table className="adm-table"><caption className="sr-only">Monthly periods</caption><thead><tr><th scope="col">Period</th><th scope="col">From</th><th scope="col">To</th><th scope="col" className="num">Days</th><th scope="col" className="num">About</th></tr></thead>
                  <tbody>{/* order: the periods of one rental in turn */ ps.map((x, i) => <tr key={x.seq}><td>{x.seq}</td><td>{new Date(x.starts_at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric' })}</td><td>{new Date(x.ends_at).toLocaleDateString('en-CA', { timeZone: 'America/Toronto', month: 'short', day: 'numeric' })}</td><td className="num">{x.days}</td><td className="num">{fmt(shares[i])}</td></tr>)}</tbody></table></div>; })()}
            <p className="small muted">Rental charge: {quote.quote.rate_rule}; {quote.quote.km_allowance_total} km included. Type a new amount in any line to change it ({taxMode === 'after' ? 'amounts with HST, as the renter pays them' : 'amounts before HST'}).{quote.quote.problems.length ? ` ${quote.quote.problems.map((p) => p.message).join(' ')}` : ''}{quote.quote.promo?.problem ? ` Promo code: ${quote.quote.promo.problem}` : ''}</p>
            {(waive || quote.quote.lines.some((l) => l.charge_type === 'lead_time' && l.amount_cents > 0)) && <ShortNoticeWaiver idPrefix="mr" on={waive} reason={waiveReason}
              onChange={(on, r) => { setWaive(on); setWaiveReason(r); }} amount={quote.quote.lines.find((l) => l.charge_type === 'lead_time')} fmt={fmt} />}
            {quote.may_override_price && (
              <div className="stack" data-testid="mr-custom-price">
                {quote.has_rates === false ? <p className="small">This car has no rates yet. Type the rental charge for the whole rental.</p>
                  : <p className="small">Rental charge from the rate sheet: <b>{fmt(quote.rate_sheet_cents)}</b>. To charge another price, type it {quote.may_edit_fees ? 'in the Rental charge line of the price above' : 'below'}. The rate-sheet price stays on the booking for an Admin to see.</p>}
                {(quote.has_rates === false || !quote.may_edit_fees) && totalCents === undefined && <div className="adm-fields">{text('rental_charge', `${quote.has_rates === false ? 'Rental charge for the whole rental' : 'Rental charge typed by hand'} (${taxMode === 'after' ? 'HST included' : 'before tax'}, $${quote.has_rates === false ? '' : ', empty: the rate sheet'})`, { inputMode: 'decimal' })}
                  {isAdmin && !quote.may_edit_fees && text('deposit', 'Deposit ($, empty: the rate sheet)', { inputMode: 'decimal' })}</div>}
                {split && <p className="small" data-testid="mr-price-tax">{PRICE_TAX_LABEL[split.tax]}: {fmt(split.before_tax_cents)} before tax and {fmt(split.hst_cents)} HST, {fmt(split.with_tax_cents)} in all.</p>}
                {(() => { const fl = priceFlags(typedBeforeTax, quote.rate_sheet_cents, quote.billable_days, quote.price_floor_daily_cents, quote.price_max_discount_bps);
                  return fl.length ? <p className="alert alert--warn" role="status" data-testid="mr-price-flag"><span>This price is {fl.join(' and ')}. You can still add the rental: it is flagged for an Admin to review.</span></p> : null; })()}
              </div>)}
          </div>)}
      </fieldset>

      <fieldset className="stack"><legend className="d4">4. How it was paid (rent, then deposit), the agreement</legend>
        <div className="adm-fields">
          <div className="field adm-field"><label className="label" htmlFor={id('paid_by')}>The rent is paid by</label>
            <select className="select" id={id('paid_by')} value={paidBy} onChange={(e) => setPaidBy(e.target.value as RentalPaidBy)} data-testid="mr-paid-by">
              {paidByOptions.map(([v, l]) => <option key={v} value={v} disabled={v === 'card_on_file' && !card}>{l}{v === 'card_on_file' ? (card ? ` (${card.brand} ${card.last4})` : ' (no saved card)') : ''}</option>)}</select>
            <p className="hint">{RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[2]}{phase === 'in_progress' && (paidBy === 'link' || paidBy === 'card_on_file') ? ` ${LIVE_MODE[paidBy === 'link' ? 'link' : 'card']}` : ''}</p></div>
          {paidBy === 'insurer' && <fieldset className="adm-field adm-field--wide stack" data-testid="mr-insurance"><legend className="label">Insurance replacement</legend><Info text={lineHelpInfo('bill_to')} label="About insurer-billed rentals" />
            <div className="adm-fields">
              <div className="field adm-field"><label className="label" htmlFor={id('insurer_id')}>Insurer</label>
                <select className="select" id={id('insurer_id')} value={f.insurer_id ?? ''} onChange={set('insurer_id')} data-testid="mr-insurer">
                  <option value="">Choose the insurer</option>{(quote?.insurers ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="new">Not listed: type its name</option></select></div>
              {f.insurer_id === 'new' && text('insurer_name', 'Insurer\'s name')}
              {text('claim_number', 'Claim number')}
              {adjusters.some((a) => a.insurer_id === f.insurer_id) && <div className="field adm-field"><label className="label" htmlFor={id('adjuster_pick')}>Saved adjuster</label>
                <select className="select" id={id('adjuster_pick')} value="" data-testid="mr-adjuster-pick" onChange={(e) => {
                  const a = adjusters.find((x) => x.id === e.target.value);
                  if (a) setF((x) => ({ ...x, adjuster_name: a.name ?? '', adjuster_email: a.email ?? '', adjuster_phone: a.phone ?? '' }));
                }}><option value="">Pick one to fill the fields, or type a new one</option>
                  {adjusters.filter((a) => a.insurer_id === f.insurer_id).map((a) => <option key={a.id} value={a.id}>{a.name ?? a.email}{a.name && a.email ? ` (${a.email})` : ''}</option>)}</select></div>}
              {text('adjuster_name', 'Adjuster')}{text('adjuster_email', 'Adjuster\'s email', { type: 'email', inputMode: 'email' })}{text('adjuster_phone', 'Adjuster\'s phone', { inputMode: 'tel' })}
              {text('authorized_days', 'Days authorized', { inputMode: 'numeric' })}
              {text('authorized_rate', 'Daily rate authorized ($)', { inputMode: 'decimal', hint: insurerSheet ? `${insurerName}'s rate sheet for ${insurerSheet.class_label ?? insurerSheet.class_code}: ${rateLine(insurerSheet)}. Empty takes the sheet's.` : 'The insurer pays up to this a day; the rest is the renter\'s.' })}
              {rateState.state === 'differs' && <><p className="small adm-field--wide" role="note" data-testid="mr-rate-differs"><span className="adm-flag">Differs from the rate sheet</span> {rateState.message}</p>
                {text('rate_reason', 'Reason for a different rate', { wide: true })}</>}
              {insurerSheet?.taxes_note ? <p className="hint adm-field--wide" data-testid="mr-rate-taxes">Taxes: {insurerSheet.taxes_note}</p> : null}
              {text('authorized_until', 'Authorized until (provisional end)', { type: 'date' })}
              {select('insurer_pays', 'The insurer pays', [['all', 'The rental and the fees'], ['rental', 'The rental only (the renter pays the other fees)']])}
              <InsurerFeesFields idPrefix="mr" value={insFees} onChange={(k, x) => setInsFees((y) => ({ ...y, [k]: x }))} days={quote?.quote.billable_days ?? 0} />
              {hasOwner && <div className="stack adm-field--wide" data-testid="mr-owner-revenue">
                <label className="check" htmlFor={id('counts_owner')}><input id={id('counts_owner')} type="checkbox" role="switch" className="switch" checked={countsOwner} onChange={(e) => setCountsOwner(e.target.checked)} data-testid="mr-counts-owner" />
                  {' '}<span>Counts toward the owner&apos;s revenue</span></label>
                <p className="hint">Off: left out of the car owner&apos;s statements, payouts and earnings (they see the car as unavailable). It stays company revenue and on the insurer invoice.</p>
                {!countsOwner && text('counts_owner_reason', 'Why it does not count toward the owner\'s revenue (required)', { wide: true })}</div>}
              <label className="check adm-field--wide" htmlFor={id('dates_provisional')}><input id={id('dates_provisional')} type="checkbox" role="switch" className="switch" checked={f.dates_provisional === 'yes'} onChange={(e) => setF((x) => ({ ...x, dates_provisional: e.target.checked ? 'yes' : '' }))} /> <span>The return date is provisional (the repair is not finished)</span></label>
            </div></fieldset>}
          {['e_transfer', 'cash', 'cheque', 'bank_transfer', 'platform_payout'].includes(paidBy) && <>
            {needsReference(paidBy) || paidBy === 'platform_payout' ? text('reference', paidBy === 'platform_payout' ? 'Trip or payout reference (optional)' : 'Reference (e-Transfer, cheque or transfer number)') : null}
            {text('received_on', 'Date received', { type: 'date' })}
            {text('amount', parts.length ? 'Amount of this payment ($)' : 'Amount ($, empty: the total)', { inputMode: 'decimal', hint: quote?.role === 'va' && quote.single_limit_cents != null ? `Your single limit is ${fmt(quote.single_limit_cents)}.` : undefined })}
          </>}
          {offline && parts.map((x, i) => (
            <div className="field adm-field adm-field--wide" key={i} data-testid={`mr-part-${i}`}><span className="label">Payment {i + 2}</span>
              <div className="row">
                <select className="select" aria-label={`Payment ${i + 2}: how`} value={x.method} onChange={(e) => setParts((a) => a.map((y, j) => (j === i ? { ...y, method: e.target.value as PayPart['method'] } : y)))} data-testid={`mr-part-${i}-method`}>
                  {PART_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                <input className="input" inputMode="decimal" aria-label={`Payment ${i + 2}: amount ($)`} placeholder="Amount ($)" value={x.amount} onChange={(e) => setParts((a) => a.map((y, j) => (j === i ? { ...y, amount: e.target.value } : y)))} data-testid={`mr-part-${i}-amount`} />
                {needsReference(x.method) && <input className="input" aria-label={`Payment ${i + 2}: reference`} placeholder="Reference" value={x.reference} onChange={(e) => setParts((a) => a.map((y, j) => (j === i ? { ...y, reference: e.target.value } : y)))} data-testid={`mr-part-${i}-reference`} />}
                <button className="btn btn--quiet btn--sm" type="button" onClick={() => setParts((a) => a.filter((_, j) => j !== i))}>Remove</button></div></div>))}
          {offline && <p className="adm-field--wide"><button className="btn btn--ghost btn--sm" type="button" data-testid="mr-add-payment"
            onClick={() => setParts((a) => [...a, { method: paidBy === 'cash' ? 'e_transfer' : 'cash', amount: '', reference: '' }])}>Add another payment (paid in parts)</button></p>}
          <div className="field adm-field"><label className="label" htmlFor={id('deposit_by')}>The deposit is paid by</label>
            <select className="select" id={id('deposit_by')} value={depositBy} onChange={(e) => setDepositBy(e.target.value as DepositPay)} data-testid="mr-deposit-by">
              {DEPOSIT_PAY.filter(([v]) => isAdmin || v !== 'none').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <p className="hint">{DEPOSIT_PAY.find(([v]) => v === depositBy)?.[2]}</p></div>
          {depositBy === 'e_transfer' && text('deposit_reference', 'Deposit e-Transfer reference')}
          {(depositBy === 'e_transfer' || depositBy === 'cash') && text('deposit_received_on', 'Deposit received on', { type: 'date', hint: 'Empty: the same day as the rental payment' })}
          <div className="field adm-field"><span className="label">The rental agreement</span>
            <p className="small" data-testid="mr-agreement-send">Sent to the renter to sign online (the e-signature). A rental agreement signed on paper is not accepted.{(contactFree || emailFree) && !renter && !(f.email ?? '').trim() ? ' With no email, nothing is sent now: add the renter\'s email when the dates are known.' : ''}</p></div>
          <div className="field adm-field"><span className="label">The calendar</span>
            <label className="check" htmlFor={id('blocks')}><input type="checkbox" role="switch" className="switch" id={id('blocks')} checked={blocks && !placeholder} disabled={placeholder} onChange={(e) => setBlocks(e.target.checked)} data-testid="mr-blocks" /> <span>Blocks the car&apos;s calendar</span></label>
            {placeholder ? <p className="hint">A placeholder never blocks the calendar.</p> : !blocks && <p className="hint">For dates not known yet (an insurance replacement) or a trip another calendar holds.</p>}</div>
          {!blocks && !placeholder && text('blocks_reason', 'Why it does not block the calendar', { wide: true })}
          {placeholder && text('placeholder_reason', 'What the placeholder is for', { wide: true, hint: 'For example: the insurer asked for a booking on file. Empty: insurance or a hold.' })}
        </div>
        <label className="check" htmlFor={id('dne')}><input id={id('dne')} type="checkbox" role="switch" className="switch" checked={flags.do_not_email} onChange={flag('do_not_email')} data-testid="mr-do-not-email" /> <span>Do not email the renter</span></label>
      </fieldset>

      <fieldset className="stack"><legend className="d4">5. Who found this client</legend>
        <SourcedChoice id="mr" value={choice} onChange={setChoice} optional={isAdmin} />
      </fieldset>

      {hasOwner && owner && (owner.may || owner.may_deduct) && <fieldset className="stack"><legend className="d4">6. The car&apos;s owner</legend>
        <OwnerChoice d={owner} value={ownerChoice} onChange={setOwnerChoice} withDeductions testPrefix="mr" />
      </fieldset>}

      {quote && (() => { const total = quote.quote.total_due_at_booking_cents; const first = offline ? (cents(f.amount ?? '') ?? (parts.length ? 0 : total)) : 0;
        const { paid, left } = paidSoFar(first, offline ? parts : [], total); const ps = quote.periods ?? [];
        const payWords = offline ? [`${RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[1]} ${fmt(first)}`, ...parts.map((x) => `${PART_METHODS.find(([v]) => v === x.method)?.[1]} ${fmt(cents(x.amount) ?? 0)}`)].join(' + ') : RENTAL_PAID_BY.find(([v]) => v === paidBy)?.[1];
        return <section className="pt-card adm-card stack" aria-labelledby="mr-sum-h" data-testid="mr-summary"><h3 className="d4" id="mr-sum-h">Before you save</h3>
          <dl className="pt-dl small">
            <div><dt>Renter</dt><dd>{renter?.legal_name ?? (f.full_name || 'not entered yet')}</dd></div>
            <div><dt>Car</dt><dd>{quote.vehicle.name}</dd></div>
            <div><dt>Dates</dt><dd>{quote.quote.billable_days} days{phase === 'in_progress' ? ', already underway (on trip from the pickup entered)' : phase === 'past' ? ', already ended' : ''}{ps.length > 1 ? `, ${ps.length} monthly periods` : ''}</dd></div>
            <div><dt>Total</dt><dd data-testid="mr-sum-total">{fmt(total)}{Object.keys(feeOverrides(fees)).length ? ' (with the fees you changed)' : ''}{!fresh ? ' (updating)' : ''}</dd></div>
            {difference && <div><dt>Check</dt><dd data-testid="mr-sum-diff"><b>{difference}</b></dd></div>}
            <div><dt>Rental paid</dt><dd data-testid="mr-sum-paid">{payWords}{offline ? `: ${fmt(paid)} received${left > 0 ? `, ${fmt(left)} still to collect` : ''}` : ''}</dd></div>
            <div><dt>Deposit</dt><dd data-testid="mr-sum-deposit">{depositBy === 'none' ? 'No deposit' : `${fmt(cents(f.deposit ?? '') ?? quote.quote.deposit_cents)} by ${DEPOSIT_PAY.find(([v]) => v === depositBy)?.[1].toLowerCase()}${f.deposit_reference ? ` (${f.deposit_reference})` : ''}`}</dd></div>
            <div><dt>Agreement</dt><dd>Sent to sign online</dd></div>
          </dl></section>; })()}
      {err && <p className="alert alert--error" role="alert" data-testid="mr-error"><span>{err}</span></p>}
      <div className="row"><><button className="btn btn--primary" type="submit" disabled={pending || !quote} data-testid="mr-submit" aria-describedby="why-manualrentalform-791">{pending ? 'Working' : past ? 'Record the past rental' : phase === 'in_progress' ? 'Add the rental already underway' : 'Add the rental'}</button><WhyDisabled id="why-manualrentalform-791" why={((!quote)) ? 'Pick a quote first' : null} /></>
        {!quote && <span className="small muted">{pending ? 'Checking the calendar and the price…' : 'The calendar and the price are checked once the car and the dates are in.'}</span>}</div>
    </form>
  );
}
