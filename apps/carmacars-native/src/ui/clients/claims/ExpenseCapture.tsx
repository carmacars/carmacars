// Mirrors web/src/features/expenses/ExpenseCapture.tsx: log an expense from its receipt (migration 5143), phone first.
import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { color, radius, space, type } from '@/theme';
import { Appear, Button, Card, Chip, Field, H2, P, Small, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { VoiceFillAs } from '@/ui/speak';
import { expenseFinds, spokenExpense } from '@/shared';
import { expenseHow, type PaidHow } from '@/logic/expense-in';
import type { ClientComp } from '../types';
import { LongPick } from '../money/parts';
import { Pick, Status, Why, askVision, centsOf, dollars, pickPics, useCall, type Pic, type Say } from './_ui';
import { mergeReads, money, normalizeReceipt, torontoToday, type ReceiptRead } from './web';

type Car = { id: string; name: string; plate: string | null; vin: string | null; owner_id: string | null; owner_name: string | null; owner_pays: boolean };
type Ctx = { categories: Array<{ code: string; label: string; group_label?: string }>; cars: Car[]; vision: boolean; me?: string; finance?: boolean; people?: Array<{ id: string; name: string }>; claims?: Array<{ id: string; name: string; vehicle_id: string }> };
type Photo = Pic & { mime?: string };
type Shot = { key: string; pic: Photo; state: 'reading' | 'read' | 'not_read'; read?: ReceiptRead; note?: string };
type Form = { amount: string; tax: string; date: string; vendor: string; category: string; car: string; payer: 'owner' | 'company'; paid: PaidHow; reimburse: string; spent_by: string; booking: string; claim: string };
const EMPTY: Form = { amount: '', tax: '', date: '', vendor: '', category: '', car: '', payer: 'company', paid: 'company_card', reimburse: 'yes', spent_by: '', booking: '', claim: '' };

/** inbox: a receipt sent in by email or text (6463), opened from Receipts sent in: its photo is read like a taken one. */
export const ExpenseCapture: ClientComp<{ inbox?: string | null }> = ({ p, ctx: screen }) => {
  const [filed, setFiled] = useState(false);
  const inbox = filed ? null : p.inbox ?? null; // logged once: the next expense is not from it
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
  async function add(pics: Photo[]) {
    if (!pics.length || !ctx) return;
    setMsg(null);
    for (const pic of pics.slice(0, 10 - shotsRef.current.length)) {
      const shot: Shot = { key: randomUUID(), pic, state: ctx.vision ? 'reading' : 'not_read', note: ctx.vision ? undefined : 'Reading is off: type the details' };
      setShots([...shotsRef.current, shot]);
      if (!ctx.vision) continue;
      // a PDF is kept as it is; its first scanned page is what is read (the reader takes pictures only)
      const scan = pic.mime === 'application/pdf' ? await fn<{ scans?: Array<string | null> }>('claims.pdfRead', { file: { b64: pic.b64 }, maxPages: 1 }) : null;
      const page = scan ? (scan.ok ? scan.data.scans?.[0] ?? null : null) : pic.b64;
      const r = page ? await askVision(fn, 'receipt_read', page, scan ? 'image/jpeg' : pic.mime) : { ok: false as const, message: 'This PDF could not be read: type the details' };
      const next = shotsRef.current.map((x) => (x.key !== shot.key ? x : r.ok
        ? { ...x, state: 'read' as const, read: normalizeReceipt(r.data, { cars: ctx.cars, categories: ctx.categories.map((c) => c.code), today: torontoToday() }) }
        : { ...x, state: 'not_read' as const, note: r.message }));
      setShots(next);
      fill(next);
    }
  }
  const remove = (key: string) => setShots(shotsRef.current.filter((y) => y.key !== key));

  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!ctx || !inbox || opened.current === inbox) return;
    opened.current = inbox;
    void fn<{ data_url: string; name: string }>('claims.receiptInboxPhoto', { id: inbox }).then((r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      const [head = '', b64 = ''] = r.data.data_url.split(',');
      const mime = head.slice(5).split(';')[0] || 'image/jpeg';
      void add([{ name: r.data.name, type: mime, mime, b64, uri: r.data.data_url }]);
    });
  }, [ctx, inbox]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const r = await fn<{ id: string; payer: string; vehicle_name: string | null; total_cents: number; reimbursement_status?: string | null; owner_charge?: { invoice_number: string | null; charge_cents: number | null } }>('claims.logExpense', {
      photos: shots.map((s, i) => ({ name: `receipt-${i + 1}.jpg`, type: s.pic.mime ?? 'image/jpeg', b64: s.pic.b64 })),
      expense: { client_entry_id: entryId, amount_cents: amount, hst_cents: tax ?? 0, expense_on: f.date || torontoToday(), vendor: f.vendor.trim() || null, category: f.category,
        vehicle_id: f.car || null, payer: f.payer, ...expenseHow(f), description: m?.what ? `${m.what}${f.vendor.trim() ? `: ${f.vendor.trim()}` : ''}` : null,
        read: m ? { what: m.what, confidence: m.confidence, problems: m.problems, photos: shots.length } : {}, ...(inbox ? { inbox_id: inbox } : {}) } });
    setSaving(false);
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Saved: ${money(r.data.total_cents, { cents: true })}${r.data.vehicle_name ? ` for the ${r.data.vehicle_name}` : ''}, ${r.data.owner_charge?.invoice_number ? `a company expense, and the owner is charged ${money(Number(r.data.owner_charge.charge_cents ?? 0), { cents: true })} + HST on draft ${r.data.owner_charge.invoice_number} (nothing sent)` : 'a company expense'}${r.data.reimbursement_status ? `, ${r.data.reimbursement_status === 'owed' ? 'owed back' : 'to be paid back once Finance approves'}` : ''}.` });
    setShots([]); setF({ ...EMPTY, date: torontoToday() }); touched.current.clear(); setEntryId(randomUUID());
    if (inbox) setFiled(true);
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
        onApply={(v) => { for (const [k, x] of [['amount', v.amount?.toFixed(2)], ['tax', v.tax?.toFixed(2)], ['date', v.on], ['vendor', v.vendor], ['category', v.category], ['booking', v.booking]] as const) if (x) set(k, x); }} />
      {problems.length > 0 ? <View testID="expense-problems">{problems.map((p) => <Small key={p} style={{ color: color.warn }}>{p}</Small>)}</View> : null}
      <Field label="Amount before tax ($)" value={f.amount} onChangeText={(v) => set('amount', v)} keyboardType="decimal-pad" testID="expense-amount" />
      <Field label="HST ($)" value={f.tax} onChangeText={(v) => set('tax', v)} keyboardType="decimal-pad" testID="expense-tax" />
      <WhenField label="Date on the receipt" mode="date" value={f.date} onChange={(v) => set('date', v)} testID="expense-date" />
      <Field label="Shop or vendor" value={f.vendor} maxLength={160} onChangeText={(v) => set('vendor', v)} testID="expense-vendor" />
      <LongPick label="Category" value={f.category} options={(ctx?.categories ?? []).map((c) => [c.code, c.group_label && c.group_label !== c.label ? `${c.group_label}: ${c.label}` : c.label] as const)} onChange={(v) => set('category', v)} testID="expense-category" />
      <LongPick label="Car" value={f.car} options={[['', 'No car'] as const, ...(ctx?.cars ?? []).map((c) => [c.id, [c.name, c.plate].filter(Boolean).join(', ')] as const)]} onChange={(v) => set('car', v)} testID="expense-car" />
      <Text style={[type.label, { marginBottom: space.xs }]}>Who pays</Text>
      <Wrap style={{ marginBottom: space.md }}>
        <Chip label={car?.owner_pays ? `${car.owner_name ?? 'The owner'}: our invoice with markup` : 'The car\'s owner'} on={f.payer === 'owner'} onPress={() => { if (car?.owner_pays) set('payer', 'owner'); }} testID="expense-payer-owner" />
        <Chip label="CarmaCars" on={f.payer === 'company'} onPress={() => set('payer', 'company')} testID="expense-payer-company" />
      </Wrap>
      {ctx?.finance && (ctx.people?.length ?? 0) > 1 ? <LongPick label="Who spent the money" value={f.spent_by || ctx.me || ''} options={ctx.people!.map((x) => [x.id, x.id === ctx.me ? `${x.name} (me)` : x.name] as const)} onChange={(v) => set('spent_by', v)} testID="expense-spent-by" /> : null}
      {f.payer === 'company' ? <Pick<PaidHow> label="How it was paid" value={f.paid} options={[['company_card', 'The company card'], ['cash', 'Cash'], ['own', 'Own money']]} onChange={(v) => set('paid', v)} testID="expense-paid-how" /> : null}
      {f.payer === 'company' && f.paid === 'own' ? <Pick label="Pay it back" value={f.reimburse} options={[['yes', 'Yes, pay it back'], ['no', 'No']]} onChange={(v) => set('reimburse', v)} testID="expense-reimburse" /> : null}
      <Field label="Booking (optional)" value={f.booking} placeholder="CC-10000" autoCapitalize="characters" onChangeText={(v) => set('booking', v)} testID="expense-booking" />
      {(ctx?.claims?.length ?? 0) > 0 ? <LongPick label="Claim (optional)" value={f.claim} options={[['', 'None'] as const, ...ctx!.claims!.map((c) => [c.id, c.name] as const)]} onChange={(v) => set('claim', v)} testID="expense-claim" /> : null}
      <Button label={saving ? 'Saving' : amount ? `Save ${money(amount + (tax ?? 0), { cents: true })}` : 'Save the expense'} busy={saving} disabled={!!why || saving} onPress={() => void save()} testID="expense-save" />
      <Why why={why} />
      <View testID="expense-msg"><Status s={msg} /></View>
    </Card></Appear>
  );
};
