// Mirrors web/src/features/owner-billing/InvoiceEditor.tsx (InvoiceEditor).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Check, Field, Notice, Pair, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { INVOICE_VOICE, VoiceFillAs } from '@/ui/speak';
import { putLines } from '@/shared';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { ask, dollars, dollarsText, hstOf, Pick, Problem, Sheet, toCents, useAct } from './lib';
import { CarPick } from '../common/car-pick';

// A draft owner invoice, line by line: description, quantity, unit amount to the cent, HST on or off per line, a note per
// line; the title, due date and notes. Saved as a draft, or saved and issued. An issued invoice never comes here.
interface DraftLine { kind?: string; description: string; quantity: number | string; unit_amount_cents: number; hst: boolean; note?: string | null }
interface Row_ { kind?: string; description: string; quantity: string; unit: string; hst: boolean; note: string }
const toRow = (l: DraftLine): Row_ => ({ kind: l.kind, description: l.description, quantity: String(l.quantity ?? 1), unit: dollars(l.unit_amount_cents), hst: l.hst, note: l.note ?? '' });
const KEEP = new Set(['prepaid_credit', 'late_fee']);
// the Insurance Fee, its months, the prepaid credit and the Registration Fee carry no HST (app.owner_line_no_hst), unless Program settings charge it
const NO_HST_KINDS = new Set(['insurance_fee', 'first_month_insurance', 'last_month_insurance', 'prepaid_credit', 'registration_fee']);
const lineNoHst = (kind: string | undefined, description: string) =>
  NO_HST_KINDS.has(kind ?? '') || (['custom', 'adjustment'].includes(kind ?? 'custom') && /insurance fee|registration|plates|taxes and plates/i.test(description));
const KIND_OPTIONS: Array<[string, string]> = [['custom', 'Invoice (any amount: registration fee, other fees)'], ['upfront', 'First and last month'], ['tracker_install', 'Tracker install'], ['adjustment', 'Adjustment']];

