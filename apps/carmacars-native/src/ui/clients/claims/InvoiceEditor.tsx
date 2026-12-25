// Mirrors web/src/features/insurance/InvoiceEditor.tsx: the invoice of an insurance replacement (5120), every field of its next version.
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { color, space, type } from '@/theme';
import { Appear, Button, Card, Check, Field, Notice, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { feeRow, setLineDays } from '@/logic/invoice-days';
import type { ClientComp } from '../types';
import { Status, confirmAsk, useCall, type Say } from './_ui';
import { LongPick } from '../money/parts';
import { diffVersions, invoiceTotals as totals, lineAmount, type BillTo, type Line, type Snapshot } from './web';

type Row = { description: string; quantity: string; rate: string; amount: string; taxable: boolean };
export interface Working { lines: Line[]; hst_cents: number; notes?: string | null; period_start?: string | null; period_end?: string | null; invoice_date?: string | null; due_date?: string | null; bill_to?: BillTo | null; claim_number?: string | null }

const dollars = (c: number | null | undefined) => (c === null || c === undefined ? '' : (c / 100).toFixed(2));
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); if (!t) return null; const n = Number(t); return Number.isFinite(n) ? Math.round(n * 100) : NaN; };
const money = (c: number) => `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
const toRow = (l: Line): Row => ({ description: l.description, quantity: l.quantity == null ? '' : String(l.quantity), rate: dollars(l.rate_cents), amount: dollars(l.amount_cents), taxable: l.taxable !== false });
type P = { booking: string; working: Working; current: Snapshot | null; hstBps: number; status: string | null; sentVersions: number; mayMoney: boolean; fromBooking: Working; adjusterEmail: string | null; feeOptions?: Array<{ label: string; per_day: boolean; code: string }> | null };

export const InvoiceEditor: ClientComp<P> = ({ p, ctx }) => {
  const { booking, working, current, hstBps, status, sentVersions, mayMoney, fromBooking, adjusterEmail } = p;
  const feeOptions = p.feeOptions ?? [];
  const { busy: pending, fn } = useCall();
  const [rows, setRows] = useState<Row[]>(() => (working.lines?.length ? working.lines : fromBooking.lines).map(toRow));
  const [hstTyped, setHstTyped] = useState('');
  const [meta, setMeta] = useState({ notes: working.notes ?? '', period_start: working.period_start ?? '', period_end: working.period_end ?? '', invoice_date: working.invoice_date ?? '',
    due_date: working.due_date ?? '', claim_number: working.claim_number ?? '', bt_name: working.bill_to?.name ?? '', bt_attention: working.bill_to?.attention ?? '',
    bt_email: working.bill_to?.email ?? '', bt_address: working.bill_to?.address ?? '' });
  const [msg, setMsg] = useState<Say>(null);
  const [dirty, setDirty] = useState(false);
  // REQ-1207: one Days for every line a day (the rental line's days); a line with other days or a quantity keeps its own
  const [days, setDaysState] = useState(() => { const r = (working.lines?.length ? working.lines : fromBooking.lines).find((l) => /^Replacement rental/i.test(l.description)); return r?.quantity == null ? '' : String(r.quantity); });

  const lines: Line[] = useMemo(() => rows.map((r) => {
    const q = r.quantity.trim() ? Number(r.quantity) : null; const rate = cents(r.rate); const a = cents(r.amount);
    return { description: r.description.trim(), quantity: q, rate_cents: rate, amount_cents: a ?? lineAmount({ quantity: q, rate_cents: rate }), taxable: r.taxable };
  }), [rows]);
  const typed = hstTyped.trim() ? cents(hstTyped) : null;
  const t = totals(lines, hstBps, typed === null || Number.isNaN(typed) ? (dirty ? null : working.hst_cents) : typed);
  const next: Snapshot = { lines, ...t, notes: meta.notes || null, period_start: meta.period_start || null, period_end: meta.period_end || null, invoice_date: meta.invoice_date || null,
    due_date: meta.due_date || null, claim_number: meta.claim_number || null,
    bill_to: { name: meta.bt_name || null, attention: meta.bt_attention || null, email: meta.bt_email || null, address: meta.bt_address || null } };
  const changes = current ? diffVersions(current, next) : [];

  const edit = (i: number, k: keyof Row, val: string | boolean) => {
    setDirty(true);
    setRows((x) => x.map((r, j) => {
      if (j !== i) return r;
      const n = { ...r, [k]: val } as Row;
      // days or rate changed: the amount follows them
      if ((k === 'quantity' || k === 'rate') && n.quantity.trim() && n.rate.trim()) { const v = lineAmount({ quantity: Number(n.quantity), rate_cents: cents(n.rate) }); if (Number.isFinite(v)) n.amount = dollars(v); }
      return n;
    }));
  };
  const setDays = (v: string) => { setDirty(true); setRows((x) => setLineDays(x, days, v)); setDaysState(v); };
  const addFee = (code: string) => { const o = feeOptions.find((x) => x.code === code); if (!o) return; setDirty(true); setRows((x) => [...x, feeRow(o, days)]); };
  const setM = (k: keyof typeof meta) => (v: string) => { setDirty(true); setMeta((x) => ({ ...x, [k]: v })); };
  const bad = rows.findIndex((r) => !r.description.trim() || Number.isNaN(cents(r.amount) ?? 0) || Number.isNaN(cents(r.rate) ?? 0));

  const payload = () => ({ booking, lines: lines.map((l) => ({ ...l, quantity: l.quantity ?? undefined, rate_cents: l.rate_cents ?? undefined })),
    hst_cents: typed === null || Number.isNaN(typed) ? null : typed, notes: meta.notes, period_start: meta.period_start || null, period_end: meta.period_end || null,
    invoice_date: meta.invoice_date || null, due_date: meta.due_date || null, claim_number: meta.claim_number,
    bill_to: { name: meta.bt_name, attention: meta.bt_attention, email: meta.bt_email, address: meta.bt_address } });
  const saveNow = async () => {
    if (bad >= 0) { setMsg({ ok: false, text: `Line ${bad + 1}: a description and amounts in dollars.` }); return false; }
    const r = await fn('claims.insurerInvoiceSave', { p: payload() });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return false; }
    setDirty(false);
    return true;
  };
  const save = async () => { if (await saveNow()) { setMsg({ ok: true, text: sentVersions ? 'Saved. The insurer still has the last version until you send this one.' : 'Saved.' }); ctx.reload(); } };
  const send = async (kind: 'invoice' | 'estimate', email: boolean) => {
    const to = meta.bt_email || adjusterEmail || 'the insurer\'s billing email';
    const word = kind === 'estimate' ? 'an estimate (it bills nothing)' : 'the invoice (what the insurer owes from now on)';
    if (!(await confirmAsk(`Send ${word}, version ${sentVersions + 1}, for ${money(t.total_cents)}${email ? ` by email to ${to}` : ', recorded as sent another way (no email)'}?`))) return;
    if (dirty && !(await saveNow())) return;
    const r = await fn<{ version: number; to: string | null }>('claims.insurerInvoiceSend', { p: { booking, kind, email } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setMsg({ ok: true, text: `Version ${r.data.version} sent${r.data.to ? ` to ${r.data.to}` : ''}.` });
    ctx.reload();
  };
  const fromTheBooking = async () => {
    const r = await fn('claims.insurerInvoiceSave', { p: { booking, from_booking: true } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setRows(fromBooking.lines.map(toRow)); setHstTyped(''); setDirty(false);
    setMsg({ ok: true, text: 'The lines are the booking\'s figures now (its days, rate and fees). Check them, then send.' });
    ctx.reload();
  };
  const text = (k: keyof typeof meta, label: string, kb?: 'email-address') => <Field label={label} value={meta[k]} onChangeText={setM(k)} keyboardType={kb} autoCapitalize={kb ? 'none' : undefined} testID={`inv-${k}`} />;
  const day = (k: keyof typeof meta, label: string) => <WhenField label={label} mode="date" value={meta[k]} onChange={setM(k)} testID={`inv-${k}`} />;

  // queue section 19: the invoice no longer matches the booking (its dates, rate or fees changed after it was made)
  const fbTotal = totals(fromBooking.lines ?? [], hstBps, fromBooking.hst_cents).total_cents;
  const wkTotal = totals(working.lines ?? [], hstBps, working.hst_cents).total_cents;
  const differs = status !== null && status !== 'written_off' && (working.lines?.length ?? 0) > 0 && fbTotal !== wkTotal;

  return (
    <Appear><View testID="inv-editor">
      {differs ? <View testID="inv-differs"><Notice tone="warn" title="This invoice differs from the booking">The invoice says {money(wkTotal)}; the booking&apos;s days, rate and fees now come to {money(fbTotal)}.</Notice>
        <Button variant="outline" label="Use the booking's figures" disabled={pending} onPress={() => void fromTheBooking()} testID="inv-differs-use" /></View> : null}
      <Field label="Days (every line a day)" value={days} onChangeText={setDays} keyboardType="number-pad" testID="inv-days" />
      <View accessibilityLabel="Lines">
        {rows.map((r, i) => (
          <Card key={i} testID="inv-line" style={{ marginBottom: space.md }}>
            <Field label="Description" value={r.description} onChangeText={(v) => edit(i, 'description', v)} testID="inv-desc" />
            <Field label="Days or qty" value={r.quantity} onChangeText={(v) => edit(i, 'quantity', v)} keyboardType="decimal-pad" testID="inv-qty" />
            <Field label="Rate ($)" value={r.rate} onChangeText={(v) => edit(i, 'rate', v)} keyboardType="decimal-pad" testID="inv-rate" />
            <Field label="Amount ($)" value={r.amount} onChangeText={(v) => edit(i, 'amount', v)} keyboardType="decimal-pad" testID="inv-amount" />
            <Check label="HST" on={r.taxable} onChange={(v) => edit(i, 'taxable', v)} />
            <Button variant="outline" label="Remove" disabled={rows.length < 2} hint={rows.length < 2 ? 'An invoice keeps at least one line: add another line first' : `Remove line ${i + 1}`} onPress={() => { setDirty(true); setRows((x) => x.filter((_, j) => j !== i)); }} />
          </Card>))}
        <Button variant="outline" label="Add a line" onPress={() => { setDirty(true); setRows((x) => [...x, { description: '', quantity: '', rate: '', amount: '', taxable: true }]); }} testID="inv-add-line" />
        {feeOptions.length ? <LongPick label="Add a fee" value="" options={feeOptions.map((o) => [o.code, o.label] as const)} onChange={addFee} testID="inv-add-fee" /> : null}
        <Button variant="outline" label="Start from the booking's figures" disabled={pending} onPress={() => void fromTheBooking()} testID="inv-from-booking" />
      </View>
      <Card testID="inv-totals" style={{ marginVertical: space.md }}>
        <Text style={type.body}>Before HST: {money(t.amount_cents)}</Text>
        <Field label={`HST ${hstTyped.trim() ? '(typed)' : `(${hstBps / 100}% of the taxable lines)`}`} value={hstTyped} placeholder={dollars(t.hst_cents)} onChangeText={(v) => { setDirty(true); setHstTyped(v); }} keyboardType="decimal-pad" testID="inv-hst" />
        <Text testID="inv-total" style={[type.h3, { fontWeight: '700' }]}>Total {money(t.total_cents)}</Text>
      </Card>
      {day('invoice_date', 'Invoice date')}{day('due_date', 'Due date')}{day('period_start', 'Rental from')}{day('period_end', 'Rental to')}
      {text('claim_number', 'Claim number')}
      {text('bt_name', 'Bill to (empty: the insurer)')}{text('bt_attention', 'Attention (empty: the adjuster)')}{text('bt_email', 'Send to email (empty: the adjuster)', 'email-address')}{text('bt_address', 'Bill-to address')}
      <Field label="Notes on the invoice" value={meta.notes} onChangeText={setM('notes')} multiline testID="inv-notes" />
      {current && changes.length > 0 ? (
        <View testID="inv-changes" style={{ marginBottom: space.md }}><Small style={{ fontWeight: '700' }}>Not sent yet: what this version changes from the last one sent.</Small>
          {changes.map((c) => <Small key={c.label}>{c.label}: {c.before} to {c.after}</Small>)}</View>) : null}
      <View testID="inv-msg"><Status s={msg} /></View>
      <Button variant="outline" label="Save" onPress={() => void save()} disabled={pending} testID="inv-save" />
      {mayMoney && status !== 'written_off' ? <>
        <Button label={sentVersions && status !== 'draft' ? 'Send the new invoice' : 'Send the invoice'} onPress={() => void send('invoice', true)} disabled={pending} testID="inv-send-invoice" />
        <Button variant="outline" label="Send as an estimate" onPress={() => void send('estimate', true)} disabled={pending} testID="inv-send-estimate" />
        <Button variant="outline" label="Record as sent (no email)" onPress={() => void send('invoice', false)} disabled={pending} testID="inv-mark-sent" /></> : null}
      {!mayMoney ? <Small style={{ color: color.muted }}>Finance or an Admin sends it.</Small> : null}
    </View></Appear>
  );
};
