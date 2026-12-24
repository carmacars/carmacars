import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Button, Card, Chip, Field, Notice, Pair, Row, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { money } from '@/logic/format';
import type { ClientComp } from '../types';
import { Line, Msg, Section, Seg, Select, moneyCents, torontoInstant, useCall, useRun, type Res } from './parts';
import { CarList } from '../common/car-filter';

// Rates (REQ-842): the native counterparts of web/src/features/rates/* and admin/BulkRates.tsx. Rates are money: every
// value sent is built exactly as the website builds it (the helpers below are copies of rates/rates.ts, lead-time.ts and
// price-limits.ts, which import nothing).

// ---------------------------------------------------------------- rates/rates.ts (copy)
type RateKey = 'daily' | 'weekend' | 'weekly' | 'monthly';
const RATE_FIELDS: Array<{ key: RateKey; label: string; hint: string }> = [
  { key: 'daily', label: 'Daily rate (per day, Sunday to Thursday)', hint: 'Charged for each day that starts on a Sunday, Monday, Tuesday, Wednesday or Thursday. Needed to post the car.' },
  { key: 'weekend', label: 'Weekend rate (per day, Friday and Saturday)', hint: 'A price per day, not for the whole weekend: each day that starts on a Friday or Saturday. Friday 10 am to Sunday 10 am is 2 days at this rate. Empty: the daily rate.' },
  { key: 'weekly', label: 'Weekly rate (price for 7 days)', hint: 'Rentals of 7 to 29 days cost this for each 7 days, counted by the day. A 1 to 6 day rental never costs more. Empty: 6 days at the daily rate.' },
  { key: 'monthly', label: 'Monthly rate (price for 30 days)', hint: 'A 30-day rental costs this, and a 7 to 29 day rental never costs more. Empty: 22 days at the daily rate.' }
];
function toCents(v: string | undefined | null): number | string | undefined {
  const t = (v ?? '').trim();
  if (!t) return undefined;
  const n = t.replace(/[$,\s]/g, '');
  if (!/^-?\d+(\.\d{1,2})?$/.test(n)) return t;
  return Math.round(Number(n) * 100);
}
function toKm(v: string | undefined | null): number | string | undefined {
  const t = (v ?? '').trim().replace(/[,\s]/g, '');
  if (!t) return undefined;
  return /^-?\d+$/.test(t) ? Number(t) : t;
}
export function centsInput(c: unknown): string {
  if (c === null || c === undefined || c === '') return '';
  const n = Number(c);
  if (!Number.isFinite(n)) return '';
  return n % 100 === 0 ? String(n / 100) : (n / 100).toFixed(2);
}
export type RateValues = Record<string, string>;
export function ratePayload(v: RateValues, o: { delivery?: boolean } = {}): Record<string, unknown> {
  const p: Record<string, unknown> = {
    daily: toCents(v.daily), weekend: toCents(v.weekend), weekly: toCents(v.weekly), monthly: toCents(v.monthly),
    km_mode: v.km_mode === 'custom' ? 'custom' : 'default', deposit: toCents(v.deposit)
  };
  if (v.km_mode === 'custom') { p.km_per_day = toKm(v.km_per_day); p.overage = toCents(v.overage); }
  if (o.delivery) { p.delivery = toCents(v.delivery); p.pickup = toCents(v.pickup); }
  return p;
}
export const ratesEmpty = (v: RateValues) => !['daily', 'weekend', 'weekly', 'monthly'].some((k) => (v[k] ?? '').trim());
export type RateCheck = {
  ok: boolean; errors: Record<string, string>; messages: string[]; warnings: string[]; derived: string[];
  values: Record<string, number | string | boolean | null>; examples: Array<{ code: string; text: string }>; km_text: string | null;
  defaults: { km_per_day: number; overage_cents: number | null; overage_min_cents: number | null; overage_max_cents: number | null; deposit_cents: number | null;
    km_choices: number[]; deposit_tiers: Array<{ amount_cents: number; label: string }>;
    suggestion: { daily_cents: number; weekend_cents: number; weekly_cents: number; monthly_cents: number; text: string } | null; daily_default_cents?: number | null };
};
function rateValuesFrom(card: Record<string, unknown> | null | undefined): RateValues {
  if (!card) return { km_mode: 'default' };
  return {
    daily: centsInput(card.daily_rate_cents), weekend: centsInput(card.weekend_rate_cents), weekly: centsInput(card.weekly_rate_cents), monthly: centsInput(card.monthly_rate_cents),
    km_mode: card.km_uses_defaults ? 'default' : 'custom', km_per_day: card.km_allowance_per_day != null ? String(card.km_allowance_per_day) : '',
    overage: centsInput(card.overage_cents_per_km), deposit: centsInput(card.deposit_cents), delivery: centsInput(card.delivery_fee_cents), pickup: centsInput(card.pickup_fee_cents)
  };
}

