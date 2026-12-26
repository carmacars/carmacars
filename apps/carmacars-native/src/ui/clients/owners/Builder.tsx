// Mirrors web/src/features/partner-invoices/Builder.tsx (Builder) and the line arithmetic of partner-invoices/model.ts.
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Check, Field, H3, Notice, Wrap } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { INVOICE_VOICE, VoiceFillAs } from '@/ui/speak';
import { putLines } from '@/shared';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { dollarsText, Pick, Sheet, useAct } from './lib';
import { CarPick } from '../common/car-pick';

// The invoice builder: the partner, the claim it is for, the lines (wording, quantity and amount, or a percentage of the
// partner's total), HST per line, the due date and reminders. Saved as a draft; Send numbers it and emails the partner.
const KINDS: Array<[string, string]> = [['repair', 'Repair (claim)'], ['towing', 'Towing'], ['storage', 'Storage'], ['other', 'Other']];
const DEFAULT_LINE: Record<string, string> = { repair: 'Outsourced repair services', towing: 'Outsourced towing services', storage: 'Outsourced storage services', other: 'Outsourced services' };
interface Line { description: string; quantity: string; unit: string; percent: string; base: string; hst: boolean }
const toC = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t ? Math.round(Number(t) * 100) : 0; };
function lineCents(l: Line, hstBps = 1300) {
  const pct = l.percent.trim() ? Number(l.percent) : null;
  const amount = pct !== null && Number.isFinite(pct) ? Math.round((toC(l.base) * Math.round(pct * 100)) / 10000) : Math.round((Number(l.quantity) || 0) * toC(l.unit));
  return { amount, hst: l.hst ? Math.round((amount * hstBps) / 10000) : 0 };
}
function totals(lines: Line[]) {
  const each = lines.map((l) => lineCents(l));
  const subtotal = each.reduce((t, x) => t + x.amount, 0); const hst = each.reduce((t, x) => t + x.hst, 0);
  return { subtotal, hst, total: subtotal + hst };
}
const linePayload = (l: Line) => { const pct = l.percent.trim(); return { description: l.description, quantity: l.quantity || '1', unit_cents: toC(l.unit), percent_bps: pct ? Math.round(Number(pct) * 100) : null, base_cents: pct ? toC(l.base) : null, hst: l.hst }; };
const kindOfPartner = (k: string) => (k === 'tow_truck' ? 'towing' : k === 'body_shop' ? 'repair' : 'other');
const d = (c: number | null | undefined) => (c ? (c / 100).toFixed(2) : '');

interface Partner { id: string; name: string; kind: string; default_kickback_bps: number | null; email: string | null }
interface InvoiceIn { id?: string; partner_id?: string; kind?: string; claim_number?: string | null; insurer_name?: string | null; vehicle?: string | null; renter_name?: string | null;
  booking_number?: string | null; partner_total_cents?: number | null; kickback_bps?: number | null; due_on?: string | null; notes?: string | null; remind_before_days?: number; remind_after_days?: number; vehicle_id?: string | null;
  lines?: Array<{ description: string; quantity: number; unit_cents: number; percent_bps: number | null; base_cents: number | null; hst: boolean }> }

