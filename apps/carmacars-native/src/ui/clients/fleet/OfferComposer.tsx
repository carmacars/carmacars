// Mirrors web/src/features/offers/OfferComposer.tsx: send an offer without a request (migration 0129), the whole flow:
// 1 car and dates, 2 price, 3 review and send, with the live price from the database. The native sales offer screen
// (app/sales/offer.tsx) keeps its simple path; this is the Admin and staff composer of the website.
import { stop } from '@/logic/stop';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { useAct } from './act';
import { getFlag, setFlag } from '@/native';
import { addDays, torontoDay, when } from '@/logic/format';
import { color, space, type } from '@/theme';
import { Appear, Badge, Button, Card, Check, Chip, Field, H2, H3, Notice, Pair, Row, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { VoiceFill } from '@/ui/speak';
import type { ClientComp } from '../types';
import { Small, Disclose, Info, Select, usd } from './parts';
import { AddressLookup } from './AddressLookup';
import {
  COVERAGE, DEPOSIT_PAY, PICKUP_PASSED, PLACES, RENTAL_LINE, RENTAL_PAY, TAX_MODE_OPTIONS, addressWords, beforeTax, convertTyped, daysBetween, discountOrder, discountWords, droppedByPrice, feeTableRows, firstName, hasMobile, PLAN_LINE_TYPES, hstOf, licenceWords,
  lineHelp, lineKey, linesBeforeTax, liveFees, missing as missingOf, missingFields, offerChannels, offerChoices, offerPayload, ownerChoiceInitial, ownerChoicePayload, partnerSteps, periodShares, pickupPassed, profileFlags,
  newMemo, ourPlace, shownAmount, totalDifference, totalSendable, totalState, totalWords, typedRental, VISIBILITY,
  TAX_MODE_KEY, type MissingField, type OfferForm, type OfferLead, type OwnerChoiceValue, type OwnerDefaults, type PartnerCheck, type PlaceKind, type RenterProfile, type Role, type TaxMode, type TotalState
} from './web';
import { CarPick } from '../common/car-pick';
import { Radio } from '../trips/parts';
import { PICKUP_FROM_NOW } from '../booking/rules';

type Car = { id: string; name: string; plate: string | null; car_code: string | null; price_on_request?: boolean; price_note?: string | null; daily_rate_cents: number | null; weekly_rate_cents: number | null; deposit_cents: number | null; free: boolean | null;
  class?: string | null; body_type?: string | null; /** 6411 (REQ-882): typed in by hand, not on our insurance */ outside_fleet?: boolean; supply_group?: string; partner_check?: PartnerCheck; rentalcover?: { allowed: boolean; reason: string | null; value_cents: number | null } };
type FormData_ = { role: Role; offer_hours: number; min_notice_minutes: number; km_choices: number[]; text_enabled: boolean; cars: Car[]; may_edit_fees?: boolean; period_days?: number };
type Found = { id: string; legal_name: string; email: string | null; mobile: string | null; date_of_birth: string | null; is_blocked: boolean; bookings: number; card: { brand: string; last4: string } | null };
type Line = { id: string; charge_type: string; description: string | null; amount_cents: number; hst_cents: number; hst_applies?: boolean; stage: string; charged_to_renter: boolean; booking_addon_id?: string | null; addon_code?: string | null };
type Priced = { booking_number: string; billable_days: number; hst_bps?: number; rate_applied: string | null; rental_charge_cents: number; deposit_cents: number; hst_at_booking_cents: number; total_due_at_booking_cents: number;
  renter_due_at_booking_cents: number | null; km_allowance_total: number | null; overage_cents_per_km: number; pickup_place: string | null; return_place: string | null; rate_sheet_rental_cents: number | null; price_flags: string[]; lines: Line[]; vehicle: { name: string } | null; pickup_at: string; return_at: string };
type Sent = { booking_number: string; changed_request?: boolean; total_cents: number; expires_at: string; notified: boolean; text?: { ok: boolean; reason?: string } | null; price_flags?: string[]; book_now?: { status: 'approved' | 'requested' | 'already' } | null };
type AddonOption = { id: string; code: string; name: string; description: string | null; pricing_unit: 'per_trip' | 'per_day' | 'per_hour'; unit_price_cents: number; max_days: number | null; cap_cents: number | null; min_hours: number | null;
  lead_time_hours: number; max_per_booking: number; needs_confirmation: boolean; non_refundable_after_lead: boolean; available: number | null; notice_ok: boolean };
type AddonChoice = { code: string; quantity: number; hours?: number | null };
export interface OcDraft { f?: Partial<OfferForm>; addons?: AddonChoice[]; customs?: Array<{ label: string; amount: string; hst: boolean }>; chosen?: Found | null; renter_id?: string | null; tax_mode?: TaxMode; total?: string; lead?: string | null }
type Res<T> = { ok: true; data: T } | { ok: false; message: string };

const LOCAL_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const PLAN_TYPES = PLAN_LINE_TYPES;
const COVER_SHORT: Record<string, string> = { '1': 'Their own car insurance', '2': 'Their credit card', '3': 'Our Protection Plan' };
const COVER_HELP: Record<string, string> = { '1': 'Option 1: the renter\'s own car insurance covers the rental (OPCF 27 on their policy).', '2': 'Option 2: the rental coverage of the credit card they pay with.', '3': 'Option 3: they buy our Protection Plan; its price is added to the offer.' };
const cents0 = (s: string) => Number(String(s).replace(/[$,\s]/g, '')) > 0;
const lineLabel = (l: Line) => l.description || l.charge_type.replace(/_/g, ' ');
const key2 = (a: string) => a.toUpperCase().replace(/[^A-Z0-9]/g, '');
// the wall-clock times typed here are Toronto time; the server takes instants
const instant = (local: string): string | null => {
  if (!LOCAL_AT.test(local)) return null;
  const guess = new Date(`${local}:00Z`);
  const shown = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Toronto', hour: '2-digit', minute: '2-digit', day: '2-digit', hour12: false }).formatToParts(guess);
  const h = Number(shown.find((x) => x.type === 'hour')!.value) % 24; const m = Number(shown.find((x) => x.type === 'minute')!.value); const d = Number(shown.find((x) => x.type === 'day')!.value);
  let diff = (guess.getUTCHours() * 60 + guess.getUTCMinutes()) - (h * 60 + m);
  if (d !== guess.getUTCDate()) diff += d < guess.getUTCDate() || d > guess.getUTCDate() + 1 ? 1440 : -1440;
  return new Date(guess.getTime() + diff * 60_000).toISOString();
};
const addonPrice = (o: AddonOption) => {
  const p = usd(o.unit_price_cents).replace(/\.00$/, '');
  const cap = o.cap_cents !== null && o.cap_cents !== undefined ? usd(o.cap_cents).replace(/\.00$/, '') : '';
  if (o.pricing_unit === 'per_day') return [`${p} a day`, o.max_days ? `at most ${o.max_days} days` : '', cap ? `up to ${cap} a trip` : ''].filter(Boolean).join(', ');
  if (o.pricing_unit === 'per_hour') return [`${p} an hour`, o.min_hours ? `${+o.min_hours.toFixed(2)} hours minimum` : '', cap ? `up to ${cap}` : ''].filter(Boolean).join(', ');
  return `${p} a trip`;
};
const addonNotes = (o: AddonOption) => {
  const n: string[] = [];
  if (o.lead_time_hours > 0) n.push(`Needs ${o.lead_time_hours} hours’ notice`);
  if (o.needs_confirmation) n.push('Confirm it with the renter');
  if (o.non_refundable_after_lead && o.lead_time_hours > 0) n.push(`Not refunded within ${o.lead_time_hours} hours of pickup`);
  if (o.available !== null && o.available !== undefined) n.push(o.available > 0 ? `${o.available} left for your dates` : 'None left for your dates');
  return n;
};
const addonsPayload = (l: AddonChoice[]) => l.filter((c) => c.quantity > 0).map((c) => ({ code: c.code, quantity: c.quantity, ...(c.hours ? { hours: c.hours } : {}) }));

function Dates({ label, value, onChange, error, testID, min }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; testID?: string; min?: string }) {
  const [d, t] = value.split('T');
  return (
    <Row style={{ alignItems: 'flex-start' }}>
      <WhenField label={label} mode="date" value={d ?? ''} min={min} error={error} testID={testID} onChange={(v) => onChange(`${v}T${t || '10:00'}`)} />
      <WhenField label={`${label} time`} mode="time" value={t ?? '10:00'} onChange={(v) => onChange(`${d || torontoDay()}T${v}`)} />
    </Row>
  );
}