// ---------------------------------------------------------------- rates/RateFields.tsx
export function RateFields({ v, set, context, prefix, delivery = false, optional = false, onCheck }: {
  v: RateValues; set: (k: string, value: string) => void; context: Record<string, unknown>; prefix: string; delivery?: boolean; optional?: boolean; onCheck?: (c: RateCheck | null) => void;
}) {
  const { fn } = useCall();
  const [chk, setChk] = useState<RateCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const key = JSON.stringify([ratePayload(v, { delivery }), context]);
  const empty = optional && ratesEmpty(v);
  useEffect(() => {
    if (empty) { setChk(null); onCheck?.(null); return; }
    const n = ++seq.current;
    setBusy(true);
    const t = setTimeout(async () => {
      const r = await fn<RateCheck>('rateCheck', { ...context, ...ratePayload(v, { delivery }) });
      if (n !== seq.current) return;
      setBusy(false);
      const c = r.ok ? r.data : null;
      setChk(c); onCheck?.(c);
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, empty]);
  // Add a car: the daily rate starts from the default once the car is known (a rate a person typed is never replaced)
  const auto = useRef<string | null>(null);
  const ctxKey = JSON.stringify(['class' in context ? context.class : null, 'make' in context ? context.make : null, 'model' in context ? context.model : null]);
  const vRef = useRef(v); vRef.current = v;
  useEffect(() => {
    if ('vehicle' in context) return;
    if ('make' in context && !context.make) return;
    const cur = vRef.current;
    if (!(ratesEmpty(cur) || (auto.current !== null && cur.daily === auto.current && !cur.weekend && !cur.weekly && !cur.monthly))) return;
    let live = true;
    void fn<RateCheck>('rateCheck', { ...context }).then((r) => {
      const c = r.ok ? r.data?.defaults?.daily_default_cents : null;
      const now = vRef.current;
      if (!live || !c || !(ratesEmpty(now) || now.daily === auto.current)) return;
      auto.current = centsInput(c);
      set('daily', auto.current);
    }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxKey]);
  const err = (k: string) => (empty ? undefined : chk?.errors?.[k]);
  const d = chk?.defaults;
  const input = (k: string, label: string, o: { hint?: string; placeholder?: string; numeric?: boolean } = {}) => (
    <Field key={k} label={label} value={v[k] ?? ''} placeholder={o.placeholder} keyboardType={o.numeric ? 'number-pad' : 'decimal-pad'} onChangeText={(x) => set(k, x)} error={err(k)} help={o.hint} testID={`${prefix}-${k}`} />);
  const derivedPh = (k: string) => { const val = chk?.values?.[k]; return chk && chk.derived?.includes(k) && typeof val === 'number' ? `Empty: ${money(val)}` : undefined; };
  const dailyCents = toCents(v.daily);
  const ovCents = typeof dailyCents === 'number' && dailyCents > 0 ? Math.round(dailyCents * 0.0075) : null;
  const sg = d?.suggestion;
  const picks = (vals: Array<[string, string]>, k: string) => vals.length ? <Wrap style={{ marginTop: -space.sm, marginBottom: space.md }}>{vals.map(([val, l]) => <Chip key={val} label={l} on={(v[k] ?? '') === val} onPress={() => set(k, val)} />)}</Wrap> : null;
  return (
    <View testID={`${prefix}-rates`}>
      {sg ? <View testID={`${prefix}-suggestion`}><Line>{sg.text}</Line>
        <Button label="Use these" variant="outline" testID={`${prefix}-use-suggestion`} onPress={() => { set('daily', centsInput(sg.daily_cents)); set('weekend', centsInput(sg.weekend_cents)); set('weekly', centsInput(sg.weekly_cents)); set('monthly', centsInput(sg.monthly_cents)); }} /></View> : null}
      {RATE_FIELDS.map((f) => input(f.key, `${f.label} ($)`, { hint: f.hint, placeholder: f.key === 'daily' ? undefined : derivedPh(f.key) }))}
      <View testID={`${prefix}-km`}>
        <Seg label="Kilometres included and the extra kilometre rate" value={v.km_mode === 'custom' ? 'custom' : 'default'} onChange={(k) => set('km_mode', k)}
          options={[['default', 'Use the defaults'], ['custom', 'Custom for this car']]} />
        {v.km_mode !== 'custom' && d ? <Line>Use the defaults: {d.km_per_day} km a day included, then {ovCents !== null ? moneyCents(ovCents) : '0.75% of the daily rate'} for each extra km</Line> : null}
        {v.km_mode === 'custom' ? <>
          {input('km_per_day', 'Kilometres included a day', { numeric: true, placeholder: d ? String(d.km_per_day) : undefined,
            hint: d?.km_choices?.length ? `Usual choices: ${d.km_choices.join(', ')} km a day. A rental includes this times its days.` : 'A rental includes this times its days.' })}
          {picks((d?.km_choices ?? []).map((k) => [String(k), `${k} km`]), 'km_per_day')}
          {input('overage', 'Extra kilometre rate ($ a km)', { placeholder: d?.overage_cents != null ? centsInput(d.overage_cents) : undefined,
            hint: d?.overage_min_cents != null || d?.overage_max_cents != null ? `For this class: ${moneyCents(d?.overage_min_cents ?? 0)} to ${moneyCents(d?.overage_max_cents ?? 0)} a km.` : 'Charged at return for each km over what is included.' })}
        </> : null}
        {chk?.km_text && !empty ? <Line muted>{chk.km_text}</Line> : null}
      </View>
      {input('deposit', 'Deposit ($, refundable, taken at pickup)', { placeholder: d?.deposit_cents != null && !v.deposit ? `Empty: ${money(d.deposit_cents)}` : undefined,
        hint: d?.deposit_tiers?.length ? `Tiers: ${d.deposit_tiers.map((t) => money(t.amount_cents)).join(', ')}, or any amount.` : undefined })}
      {picks((d?.deposit_tiers ?? []).map((t) => [centsInput(t.amount_cents), money(t.amount_cents)]), 'deposit')}
      {delivery ? input('delivery', 'Delivery fee ($, 0: not offered)') : null}
      {delivery ? input('pickup', 'Pickup fee ($, 0: not offered)') : null}
      {!empty ? <View accessibilityLiveRegion="polite" testID={`${prefix}-preview`}>
        {busy && !chk ? <Line muted>Checking the rates</Line> : null}
        {chk && chk.examples.length > 0 ? <View><Line bold>What renters pay (before tax)</Line>
          <View testID={`${prefix}-examples`}>{chk.examples.map((x) => <Line key={x.code}>{'•'} {x.text}</Line>)}</View></View> : null}
        {chk && chk.warnings.length > 0 ? <Notice tone="warn">{chk.warnings.join(' ')}</Notice> : null}
      </View> : null}
    </View>
  );
}

// ---------------------------------------------------------------- rates/RateCardForm.tsx
export const RateCardForm: ClientComp<{ vehicleId: string; card: Record<string, unknown> | null; refresh: string[]; testId?: string }> = ({ p: { vehicleId, card, refresh, testId = 'rate-form' }, ctx }) => {
  const { fn } = useCall();
  const [v, setV] = useState(() => rateValuesFrom(card));
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [chk, setChk] = useState<RateCheck | null>(null);
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const set = (k: string, value: string) => { setV((x) => ({ ...x, [k]: value })); setMsg(null); };
  const submit = () => run(async () => {
    setMsg(null);
    if (chk && !chk.ok) { setMsg({ ok: false, text: `Check the highlighted fields: ${chk.messages.join(' ')}` }); return; }
    // the website's "Effective from" is a Toronto date and time; empty is now
    const r = await fn('rateSave', { p: { vehicle: vehicleId, ...ratePayload(v, { delivery: true }), effective_from: day ? torontoInstant(day, time || '00:00') : undefined }, refresh });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: 'New rates saved.' });
    ctx.reload();
  });
  return (
    <View testID={`${testId}-form`}>
      {!card ? <Notice>No rates yet. Type the daily rate (the others can follow from it) and keep the default kilometres, or set your own. Everything saves together.</Notice> : null}
      <RateFields v={v} set={set} context={{ vehicle: vehicleId }} prefix={testId} delivery onCheck={setChk} />
      <Text style={[type.label, { marginBottom: space.xs }]}>Effective from (empty: now)</Text>
      <Row style={{ alignItems: 'flex-end' }}>
        <WhenField label="Day" mode="date" value={day} onChange={setDay} testID={`${testId}-from`} />
        <WhenField label="Time" mode="time" value={time} onChange={setTime} />
      </Row>
      {day ? <Button label="Clear" variant="ghost" onPress={() => { setDay(''); setTime(''); }} /> : null}
      <Msg r={msg} />
      <Button label={pending ? 'Saving' : 'Save the rates'} busy={pending} onPress={submit} testID={`${testId}-submit`} />
    </View>
  );
};

// ---------------------------------------------------------------- rates/LeadTimeEditor.tsx (CarLeadTime)
interface Tier { from_hours: number; bps: number }
interface TierRow { from: string; pct: string }
const DEFAULT_TIERS: Tier[] = [{ from_hours: 0, bps: 1500 }, { from_hours: 12, bps: 1000 }, { from_hours: 48, bps: 0 }, { from_hours: 336, bps: -500 }];
const MAX_TIERS = 8;
const MINUS = '−';
const EXAMPLE_CENTS = 50000;
function hoursText(h: number): string { if (h >= 72 && h % 24 === 0) return `${h / 24} days`; return h === 1 ? '1 hour' : `${h} hours`; }
function tierRange(from: number, next: number | null): string {
  if (next === null) return from === 0 ? 'Any time' : `${hoursText(from)} or more`;
  if (from === 0) return `Under ${hoursText(next)}`;
  if (from >= 48 && from % 24 === 0 && next % 24 === 0) { const a = from / 24, b = next / 24 - 1; return a === b ? `${a} days` : `${a} to ${b} days`; }
  return `${from} to ${next} hours`;
}
function pctText(bps: number): string {
  const x = Math.abs(bps) / 100;
  const n = Number.isInteger(x) ? String(x) : String(Math.round(x * 100) / 100);
  return bps > 0 ? `+${n}%` : bps < 0 ? `${MINUS}${n}%` : '0%';
}
const toRows = (t: Tier[] | null | undefined): TierRow[] => (t && t.length ? t : DEFAULT_TIERS).map((x) => ({ from: String(x.from_hours), pct: String(x.bps / 100) }));
const num = (x: string) => x.trim().replace(MINUS, '-').replace(/^\+/, '');
function toTiers(rows: TierRow[]): { tiers: Tier[] } | { error: string } {
  if (!rows.length) return { error: 'Keep at least one tier.' };
  if (rows.length > MAX_TIERS) return { error: `At most ${MAX_TIERS} tiers.` };
  const out: Tier[] = [];
  for (const [i, r] of rows.entries()) {
    const f = num(r.from), p = num(r.pct);
    if (!/^\d+$/.test(f)) return { error: `Tier ${i + 1}: enter the hours before pickup as a whole number.` };
    if (!/^-?\d+(\.\d{1,2})?$/.test(p)) return { error: `Tier ${i + 1}: enter the percentage, for example 10 or -5.` };
    const from_hours = Number(f), bps = Math.round(Number(p) * 100);
    if (i === 0 && from_hours !== 0) return { error: 'The first tier starts at 0 hours (a pickup that is close).' };
    if (i > 0 && from_hours <= out[i - 1]!.from_hours) return { error: `Tier ${i + 1}: start later than the tier above it.` };
    if (from_hours > 8784) return { error: `Tier ${i + 1}: at most 8,784 hours (a year) before pickup.` };
    if (bps < -5000 || bps > 5000) return { error: `Tier ${i + 1}: between -50% and +50%.` };
    out.push({ from_hours, bps });
  }
  return { tiers: out };
}
function TierTable({ rows, setRows, disabled }: { rows: TierRow[]; setRows: (f: (r: TierRow[]) => TierRow[]) => void; disabled?: boolean }) {
  const parsed = toTiers(rows);
  const tiers = 'tiers' in parsed ? parsed.tiers : null;
  const set = (i: number, k: keyof TierRow, val: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: val } : r)));
  return (
    <View>
      {rows.map((r, i) => {
        const t = tiers?.[i];
        const amt = t ? Math.round((EXAMPLE_CENTS * t.bps) / 10000) : null;
        return (
          <View key={i} style={s.tier} testID={`lt-tier-${i}`}>
            <Text style={[type.label, { fontSize: 15 }]}>Pickup is: {t ? tierRange(t.from_hours, tiers?.[i + 1]?.from_hours ?? null) : 'Check this row'}</Text>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}><Field label={`Tier ${i + 1}: from (hours before)`} keyboardType="number-pad" value={r.from} editable={!(disabled || i === 0)} onChangeText={(x) => set(i, 'from', x)}
                help="How many hours before pickup this tier starts. The first tier starts at 0 hours; each next tier starts later. A booking uses the tier its notice falls in." /></View>
              <View style={{ flex: 1 }}><Field label={`Tier ${i + 1}: adjustment (%)`} keyboardType="numbers-and-punctuation" value={r.pct} editable={!disabled} onChangeText={(x) => set(i, 'pct', x)}
                help="The change to the rental charge for this tier, in percent. Positive adds a premium for short notice, negative takes a little off for booking ahead." /></View>
            </Row>
            {t ? <Pair k={`On a ${money(EXAMPLE_CENTS)} rental`} v={t.bps === 0 ? 'No change' : `${t.bps > 0 ? '+' : MINUS}${moneyCents(Math.abs(amt!))} (${pctText(t.bps)})`} /> : null}
            {i > 0 && !disabled ? <Button label="Remove" variant="outline" onPress={() => setRows((x) => x.filter((_, j) => j !== i))} /> : null}
          </View>);
      })}
      {!disabled && rows.length < MAX_TIERS ? <Button label="Add a tier" variant="outline" testID="lt-add" onPress={() => setRows((x) => [...x, { from: String((Number(x[x.length - 1]?.from) || 0) + 24 * 7), pct: '0' }])} /> : null}
    </View>
  );
}
export const CarLeadTime: ClientComp<{ vehicleId: string; mode: 'program' | 'off' | 'own'; tiers: Tier[] | null; programTiers: Tier[]; programOn: boolean }> = ({ p: { vehicleId, mode, tiers, programTiers, programOn }, ctx }) => {
  const { act } = useCall();
  const [m, setM] = useState(mode);
  const [rows, setRows] = useState<TierRow[]>(() => toRows(tiers ?? programTiers));
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const shown = m === 'own' ? rows : toRows(programTiers);
  const save = () => {
    const p = m === 'own' ? toTiers(rows) : { tiers: null };
    if ('error' in p) { setMsg({ ok: false, text: p.error }); return; }
    run(async () => {
      const r = await act('admin', 'vehicle_lead_time', { vehicle_id: vehicleId, mode: m, tiers: p.tiers });
      setMsg(r.ok ? { ok: true, text: 'Saved. New quotes for this car use it.' } : { ok: false, text: r.message });
      if (r.ok) ctx.reload();
    });
  };
  return (
    <View testID="car-lead-time">
      <Seg label="Lead-time pricing for this car" value={m} onChange={setM} options={[['program', 'Program settings'], ['off', 'Off for this car'], ['own', 'Its own tiers']]} />
      {m === 'off' ? <Line>This car&apos;s rental charge is never adjusted for short notice or booking ahead.</Line>
        : <>{m === 'program' ? <Line muted>{programOn ? 'The tiers in Program settings, shown here as they are now.' : 'Lead-time pricing is off in Program settings: no car is adjusted.'}</Line> : null}
          <TierTable rows={shown} setRows={setRows} disabled={m !== 'own'} /></>}
      <Msg r={msg} />
      <Button label={pending ? 'Saving' : 'Save'} busy={pending} onPress={save} testID="car-lt-save" />
    </View>
  );
};

