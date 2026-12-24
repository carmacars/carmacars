// Mirrors web/src/features/expenses/ExpenseCapture.tsx: log an expense from its receipt (migration 5143), phone first.
import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { color, radius, space, type } from '@/theme';
import { Appear, Button, Card, Chip, Field, H2, P, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { VoiceFillAs } from '@/ui/speak';
import { expenseFinds, spokenExpense } from '@/shared';
import type { ClientComp } from '../types';
import { Status, Switch, Why, askVision, centsOf, dollars, pickPics, useCall, type Pic, type Say } from './_ui';
import { mergeReads, money, normalizeReceipt, torontoToday, type ReceiptRead } from './web';

type Car = { id: string; name: string; plate: string | null; vin: string | null; owner_id: string | null; owner_name: string | null; owner_pays: boolean };
type Ctx = { categories: Array<{ code: string; label: string }>; cars: Car[]; vision: boolean };
type Shot = { key: string; pic: Pic; state: 'reading' | 'read' | 'not_read'; read?: ReceiptRead; note?: string };
type Form = { amount: string; tax: string; date: string; vendor: string; category: string; car: string; payer: 'owner' | 'company'; paid: 'company' | 'own' };
const EMPTY: Form = { amount: '', tax: '', date: '', vendor: '', category: '', car: '', payer: 'company', paid: 'company' };

export const ExpenseCapture: ClientComp = ({ ctx: screen }) => {
  const { busy, fn } = useCall();
  const [ctx, setCtx] = useState<Ctx | null>(null);
  const [shots, setShotsState] = useState<Shot[]>([]);
  const shotsRef = useRef<Shot[]>([]);
  const setShots = (next: Shot[]) => { shotsRef.current = next; setShotsState(next); };
  const [f, setF] = useState<Form>({ ...EMPTY, date: torontoToday() });
  const touched = useRef(new Set<keyof Form>());
  // one id per expense on the screen: a double tap or a retry logs it once (5143)
  const [entryId, setEntryId] = useState(() => randomUUID());
  const [msg, setMsg] = useState<Say>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { void fn<Ctx>('claims.expenseContext').then((r) => (r.ok ? setCtx(r.data) : setMsg({ ok: false, text: r.message }))); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof Form, v: string) => { touched.current.add(k); setF((x) => { const n = { ...x, [k]: v } as Form; if (k === 'car') n.payer = ctx?.cars.find((c) => c.id === v)?.owner_pays ? 'owner' : 'company'; return n; }); };
  // what was read fills the fields the person has not typed in
  const fill = (all: Shot[]) => {
    const m = mergeReads(all.filter((s) => s.read).map((s) => s.read!));
    if (!m || !ctx) return;
    setF((x) => {
      const n = { ...x };
      const put = (k: keyof Form, v: string | null | undefined) => { if (v && !touched.current.has(k)) (n as Record<string, string>)[k] = v; };
      put('amount', dollars(m.amount_cents)); put('tax', dollars(m.hst_cents)); put('date', m.expense_on); put('vendor', m.vendor); put('category', m.category);
      if (m.vehicle_id && !touched.current.has('car')) { n.car = m.vehicle_id; n.payer = ctx.cars.find((c) => c.id === m.vehicle_id)?.owner_pays ? 'owner' : 'company'; }
      return n;
    });
  };
  async function add(pics: Pic[]) {
    if (!pics.length || !ctx) return;
    setMsg(null);
    for (const pic of pics.slice(0, 10 - shotsRef.current.length)) {
      const shot: Shot = { key: randomUUID(), pic, state: ctx.vision ? 'reading' : 'not_read', note: ctx.vision ? undefined : 'Reading is off: type the details' };
      setShots([...shotsRef.current, shot]);
      if (!ctx.vision) continue;
      const r = await askVision(fn, 'receipt_read', pic.b64);
      const next = shotsRef.current.map((x) => (x.key !== shot.key ? x : r.ok
        ? { ...x, state: 'read' as const, read: normalizeReceipt(r.data, { cars: ctx.cars, categories: ctx.categories.map((c) => c.code), today: torontoToday() }) }
        : { ...x, state: 'not_read' as const, note: r.message }));
      setShots(next);
      fill(next);
    }
  }
  const remove = (key: string) => setShots(shotsRef.current.filter((y) => y.key !== key));

  const amount = centsOf(f.amount), tax = f.tax.trim() ? centsOf(f.tax) : 0;
  const car = ctx?.cars.find((c) => c.id === f.car) ?? null;
  const why = !shots.length ? 'Add a photo of the receipt first' : shots.some((s) => s.state === 'reading') ? 'Wait for the photos to be read'
    : amount == null || amount <= 0 ? 'Type the amount before tax' : tax == null ? 'Type the tax in dollars and cents' : !f.category ? 'Choose the category'
    : f.payer === 'owner' && !car?.owner_pays ? 'Choose a car with an owner, or CarmaCars pays' : null;
  const problems = [...new Set(shots.flatMap((s) => s.read?.problems ?? []))];

  async function save() {
    if (why || saving) return;
    setSaving(true); setMsg(null);
    const m = mergeReads(shots.filter((s) => s.read).map((s) => s.read!));
    const r = await fn<{ id: string; payer: string; vehicle_name: string | null; total_cents: number }>('claims.logExpense', {
      photos: shots.map((s, i) => ({ name: `receipt-${i + 1}.jpg`, type: 'image/jpeg', b64: s.pic.b64 })),
      expense: { client_entry_id: entryId, amount_cents: amount, hst_cents: tax ?? 0, expense_on: f.date || torontoToday(), vendor: f.vendor.trim() || null, category: f.category,
        vehicle_id: f.car || null, payer: f.payer, paid_with: f.payer === 'owner' ? 'company' : f.paid, description: m?.what ? `${m.what}${f.vendor.trim() ? `: ${f.vendor.trim()}` : ''}` : null,
        read: m ? { what: m.what, confidence: m.confidence, problems: m.problems, photos: shots.length } : {} } });
    setSaving(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Saved: ${money(r.data.total_cents, { cents: true })}${r.data.vehicle_name ? ` for the ${r.data.vehicle_name}` : ''}, ${r.data.payer === 'owner' ? 'on the owner\'s next statement' : 'a company expense'}.` });
    setShots([]); setF({ ...EMPTY, date: torontoToday() }); touched.current.clear(); setEntryId(randomUUID());
    screen.reload();
  }
  const full = shots.length >= 10;
  return (
    <Appear><Card testID="expense-capture">
      <H2>Log an expense from the receipt</H2>
      <P>Take a photo of the receipt, or upload it. We read the amount, the tax, the date, the shop and the car: check them, then save. Several photos for one expense are fine.</P>
      <Button label="Take a photo" disabled={!ctx || saving || full} testID="expense-take" onPress={async () => void add(await pickPics({ camera: true }))} />
      <Button variant="outline" label="Upload photos" disabled={!ctx || saving || full} testID="expense-upload" onPress={async () => void add(await pickPics({ multiple: true, max: 10 - shots.length }))} />
      {shots.length > 0 ? <View accessibilityLabel="Receipt photos" testID="expense-shots" style={{ marginVertical: space.md, gap: space.sm }}>{shots.map((s, i) => (
        <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Image source={{ uri: s.pic.uri }} accessibilityLabel={`Receipt photo ${i + 1}`} style={{ width: 64, height: 64, borderRadius: radius.sm }} />
          <Text style={[type.small, { flex: 1 }]}>{s.state === 'reading' ? 'Reading' : s.state === 'read' ? 'Read' : s.note ?? 'Not read: type the details'}</Text>
          <Button variant="outline" label="Remove" disabled={saving} onPress={() => remove(s.key)} />
        </View>))}</View> : null}
      <VoiceFillAs testID="expense-voice" as={{ read: (t) => spokenExpense(t, ctx?.categories), finds: expenseFinds(ctx?.categories ?? []), say: 'Say the shop, the amount, the tax, the date and what it was for.' }}
        onApply={(v) => { for (const [k, x] of [['amount', v.amount?.toFixed(2)], ['tax', v.tax?.toFixed(2)], ['date', v.on], ['vendor', v.vendor], ['category', v.category]] as const) if (x) set(k, x); }} />
      {problems.length > 0 ? <View testID="expense-problems">{problems.map((p) => <Small key={p} style={{ color: color.warn }}>{p}</Small>)}</View> : null}
      <Field label="Amount before tax ($)" value={f.amount} onChangeText={(v) => set('amount', v)} keyboardType="decimal-pad" testID="expense-amount" />
      <Field label="HST ($)" value={f.tax} onChangeText={(v) => set('tax', v)} keyboardType="decimal-pad" testID="expense-tax" />
      <WhenField label="Date on the receipt" mode="date" value={f.date} onChange={(v) => set('date', v)} testID="expense-date" />
      <Field label="Shop or vendor" value={f.vendor} maxLength={160} onChangeText={(v) => set('vendor', v)} testID="expense-vendor" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Category</Text>
      <Wrap style={{ marginBottom: space.md }}>{ctx?.categories.map((c) => <Chip key={c.code} label={c.label} on={f.category === c.code} onPress={() => set('category', c.code)} testID={`expense-category-${c.code}`} />)}</Wrap>
      <Text style={[type.label, { marginBottom: space.xs }]}>Car</Text>
      <Wrap style={{ marginBottom: space.md }}><Chip label="No car" on={!f.car} onPress={() => set('car', '')} testID="expense-car" />
        {ctx?.cars.map((c) => <Chip key={c.id} label={[c.name, c.plate].filter(Boolean).join(', ')} on={f.car === c.id} onPress={() => set('car', c.id)} />)}</Wrap>
      <Text style={[type.label, { marginBottom: space.xs }]}>Who pays</Text>
      <Wrap style={{ marginBottom: space.md }}>
        <Chip label={car?.owner_pays ? `${car.owner_name ?? 'The owner'}: next statement` : 'The car\'s owner'} on={f.payer === 'owner'} onPress={() => { if (car?.owner_pays) set('payer', 'owner'); }} testID="expense-payer-owner" />
        <Chip label="CarmaCars" on={f.payer === 'company'} onPress={() => set('payer', 'company')} testID="expense-payer-company" />
      </Wrap>
      {f.payer === 'company' ? <Switch label="I paid with my own money (paid back to me)" on={f.paid === 'own'} onChange={(v) => set('paid', v ? 'own' : 'company')} testID="expense-own" /> : null}
      <Button label={saving ? 'Saving' : amount ? `Save ${money(amount + (tax ?? 0), { cents: true })}` : 'Save the expense'} busy={saving} disabled={!!why || saving} onPress={() => void save()} testID="expense-save" />
      <Why why={why} />
      <View testID="expense-msg"><Status s={msg} /></View>
    </Card></Appear>
  );
};
