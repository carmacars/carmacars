// Mirrors web/src/features/rates/LeadTimeEditor.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Check, Field, Pair, Small } from '@/ui/kit';
import { money, Pick, say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

interface Tier { from_hours: number; bps: number }
interface TierRow { from: string; pct: string }
const DEFAULT_TIERS: Tier[] = [{ from_hours: 0, bps: 1500 }, { from_hours: 12, bps: 1000 }, { from_hours: 48, bps: 0 }, { from_hours: 336, bps: -500 }];
const MAX_TIERS = 8;
const EXAMPLE_CENTS = 50000;
// the website's lead-time helpers (features/rates/lead-time.ts)
const hoursText = (h: number) => (h >= 72 && h % 24 === 0 ? `${h / 24} days` : h === 1 ? '1 hour' : `${h} hours`);
function tierRange(from: number, next: number | null): string {
  if (next === null) return from === 0 ? 'Any time' : `${hoursText(from)} or more`;
  if (from === 0) return `Under ${hoursText(next)}`;
  if (from >= 48 && from % 24 === 0 && next % 24 === 0) { const a = from / 24, b = next / 24 - 1; return a === b ? `${a} days` : `${a} to ${b} days`; }
  return `${from} to ${next} hours`;
}
function pctText(bps: number): string {
  const v = Math.abs(bps) / 100; const n = Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100);
  return bps > 0 ? `+${n}%` : bps < 0 ? `−${n}%` : '0%';
}
const toRows = (t: Tier[] | null | undefined): TierRow[] => (t && t.length ? t : DEFAULT_TIERS).map((x) => ({ from: String(x.from_hours), pct: String(x.bps / 100) }));
const clean = (s: string) => s.trim().replace('−', '-').replace(/^\+/, '');
function toTiers(rows: TierRow[]): { tiers: Tier[] } | { error: string } {
  if (!rows.length) return { error: 'Keep at least one tier.' };
  if (rows.length > MAX_TIERS) return { error: `At most ${MAX_TIERS} tiers.` };
  const out: Tier[] = [];
  for (const [i, r] of rows.entries()) {
    const f = clean(r.from), p = clean(r.pct);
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
  const set = (i: number, k: keyof TierRow, v: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <View>
      {rows.map((r, i) => {
        const t = tiers?.[i];
        const amt = t ? Math.round((EXAMPLE_CENTS * t.bps) / 10000) : null;
        return (
          <Card key={i} testID={`lt-tier-${i}`}>
            <Pair k="Pickup is" v={t ? tierRange(t.from_hours, tiers?.[i + 1]?.from_hours ?? null) : 'Check this row'} strong />
            <Field label={`Tier ${i + 1}: From (hours before)`} help="How many hours before pickup this tier starts. The first tier starts at 0 hours; each next tier starts later. A booking uses the tier its notice falls in." keyboardType="number-pad" value={r.from} editable={!(disabled || i === 0)} onChangeText={(v) => set(i, 'from', v)} />
            <Field label={`Tier ${i + 1}: Adjustment (%)`} help="The change to the rental charge for this tier, in percent. Positive adds a premium for short notice, negative takes a little off for booking ahead." keyboardType="numbers-and-punctuation" value={r.pct} editable={!disabled} onChangeText={(v) => set(i, 'pct', v)} />
            <Pair k={`On a ${money(EXAMPLE_CENTS)} rental`} v={t ? (t.bps === 0 ? 'No change' : `${t.bps > 0 ? '+' : '−'}${money(Math.abs(amt!))} (${pctText(t.bps)})`) : ''} />
            {i > 0 && !disabled ? <Button label="Remove" variant="ghost" onPress={() => setRows((x) => x.filter((_, j) => j !== i))} /> : null}
          </Card>
        );
      })}
      {!disabled && rows.length < MAX_TIERS ? <Button label="Add a tier" variant="outline" testID="lt-add" onPress={() => setRows((x) => [...x, { from: String((Number(x[x.length - 1]?.from) || 0) + 24 * 7), pct: '0' }])} /> : null}
    </View>
  );
}

export const LeadTimeSettings: ClientComp<{ enabled: boolean; insurer: boolean; tiers: Tier[] }> = ({ p, ctx }) => {
  const { busy, call } = useCall();
  const [on, setOn] = useState(p.enabled);
  const [ins, setIns] = useState(p.insurer);
  const [rows, setRows] = useState<TierRow[]>(() => toRows(p.tiers));
  const [msg, setMsg] = useState<Say>(null);
  const save = async () => {
    const t = toTiers(rows);
    if ('error' in t) { setMsg({ ok: false, text: t.error }); return; }
    const r = await call('save', 'program_settings', { lead_time_enabled: on, lead_time_insurer: ins, lead_time_tiers: t.tiers }, { key: 'current' });
    setMsg(say(r, 'Saved. New quotes and requests use it; bookings already made keep theirs.'));
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="lead-time-settings">
      <Check label={`Lead-time pricing is ${on ? 'on' : 'off'}. A premium for short notice, a little off for booking ahead`} on={on} onChange={setOn} testID="lt-on" />
      <Small>{'A percentage of the rental charge only, before tax: never the fees, the deposit or add-ons. It is worked out when the quote is made and locked on the request, so the offer and the payment keep it. The car page and the cars list show it once dates are chosen; "From $X a day" stays at the base rate.'}</Small>
      <View style={{ height: 8 }} />
      <TierTable rows={rows} setRows={setRows} disabled={!on} />
      <Check label="Also adjust bookings billed to an insurer. Off: an insurer pays its own rate, never a short-notice premium" on={ins} onChange={(v) => { if (on) setIns(v); }} testID="lt-insurer" />
      <Small>Staff can change it on a booking (More options on the review screen) and a price typed by hand replaces it. A car can turn it off or have its own tiers: Vehicles, the car, Rates.</Small>
      <Button label={busy ? 'Saving' : 'Save lead-time pricing'} busy={busy} onPress={() => void save()} testID="lt-save" />
      <Status s={msg} />
    </View>
  );
};

export const CarLeadTime: ClientComp<{ vehicleId: string; mode: 'program' | 'off' | 'own'; tiers: Tier[] | null; programTiers: Tier[]; programOn: boolean }> = ({ p, ctx }) => {
  const { busy, call } = useCall();
  const [m, setM] = useState(p.mode);
  const [rows, setRows] = useState<TierRow[]>(() => toRows(p.tiers ?? p.programTiers));
  const [msg, setMsg] = useState<Say>(null);
  const shown = m === 'own' ? rows : toRows(p.programTiers);
  const save = async () => {
    const t = m === 'own' ? toTiers(rows) : { tiers: null };
    if ('error' in t) { setMsg({ ok: false, text: t.error }); return; }
    const r = await call('admin', 'vehicle_lead_time', { vehicle_id: p.vehicleId, mode: m, tiers: t.tiers });
    setMsg(say(r, 'Saved. New quotes for this car use it.'));
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="car-lead-time">
      <Pick label="Lead-time pricing for this car" value={m} options={[['program', 'Program settings'], ['off', 'Off for this car'], ['own', 'Its own tiers']]} onChange={setM} testID="car-lt" />
      {m === 'off' ? <Small>{"This car's rental charge is never adjusted for short notice or booking ahead."}</Small>
        : <View>{m === 'program' ? <Small>{p.programOn ? 'The tiers in Program settings, shown here as they are now.' : 'Lead-time pricing is off in Program settings: no car is adjusted.'}</Small> : null}
          <TierTable rows={shown} setRows={setRows} disabled={m !== 'own'} /></View>}
      <Button label={busy ? 'Saving' : 'Save'} busy={busy} onPress={() => void save()} testID="car-lt-save" />
      <Status s={msg} />
    </View>
  );
};