// ---------------------------------------------------------------- rates/PriceLimits.tsx
type Limits = { min_daily_cents: number | null; max_daily_cents: number | null };
const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace(/\.00$/, ''));
function limitCents(v: string): number | null | undefined {
  const t = v.replace(/[$,\s]/g, '');
  if (t === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return undefined;
  const c = Math.round(Number(t) * 100);
  return c > 0 ? c : undefined;
}
function limitsText(l: Limits): string {
  const a = l.min_daily_cents, b = l.max_daily_cents;
  if (a !== null && b !== null) return `${money(a)} to ${money(b)} a day`;
  if (a !== null) return `at least ${money(a)} a day`;
  if (b !== null) return `at most ${money(b)} a day`;
  return 'no limits';
}
export const PriceLimitsForm: ClientComp<{ who: 'owner' | 'admin'; scope: 'owner' | 'car'; vehicleId?: string; ownerId?: string; min: number | null; max: number | null; inherited?: Limits | null; testId?: string }> = ({ p, ctx }) => {
  const { who, scope, vehicleId, ownerId, min, max, inherited, testId } = p;
  const { act, fn } = useCall();
  const [lo, setLo] = useState(dollars(min));
  const [hi, setHi] = useState(dollars(max));
  const [msg, setMsg] = useState<Res>(null);
  const { pending, run } = useRun();
  const save = () => {
    const a = limitCents(lo), b = limitCents(hi);
    if (a === undefined || b === undefined) { setMsg({ ok: false, text: 'Type an amount in dollars, or leave it empty for no limit.' }); return; }
    if (a !== null && b !== null && a > b) { setMsg({ ok: false, text: 'The minimum is above the maximum.' }); return; }
    run(async () => {
      const body = { scope, vehicle_id: vehicleId ?? null, owner_id: ownerId ?? null, min_daily_cents: a, max_daily_cents: b };
      const r = who === 'admin' ? await act('admin', 'price_limits', body) : await fn('saveOwnerPriceLimits', body);
      setMsg(r.ok ? { ok: true, text: 'Saved. New quotes and offers use it.' } : { ok: false, text: r.message });
      if (r.ok) ctx.reload();
    });
  };
  const from = scope === 'car' && inherited ? limitsText(inherited) : null;
  return (
    <View testID={testId ?? `price-limits-${scope}`} accessibilityLabel={scope === 'car' ? 'Price limits for this car' : 'Price limits for every car'}>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}><Field label="Minimum a day ($)" keyboardType="decimal-pad" value={lo} onChangeText={setLo} placeholder="No minimum" testID="pl-min" /></View>
        <View style={{ flex: 1 }}><Field label="Maximum a day ($)" keyboardType="decimal-pad" value={hi} onChangeText={setHi} placeholder="No maximum" testID="pl-max" /></View>
      </Row>
      {from ? <Line muted>Empty here: {who === 'owner' ? 'your' : 'the owner’s'} limits for every car apply ({from}).</Line> : null}
      <Line muted>The rental after lead-time pricing, promo codes and discounts, divided by the days, stays between these. Fees, add-ons and tax are not counted. Empty is no limit.{who === 'admin' ? ' Allow a price outside them on one booking: the review screen, More options.' : ''}</Line>
      <Msg r={msg} />
      <Button label={pending ? 'Saving' : 'Save price limits'} busy={pending} onPress={save} testID="pl-save" />
    </View>
  );
};
export const PriceLimitsView: ClientComp<{ limits: Limits & { min_from?: string | null; max_from?: string | null } }> = ({ p: { limits } }) => {
  const src = (x: string | null | undefined) => (x === 'car' ? 'this car' : x === 'owner' ? 'the owner, every car' : '');
  return (
    <View testID="price-limits-view">
      <Pair k="Minimum a day" v={limits.min_daily_cents !== null ? `${money(limits.min_daily_cents)} (${src(limits.min_from)})` : 'No minimum'} />
      <Pair k="Maximum a day" v={limits.max_daily_cents !== null ? `${money(limits.max_daily_cents)} (${src(limits.max_from)})` : 'No maximum'} />
    </View>
  );
};

