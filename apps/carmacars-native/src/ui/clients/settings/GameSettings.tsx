// Mirrors web/src/features/games/GameSettings.tsx
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Field, H2, H3, Notice, Small } from '@/ui/kit';
import { isNum as num, Pick, say, Status, useCall, type Say } from './_ui';
import type { ClientComp } from '../types';

interface Prize { key: string; percent_bps?: number; amount_cents?: number; free_days?: number; min_days?: number; max_cents?: number; replay?: boolean; weight: number }
interface Basis { source: 'bookings' | 'rates'; bookings: number; charge_cents: number; days: number }
type Kind = 'percent' | 'amount' | 'days' | 'replay';
type Row = { kind: Kind; value: string; min_days: string; cap: string; weight: string };
const GAMES: Array<[string, string]> = [['wheel', 'Spin the wheel'], ['scratch', 'Scratch to reveal'], ['blackjack', 'Quick blackjack'], ['cups', 'Cup shuffle'], ['plinko', 'Plinko'], ['pack', 'Card pack'],
  ['coin', 'Coin flip'], ['dice', 'Dice roll'], ['slots', 'Slot machine'], ['drop', 'Prize drop'], ['mystery', 'Mystery box'], ['pump', 'Gas pump (skill: wins only on $100.00)'], ['jar', 'Cookie jar']];
const dollars = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
// the website's prizeCost and expectedCost (features/games/rules.ts)
function prizeCost(p: Prize, basis: { charge_cents: number; days: number }, defaultCap: number | null): number {
  const { charge_cents: c, days } = basis;
  if (p.replay || c <= 0 || days <= 0) return 0;
  if (p.min_days && days < p.min_days) return 0;
  const cap = p.amount_cents ? null : (p.max_cents ?? defaultCap);
  const raw = p.percent_bps ? Math.round((c * p.percent_bps) / 10000) : p.free_days ? Math.round((c * Math.min(p.free_days, days)) / days) : (p.amount_cents ?? 0);
  return Math.min(raw, c, cap ?? c);
}
function expectedCost(prizes: Prize[], basis: { charge_cents: number; days: number }, defaultCap: number | null): number {
  const real = prizes.filter((p) => !p.replay);
  const total = real.reduce((a, p) => a + (p.weight > 0 ? p.weight : 0), 0);
  if (total <= 0) return 0;
  return real.reduce((a, p) => a + (p.weight > 0 ? (p.weight / total) * prizeCost(p, basis, defaultCap) : 0), 0);
}
const toRow = (p: Prize): Row => (p.replay ? { kind: 'replay', value: '', min_days: '', cap: '', weight: String(p.weight) } : {
  kind: p.percent_bps ? 'percent' : p.free_days ? 'days' : 'amount',
  value: String(p.percent_bps ? p.percent_bps / 100 : p.free_days ? p.free_days : (p.amount_cents ?? 0) / 100),
  min_days: p.min_days ? String(p.min_days) : '', cap: p.max_cents ? String(p.max_cents / 100) : '', weight: String(p.weight)
});
function toPrize(r: Row, i: number, rows: Row[]): Prize | null {
  if (r.kind === 'replay') return num(r.weight) ? { key: 'replay', replay: true, weight: Number(r.weight) } : null;
  if (!num(r.value) || !num(r.weight)) return null;
  const v = Number(r.value);
  const base = r.kind === 'percent' ? `pct${String(v).replace('.', '_')}` : r.kind === 'days' ? `day${v}` : `amt${String(v).replace('.', '_')}`;
  const dup = rows.findIndex((x, j) => j < i && x.kind === r.kind && Number(x.value) === v) >= 0;
  return { key: dup ? `${base}_${i}` : base,
    ...(r.kind === 'percent' ? { percent_bps: Math.round(v * 100) } : r.kind === 'days' ? { free_days: Math.round(v) } : { amount_cents: Math.round(v * 100) }),
    ...(r.min_days ? { min_days: Number(r.min_days) } : {}), ...(r.cap && r.kind !== 'amount' && num(r.cap) ? { max_cents: Math.round(Number(r.cap) * 100) } : {}),
    weight: Number(r.weight) };
}