export const Builder: ClientComp<{ partners: Partner[]; inv?: InvoiceIn; refresh: string[]; base: string; cars?: Array<{ id: string; name: string }> }> = ({ p, ctx }) => {
  const { inv } = p;
  const a = useAct<{ id: string }>();
  const [f, setF] = useState({ partner_id: inv?.partner_id ?? '', kind: inv?.kind ?? 'repair', claim_number: inv?.claim_number ?? '', insurer_name: inv?.insurer_name ?? '',
    vehicle: inv?.vehicle ?? '', renter_name: inv?.renter_name ?? '', booking: inv?.booking_number ?? '', partner_total: d(inv?.partner_total_cents), due_on: inv?.due_on ?? '',
    notes: inv?.notes ?? '', vehicle_id: inv?.vehicle_id ?? '', remind_before_days: String(inv?.remind_before_days ?? 3), remind_after_days: String(inv?.remind_after_days ?? 7) });
  const [lines, setLines] = useState<Line[]>(() => inv?.lines?.length ? inv.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unit: d(l.unit_cents),
    percent: l.percent_bps != null ? String(l.percent_bps / 100) : '', base: d(l.base_cents), hst: l.hst })) : [{ description: DEFAULT_LINE.repair!, quantity: '1', unit: '', percent: '', base: '', hst: true }]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const setLine = (i: number, q: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...q } : l)));
  const t = totals(lines);
  const pickPartner = (id: string) => {
    const pt = p.partners.find((x) => x.id === id);
    const kind = pt ? kindOfPartner(pt.kind) : f.kind;
    setF((s) => ({ ...s, partner_id: id, kind }));
    // the partner's usual kickback as a percentage line of its total, when the first line is still the default
    if (pt?.default_kickback_bps != null) setLines((ls) => ls.length === 1 && !ls[0]!.unit && !ls[0]!.percent ? [{ ...ls[0]!, description: DEFAULT_LINE[kind] ?? ls[0]!.description, percent: String(pt.default_kickback_bps! / 100), base: f.partner_total }] : ls);
  };
  const save = async (send: boolean) => {
    setMsg(null); setBusy(true);
    try {
      const r = await a.fn('partnerInvoice', { action: 'partner_invoice_save', paths: p.refresh, p: { id: inv?.id, ...f, partner_total_cents: f.partner_total ? Math.round(Number(f.partner_total.replace(/[$,]/g, '')) * 100) : null,
        lines: lines.map((l) => linePayload({ ...l, base: l.percent ? (l.base || f.partner_total) : l.base })) } }) as unknown as { ok: boolean; message: string; data: { id: string } };
      if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
      if (send) {
        const s = await a.fn('partnerInvoice', { action: 'partner_invoice_send', p: { id: r.data.id }, paths: p.refresh }) as unknown as { ok: boolean; message: string; data: { invoice_number: string; sent_to: string } };
        setMsg(s.ok ? { ok: true, text: `Invoice ${s.data.invoice_number} sent to ${s.data.sent_to}.` } : { ok: false, text: `Saved as a draft, not sent: ${s.message}` });
      } else setMsg({ ok: true, text: 'Saved as a draft.' });
      ctx.open(`${p.base}${p.base.includes('?') ? '&' : '?'}invoice=${r.data.id}`);
    } finally { setBusy(false); }
  };
  return (
    <View testID="pi-builder" style={{ gap: space.sm }}>
      <VoiceFillAs testID="pi-voice" as={INVOICE_VOICE} onApply={(v) => {
        setF((s) => ({ ...s, claim_number: v.claim ?? s.claim_number, booking: v.booking ?? s.booking, due_on: v.due_on ?? s.due_on }));
        setLines((ls) => putLines(ls, v.lines, (l) => ({ ...l, percent: '', base: '', hst: true }), (l) => !l.unit.trim() && !l.percent.trim() && ['', ...Object.values(DEFAULT_LINE)].includes(l.description.trim())));
      }} />
      {p.partners.length ? <Pick label="Partner" value={f.partner_id} onChange={pickPartner} options={p.partners.map((x) => [x.id, x.name])} testID="pi-partner" /> : <Notice tone="info">Add a partner first (Partners, Add a partner). The invoice goes to them.</Notice>}
      <Pick label="For" value={f.kind} onChange={set('kind')} options={KINDS} />
      <Field label="Claim number" value={f.claim_number} onChangeText={set('claim_number')} testID="pi-claim_number" />
      <Field label="Insurer" value={f.insurer_name} onChangeText={set('insurer_name')} testID="pi-insurer_name" />
      <Field label="Vehicle" value={f.vehicle} onChangeText={set('vehicle')} testID="pi-vehicle" />
      <Field label="Customer (renter)" value={f.renter_name} onChangeText={set('renter_name')} testID="pi-renter_name" />
      <Field label="Booking number (optional)" value={f.booking} onChangeText={set('booking')} testID="pi-booking" />
      {p.cars?.length ? <CarPick label="Car (empty: from the booking or the claim)" value={f.vehicle_id} onChange={(v) => set('vehicle_id')(v === f.vehicle_id ? '' : v)} options={p.cars.map((c) => [c.id, c.name])} testID="pi-car" /> : null}
      <Field label="The partner's claim, tow or storage total ($)" value={f.partner_total} onChangeText={set('partner_total')} keyboardType="decimal-pad" testID="pi-partner-total" />
      <WhenField label="Due (empty: set when sent)" mode="date" value={f.due_on} onChange={set('due_on')} />
      <Field label="Reminder, days before due (0: none)" value={f.remind_before_days} onChangeText={set('remind_before_days')} keyboardType="number-pad" />
      <Field label="Reminder, days after due (0: none)" value={f.remind_after_days} onChangeText={set('remind_after_days')} keyboardType="number-pad" />
      <H3>Lines</H3>
      {lines.map((l, i) => (
        <Appear key={i}><Sheet testID={`pi-line-${i}`}>
          <Field label="Description" value={l.description} onChangeText={(v) => setLine(i, { description: v })} />
          <Field label="% of the partner's total (or empty)" value={l.percent} onChangeText={(v) => setLine(i, { percent: v })} keyboardType="decimal-pad" testID={`pi-l${i}-percent`} />
          {l.percent
            ? <Field label="Of ($)" value={l.base || f.partner_total} onChangeText={(v) => setLine(i, { base: v })} keyboardType="decimal-pad" />
            : <><Field label="Quantity" value={l.quantity} onChangeText={(v) => setLine(i, { quantity: v })} keyboardType="decimal-pad" />
              <Field label="Amount ($)" value={l.unit} onChangeText={(v) => setLine(i, { unit: v })} keyboardType="decimal-pad" testID={`pi-l${i}-amount`} /></>}
          <Check sw label="HST 13%" on={l.hst} onChange={(v) => setLine(i, { hst: v })} />
          {lines.length > 1 ? <Button variant="outline" label="Remove" onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))} /> : null}
        </Sheet></Appear>))}
      <Button variant="outline" label="Add a line" onPress={() => setLines((ls) => [...ls, { description: DEFAULT_LINE[f.kind] ?? 'Outsourced services', quantity: '1', unit: '', percent: '', base: '', hst: true }])} />
      <Field label="Note on the invoice" value={f.notes} onChangeText={set('notes')} multiline />
      <Text testID="pi-totals" style={type.body}>Before HST {dollarsText(t.subtotal)} · HST {dollarsText(t.hst)} · <Text style={{ fontWeight: '700' }}>Total {dollarsText(t.total)}</Text></Text>
      {msg ? <Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice> : null}
      <Wrap><Button variant="outline" label={busy ? 'Saving' : 'Save the draft'} busy={busy} onPress={() => void save(false)} /><Button label="Save and send to the partner" disabled={busy} onPress={() => void save(true)} testID="pi-send" /></Wrap>
    </View>
  );
};