// ---------------------------------------------------------------- admin/BulkRates.tsx
type BulkRow = { vehicle_id: string; fleet_number: string | null; vehicle_label: string; old_daily_cents: number | null; new_daily_cents: number | null; old_weekly_cents: number | null; new_weekly_cents: number | null;
  old_monthly_cents: number | null; new_monthly_cents: number | null; will_change: boolean; note: string | null };
export const BulkRates: ClientComp<{ classes: Array<{ code: string; label: string }>; owners: Array<{ id: string; legal_name: string }> }> = ({ p: { classes, owners } }) => {
  const { act } = useCall();
  const [f, setF] = useState({ class: '', owner_id: '', management_mode: '', percent: '', add: '', round: '1', fields: ['daily', 'weekend', 'weekly', 'monthly'] });
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const { pending, run } = useRun();
  // exactly the website's body: percent in basis points, the amount and the rounding in cents
  const body = () => ({ filter: Object.fromEntries(Object.entries({ class: f.class, owner_id: f.owner_id, management_mode: f.management_mode }).filter(([, x]) => x)),
    change: { percent_bps: f.percent ? Math.round(Number(f.percent) * 100) : 0, add_cents: f.add ? Math.round(Number(f.add) * 100) : 0, round_to_cents: Math.max(1, Math.round(Number(f.round || '0.01') * 100)), fields: f.fields } });
  const go = (apply: boolean) => run(async () => {
    setMsg(null);
    if (!apply) { const r = await act<BulkRow[]>('preview', 'bulk_rate_preview', body()); if (r.ok) setRows(r.data); else setMsg(r.message); return; }
    const r = await act<{ changed: number }>('admin', 'bulk_rate_apply', body());
    setMsg(r.ok ? `${r.data.changed} cars have new rates from now. Existing bookings keep theirs.` : r.message); if (r.ok) setRows(null);
  });
  const changing = rows?.filter((r) => r.will_change).length ?? 0;
  return (
    <View>
      <Card>
        <Select label="Class" value={f.class} none="Any" options={classes.map((c) => [c.code, c.label] as const)} onChange={(x) => setF({ ...f, class: x })} />
        <Select label="Owner" value={f.owner_id} none="Any" options={owners.map((o) => [o.id, o.legal_name] as const)} onChange={(x) => setF({ ...f, owner_id: x })} />
        <Select label="Mode" value={f.management_mode} none="Any" options={[['managed', 'Managed'], ['turo_only', 'Turo-Only']]} onChange={(x) => setF({ ...f, management_mode: x })} />
        <Field label="Change by (%)" keyboardType="numbers-and-punctuation" value={f.percent} onChangeText={(x) => setF({ ...f, percent: x })} placeholder="5 or -10" />
        <Field label="Or add ($)" keyboardType="numbers-and-punctuation" value={f.add} onChangeText={(x) => setF({ ...f, add: x })} />
        <Field label="Round to ($)" keyboardType="decimal-pad" value={f.round} onChangeText={(x) => setF({ ...f, round: x })} />
        <Text style={[type.label, { marginBottom: space.xs }]}>Rates to change</Text>
        <Wrap style={{ marginBottom: space.md }}>{['daily', 'weekend', 'weekly', 'monthly'].map((x) => <Chip key={x} label={x} on={f.fields.includes(x)} onPress={() => setF({ ...f, fields: f.fields.includes(x) ? f.fields.filter((y) => y !== x) : [...f.fields, x] })} />)}</Wrap>
        <Button label="Preview" variant="outline" disabled={pending} onPress={() => go(false)} />
        {rows ? <Button label={`Apply to ${changing} cars`} disabled={pending || !changing} hint={!changing ? 'Change a rate first: nothing would change yet' : undefined} onPress={() => go(true)} /> : null}
        {msg ? <Notice>{msg}</Notice> : null}
      </Card>
      {rows ? <Section title="Preview">
        {<CarList rows={rows}>{(r) => (
          <View key={r.vehicle_id} style={s.tier}>
            <Text style={[type.label, { fontSize: 15 }]}>{r.fleet_number} {r.vehicle_label}{r.will_change ? '' : ' (skipped)'}</Text>
            {(['daily', 'weekly', 'monthly'] as const).map((k) => (
              <Text key={k} style={type.small}>{k[0]!.toUpperCase() + k.slice(1)}: {money(r[`old_${k}_cents`])} to <Text style={{ fontFamily: font.semi, color: color.ink }}>{money(r[`new_${k}_cents`])}</Text></Text>))}
            {r.note ? <Line muted>{r.note}</Line> : null}
          </View>)}</CarList>}
      </Section> : null}
    </View>
  );
};

const s = StyleSheet.create({
  tier: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.sm, marginTop: space.sm }
});