export const InvoiceEditor: ClientComp<{ draft?: { id: string; vehicle_id: string; kind: string; title: string | null; notes: string | null; due_on: string | null; lines: DraftLine[] };
  cars: Array<{ id: string; name: string }>; applicationId?: string; hstBps: number; paths?: string[]; kinds?: boolean; stay?: boolean; insuranceHst?: boolean }> = ({ p, ctx }) => {
  const { draft, cars, hstBps } = p;
  const insuranceHst = p.insuranceHst ?? false;
  const a = useAct<{ id: string; invoice_number: string; status: string; total_cents: number }>();
  const [vehicle, setVehicle] = useState(draft?.vehicle_id ?? (cars.length === 1 ? cars[0]!.id : ''));
  const [kind, setKind] = useState(draft?.kind ?? 'custom');
  const [title, setTitle] = useState(draft?.title ?? '');
  const [due, setDue] = useState(draft?.due_on ?? '');
  const [notes, setNotes] = useState(draft?.notes ?? '');
  const [rows, setRows] = useState<Row_[]>((draft?.lines ?? []).filter((l) => !KEEP.has(l.kind ?? '')).map(toRow).concat(draft ? [] : [{ description: '', quantity: '1', unit: '', hst: true, note: '' }]));
  const [msg, setMsg] = useState<string | null>(null);
  const [emailOwner, setEmailOwner] = useState(true);
  const set = (i: number, k: keyof Row_, v: string | boolean) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const amount = (r: Row_) => { const u = toCents(r.unit); const q = Number(r.quantity); return Number.isFinite(u) && Number.isFinite(q) ? Math.round(q * u) : 0; };
  const sub = rows.reduce((s, r) => s + amount(r), 0);
  const untaxed = (r: Row_) => !insuranceHst && lineNoHst(r.kind, r.description);
  const hst = rows.reduce((s, r) => s + (r.hst && !untaxed(r) ? hstOf(amount(r), hstBps) : 0), 0);
  const kept = (draft?.lines ?? []).filter((l) => KEEP.has(l.kind ?? ''));
  const save = (issue: boolean) => {
    setMsg(null);
    const lines = rows.map((r) => ({ kind: r.kind, description: r.description, quantity: r.quantity, unit_amount_cents: toCents(r.unit), hst: r.hst, note: r.note || undefined }));
    void a.fn('saveDraft', { d: { id: draft?.id, vehicle_id: draft ? undefined : vehicle, kind: draft ? undefined : kind, title, notes, due_on: due || undefined, application_id: p.applicationId, lines }, paths: p.paths ?? [] }, async (r) => {
      if (!r.ok) return;
      if (issue) {
        const x = await a.fn('issueInvoice', { id: r.data.id, paths: p.paths ?? [], email: emailOwner }) as unknown as { ok: boolean; message: string };
        if (!x.ok) { setMsg(x.message); return; }
      }
      if (!p.stay) ctx.open(`/admin/invoices/${r.data.invoice_number}${issue ? (emailOwner ? '?issued=1' : '?issued=quiet') : '?saved=1'}`);
      else ctx.reload();
    });
  };
  return (
    <View testID="invoice-editor" style={{ gap: space.sm }}>
      <VoiceFillAs testID="invoice-voice" as={INVOICE_VOICE} onApply={(v) => { if (v.due_on) setDue(v.due_on); setRows((rs) => putLines(rs, v.lines, (l) => ({ ...l, hst: true, note: '' }))); }} />
      {!draft ? <>
        <CarPick label="Car" value={vehicle} onChange={setVehicle} options={cars.map((c) => [c.id, c.name])} error={a.err('vehicle_id')} testID="invoice-car" />
        {p.kinds !== false ? <Pick label="Kind" value={kind} onChange={setKind} options={KIND_OPTIONS} testID="invoice-kind" /> : null}
      </> : null}
      <Field label="Title (optional)" value={title} onChangeText={setTitle} placeholder="For example: Registration fee" testID="invoice-title" />
      <WhenField label="Due date (optional)" mode="date" value={due} onChange={setDue} testID="invoice-due" />
      <Small>Empty: 7 days after it is issued (Program settings).</Small>
      <Text style={type.label}>Lines</Text>
      {rows.map((r, i) => (
        <Appear key={i}><Sheet testID="invoice-line">
          <Field label="Description" value={r.description} onChangeText={(v) => set(i, 'description', v)} error={a.err(`line-${i}-description`)} testID="line-description" />
          <Field label="Quantity" value={r.quantity} onChangeText={(v) => set(i, 'quantity', v)} error={a.err(`line-${i}-quantity`)} keyboardType="decimal-pad" testID="line-quantity" />
          <Field label="Unit amount ($)" value={r.unit} onChangeText={(v) => set(i, 'unit', v)} error={a.err(`line-${i}-unit`)} keyboardType="decimal-pad" placeholder="0.00" testID="line-unit" />
          <Check label={untaxed(r) ? 'No HST on this fee' : 'HST'} on={r.hst && !untaxed(r)} onChange={(v) => { if (!untaxed(r)) set(i, 'hst', v); }} testID="line-hst" />
          <Pair k="Line amount" v={dollarsText(amount(r))} />
          <Field label="Note (optional)" value={r.note} onChangeText={(v) => set(i, 'note', v)} />
          {rows.length > 1 ? <Button variant="outline" label="Remove" onPress={() => setRows(rows.filter((_, j) => j !== i))} /> : null}
        </Sheet></Appear>))}
      {kept.length > 0 ? <Small>Kept as they are: {kept.map((l) => `${l.description} (${dollarsText(Math.round(Number(l.quantity) * l.unit_amount_cents))})`).join(', ')}.</Small> : null}
      <Button variant="outline" label="Add a line" onPress={() => setRows([...rows, { description: '', quantity: '1', unit: '', hst: true, note: '' }])} testID="line-add" />
      {a.err('lines') ? <Notice tone="bad">{a.err('lines')!}</Notice> : null}
      <View accessibilityLabel="Totals">
        <Pair k="Before HST" v={dollarsText(sub)} /><Pair k="HST" v={dollarsText(hst)} /><Pair k="Total" v={dollarsText(sub + hst)} strong />
      </View>
      <Field label="Notes on the invoice (optional; the owner reads them)" value={notes} onChangeText={setNotes} multiline testID="invoice-notes" />
      <Problem res={a.res} />
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button variant="outline" label={a.pending ? 'Saving' : 'Save as draft'} busy={a.pending} onPress={() => save(false)} testID="invoice-save" />
        <Button label="Save and issue" disabled={a.pending} testID="invoice-save-issue" onPress={async () => {
          if (await ask(emailOwner ? 'Issue this invoice? The owner is emailed and an issued invoice cannot be edited.' : 'Issue this invoice without emailing the owner? An issued invoice cannot be edited.', '', 'Issue')) save(true);
        }} />
      </Row>
      <Check sw label="Email the owner (untick for a bill already paid outside the platform)" on={emailOwner} onChange={setEmailOwner} testID="invoice-email-owner" />
    </View>
  );
};