function RenterOnFile({ renterId, returnIso, call, separate, onSeparate }: { separate: boolean; onSeparate: (v: boolean) => void; renterId: string | null; returnIso: string; call: <T>(n: string, b: Record<string, unknown>) => Promise<Res<T>> }) {
  const [p, setP] = useState<RenterProfile | null>(null);
  useEffect(() => {
    let live = true;
    if (!renterId) { setP(null); return; }
    void call<RenterProfile>('fleet.offersRead', { what: 'renter_profile_fill', p: { renter: renterId } }).then((r) => { if (live) setP(r.ok ? r.data : null); });
    return () => { live = false; };
  }, [renterId]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = p?.open_requests ?? [];
  if (!p || p.renter_id !== renterId || (!p.licence && !p.address && !p.drivers.length && !open.length)) return null;
  const flags = profileFlags(p, { todayIso: torontoDay(), returnIso: returnIso.slice(0, 10) || null, staff: true });
  return (
    <View testID="oc-on-file">
      {open.map((o) => <Small key={o.booking_number} style={{ color: color.red }}>They already have a request: {o.booking_number}, {o.car ?? 'car'}, {when(o.pickup_at)} to {stop(when(o.return_at))}</Small>)}
      {open.length > 0 ? <Check label="A second rental. Leave this off to change the request they have." on={separate} onChange={onSeparate} testID="oc-on-file-separate" /> : null}
      {p.licence ? <Small>Licence on file: {licenceWords(p.licence, true)}</Small> : null}
      {p.address ? <Small>Home address: {addressWords(p.address)}</Small> : null}
      {p.drivers.length > 0 ? <Small>Drivers named before: {p.drivers.map((x) => x.full_name).join(', ')}</Small> : null}
      {flags.map((x) => <Small key={x.key} style={{ color: color.red }}>{x.message}</Small>)}
    </View>
  );
}

function Addons({ options, value, onChange }: { options: AddonOption[]; value: AddonChoice[]; onChange: (v: AddonChoice[]) => void }) {
  const put = (code: string, next: AddonChoice | null) => { const rest = value.filter((c) => c.code !== code); onChange(next && next.quantity > 0 ? [...rest, next] : rest); };
  if (!options.length) return <Small>No add-ons are offered for this car.</Small>;
  return (
    <View testID="oc-addons-list">{options.map((o) => {
      const c = value.find((x) => x.code === o.code) ?? null;
      const can = o.available === null || o.available === undefined || o.available > 0 || !!c;
      const notes = addonNotes(o);
      return (
        <Card key={o.code} style={{ marginBottom: space.sm, opacity: can ? 1 : 0.5 }}>
          {o.max_per_booking > 1 ? <Text style={type.body}><Text style={{ fontWeight: '700' }}>{o.name}</Text> {addonPrice(o)}</Text>
            : <Check label={`${o.name} ${addonPrice(o)}`} on={!!c} onChange={(on) => { if (!can && on) return; put(o.code, on ? { code: o.code, quantity: 1, hours: o.pricing_unit === 'per_hour' ? (o.min_hours ?? 1) : null } : null); }} />}
          {notes.length ? <Small>{notes.join(' · ')}</Small> : null}
          {c && o.pricing_unit === 'per_hour' ? <Select label="Hours" value={String(c.hours ?? o.min_hours ?? 1)} onChange={(v) => put(o.code, { ...c, hours: Number(v) })}
            options={Array.from({ length: 13 }, (_, i) => i + Math.max(1, Math.ceil(o.min_hours ?? 1))).filter((h) => h <= 14).map((h) => [String(h), `${h} hours`] as [string, string])} /> : null}
          {o.max_per_booking > 1 ? (
            <Row><Button label="−" variant="outline" disabled={!c} onPress={() => put(o.code, c ? { ...c, quantity: c.quantity - 1 } : null)} hint={`Fewer: ${o.name}`} />
              <Text testID={`oc-${o.code}-count`} style={type.h3}>{c?.quantity ?? 0}</Text>
              <Button label="+" variant="outline" disabled={!can || (c?.quantity ?? 0) >= o.max_per_booking} onPress={() => put(o.code, { code: o.code, quantity: (c?.quantity ?? 0) + 1, hours: null })} hint={`More: ${o.name}`} /></Row>
          ) : null}
        </Card>);
    })}</View>
  );
}

// REQ-882: a car that is not in our fleet, typed in by hand (web: offers/ManualCar.tsx). It is not on our insurance
// until an Admin confirms coverage, so the warning always shows.
const NotInsured = () => <View testID="oc-not-insured"><Notice tone="warn" title="Not on our insurance">This car is not in our fleet. An Admin confirms the insurance before any pickup: do not hand it over until that To do is done.</Notice></View>;
const NO_CAR = { year: '', make: '', model: '', plate: '', colour: '', daily: '', source: '', notes: '' };
const CAR_FIELDS: Array<[keyof typeof NO_CAR, string]> = [['year', 'Year'], ['make', 'Make'], ['model', 'Model'], ['plate', 'Plate'], ['colour', 'Colour'], ['daily', 'Daily price (dollars)'], ['source', 'Who owns it, or where it comes from'], ['notes', 'Notes']];
function ManualCar({ call, onAdded }: { call: <T>(n: string, b: Record<string, unknown>) => Promise<Res<T>>; onAdded: (id: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(NO_CAR);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setErr(null); setBusy(true);
    try {
      const { daily, ...car } = v;
      const cents = Math.round(Number(daily) * 100);
      const r = await call<{ vehicle_id: string }>('fleet.offersDo', { action: 'manual_car_create', p: { ...car, daily_rate_cents: Number.isFinite(cents) && cents > 0 ? cents : null } });
      if (!r.ok) { setErr(r.message); return; }
      await onAdded(r.data.vehicle_id);
      setOpen(false); setV(NO_CAR);
    } finally { setBusy(false); }
  };
  if (!open) return <Button label="The car is not in our fleet: add it" variant="ghost" onPress={() => setOpen(true)} testID="mc-open" />;
  return (
    <View testID="mc-form">
      <NotInsured />
      {CAR_FIELDS.map(([k, l]) => <Field key={k} label={l} value={v[k]} onChangeText={(x) => setV((s) => ({ ...s, [k]: x }))} testID={`mc-${k}`} keyboardType={k === 'year' ? 'number-pad' : k === 'daily' ? 'decimal-pad' : 'default'} autoCapitalize={k === 'plate' ? 'characters' : undefined} />)}
      {err ? <Notice tone="bad">{err}</Notice> : null}
      <Row><Button label={busy ? 'Adding' : 'Add the car'} busy={busy} onPress={() => void save()} testID="mc-save" /><Button label="Cancel" variant="ghost" onPress={() => setOpen(false)} /></Row>
    </View>
  );
}

export const OfferComposer: ClientComp<{ base: '/admin' | '/staff'; initialCar?: string | null; initialFrom?: string | null; initialTo?: string | null; draft?: { id: string; data: OcDraft } | null; owner?: OwnerDefaults | null; lead?: OfferLead | null; ourAddr?: string | null }> = ({ p, ctx }) => {
  const { base, initialCar = null, initialFrom = null, initialTo = null, draft = null, owner = null, lead = null } = p;
  // REQ-1299: an offer sent from a lead: its name, email and mobile (masked for Sales; the server puts the real one in)
  const leadId = lead?.id ?? draft?.data.lead ?? null;
  const act = useAct();
  const call = async <T,>(name: string, body: Record<string, unknown>): Promise<Res<T>> => {
    const r = await act('fn', name, body);
    if (!r.ok) return { ok: false, message: r.message };
    return r.data as Res<T>;
  };
  const read = <T,>(what: string, pl: Record<string, unknown> = {}) => call<T>('fleet.offersRead', { what, p: pl });
  const [ownerChoice, setOwnerChoice] = useState<OwnerChoiceValue>(() => ownerChoiceInitial(owner));
  const start = useMemo(() => `${addDays(torontoDay(), 1)}T10:00`, []);
  const [form, setForm] = useState<FormData_ | null>(null);
  const [f, setF] = useState<OfferForm>(() => ({
    renter_id: null, full_name: '', email: '', mobile: '', date_of_birth: '',
    vehicle_id: initialCar ?? '', pickup_at: initialFrom && LOCAL_AT.test(initialFrom) ? initialFrom : start,
    return_at: initialTo && LOCAL_AT.test(initialTo) && (!initialFrom || initialTo > initialFrom) ? initialTo : `${addDays((initialFrom && LOCAL_AT.test(initialFrom) ? initialFrom : start).slice(0, 10), 3)}T${(initialFrom && LOCAL_AT.test(initialFrom) ? initialFrom : start).slice(11)}`,
    pickup_kind: 'our_location', pickup_address: '', pickup_km: '', return_kind: 'our_location', return_address: '', return_km: '',
    price_mode: 'sheet', price_total: '', price_day: '', price_tax: 'plus', price_reason: '',
    deposit: '', discount: '', discount_reason: '', promo_code: '', km: '', coverage_option: '1', plan_price: '', fees: {}, fee_reason: '',
    rental_pay: 'card', deposit_pay: 'card', choice: '', message: '', note: '', hours: '24', by_email: true, by_text: false, notify: true,
    ...(lead ? { full_name: lead.name ?? '', email: lead.email ?? '', mobile: lead.phone ?? '' } : {}),
    ...(draft?.data.f ?? {})
  }));
  const set = <K extends keyof OfferForm>(k: K) => (v: OfferForm[K]) => setF((s) => ({ ...s, [k]: v }));
  const choose = (patch: Partial<OfferForm>) => setF((s) => {
    const n = { ...s, ...patch };
    if (patch.pickup_kind && patch.pickup_kind !== s.pickup_kind) { n.pickup_address = ''; n.pickup_km = ''; }
    if (patch.return_kind && patch.return_kind !== s.return_kind) { n.return_address = ''; n.return_km = ''; }
    return { ...n, fees: liveFees(n.fees, offerChoices(n)), plan_price: n.coverage_option === '3' ? n.plan_price : '' };
  });
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Found[]>([]);
  const [chosen, setChosen] = useState<Found | null>(draft?.data.chosen ?? null);
  const [adding, setAdding] = useState(!!leadId && !draft?.data.chosen);
  const [carQ, setCarQ] = useState('');
  const [carType, setCarType] = useState('');
  const [freeOnly, setFreeOnly] = useState(false);
  const [addons, setAddons] = useState<AddonChoice[]>(draft?.data.addons ?? []);
  const changeAddons = (v: AddonChoice[]) => { setAddons(v); setF((s) => ({ ...s, fees: liveFees(s.fees, { addons: v.map((a) => a.code) }) })); };
  const [addonOptions, setAddonOptions] = useState<AddonOption[]>([]);
  const [priced, setPriced] = useState<{ booking: Priced; available: boolean; blocker?: string | null } | null>(null);
  const [pricedKey, setPricedKey] = useState('');
  // the device's choice of how amounts are typed, kept under the website's key (cc-amounts-typed: 'after' or 'before')
  const draftMode = draft ? (draft.data.tax_mode ?? (draft.data.f?.price_tax === 'included' ? 'after' : 'before')) : null;
  const [taxMode, setTaxModeState] = useState<TaxMode>(draftMode ?? 'before');
  const setTaxMode = (m: TaxMode) => { setTaxModeState(m); void setFlag(TAX_MODE_KEY, m); };
  // the boxes of a draft are in the draft's mode: the device's saved mode never reinterprets them
  useEffect(() => { if (draftMode) void setFlag(TAX_MODE_KEY, draftMode); else void getFlag(TAX_MODE_KEY).then((v) => setTaxModeState(v === 'after' ? 'after' : 'before')); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [waive, setWaive] = useState(false);
  const [waiveReason, setWaiveReason] = useState('');
  const [totalTyped, setTotalTyped] = useState(draft?.data.total ?? '');
  const [solvedW, setSolvedW] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [bookNow, setBookNow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [pending, setPending] = useState(false);
  const role: Role = form?.role ?? 'sales';
  const admin = role === 'admin';
  const editFees = form?.may_edit_fees ?? admin;
  const days = priced?.booking.billable_days ?? daysBetween(f.pickup_at, f.return_at);

  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await read<FormData_>('offer_form', { pickup_at: instant(f.pickup_at), return_at: instant(f.return_at) });
      if (r.ok) { setForm(r.data); if (r.data.role === 'cs') setF((s) => (s.choice ? s : { ...s, choice: 'for_carmacars' })); setF((s) => (s.hours === '24' && r.data.offer_hours ? { ...s, hours: String(r.data.role === 'admin' ? r.data.offer_hours : Math.min(r.data.offer_hours, 48)) } : s)); } else setErr(r.message);
    }, 250);
    return () => clearTimeout(t);
  }, [f.pickup_at, f.return_at]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (chosen || q.trim().length < 3) { setFound([]); return; }
    const t = setTimeout(async () => { const r = await read<Found[]>('find_customers', { q }); if (r.ok) setFound(r.data); }, 300);
    return () => clearTimeout(t);
  }, [q, chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dupe, setDupe] = useState<Found | null>(null);
  useEffect(() => {
    if (!adding) { setDupe(null); return; }
    const k = f.email.includes('@') ? f.email.trim() : f.mobile.replace(/\D/g, '').length >= 10 ? f.mobile.replace(/\D/g, '').slice(-10) : '';
    if (!k) { setDupe(null); return; }
    const t = setTimeout(async () => { const r = await read<Found[]>('find_customers', { q: k }); setDupe(r.ok && r.data.length ? r.data[0]! : null); }, 400);
    return () => clearTimeout(t);
  }, [adding, f.email, f.mobile]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!f.vehicle_id) { setAddonOptions([]); return; }
    let live = true;
    void call<AddonOption[]>('fleet.supplyRead', { what: 'addons_for_car', p: { vehicle_id: f.vehicle_id, pickup_at: instant(f.pickup_at), return_at: instant(f.return_at) } }).then((r) => { if (live && r.ok) setAddonOptions(r.data ?? []); });
    return () => { live = false; };
  }, [f.vehicle_id, f.pickup_at, f.return_at]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalCents = /^\s*\$?[\d,]+(\.\d{0,2})?\s*$/.test(totalTyped) ? Math.round(Number(totalTyped.replace(/[$,\s]/g, '')) * 100) : null;
  const missingNow = () => missingOf(f, role).filter((m) => totalCents === null || (m !== 'the price' && m !== 'the reason for the price'));
  const need = missingNow().filter((m) => m !== 'who found this client');
  const [customs, setCustoms] = useState<Array<{ label: string; amount: string; hst: boolean }>>(draft?.data.customs ?? []);
  const [draftId, setDraftId] = useState<string | null>(draft?.id ?? null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const snapKey = JSON.stringify({ f, addons, customs, chosen, taxMode, totalTyped });
  const firstSnap = useRef(snapKey);
  const saveDraft = async () => {
    const data: OcDraft = { f, addons, customs, chosen, renter_id: f.renter_id, tax_mode: taxMode, total: totalTyped, lead: leadId };
    const r = await call<{ id: string; updated_at: string }>('fleet.draftSave', { draft: { id: draftId, kind: 'offer', data, title: [chosen?.legal_name ?? f.full_name, form?.cars.find((c) => c.id === f.vehicle_id)?.name].filter(Boolean).join(', ') } });
    if (r.ok) { setDraftId(r.data.id); setSavedAt(r.data.updated_at); }
  };
  useEffect(() => {
    if (sent || snapKey === firstSnap.current) return;
    if (!f.renter_id && !f.full_name.trim() && !f.email.trim()) return;
    const t = setTimeout(() => { void saveDraft(); }, 1500);
    return () => clearTimeout(t);
  }, [snapKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const bps = priced?.booking.hst_bps ?? null;
  const pricedLines = priced?.booking.lines;
  const hstSig = JSON.stringify((pricedLines ?? []).filter((x) => x.stage === 'booking').map((x) => [x.booking_addon_id && x.addon_code ? `addon:${x.addon_code}` : lineKey({ charge_type: x.charge_type }), x.hst_applies ?? x.hst_cents !== 0]));
  const [separate, setSeparate] = useState(false);
  const payload = useMemo(() => {
    const after = taxMode === 'after';
    const flags = new Map(JSON.parse(hstSig) as Array<[string, boolean]>);
    const hstFor = (k: string) => flags.get(k) ?? true;
    const typedC = customs.filter((x) => x.label.trim() && Number(x.amount) > 0);
    const cc = linesBeforeTax(typedC.map((x, i) => ({ key: String(i), typed: Math.round(Number(x.amount) * 100), hst: x.hst })), after && bps !== null ? 'after' : 'before', bps ?? 0);
    const pl = offerPayload(f, role, days, addonsPayload(addons), editFees, { after, bps, hstFor, rentalWithTax: totalCents !== null ? solvedW : null, extraResidual: editFees ? cc.residual : 0 });
    if (leadId) pl.lead = leadId;
    const c = typedC.map((x, i) => ({ label: x.label.trim(), amount_cents: cc.cents[String(i)], hst: x.hst }));
    const w: Record<string, unknown> = waive && waiveReason.trim().length >= 3 ? { waive_short_notice: true, short_notice_waive_reason: waiveReason.trim() } : {};
    if (separate) w.separate_rental = true;
    const wall = { pickup_at: instant(f.pickup_at), return_at: instant(f.return_at) };
    return (editFees && c.length ? { ...pl, ...w, ...wall, custom_fees: c, fee_reason: pl.fee_reason ?? (f.fee_reason.trim() || 'Agreed with the renter') } : { ...pl, ...w, ...wall }) as typeof pl;
  }, [f, role, days, addons, editFees, customs, taxMode, bps, hstSig, totalCents, solvedW, waive, waiveReason, leadId, separate]);
  const payloadKey = JSON.stringify({ ...payload, expires_at: null });
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    if (!form || need.length) { setPriced(null); setProblem(null); return; }
    const t = setTimeout(async () => {
      const r = await read<{ ok: boolean; error?: string; booking: Priced; available: boolean; blocker?: string | null }>('offer_preview', payload);
      if (n !== seq.current) return;
      if (!r.ok) { setProblem(r.message); setPriced(null); return; }
      if (!r.data.ok) { setProblem((r.data.error ?? 'The database refused this offer.').replace(/^.*?ERROR:\s*/, '')); setPriced(null); return; }
      setProblem(null); setPriced({ booking: r.data.booking, available: r.data.available, blocker: r.data.blocker ?? null }); setPricedKey(JSON.stringify({ ...payload, expires_at: null }));
    }, 450);
    return () => clearTimeout(t);
  }, [payload, form, need.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = !!priced && pricedKey === payloadKey;
  useEffect(() => {
    if (!fresh || !priced) return;
    const gone = droppedByPrice((payload.line_overrides ?? {}) as Record<string, unknown>, priced.booking.lines);
    if (!gone.length) return;
    setF((s) => { const fees = { ...s.fees }; for (const k of gone) delete fees[k]; return { ...s, fees, plan_price: gone.includes('coverage_sold') ? '' : s.plan_price }; });
  }, [fresh, priced]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1189 (as the website's offer form): a total under the price is cut from the young driver fees and the
  // Protection Plan before the rental charge (the typed price already drops the short notice fee, 0360)
  const [settled, setSettled] = useState(totalTyped);
  useEffect(() => { const t = setTimeout(() => setSettled(totalTyped), 600); return () => clearTimeout(t); }, [totalTyped]);
  const [autoCut, setAutoCut] = useState<{ total: string; words: string; before: { fees: Record<string, string>; plan_price: string } | null } | null>(null);
  useEffect(() => {
    if (autoCut && autoCut.total !== settled) {
      const was = autoCut.before;
      if (was) setF((s) => ({ ...s, fees: was.fees, plan_price: was.plan_price }));
      setAutoCut(null); setSolvedW(null);
      return;
    }
    if (autoCut || totalCents === null || settled !== totalTyped) return;
    if (solvedW !== null) { setSolvedW(null); return; }
    if (!priced || !fresh) return;
    const pb = priced.booking;
    const lines = pb.lines.filter((l) => l.stage === 'booking');
    const plan = discountOrder(totalCents, taxMode, { total: pb.total_due_at_booking_cents, hst: pb.hst_at_booking_cents, lines }, editFees, f.coverage_option === '3');
    if (!plan.cuts.length) { setAutoCut({ total: settled, words: '', before: null }); return; }
    const box = (c: number) => (c / 100).toFixed(2);
    const before = { fees: f.fees, plan_price: f.plan_price };
    setF((s) => {
      const fees = { ...s.fees };
      let plan_price = s.plan_price;
      for (const c of plan.cuts) { if (c.kind === 'young_driver') fees[c.charge_type] = box(c.left); if (c.kind === 'protection') plan_price = box(c.left); }
      return { ...s, fees, plan_price };
    });
    setAutoCut({ total: settled, words: discountWords(plan, usd), before });
  }, [settled, priced, fresh, totalCents, taxMode, editFees, solvedW]); // eslint-disable-line react-hooks/exhaustive-deps
  // REQ-1121: plain arithmetic in the way of typing chosen; an impossible total or a price limit says so at once
  const solveTried = useRef(newMemo());
  const [totalSt, setTotalSt] = useState<TotalState | null>(null);
  const othersKey = JSON.stringify({ ...payload, rental_charge_cents: null, price_tax: null, price_reason: null, expires_at: null });
  useEffect(() => { solveTried.current = newMemo(); if (totalCents === null) setSolvedW(null); }, [totalTyped, othersKey, taxMode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (totalCents === null || !priced || !fresh || autoCut?.total !== totalTyped) { setTotalSt(null); return; }   // REQ-1189: after the fee cuts
    const pb = priced.booking;
    const st = totalState(totalCents, taxMode, bps ?? 0, { total: pb.total_due_at_booking_cents, hst: pb.hst_at_booking_cents, lines: pb.lines.filter((l) => l.stage === 'booking') }, solveTried.current);
    setTotalSt(st);
    if ((st.kind === 'step' || st.kind === 'closest') && st.w !== solvedW) setSolvedW(st.w);
  }, [priced, fresh, totalTyped, taxMode, autoCut]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeTaxMode = (m: TaxMode) => {
    if (m === taxMode) return;
    const lineHst = (k: string) => { const l = (pricedLines ?? []).find((x) => (x.booking_addon_id && x.addon_code ? `addon:${x.addon_code}` : lineKey({ charge_type: x.charge_type })) === k); return l ? (l.hst_applies ?? l.hst_cents !== 0) : true; };
    const conv1 = (v: string, hst: boolean) => { const c = Number(v.replace(/[$,\s]/g, '')); return !v.trim() || !Number.isFinite(c) || bps === null ? v : (convertTyped(Math.round(c * 100), taxMode, m, hst, bps) / 100).toFixed(2); };
    setF((s) => ({ ...s, price_tax: m === 'after' ? 'included' : 'plus', price_total: conv1(s.price_total, true), price_day: conv1(s.price_day, true), plan_price: conv1(s.plan_price, true),
      fees: Object.fromEntries(Object.entries(s.fees).map(([k, v]) => [k, conv1(v, lineHst(k))])) }));
    setCustoms((a) => a.map((c) => (c.hst ? { ...c, amount: conv1(c.amount, true) } : c)));
    if (totalTyped) { setTotalTyped(''); setSolvedW(null); }   // REQ-1121: the total box changes meaning with the toggle
    setTaxMode(m);
  };

  const [sheet, setSheet] = useState(false);
  const [tried, setTried] = useState(false);
  const sending = useRef(false);
  const send = async (asDraft = false) => {
    if (sending.current) return;
    sending.current = true; setPending(true);
    try {
      setErr(null); setTried(true);
      const m = missingNow();
      if (m.length) { setErr(`Still needed: ${m.join(', ')}.`); return; }
      if (waive && waiveReason.trim().length < 3) { setErr('Type why the short-notice upcharge is waived, or switch it off.'); return; }
      if (!asDraft && priced && !fresh) { setErr('The price is still updating for what you changed: check it and send again.'); return; }
      if (!asDraft && totalCents !== null && !totalSendable(totalSt)) { setErr('The total typed does not add up yet: see the note under the total, or clear it.'); return; }
      const o = ownerChoicePayload(ownerChoice, owner);
      const r = await call<Sent & { booking_id: string }>('fleet.offersDo', { action: 'offer_create', p: asDraft ? { ...payload, ...o, draft: true } : { ...payload, ...o, ...(bookNow ? { book_now: true } : {}) }, refresh: [`${base}/bookings`] });
      if (!r.ok) { setErr(r.message); return; }
      if (draftId) void call('fleet.draftClose', { id: draftId, status: 'done' });
      if (asDraft) { ctx.open(`${base}/bookings/${encodeURIComponent(r.data.booking_number)}?tab=review`); return; }
      setSent(r.data);
    } finally { sending.current = false; setPending(false); }
  };

  if (sent) {
    const ch = offerChannels(f);
    return (
      <Appear><View testID="offer-sent">
        <H2>{sent.book_now?.status === 'approved' ? `Booking ${sent.booking_number} booked` : `Offer ${sent.booking_number} ${sent.changed_request ? 'changed and ' : ''}sent`}</H2>
        {sent.book_now?.status === 'approved' ? <View testID="oc-booked-now"><Notice tone="ok">Booked without the renter&apos;s approval: the car is held and the booking waits for payment. The renter gets one link to sign and pay.</Notice></View> : null}
        {sent.book_now?.status === 'requested' ? <View testID="oc-book-now-asked"><Notice tone="warn">Book it now is waiting for an Admin: once they approve, the booking waits for payment and the renter gets the Sign and pay link. Until then the offer is out as usual.</Notice></View> : null}
        <P2>{sent.notified ? `The renter has the link${ch.email ? ' by email' : ''}${ch.email && ch.text ? ' and' : ''}${ch.text ? ' by text' : ''}.` : 'Not sent to the renter: tell them yourself, or press Send again later from the booking.'}
          {` Total ${usd(sent.total_cents)}, open until ${when(sent.expires_at)} The car is reserved once they approve, sign${f.rental_pay === 'card' ? ' and pay' : ' and you record the payment'}.`}</P2>
        {sent.text && !sent.text.ok ? <Notice tone="warn">{`The text was not sent: ${sent.text.reason}`}</Notice> : null}
        {sent.price_flags?.length ? <Small>The price you typed is flagged for an Admin to review.</Small> : null}
        <View testID="oc-in-person" style={{ marginVertical: space.md }}>
          <H3>Customer with you?</H3>
          <Small>1. They open the offer from the email or text just sent and press Approve and continue, on their phone or yours.</Small>
          <Small>2. Once it shows Booked, payment due, press Sign and pay on this device: they sign the agreement and you take the payment.</Small>
          <Button label="Sign and pay on this device" onPress={() => ctx.open(`${base}/bookings/${encodeURIComponent(sent.booking_number)}/sign-now`)} testID="oc-sign-now" />
        </View>
        <Button label="Open the booking" variant="outline" onPress={() => ctx.open(`${base}/bookings/${encodeURIComponent(sent.booking_number)}`)} testID="offer-open" />
        <Button label="Send another" variant="outline" onPress={() => { setSent(null); setSeparate(false); setChosen(null); setQ(''); setF((s) => ({ ...s, renter_id: null, full_name: '', email: '', mobile: '', date_of_birth: '', message: '', note: '', price_mode: 'sheet', price_total: '', price_day: '', price_reason: '' })); }} />
      </View></Appear>
    );
  }

  const b = priced?.booking;
  const bookingLines = (b?.lines ?? []).filter((l) => l.stage === 'booking').map((l, i) => ({ l, i })).sort((x, y) => (RENTAL_LINE.has(y.l.charge_type) ? 1 : 0) - (RENTAL_LINE.has(x.l.charge_type) ? 1 : 0) || x.i - y.i).map((x) => x.l);
  const renterLines = bookingLines.filter((l) => l.charged_to_renter !== false && (l.amount_cents !== 0 || l.charge_type === 'rental_charge'));
  const keyOf = (l: Line) => (l.booking_addon_id && l.addon_code ? `addon:${l.addon_code}` : lineKey({ charge_type: l.charge_type }));
  const feeRows = feeTableRows(bookingLines, (l: Line) => keyOf(l));
  const handKeys = new Set(Object.keys((payload.line_overrides ?? {}) as Record<string, number>));
  const isHand = (l: Line) => handKeys.has(keyOf(l)) || (PLAN_TYPES.includes(l.charge_type) && handKeys.has('coverage_sold'));
  const reset = (k: string) => { if (k === 'coverage_sold') set('plan_price')(''); else setF((s) => { const fees = { ...s.fees }; delete fees[k]; return { ...s, fees }; }); };
  const priced0 = b ? (b.renter_due_at_booking_cents ?? b.total_due_at_booking_cents) : 0;
  const typedOver = (payload.line_overrides ?? {}) as Record<string, number>;
  const shownCents = (l: Line) => { const k = PLAN_TYPES.includes(l.charge_type) ? 'coverage_sold' : keyOf(l); return !fresh && k in typedOver && !RENTAL_LINE.has(l.charge_type) ? typedOver[k]! : l.amount_cents; };
  const lineDelta = (l: Line) => { const c = shownCents(l); if (c === l.amount_cents) return 0; const hst = l.hst_applies ?? l.hst_cents !== 0; return c - l.amount_cents + (hst && bps !== null ? hstOf(c, bps) - l.hst_cents : 0); };
  const feeShown = (l: Line) => { const c = shownCents(l); return taxMode !== 'after' || !(l.hst_applies ?? l.hst_cents !== 0) ? c : c === l.amount_cents ? c + l.hst_cents : bps !== null ? c + hstOf(c, bps) : c; };
  const hstDelta = (l: Line) => { const c = shownCents(l); return c === l.amount_cents || !(l.hst_applies ?? l.hst_cents !== 0) || bps === null ? 0 : hstOf(c, bps) - l.hst_cents; };
  const total = priced0 + (b ? b.lines.filter((l) => l.stage === 'booking').reduce((x, l) => x + lineDelta(l), 0) : 0);
  const hstShown = b ? b.hst_at_booking_cents + b.lines.filter((l) => l.stage === 'booking').reduce((x, l) => x + hstDelta(l), 0) : 0;
  const difference = b && fresh ? totalDifference(taxMode === 'after' ? b.total_due_at_booking_cents : b.total_due_at_booking_cents - b.hst_at_booking_cents, totalCents, usd) : '';
  const tw = taxMode === 'after' ? 'HST included' : 'before tax';
  const cars = (form?.cars ?? []).filter((c) => { const k = carQ.trim().toLowerCase(); return (!k || `${c.name} ${c.plate ?? ''} ${c.car_code ?? ''}`.toLowerCase().includes(k))
    && (!carType || c.body_type === carType || c.class === carType) && (!freeOnly || c.free !== false || c.id === f.vehicle_id); });
  const bodyTypes = [...new Set((form?.cars ?? []).map((c) => c.body_type).filter((x): x is string => !!x))].sort();
  const classes = [...new Set((form?.cars ?? []).map((c) => c.class).filter((x): x is string => !!x))].sort();
  const car = form?.cars.find((c) => c.id === f.vehicle_id);
  const missingList = missingFields(f, role, { adding }).filter((m) => totalCents === null || (m.field !== 'price' && m.field !== 'price_reason'));
  const needOf = (field: MissingField['field']) => (tried ? missingList.find((m) => m.field === field) : undefined);
  const who = firstName(chosen?.legal_name ?? f.full_name);
  const place = (leg: 'pickup' | 'return') => { const k = f[`${leg}_kind`]; const a = String(f[`${leg}_address`] ?? '').trim(); return k === 'airport' ? `the airport${a ? ` (${a.toUpperCase()})` : ''}` : a ? a.split(',')[0]! : 'the renter'; };
  const plain = (l: Line) => l.charge_type === 'rental_charge' && b ? `Car rental, ${b.billable_days} day${b.billable_days === 1 ? '' : 's'}`
    : l.charge_type === 'delivery' ? `Delivery to ${place('pickup')}` : l.charge_type === 'pickup' ? `Collection from ${place('return')}`
    : PLAN_TYPES.includes(l.charge_type) ? 'Protection Plan' : lineLabel(l);
  const txt = (k: keyof OfferForm, l: string, o: { kb?: 'default' | 'decimal-pad' | 'phone-pad' | 'email-address' | 'number-pad'; hint?: string; placeholder?: string; need?: MissingField['field']; info?: string; multiline?: boolean; max?: number } = {}) => (
    <View>
      <Field label={l} testID={`oc-${k}`} keyboardType={o.kb ?? 'default'} autoCapitalize={o.kb === 'email-address' ? 'none' : undefined} placeholder={o.placeholder} multiline={o.multiline} maxLength={o.max}
        value={String(f[k] ?? '')} onChangeText={(v) => set(k)(v as never)} error={o.need ? needOf(o.need)?.say : undefined} help={o.hint} />
      {o.info ? <Info text={o.info} label={`About ${l}`} /> : null}
    </View>);
  const sel = (k: keyof OfferForm, l: string, options: Array<[string, string]>, onPick?: (v: string) => void, info?: string) => (
    <View><Select label={l} testID={`oc-${k}`} value={String(f[k])} options={options} onChange={(v) => (onPick ? onPick(v) : set(k)(v as never))} />{info ? <Info text={info} label={`About ${l}`} /> : null}</View>);
  const feeNote = (key: string, what: string) => {
    const l = bookingLines.find((x) => keyOf(x) === key || (key === 'coverage_sold' && PLAN_TYPES.includes(x.charge_type)));
    if (!l) return null;
    const hand = isHand(l);
    return (
      <View testID={`oc-feenote-${key}`}><Row style={{ flexWrap: 'wrap' }}><Text style={type.small}>{what}: <Text style={{ fontWeight: '700' }}>{usd(shownCents(l))}</Text></Text>
        <Badge label={hand ? 'Set by hand' : 'Automatic'} tone={hand ? 'red' : 'muted'} />
        {hand ? <Button label="Reset to automatic" variant="outline" onPress={() => reset(key)} /> : null}</Row></View>);
  };
  const placeFields = (leg: 'pickup' | 'return') => (
    <View testID={`oc-leg-${leg}`}>
      {sel(`${leg}_kind`, leg === 'pickup' ? 'They pick up the car' : 'They return the car', PLACES.map(([v]) => [v, leg === 'return' && v === 'delivery' ? 'We collect it from them' : leg === 'pickup' && v === 'delivery' ? 'We deliver it to them' : v === 'our_location' ? 'At our location' : v === 'airport' ? 'At an airport' : 'At the owner\'s location'] as [string, string]),
        (v) => choose({ [`${leg}_kind`]: v as PlaceKind }))}
      {(f[`${leg}_kind`] as PlaceKind) === 'delivery' ? <><AddressLookup label={leg === 'pickup' ? 'Delivery address' : 'Collection address'} testID={`oc-${leg}_address`} value={{ label: String(f[`${leg}_address`] ?? ''), placeId: '' }}
        onChange={(x) => {
          set(`${leg}_address`)(x.label as never);
          // a suggestion chosen: the distance is measured, and prices the delivery; typed by hand stays as typed
          if (x.placeId) void act<{ data: { km: number | null } }>('fn', 'fleet.deliveryDistance', { placeId: x.placeId, session: x.session }).then((r) => { if (r.ok && r.data.data.km !== null) set(`${leg}_km`)(String(r.data.data.km) as never); });
        }} />{txt(`${leg}_km`, 'Distance (km)', { kb: 'decimal-pad', hint: 'Filled when you pick the address from the list. It sets the fee.' })}</> : null}
      {(f[`${leg}_kind`] as PlaceKind) === 'airport' ? txt(`${leg}_address`, 'Airport code', { placeholder: 'YYZ' }) : null}
      {feeNote(leg === 'pickup' ? 'delivery' : 'pickup', leg === 'pickup' ? 'Delivery fee' : 'Collection fee')}
    </View>);
  const step = (title: string, lead: string, body: React.ReactNode, testID?: string) => (
    <Card testID={testID} style={{ marginBottom: space.md }}><H3>{title}</H3><Small style={{ marginBottom: space.sm }}>{lead}</Small>{body}</Card>);
  const more = (testID: string, label: string, inUse: boolean, body: React.ReactNode) => <Disclose testID={testID} title={`${label}${inUse ? ' (in use)' : ''}`} open={inUse}>{body}</Disclose>;
  const periods = b && form?.period_days && b.billable_days > form.period_days ? (() => { const n = Math.ceil(b.billable_days / form.period_days!); const sh = periodShares(total, Array.from({ length: n }, (_, i) => (i < n - 1 ? form.period_days! : b.billable_days - form.period_days! * (n - 1))));
    return <View testID="oc-periods"><Notice tone="ok">{`${b.billable_days} days: ${n} monthly periods of 30 days at the monthly rate (about ${sh.map((x) => usd(x)).join(', ')}).`}</Notice></View>; })() : null;
  const rentalLine = bookingLines.find((l) => l.charge_type === 'rental_charge');
  const priceInUse = f.price_mode !== 'sheet' || !!totalTyped.trim() || handKeys.size > 0 || customs.length > 0 || !!f.km || !!f.promo_code.trim() || !!f.deposit.trim() || cents0(f.discount) || !!f.plan_price.trim();
  const payInUse = f.rental_pay !== 'card' || f.deposit_pay !== 'card';
  const payWords = `${RENTAL_PAY.find(([v]) => v === f.rental_pay)?.[1]}; deposit: ${DEPOSIT_PAY.find(([v]) => v === f.deposit_pay)?.[1].toLowerCase()}`;
  const phase = (k: number, title: string) => <View testID={`oc-phase-${k}`}><H2>{`${k}  ${title}`}</H2></View>;
  const passed = pickupPassed(f.pickup_at);
  const choiceBox = (
    <View testID="oc-choice">
      <Text style={type.label}>Who found this client?{admin ? ' (optional for an Admin)' : ''}</Text>
      <Small>Customer service, Fleet and Finance staff earn no sales credit or commission, whichever you choose here. Your help is credited on the booking and on your scorecard.</Small>
      <View style={{ height: space.sm }} />
      <Radio label="Who found this client?" value={f.choice} onChange={(v) => set('choice')(v)} options={[
        { v: 'sourced', title: 'I sourced this client', body: 'You found this renter yourself. You earn your commission when the rental is completed and paid in full, after an Admin approves it.', testID: 'choice-sourced' },
        { v: 'for_carmacars', title: 'Entered for CarmaCars', body: 'The renter came to CarmaCars (the website, the phone line, a walk-in, a partner). No commission.', testID: 'choice-for_carmacars' }]} />
    </View>);

  return (
    <View testID="offer-composer">
      <Small testID="oc-draft-status" style={{ marginBottom: space.md }}>{savedAt ? `Saved as a draft at ${new Date(savedAt).toLocaleTimeString('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', minute: '2-digit' })}: finish it later from Unfinished rentals.` : 'Saved as a draft as you type.'}</Small>
      {draftId ? <Button label="Discard the draft" variant="outline" disabled={pending} testID="oc-discard-draft" onPress={() => void call('fleet.draftClose', { id: draftId, status: 'discarded' }).then(() => ctx.open(`${base}/offers/new`))} /> : null}

      {/* REQ-1190: speak the quote; each find is reviewed before it goes into the form (as the website's composer) */}
      <VoiceFill testID="oc-voice" onApply={(v) => {
        if (v.name && !chosen) setQ(v.phone ?? v.name);
        setF((x) => ({ ...x, ...(chosen ? {} : { full_name: v.name ?? x.full_name, email: v.email ?? x.email, mobile: v.phone ?? x.mobile }),
          pickup_at: v.pickup ?? x.pickup_at, return_at: v.ret ?? x.return_at, note: [x.note, v.text].filter(Boolean).join('\n').slice(0, 2000) }));
        if (v.amount !== null) setTotalTyped(v.amount.toFixed(2));
      }} />

      {phase(1, 'Car and dates')}
      {step('Who is renting and when', 'Find the renter (or add them), then set when they pick up and return the car.', <>
        {chosen ? (<>
          <View testID="oc-customer"><Text style={type.body}><Text style={{ fontWeight: '700' }}>{chosen.legal_name}</Text></Text>
            <Small>{chosen.email} · {chosen.mobile} · {chosen.bookings ? `${chosen.bookings} past rental${chosen.bookings === 1 ? '' : 's'}` : 'no rental yet'}{chosen.card ? ` · card ${chosen.card.brand} ${chosen.card.last4}` : ''}</Small>
            <Button label="Renter profile: all past activity" variant="ghost" onPress={() => ctx.open(base === '/admin' ? `/admin/renters/${chosen.id}` : `/staff/renters?id=${chosen.id}`)} testID="oc-renter-profile" />
            <Button label="Change" variant="outline" onPress={() => { setChosen(null); set('renter_id')(null); }} /></View>
          <RenterOnFile renterId={chosen.id} returnIso={f.return_at} call={call} separate={separate} onSeparate={setSeparate} />
        </>) : !adding ? (<>
          <Field label="Find the renter" placeholder="Name, phone or email" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} testID="oc-q" help="Type 3 or more letters or digits." error={needOf('renter')?.say} />
          {found.length > 0 ? <View testID="oc-found">{found.map((r) => (
            <Card key={r.id} onPress={r.is_blocked ? undefined : () => { setChosen(r); setF((x) => ({ ...x, renter_id: r.id, mobile: r.mobile ?? '' })); setFound([]); }} label={r.legal_name} style={{ marginBottom: space.sm, opacity: r.is_blocked ? 0.5 : 1 }}>
              <Text style={[type.body, { fontWeight: '700' }]}>{r.legal_name}</Text>
              <Small>{r.email} · {r.mobile} · {r.bookings} rental(s){r.is_blocked ? ' · blocked' : ''}</Small>
              {r.is_blocked ? <Small>This renter is blocked: see the note on them</Small> : null}
            </Card>))}</View> : null}
          <Button label="Not on file? Add a new customer" variant="outline" testID="oc-add-customer" onPress={() => {
            setAdding(true); const t = q.trim();
            setF((s) => ({ ...s, email: t.includes('@') ? t : s.email, mobile: /^[\d\s()+-]{7,}$/.test(t) ? t : s.mobile, full_name: !t.includes('@') && !/\d/.test(t) ? t : s.full_name }));
          }} />
        </>) : (<>
          {txt('full_name', 'Full legal name', { need: 'full_name' })}{txt('mobile', 'Mobile', { kb: 'phone-pad', need: 'mobile' })}
          {txt('email', 'Email', { kb: 'email-address', hint: 'The offer link goes here', need: 'email' })}
          <WhenField label="Date of birth" mode="date" value={f.date_of_birth} onChange={set('date_of_birth')} error={needOf('date_of_birth')?.say} testID="oc-date_of_birth" />
          <Info text="The renter's age decides which cars they may rent and whether a young driver fee applies." label="About Date of birth" />
          {dupe ? <View testID="oc-dupe"><Notice tone="warn">{`${dupe.legal_name} is already on file with this ${f.email.includes('@') && dupe.email?.toLowerCase() === f.email.trim().toLowerCase() ? 'email' : 'phone'}.`}</Notice>
            <Button label={`Use ${dupe.legal_name}`} variant="outline" onPress={() => { setChosen(dupe); setF((x) => ({ ...x, renter_id: dupe.id, mobile: dupe.mobile ?? '' })); setAdding(false); }} /></View> : null}
          <Button label="Search instead" variant="outline" onPress={() => setAdding(false)} />
        </>)}
        <Dates label="Pickup" value={f.pickup_at} onChange={set('pickup_at')} testID="oc-pickup_at" />
        <Small>{PICKUP_FROM_NOW}</Small>
        <Dates label="Return" value={f.return_at} onChange={set('return_at')} error={needOf('return_at')?.say} testID="oc-return_at" min={f.pickup_at.slice(0, 10)} />
        {days ? <Small>{days} day{days === 1 ? '' : 's'}</Small> : null}
      </>, 'oc-step-renter')}

      {step('Which car', 'Search by car code, plate or name. Each car says whether it is available for these dates.', <>
        <Field label="Find the car" placeholder="Car code, plate or name" value={carQ} testID="oc-car-q" autoCapitalize="none" onChangeText={(v) => {
          setCarQ(v); const k = key2(v);
          const hit = k.length >= 4 ? form?.cars.find((c) => key2(c.car_code ?? '') === k || key2(c.car_code ?? '') === `CC${k}` || key2(c.plate ?? '') === k) : undefined;
          if (hit) set('vehicle_id')(hit.id);
        }} />
        <CarPick label="Car" testID="oc-vehicle_id" value={f.vehicle_id} placeholder={`Choose the car (${cars.length})`} onChange={set('vehicle_id')}
          options={cars.map((c) => [c.id, `${c.outside_fleet ? 'NOT INSURED · ' : ''}${c.free === false ? 'Not available · ' : c.free ? 'Available · ' : ''}${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''}`])} />
        {car ? <View testID="oc-car-free">{car.free === false ? <Small style={{ color: color.red }}>Not available for these dates: another rental, a block or the cleaning time is in the way.</Small> : car.free ? <Small>Available for these dates.</Small> : null}</View> : null}
        {needOf('vehicle_id') ? <Small style={{ color: color.red }}>{needOf('vehicle_id')!.say}</Small> : null}
        {car?.outside_fleet ? <NotInsured /> : null}
        <ManualCar call={call} onAdded={async (id) => {
          const r = await read<FormData_>('offer_form', { pickup_at: instant(f.pickup_at), return_at: instant(f.return_at) });
          if (r.ok) setForm(r.data);
          set('vehicle_id')(id);
        }} />
        {car?.partner_check && partnerSteps(car.partner_check).length ? (
          <View testID="partner-check"><Notice tone="info" title={`Check with ${car.partner_check.partner} first`}>{`${car.partner_check.partner} has no partner ID with us yet, so we cannot see if this car is available.\n${partnerSteps(car.partner_check).map((s, i) => `${i + 1}. ${s}`).join('\n')}`}</Notice></View>) : null}
        {more('oc-rate-card', 'More options: rate card and filters', !!carType || freeOnly, <>
          {car ? <View>
            <Pair k="Daily rate" v={car.price_on_request ? `Price on request${car.price_note ? ` (${car.price_note})` : ''}: set the price on this offer` : car.daily_rate_cents ? usd(car.daily_rate_cents) : 'none'} />
            <Pair k="Weekly rate (a day)" v={car.weekly_rate_cents ? usd(car.weekly_rate_cents) : 'none'} />
            <Pair k="Deposit" v={car.deposit_cents ? usd(car.deposit_cents) : 'none'} />
            {b?.rate_sheet_rental_cents != null ? <Pair k="Rate sheet for these dates" v={usd(b.rate_sheet_rental_cents)} /> : null}
            {b?.rate_applied ? <Pair k="Rate used" v={`${b.rate_applied.replace(/_/g, ' ')}, ${b.billable_days} day${b.billable_days === 1 ? '' : 's'}`} /> : null}
            {b?.km_allowance_total ? <Pair k="Kilometres" v={`${b.km_allowance_total} km, then ${usd(b.overage_cents_per_km)} a km`} /> : null}
          </View> : null}
          <Select label="Type of car" testID="oc-car-type" value={carType} placeholder="Every type" onChange={setCarType}
            options={[['', 'Every type'], ...bodyTypes.map((x) => [x, x] as [string, string]), ...classes.map((x) => [x, x[0]!.toUpperCase() + x.slice(1)] as [string, string])]} />
          <Check sw label="Only cars available for these dates" on={freeOnly} onChange={setFreeOnly} testID="oc-free-only" />
        </>)}
        {periods}
      </>, 'oc-step-car')}

      {step('Where they pick up and return', 'At our location unless you deliver or collect the car. A delivery fee is added for you.', <>{placeFields('pickup')}{placeFields('return')}</>, 'oc-step-places')}

      {step('How damage is covered', 'Ask the renter: their own insurance, their credit card, or our Protection Plan.', <>
        <Select label="Coverage" aside={<Info text={lineHelp('coverage_sold')} label="About coverage" />} testID="oc-coverage_option" value={f.coverage_option} onChange={(v) => choose({ coverage_option: v })} help={COVER_HELP[f.coverage_option] ?? ''}
          options={COVERAGE.filter(([v]) => v !== '3' || car?.rentalcover?.allowed !== false || f.coverage_option === '3').map(([v]) => [v, COVER_SHORT[v] ?? v] as [string, string])} />
        {car?.rentalcover?.allowed === false ? <Small testID="oc-plan-not-offered">{car.rentalcover.reason ?? 'The Protection Plan is not offered for this car.'}</Small> : null}
        {f.coverage_option === '3' ? feeNote('coverage_sold', 'Protection Plan') : null}
      </>, 'oc-step-coverage')}

      {addonOptions.length > 0 ? step('Extras', 'Optional: add-ons the renter asked for. Their price is added for you.', <Disclose testID="oc-addons" title={addons.length ? `${addons.length} chosen: change` : 'Choose add-ons'} open={addons.length > 0}><Addons options={addonOptions} value={addons} onChange={changeAddons} /></Disclose>, 'oc-step-addons') : null}

      {phase(2, 'Price')}
      {step('The price', 'The rate sheet price is filled in for you. Change it only if you agreed another price with the renter.', <>
        <Text testID="oc-price-now" style={[type.body, { marginBottom: space.sm }]}>{!b ? 'The price shows once the renter, the dates and the car are in.'
          : totalCents !== null ? `Worked out from the total you typed: ${usd(total)}.`
          : f.price_mode === 'sheet' ? `Rate sheet price: ${usd(rentalLine ? shownAmount(rentalLine.amount_cents, rentalLine.hst_cents, taxMode) : b.rate_sheet_rental_cents ?? 0)} for ${b.billable_days} day${b.billable_days === 1 ? '' : 's'}, ${rentalLine ? tw : 'before tax'}.${taxMode === 'after' ? ` Total the renter pays: ${usd(b.total_due_at_booking_cents)}.` : ''}`
          : `Price you typed: ${usd(rentalLine ? shownAmount(rentalLine.amount_cents, rentalLine.hst_cents, taxMode) : 0)} ${tw} (rate sheet ${usd(b.rate_sheet_rental_cents ?? 0)} before tax).${taxMode === 'after' ? ` Total the renter pays: ${usd(b.total_due_at_booking_cents)}.` : ''}`}</Text>
        {needOf('price') ? <Small style={{ color: color.red }}>{needOf('price')!.say}</Small> : null}
        {needOf('price_reason') ? <Small style={{ color: color.red }}>{needOf('price_reason')!.say}</Small> : null}
        {more('oc-price-more', 'More options: another price, fees, deposit, discount', priceInUse, <>
          <View testID="oc-tax-mode">
            <Text style={type.label}>Amounts I type</Text>
            <Wrap>{TAX_MODE_OPTIONS.map(([v, l]) => <Chip key={v} label={l} on={taxMode === v} onPress={() => changeTaxMode(v)} testID={`oc-tax-mode-${v}`} />)}</Wrap>
            <Small>{taxMode === 'after' ? `Type what the renter pays for each line, HST${bps == null ? '' : ` (${(bps / 100).toLocaleString('en-CA', { maximumFractionDigits: 2 })}%)`} included: it is worked back to the amount before tax for you. Lines without HST are typed as they are.` : 'Type each amount before HST: HST is added for you.'}</Small>
            <Disclose testID="oc-total-typed-d" title="Type the total the renter pays" open={!!totalTyped.trim() || taxMode === 'after'}>
              <Field label={taxMode === 'after' ? 'Total the renter pays (after tax, $)' : 'Total before tax ($): HST is added'} keyboardType="decimal-pad" placeholder={b ? ((taxMode === 'after' ? b.total_due_at_booking_cents : b.total_due_at_booking_cents - b.hst_at_booking_cents) / 100).toFixed(2) : ''} value={totalTyped} onChangeText={setTotalTyped} testID="oc-total-typed" />
              {totalTyped.trim() ? <Button label="Clear the total" variant="ghost" onPress={() => setTotalTyped('')} testID="oc-total-clear" /> : null}
              <Small testID="oc-total-breakdown">{totalCents === null ? 'Under the price, the short notice fee, the young driver fee and the Protection Plan are cut first, the car rental last.'
                : !b || !fresh || !totalSt || totalSt.kind !== 'match' ? totalWords(totalSt ?? { kind: 'step', w: 0 }, taxMode, totalCents, usd, (l) => plain(l as Line))
                : `Before tax: ${b.lines.filter((l) => l.stage === 'booking' && l.amount_cents !== 0).map((l) => `${plain(l)} ${usd(l.amount_cents)}`).join(' + ')}; HST ${usd(b.hst_at_booking_cents)}; total ${usd(b.total_due_at_booking_cents)}.`}</Small>
              {totalCents !== null && autoCut?.words ? <Small testID="oc-discount-order">{autoCut.words}</Small> : null}
            </Disclose>
          </View>
          {waive || (b?.lines ?? []).some((l) => l.stage === 'booking' && l.charge_type === 'lead_time' && l.amount_cents > 0) ? (
            <View testID="oc-waive-sn">
              <Check sw label={`Waive short-notice upcharge${!waive && (b?.lines ?? []).find((l) => l.stage === 'booking' && l.charge_type === 'lead_time') ? ` (${(b!.lines.find((l) => l.charge_type === 'lead_time')!.description ?? 'short notice')}: ${usd(b!.lines.find((l) => l.charge_type === 'lead_time')!.amount_cents)} before tax)` : ''}`} on={waive} onChange={setWaive} testID="oc-waive-sn-switch" />
              {waive ? <Field label="Why it is waived (required, kept in the history)" value={waiveReason} maxLength={500} onChangeText={setWaiveReason} placeholder="For example: regular renter, agreed on the phone" testID="oc-waive-sn-reason" error={waiveReason.trim().length < 3 ? 'Type the reason: the waiver is not applied without it.' : null} /> : null}
            </View>) : null}
          <View>
            <Row><Text style={type.label}>Car rental price</Text><Info text={lineHelp('rental_charge')} label="About the car rental price" /></Row>
            {totalCents !== null ? <Small testID="oc-rent-from-total">{solvedW !== null ? `From the total: ${usd(solvedW)} with HST${bps !== null ? ` (${usd(beforeTax(solvedW, bps))} before tax)` : ''}.` : 'Worked out from the total.'}</Small> : null}
            {totalCents === null ? <Wrap>{([['sheet', 'Rate sheet'], ['total', 'A total for the trip'], ['day', 'A rate a day']] as const).map(([v, x]) => <Chip key={v} label={x} on={f.price_mode === v} onPress={() => set('price_mode')(v)} testID={`oc-pm-${v}`} />)}</Wrap> : null}
            {f.price_mode !== 'sheet' || totalCents !== null ? <>
              {f.price_mode === 'total' && totalCents === null ? txt('price_total', `For the whole trip, ${tw} ($)`, { kb: 'decimal-pad', need: 'price', hint: b?.rate_sheet_rental_cents ? `Rate sheet: ${usd(b.rate_sheet_rental_cents)}` : car?.daily_rate_cents ? `Rate sheet: ${usd(car.daily_rate_cents)} a day` : undefined }) : null}
              {f.price_mode === 'day' && totalCents === null ? txt('price_day', `A day, ${tw} ($)`, { kb: 'decimal-pad', need: 'price', hint: days ? `× ${days} day${days === 1 ? '' : 's'} = ${usd(typedRental(f, days) ?? 0)}` : undefined }) : null}
              {txt('price_reason', 'Why this price', { need: 'price_reason', placeholder: 'For example: weekly deal agreed on the phone' })}
            </> : null}
          </View>
          {sel('km', 'Kilometres a day', [['', 'The car\'s allowance'], ...(form?.km_choices ?? []).map((k) => [String(k), k === 0 ? 'Unlimited' : `${k} km`] as [string, string])], undefined, lineHelp('km'))}
          {txt('promo_code', 'Promo code')}
          {admin ? <>{txt('deposit', 'Deposit ($)', { kb: 'decimal-pad', info: lineHelp('deposit'), hint: car?.deposit_cents ? `Empty: the car's ${usd(car.deposit_cents)}` : 'Empty: the car\'s deposit' })}
            {txt('discount', 'Discount ($)', { kb: 'decimal-pad', info: 'Taken off the car rental before tax. Recorded with your name and the reason.' })}{cents0(f.discount) ? txt('discount_reason', 'Why the discount') : null}</> : null}
          {feeRows.length > 0 || (editFees && customs.length > 0) ? (
            <View testID="oc-charges"><Text style={type.label}>Fees</Text>
              {/* REQ-1189: one table, every fee in the order a lower price cuts them, its box always open */}
              {feeRows.map(({ key: k, line: l, plan }) => { const hand = isHand(l); const v = plan ? f.plan_price : f.fees[k] ?? ''; return (
                <View key={l.id} testID={`oc-charge-${k}`} style={{ borderTopWidth: 1, borderTopColor: color.line, paddingVertical: space.sm }}>
                  <Row style={{ justifyContent: 'space-between' }}><Text style={[type.body, { flex: 1 }]}>{plain(l)}</Text><Text style={type.body}>{usd(feeShown(l))}</Text>
                    <Badge label={hand ? 'Set by hand' : 'Automatic'} tone={hand ? 'red' : 'muted'} /></Row>
                  {editFees ? <Row style={{ alignItems: 'flex-end' }}><View style={{ flex: 1 }}>
                    <Field label={`New amount, ${taxMode === 'after' && (l.hst_applies ?? l.hst_cents !== 0) ? 'HST included' : 'before tax'} ($)`} keyboardType="decimal-pad" placeholder={(shownAmount(l.amount_cents, l.hst_cents, taxMode) / 100).toFixed(2)} value={v} testID={plan ? 'oc-plan_price' : `oc-fee-${k}`}
                      onChangeText={(x) => (plan ? set('plan_price')(x) : setF((s) => ({ ...s, fees: { ...s.fees, [k]: x } })))} /></View>
                    {hand || v.trim() !== '' ? <Button label="Reset" variant="ghost" onPress={() => reset(k)} testID={`oc-reset-${k}`} hint={`${plain(l)}: reset to automatic`} /> : null}</Row> : null}
                </View>); })}
              {editFees ? customs.map((c, i) => (
                <Card key={`c${i}`} testID={`oc-custom-${i}`} style={{ marginBottom: space.sm }}>
                  <Field label="What the charge is for" placeholder="What it is for" value={c.label} onChangeText={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, label: v } : y)))} />
                  <Info text={lineHelp('custom_fee')} />
                  <Field label={`Amount ${c.hst && taxMode === 'after' ? 'with HST' : 'before HST'} ($)`} placeholder="Amount ($)" keyboardType="decimal-pad" value={c.amount} onChangeText={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, amount: v } : y)))} />
                  <Check label="+ HST" on={c.hst} onChange={(v) => setCustoms((a) => a.map((y, j) => (j === i ? { ...y, hst: v } : y)))} />
                  <Button label="Remove" variant="outline" onPress={() => setCustoms((a) => a.filter((_, j) => j !== i))} />
                </Card>)) : null}
            </View>) : null}
          {editFees ? <Button label="+ Add another charge" variant="outline" onPress={() => setCustoms((a) => [...a, { label: '', amount: '', hst: true }])} testID="oc-add-custom" /> : null}
          {handKeys.size > 0 || customs.length > 0 ? txt('fee_reason', 'Why the fees changed (optional)') : null}
          {!admin ? <Small>{editFees ? 'The deposit and discounts are set by an Admin. You may type another price with its reason and change a fee (recorded with your name). A price far under the rate sheet is flagged for an Admin, not refused.' : 'The deposit, discounts and fees are set by an Admin. You may type another price with its reason; a price far under the rate sheet is flagged for an Admin, not refused.'}</Small> : null}
        </>)}
        <Small testID="oc-pay-now">Paid by: {payWords}.</Small>
        {more('oc-pay-more', 'More options: how it is paid', payInUse, <>
          {sel('rental_pay', 'The rental', RENTAL_PAY.map(([v, x]) => [v, x] as [string, string]))}
          {sel('deposit_pay', 'The deposit', DEPOSIT_PAY.filter(([v]) => admin || v !== 'none').map(([v, x]) => [v, x] as [string, string]))}
          <Small testID="oc-pay-hint">{RENTAL_PAY.find(([v]) => v === f.rental_pay)?.[2]} {DEPOSIT_PAY.find(([v]) => v === f.deposit_pay)?.[2]}</Small>
        </>)}
      </>, 'oc-step-price')}

      <Card testID="oc-price" style={{ marginBottom: space.md }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}><H3>Price breakdown</H3>{b ? <Small>{b.billable_days} day{b.billable_days === 1 ? '' : 's'}</Small> : null}</Row>
        {sheet ? (b ? <View>
          {bookingLines.map((l) => { const hand = isHand(l) && !RENTAL_LINE.has(l.charge_type); return (
            <View key={l.id} testID={`oc-line-${keyOf(l)}`}><Pair k={`${plain(l)}${hand ? ' (set by hand)' : ''}`} v={usd(shownCents(l))} />
              {hand ? <Button label="Reset" variant="outline" onPress={() => reset(PLAN_TYPES.includes(l.charge_type) ? 'coverage_sold' : keyOf(l))} hint={`${plain(l)}: reset to automatic`} /> : null}</View>); })}
          <Pair k="HST" v={usd(hstShown)} />
          <View testID="oc-sum-deposit"><Pair k="Deposit" v={f.deposit_pay === 'none' ? 'No deposit' : `${usd(b.deposit_cents)} (${DEPOSIT_PAY.find(([v]) => v === f.deposit_pay)?.[1].toLowerCase()})`} /></View>
        </View> : <Small testID="oc-price-wait">{need.length ? `To work out the price: ${missingList.filter((m) => m.field !== 'choice').map((m) => m.short).join(', ') || need.join(', ')}.` : 'Working out the price…'}</Small>) : null}
        {b ? <Small testID="oc-free">{priced?.available ? 'The car is available for these dates.' : `The car is not available for these dates${priced?.blocker ? `: blocked by ${priced.blocker}` : ''}.`}</Small> : null}
        {b?.price_flags?.length ? <Small>Flagged for an Admin: {b.price_flags.map((x) => (x === 'below_floor' ? 'under the price floor' : 'past the discount limit')).join(', ')}.</Small> : null}
        {difference ? <View testID="oc-total-diff"><Notice tone="warn">{`${difference} Check the amounts before you send.`}</Notice></View> : null}
        {problem ? <View testID="oc-problem"><Notice tone="bad">{problem}</Notice></View> : null}
        <Pair k={b && !fresh ? 'Total to pay now (checking the price)' : 'Total to pay now'} v={b ? usd(total) : 'not priced yet'} strong />
        <Button label={sheet ? 'Hide the details' : 'See every line'} variant="outline" onPress={() => setSheet((x) => !x)} testID="oc-sheet-toggle" />
      </Card>

      {phase(3, 'Review and send')}
      {step('Send it', 'Add a short message if you like, choose how the link goes, then send.', <>
        {!admin ? <View>{needOf('choice') ? <Small style={{ color: color.red }}>{needOf('choice')!.say}</Small> : null}{choiceBox}</View> : null}
        {txt('message', 'Message to the renter (optional)', { multiline: true, max: 1000 })}
        <Text style={type.label}>Send the link by</Text>
        <Check label={`Text${form && !form.text_enabled ? ' (off in Program settings)' : ''}`} on={f.by_text} onChange={(v) => { if (!form || form.text_enabled) set('by_text')(v); }} testID="oc-by-text" />
        <Check label="Email" on={f.by_email} onChange={set('by_email')} testID="oc-by-email" />
        {f.by_text && !hasMobile(f.mobile) ? <Small testID="oc-no-mobile" style={{ color: color.red }}>No mobile number for this renter: the link goes by email instead.</Small> : null}
        {more('oc-send-more', 'More options: how long it is open, owner, internal note', !!f.note.trim() || (admin && !!f.choice) || f.hours !== String(form ? (admin ? form.offer_hours : Math.min(form.offer_hours, 48)) : 24), <>
          {sel('hours', 'Offer open for', [...new Set([6, 12, 24, 48, 72, form?.offer_hours ?? 24])].filter((h) => admin || h <= 48).sort((a, z) => a - z).map((h) => [String(h), `${h} hours`] as [string, string]))}
          {admin ? choiceBox : null}
          {owner?.may ? (
            <View testID="oc-owner">
              <Select label="What the owner sees" testID="oc-owner-visibility" value={ownerChoice.visibility} onChange={(v) => setOwnerChoice({ ...ownerChoice, visibility: v })} options={VISIBILITY.map(([k, l]) => [k, `${l}${k === owner.visibility ? ' (the default)' : ''}`] as [string, string])} />
              <Small>A hidden booking shows to the owner as Booked, with its dates, and the owner&apos;s statement includes it. An insurance replacement hidden from the owner, and any booking that does not block the calendar, is not part of the owner&apos;s revenue: it stays off their statements and payouts.</Small>
              {ownerChoice.visibility !== 'shown' ? <Field label="Reason (optional, kept in the history)" value={ownerChoice.reason} onChangeText={(v) => setOwnerChoice({ ...ownerChoice, reason: v })} testID="oc-owner-reason" /> : null}
            </View>) : null}
          {txt('note', 'Internal note (staff only)', { multiline: true })}
        </>)}
        <View testID="oc-book-now-field">
          <Check sw label="Book it now (no renter approval)" on={bookNow} onChange={setBookNow} testID="oc-book-now" />
          <Small>{admin ? 'The offer becomes the booking at once: the car is held, and the renter gets one link to sign and pay (or signs and pays on this device).' : 'An Admin approves it in one tap; then the booking waits for payment and the renter gets the link to sign and pay.'}</Small>
        </View>
        <View testID="oc-ready"><Notice tone={missingList.length ? 'warn' : 'ok'}>{missingList.length ? `Missing: ${missingList.map((m) => m.short).join(', ')}` : 'Ready to send'}</Notice></View>
        {err ? <View testID="oc-error"><Notice tone="bad">{err}</Notice></View> : null}
        {passed ? <View testID="oc-pickup-passed"><Notice tone="bad">{PICKUP_PASSED}</Notice></View> : null}
        <Button label={pending ? 'Sending' : f.by_email || f.by_text ? `Send the offer${who ? ` to ${who}` : ''}` : 'Make the offer (not sent)'} busy={pending} disabled={passed} onPress={() => void send()} testID="oc-send" />
        {passed ? <Small>The pickup time has passed: choose a later pickup first</Small> : null}
        <Button label="Save without sending" variant="outline" disabled={pending} onPress={() => void send(true)} testID="oc-draft" />
        <View testID="oc-renter-view" style={{ marginTop: space.md }}>
          <Small style={{ fontWeight: '700' }}>The offer as the renter sees it</Small>
          <Card>
            <H3>Your offer for the {b?.vehicle?.name ?? car?.name ?? 'car'}</H3>
            <Small><Text style={{ fontWeight: '700' }}>This offer does not hold the car until you approve it.</Text> Once you approve, the car is booked for you; sign the agreement and {f.rental_pay === 'card' ? 'pay' : 'send your payment'} before pickup.</Small>
            {f.message.trim() ? <View><Small style={{ fontWeight: '700' }}>Message from our team</Small><Small>{f.message}</Small></View> : null}
            {b ? <>
              <Pair k="Pickup" v={`${when(b.pickup_at)}, ${ourPlace(b.pickup_place, p.ourAddr ?? null) ?? 'our location'}`} />
              <Pair k="Return" v={`${when(b.return_at)}, ${ourPlace(b.return_place, p.ourAddr ?? null) ?? 'our location'}`} />
              <Pair k="Deposit at pickup" v={usd(b.deposit_cents).replace(/\.00$/, '')} />
              {b.km_allowance_total ? <Pair k="Kilometres" v={`${b.km_allowance_total} km included, then ${usd(b.overage_cents_per_km)} per km`} /> : null}
              <Pair k="You pay by" v={RENTAL_PAY.find(([v]) => v === f.rental_pay)?.[1] ?? ''} />
              {renterLines.map((l) => <Pair key={l.id} k={lineLabel(l)} v={usd(l.amount_cents)} />)}
              <Pair k="HST" v={usd(b.hst_at_booking_cents)} />
              <Pair k="Total due at booking" v={usd(total)} strong />
            </> : null}
            <Small>Open for {f.hours} hours after it is sent.</Small>
          </Card>
        </View>
      </>, 'oc-step-send')}
    </View>
  );
};

// the sent text in the confirmation, as a body paragraph
const P2 = ({ children }: { children: React.ReactNode }) => <Text style={[type.body, { marginBottom: space.sm }]}>{children}</Text>;