export const GameSettings: ClientComp<{ prizes: Prize[]; weights: Record<string, number>; cap: number | null; basis: Basis | null }> = ({ p, ctx }) => {
  const { cap, basis } = p;
  const { busy, call } = useCall();
  const [rows, setRows] = useState<Row[]>(() => p.prizes.map(toRow));
  const [w, setW] = useState<Record<string, string>>(() => Object.fromEntries(GAMES.map(([k]) => [k, String(p.weights[k] ?? 0)])));
  const [msg, setMsg] = useState<Say>(null);
  const total = rows.reduce((s, r) => s + (num(r.weight) ? Number(r.weight) : 0), 0);
  const set = (i: number, k: keyof Row, v: string) => setRows((x) => x.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const live = rows.map((r, i) => toPrize(r, i, rows)).filter((x): x is Prize => x !== null);
  const cost = basis ? expectedCost(live, basis, cap) : null;
  const bad = (text: string) => { setMsg({ ok: false, text }); };
  const save = async () => {
    if (!rows.length) return bad('Keep at least one prize.');
    if (rows.filter((r) => r.kind === 'replay').length > 1) return bad('Keep one Play again prize at most.');
    if (!rows.some((r) => r.kind !== 'replay')) return bad('Keep at least one discount: the second game of Play again draws from them.');
    for (const [i, r] of rows.entries()) {
      if (r.kind === 'replay') { if (!num(r.weight) || Number(r.weight) <= 0) return bad(`Prize ${i + 1}: the chance must be above 0.`); continue; }
      const what = r.kind === 'percent' ? 'percentage' : r.kind === 'days' ? 'number of free days' : 'amount';
      if (!num(r.value) || Number(r.value) <= 0) return bad(`Prize ${i + 1}: enter the ${what}.`);
      if (r.kind === 'percent' && Number(r.value) > 50) return bad(`Prize ${i + 1}: at most 50% off.`);
      if (r.kind === 'days' && (!/^\d+$/.test(r.value.trim()) || Number(r.value) > 7)) return bad(`Prize ${i + 1}: free days from 1 to 7.`);
      if (r.kind === 'days' && !(Number(r.min_days) > Number(r.value))) return bad(`Prize ${i + 1}: free days need a minimum rental longer than the free days.`);
      if (!num(r.weight) || Number(r.weight) <= 0) return bad(`Prize ${i + 1}: the chance must be above 0.`);
      if (r.min_days && (!/^\d+$/.test(r.min_days) || Number(r.min_days) < 1 || Number(r.min_days) > 30)) return bad(`Prize ${i + 1}: minimum days from 1 to 30, or empty.`);
      if (r.cap && r.kind !== 'amount' && (!num(r.cap) || Number(r.cap) < 1 || Number(r.cap) > 1000)) return bad(`Prize ${i + 1}: a cap from $1 to $1,000, or empty.`);
    }
    if (!Object.values(w).some((v) => num(v) && Number(v) > 0)) return bad('Keep at least one game on.');
    const game_prizes = rows.map((r, i) => toPrize(r, i, rows)!);
    const game_weights = Object.fromEntries(GAMES.map(([k]) => [k, num(w[k] ?? '') ? Number(w[k]) : 0]));
    const r = await call('save', 'program_settings', { game_prizes, game_weights }, { key: 'current' });
    setMsg(say(r, 'Saved. New games use these prizes; codes already sent keep theirs.'));
    if (r.ok) ctx.reload();
  };
  return (
    <View testID="game-settings">
      <H2>Prizes</H2>
      <Small>{`Every play wins one prize, except the gas pump: a game of skill that wins only when the player stops the meter on exactly $100.00 (simulated: about 2 to 4 plays in 100 for a casual player, about 16 for a practised one). The chance is a weight: with 54, 25, 15, 4, 1, 0.6, 0.3 and 0.1 the first prize comes up 54 times in 100. Play again is another go: a second game, always a different one, whose prize is drawn from the other prizes, so it always ends in a code (one replay at a time). A prize with a minimum length applies only to rentals that long; a cap is the most it takes off one booking (empty: the games' cap${cap ? ` of ${dollars(cap)}` : ''} for a percentage or free days). A free day is the booking's average day of the rental charge. Prizes with a chance of 1 in 100 or less get a bigger celebration. The game's short terms list the prizes and say the chances differ.`}</Small>
      <View style={{ height: 12 }} />
      {rows.map((r, i) => {
        const pr = toPrize(r, i, rows);
        const replay = r.kind === 'replay';
        return (
          <Card key={i}>
            <H3>{`Prize ${i + 1}`}</H3>
            <Pick label={`Prize ${i + 1} kind`} value={r.kind} options={[['percent', 'Percent off'], ['amount', 'Dollars off'], ['days', 'Free days'], ['replay', 'Play again (another go)']]} onChange={(v) => set(i, 'kind', v)} />
            <Field label="Off" keyboardType="decimal-pad" value={replay ? '' : r.value} editable={!replay} placeholder={replay ? 'a second game' : undefined} onChangeText={(v) => set(i, 'value', v)} />
            <Field label="Minimum days" keyboardType="number-pad" value={replay ? '' : r.min_days} editable={!replay} placeholder={replay ? '' : 'any'} onChangeText={(v) => set(i, 'min_days', v)} />
            <Field label="Cap ($)" keyboardType="decimal-pad" value={r.kind === 'amount' || replay ? '' : r.cap} editable={!(r.kind === 'amount' || replay)}
              placeholder={r.kind === 'amount' ? 'its amount' : replay ? '' : cap ? String(cap / 100) : 'none'} onChangeText={(v) => set(i, 'cap', v)} />
            <Field label="Chance" keyboardType="decimal-pad" value={r.weight} onChangeText={(v) => set(i, 'weight', v)} help={total > 0 && num(r.weight) ? `${Math.round((Number(r.weight) / total) * 1000) / 10}%` : undefined} />
            <Small>{`On the average booking: ${pr?.replay ? 'a second game' : basis && pr ? dollars(prizeCost(pr, basis, cap)) : ''}`}</Small>
            <Button label="Remove" variant="outline" onPress={() => setRows((x) => x.filter((_, j) => j !== i))} />
          </Card>
        );
      })}
      {rows.length < 8 ? <Button label="Add a prize" variant="outline" onPress={() => setRows((x) => [...x, { kind: 'percent', value: '5', min_days: '', cap: '', weight: '1' }])} /> : null}
      {basis && cost !== null ? <View testID="game-expected-cost"><Notice><Small>{`Expected cost per claimed code: ${dollars(Math.round(cost))} on the average booking (${dollars(basis.charge_cents)} rental charge, ${basis.days} days${basis.source === 'bookings' ? `, from ${basis.bookings} bookings of the last 180 days` : ", from the cars' daily rates for 4 days until there are 5 bookings"}). A code costs nothing until it is used on a booking.`}</Small></Notice></View> : null}
      <H2>Games</H2>
      <Small>Each visitor gets a game at random, then one they have not seen each time it comes back. Equal numbers give equal chances; 0 turns a game off.</Small>
      <View style={{ height: 12 }} />
      {GAMES.map(([k, l]) => <Field key={k} label={l} keyboardType="decimal-pad" value={w[k]} onChangeText={(v) => setW((x) => ({ ...x, [k]: v }))} />)}
      <Button label={busy ? 'Saving' : 'Save prizes and games'} busy={busy} onPress={() => void save()} />
      <Status s={msg} />
    </View>
  );
};
