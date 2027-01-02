import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { space, type } from '@/theme';
import { Button, Check, Field, Notice, Pair, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { INVOICE_VOICE, VoiceFillAs } from '@/ui/speak';
import { putLines } from '@/shared';
import { NOT_KEPT, queueFor, useArrivals } from '@/photo-queue';
import { Sending } from '@/ui/sending';
import type { ClientComp } from '../types';
import { Select, useCall, useRun } from '../booking/parts';
import { FilePick, wire, type Picked } from '../common/pick';
import { useMoneyAct } from './parts';
import { billTo, depositCents, depositNote, linePayload, totals, type DepositOff, type DraftLine } from '../../../../../../web/src/features/partner-invoices/model.ts';
import { newHoldCents, type PlacedHold } from '../../../../../../web/src/features/money/deposit-words.ts';
import { cents as centsOf } from '../../../../../../web/src/features/offers/model.ts';

// REQ-1131 (the owner Dec 13: "Every single feature of the website needs to be on the app"): the native counterparts of four
// website forms that drew nothing in the app: the invoice builder (REQ-978), a company claim and its lines (REQ-978), the
// deposit change (REQ-946) and a car's tires (6415). Same actions, same door, same words as the site.
type Msg = { ok: boolean; text: string } | null;
const Said = ({ m }: { m: Msg }) => (m ? <Notice tone={m.ok ? 'ok' : 'bad'}>{m.text}</Notice> : null);
const $ = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dollars = (v: string) => { const n = Math.round(Number(v.replace(/[$,\s]/g, '')) * 100); return Number.isFinite(n) ? n : 0; };

// ---------------------------------------------------------------- InvoiceBuilder (web features/finance/InvoiceBuilder.tsx)
interface GeneralInvoiceIn { id?: string; to_name?: string | null; to_email?: string | null; to_phone?: string | null; to_address?: string | null; booking_number?: string | null;
  company_claim_number?: string | null; owner_id?: string | null; vehicle_id?: string | null; due_on?: string | null; notes?: string | null; deposit_cents?: number | null; lines?: Array<{ description: string; quantity: number; unit_cents: number; hst: boolean }> }
const blank = (): DraftLine => ({ description: '', quantity: '1', unit: '', percent: '', base: '', hst: true });
const d2 = (c: number | null | undefined) => (c ? (c / 100).toFixed(2) : '');

export const InvoiceBuilder: ClientComp<{ inv?: GeneralInvoiceIn; base: string; cars?: Array<{ id: string; name: string }>; preset?: Pick<GeneralInvoiceIn, 'to_name' | 'to_email' | 'to_phone' | 'to_address'> & { booking?: string; claim?: string; vehicle_id?: string; owner_id?: string } }> = ({ p, ctx }) => {
  const { act } = useCall();
  const [pending, run] = useRun();
  const inv = p.inv, preset = p.preset ?? {}, cars = p.cars ?? [];
  const [f, setF] = useState({ to_name: inv?.to_name ?? preset.to_name ?? '', to_email: inv?.to_email ?? preset.to_email ?? '', to_phone: inv?.to_phone ?? preset.to_phone ?? '', to_address: inv?.to_address ?? preset.to_address ?? '',
    booking: inv?.booking_number ?? preset.booking ?? '', claim: inv?.company_claim_number ?? preset.claim ?? '', vehicle_id: inv?.vehicle_id ?? preset.vehicle_id ?? '', due_on: inv?.due_on ?? '', notes: inv?.notes ?? '' });
  const [lines, setLines] = useState<DraftLine[]>(() => (inv?.lines?.length ? inv.lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unit: d2(l.unit_cents), percent: '', base: '', hst: l.hst })) : [blank()]));
  // REQ-1528: the booking's held deposit, taken off when the invoice is sent
  const { opsread } = useMoneyAct();
  const [off, setOff] = useState(d2(inv?.deposit_cents));
  const [dep, setDep] = useState<DepositOff | null>(null);
  // the draft of the first press: pressing again after a refusal to send changes it, never makes another invoice
  const [id, setId] = useState(inv?.id);
  const [msg, setMsg] = useState<Msg>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => (k === 'to_name' ? billTo(s, preset, v) : { ...s, [k]: v }));
  const setLine = (i: number, x: Partial<DraftLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...x } : l)));
  const t = totals(lines);
  const offCents = depositCents(off, f.booking), booking = f.booking.trim();
  useEffect(() => {
    let live = true;
    const h = setTimeout(async () => {
      const r = booking ? await opsread<DepositOff>('invoices', { deposit_for: booking, invoice: id ?? '' }) : null;
      if (live) setDep(r?.ok ? r.data : null);
    }, 300);
    return () => { live = false; clearTimeout(h); };
    // opsread is made on every draw
  }, [booking, id]);
  const save = (send: '' | 'email' | 'link') => run(async () => {
    setMsg(null);
    const r = await act<{ id: string }>('ops', 'invoice_save', { id, ...f, deposit_cents: offCents, owner_id: inv?.owner_id ?? preset.owner_id ?? '', lines: lines.map((l) => { const x = linePayload(l); return { description: x.description, quantity: x.quantity, unit_cents: x.unit_cents, hst: x.hst }; }) });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setId(r.data.id);
    if (send) {
      const s = await act<{ invoice_number: string }>('ops', 'invoice_send', { id: r.data.id, email: send === 'email' });
      if (!s.ok) { setMsg({ ok: false, text: `Saved as a draft, not sent: ${s.message}` }); return; }
    }
    ctx.open(`${p.base}${p.base.includes('?') ? '&' : '?'}invoice=${r.data.id}`);
  });
  return (
    <View style={{ gap: space.sm }} testID="gi-builder">
      <VoiceFillAs testID="gi-voice" as={INVOICE_VOICE} onApply={(v) => {
        setF((s) => ({ ...s, to_name: v.name ?? s.to_name, to_email: v.email ?? s.to_email, to_phone: v.phone ?? s.to_phone, booking: v.booking ?? s.booking, claim: v.claim ?? s.claim, due_on: v.due_on ?? s.due_on }));
        setLines((ls) => putLines(ls, v.lines, (l) => ({ ...blank(), ...l })));
      }} />
      <Field label="Who it is for (name or company)" value={f.to_name} onChangeText={set('to_name')} testID="gi-to_name" />
      <Field label="Email (to send it)" value={f.to_email} onChangeText={set('to_email')} keyboardType="email-address" autoCapitalize="none" testID="gi-to_email" />
      <Field label="Phone (optional)" value={f.to_phone} onChangeText={set('to_phone')} keyboardType="phone-pad" />
      <Field label="Address on the invoice (optional)" value={f.to_address} onChangeText={set('to_address')} />
      <Field label="Booking number (optional)" value={f.booking} onChangeText={set('booking')} placeholder="CC-10000" autoCapitalize="characters" />
      <Field label="Claim number (optional)" value={f.claim} onChangeText={set('claim')} placeholder="CLM-1001" autoCapitalize="characters" />
      {cars.length ? <Select label="Car (optional)" value={f.vehicle_id} onChange={set('vehicle_id')} options={[['', 'None, or from the booking'], ...cars.map((c) => [c.id, c.name] as [string, string])]} /> : null}
      <WhenField label="Due (empty: set when sent)" mode="date" value={f.due_on} onChange={set('due_on')} />
      <Text style={type.label}>Lines</Text>
      {lines.map((l, i) => (
        <View key={i} style={{ gap: space.xs }} testID={`gi-line-${i}`}>
          <Field label="Description" value={l.description} onChangeText={(v) => setLine(i, { description: v })} testID={`gi-l${i}-desc`} />
          <Row style={{ alignItems: 'flex-start' }}><View style={{ flex: 1 }}><Field label="Quantity" value={l.quantity} keyboardType="decimal-pad" onChangeText={(v) => setLine(i, { quantity: v })} /></View>
            <View style={{ flex: 1 }}><Field label="Price ($)" value={l.unit} keyboardType="decimal-pad" onChangeText={(v) => setLine(i, { unit: v })} testID={`gi-l${i}-price`} /></View></Row>
          <Check sw label="HST 13%" on={l.hst} onChange={(v) => setLine(i, { hst: v })} />
          {lines.length > 1 ? <Button label="Remove" variant="ghost" size="sm" onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))} /> : null}
        </View>))}
      <Button label="Add a line" variant="outline" size="sm" onPress={() => setLines((ls) => [...ls, blank()])} />
      <Field label="Note on the invoice" value={f.notes} onChangeText={set('notes')} multiline />
      {dep?.available_cents || offCents > 0 ? <>
        <Field label="Take off the deposit ($)" value={off} onChangeText={setOff} keyboardType="decimal-pad" testID="gi-deposit" />
        <Button label="Use all of it" variant="outline" size="sm" disabled={!dep?.available_cents || !t.total} onPress={() => setOff(d2(Math.min(dep?.available_cents ?? 0, t.total)))} testID="gi-deposit-all" />
      </> : null}
      {booking && depositNote(dep, t.total, offCents) ? <Text style={type.small} testID="gi-deposit-note">{depositNote(dep, t.total, offCents)}</Text> : null}
      <View testID="gi-totals"><Pair k="Before HST" v={$(t.subtotal)} /><Pair k="HST" v={$(t.hst)} /><Pair k="Total" v={$(t.total)} strong />
        {offCents > 0 ? <><Pair k="Deposit taken off" v={`-${$(offCents)}`} /><Pair k="Left to pay" v={$(Math.max(0, t.total - offCents))} strong /></> : null}</View>
      <Said m={msg} />
      <Button label={pending ? 'Saving' : 'Save the draft'} variant="outline" disabled={pending || !f.to_name.trim()} onPress={() => save('')} />
      <Button label="Save and get the link" variant="outline" disabled={pending || !f.to_name.trim()} onPress={() => save('link')} testID="gi-link" />
      <Button label="Save and send by email" disabled={pending || !f.to_name.trim() || !f.to_email.trim()} onPress={() => save('email')} testID="gi-send" />
    </View>
  );
};

// ---------------------------------------------------------------- ClaimForm, ClaimItemForm (web features/company-claims/ClaimForms.tsx)
const KINDS: Array<[string, string]> = [['repair', 'Repair'], ['damage', 'Damage'], ['accident', 'Accident'], ['theft', 'Theft'], ['vandalism', 'Vandalism'], ['mechanical', 'Mechanical'], ['glass', 'Glass'], ['towing', 'Towing'], ['other', 'Other']];
const STATUSES: Array<[string, string]> = [['open', 'Open'], ['estimating', 'Getting estimates'], ['in_repair', 'In repair'], ['waiting_recovery', 'Waiting to recover money'], ['closed', 'Closed'], ['written_off', 'Written off']];
const ITEMS: Array<[string, string]> = [['estimate', 'Estimate'], ['invoice', 'Repair invoice (we paid)'], ['receipt', 'Receipt (we paid)'], ['cost', 'Other cost (we paid)'], ['recovery', 'Money recovered'], ['photo', 'Photo'], ['note', 'Note']];
interface ClaimIn { id?: string; claim_number?: string; vehicle_id?: string; occurred_on?: string; kind?: string; description?: string; status?: string; handler_id?: string | null;
  booking_number?: string | null; insurer_claim_number?: string | null; insurer_ref?: string | null; expected_recovery_cents?: number | null; recover_from?: string | null }

export const ClaimForm: ClientComp<{ c?: ClaimIn; cars: Array<{ id: string; name: string }>; staff: Array<{ id: string; name: string }>; base: string }> = ({ p, ctx }) => {
  const { act } = useCall();
  const [pending, run] = useRun();
  const c = p.c;
  const [f, setF] = useState({ vehicle_id: c?.vehicle_id ?? '', occurred_on: c?.occurred_on ?? '', kind: c?.kind ?? 'repair', description: c?.description ?? '', status: c?.status ?? 'open',
    handler_id: c?.handler_id ?? '', booking: c?.booking_number ?? '', insurer_claim: c?.insurer_claim_number ?? '', insurer_ref: c?.insurer_ref ?? '',
    expected: c?.expected_recovery_cents ? (c.expected_recovery_cents / 100).toFixed(2) : '', recover_from: c?.recover_from ?? 'none' });
  const [msg, setMsg] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = () => run(async () => {
    const r = await act<{ id: string; claim_number: string }>('ops', 'company_claim_save', { id: c?.id, vehicle_id: f.vehicle_id, occurred_on: f.occurred_on, kind: f.kind, description: f.description, status: f.status,
      handler_id: f.handler_id || undefined, booking: f.booking, insurer_claim: f.insurer_claim, insurer_ref: f.insurer_ref, expected_recovery_cents: f.expected ? dollars(f.expected) : null, recover_from: f.recover_from });
    if (!r.ok) { setMsg(r.message); return; }
    setMsg(null); ctx.open(`${p.base}?claim=${r.data.claim_number}`);
  });
  return (
    <View style={{ gap: space.sm }} testID="cc-form">
      <Field label="Booking (optional: fills the car and the renter)" value={f.booking} onChangeText={set('booking')} placeholder="CC-10000" autoCapitalize="characters" testID="cc-booking" />
      <Select label="Car" value={f.vehicle_id} onChange={set('vehicle_id')} options={[['', 'From the booking'], ...p.cars.map((x) => [x.id, x.name] as [string, string])]} testID="cc-vehicle_id" />
      <WhenField label="Date it happened" mode="date" value={f.occurred_on} onChange={set('occurred_on')} />
      <Select label="Type" value={f.kind} onChange={set('kind')} options={KINDS} testID="cc-kind" />
      <Select label="Status" value={f.status} onChange={set('status')} options={STATUSES} testID="cc-status" />
      <Select label="Handled by" value={f.handler_id} onChange={set('handler_id')} options={[['', 'Me'], ...p.staff.map((x) => [x.id, x.name] as [string, string])]} />
      <Field label="Insurer claim number (optional)" value={f.insurer_claim} onChangeText={set('insurer_claim')} />
      <Field label="Insurer reference (optional)" value={f.insurer_ref} onChangeText={set('insurer_ref')} />
      <Field label="Expect to recover ($)" value={f.expected} keyboardType="decimal-pad" onChangeText={set('expected')} />
      <Select label="Recover from" value={f.recover_from} onChange={set('recover_from')} options={[['none', 'Nobody'], ['renter', 'The renter'], ['insurer', 'The insurer'], ['owner', 'The owner'], ['several', 'Several']]} />
      <Field label="What happened" value={f.description} onChangeText={set('description')} multiline testID="cc-description" />
      {msg ? <Notice tone="bad">{msg}</Notice> : null}
      <Button label={pending ? 'Saving' : c?.id ? 'Save the claim' : 'Open the claim'} disabled={pending} onPress={save} testID="cc-save" />
    </View>
  );
};

export const ClaimItemForm: ClientComp<{ claim: string }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [f, setF] = useState({ kind: 'estimate', amount: '', from_party: 'insurer', on_date: '', vendor: '', description: '' });
  const [file, setFile] = useState<Picked | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const money = !['photo', 'note'].includes(f.kind);
  // REQ-1370: a line with a file is kept on the phone at once and sent in the background
  const group = `claim-item:${p.claim}`;
  useArrivals(group, () => { setMsg({ ok: true, text: 'Added.' }); ctx.reload(); });
  const add = () => run(async () => {
    const item = { claim: p.claim, kind: f.kind, amount_cents: money ? dollars(f.amount) : null, from_party: f.kind === 'recovery' ? f.from_party : null, on_date: f.on_date, vendor: f.vendor, description: f.description };
    if (file) {
      if (!(await queueFor(group, f.kind, file, { via: 'portal', action: 'claims.claimItem', p: JSON.stringify({ item }), name: file.name }))) { setMsg({ ok: false, text: NOT_KEPT }); return; }
      setMsg(null);
    } else {
      const r = (await fn('claims.claimItem', { item })) as { ok: boolean; message?: string };
      if (!r.ok) { setMsg({ ok: false, text: r.message ?? 'Not added.' }); return; }
      setMsg({ ok: true, text: 'Added.' }); ctx.reload();
    }
    setF((s) => ({ ...s, amount: '', vendor: '', description: '' })); setFile(null);
  });
  return (
    <View style={{ gap: space.sm }} testID="cc-item">
      <Select label="Add" value={f.kind} onChange={set('kind')} options={ITEMS} testID="ci-kind" />
      {money ? <Field label="Amount ($, with tax)" value={f.amount} keyboardType="decimal-pad" onChangeText={set('amount')} testID="ci-amount" /> : null}
      {f.kind === 'recovery' ? <Select label="Recovered from" value={f.from_party} onChange={set('from_party')} options={[['renter', 'The renter'], ['insurer', 'The insurer'], ['owner', 'The owner'], ['other', 'Someone else']]} /> : null}
      <WhenField label="Date" mode="date" value={f.on_date} onChange={set('on_date')} />
      {money && f.kind !== 'recovery' ? <Field label="Shop or vendor" value={f.vendor} onChangeText={set('vendor')} /> : null}
      <Field label={f.kind === 'note' ? 'Note' : 'Description (optional)'} value={f.description} onChangeText={set('description')} />
      <FilePick label={`File (photo${f.kind === 'photo' ? '' : ', optional'})`} value={file} onChange={setFile} name="claim" />
      <Said m={msg} />
      <Sending group={group} />
      <Button label={pending ? 'Adding' : 'Add to the claim'} disabled={pending} onPress={add} testID="ci-add" />
    </View>
  );
};

// ---------------------------------------------------------------- DepositChange (web features/money/DepositChange.tsx)
export const DepositChange: ClientComp<{ number: string; nowCents: number; held: boolean; hold: PlacedHold | null; refresh?: boolean }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [sure, setSure] = useState<number | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const next = centsOf(amount);
  const hold = p.hold;
  const newHold = hold && next ? newHoldCents(next, hold) : 0;
  const save = () => run(async () => {
    setMsg(null);
    if (next === null || next < 0) { setMsg({ ok: false, text: 'Enter the new deposit in dollars (0 or more).' }); return; }
    if (next === p.nowCents && (!hold || newHold === hold.cents)) { setMsg({ ok: false, text: 'That is the deposit now.' }); return; }
    if (reason.trim().length < 3) { setMsg({ ok: false, text: 'Type why it changes.' }); return; }
    let text = `Deposit is now ${$(next)}.`;
    if (hold) {
      if (next > 0 && sure !== newHold) { setMsg({ ok: false, text: 'Tick the box to confirm the new hold.' }); return; }
      const h = (await fn('money.reauthorizeHold', { booking: p.number, deposit_cents: next, hold_cents: newHold, reason: reason.trim() })) as { ok: boolean; message?: string; data?: { ok: boolean; message?: string; unclear?: boolean; release_waiting?: boolean } };
      if (!h.ok || !h.data) { setMsg({ ok: false, text: h.message ?? 'Not saved.' }); return; }
      if (!h.data.ok) { setMsg({ ok: false, text: h.data.unclear ? h.data.message ?? '' : `${h.data.message ?? 'The card was declined.'} The old hold and the old deposit stay.` }); return; }
      text += h.data.release_waiting ? ' The new hold is in place. The bank has not confirmed the release of the old one yet: it is asked again automatically.' : ' The new hold is in place and the old one is released.';
    } else {
      const r = (await fn('money.offersDo', { action: 'booking_staff_edit', p: { booking: p.number, changes: { deposit_cents: next }, lines: {}, reason: reason.trim(), tell_renter: false } })) as { ok: boolean; message?: string };
      if (!r.ok) { setMsg({ ok: false, text: r.message ?? 'Not saved.' }); return; }
    }
    setMsg({ ok: true, text });
    setOpen(false); setAmount(''); setReason(''); setSure(null);
    ctx.reload();
  });
  if (!open) return <View style={{ gap: space.sm }}><Said m={msg} /><Button label="Change the deposit amount" variant="outline" size="sm" onPress={() => setOpen(true)} testID="deposit-change-open" /></View>;
  return (
    <View style={{ gap: space.sm }} testID="deposit-change">
      <Field label={`New deposit ($, now ${$(p.nowCents)})`} value={amount} keyboardType="decimal-pad" onChangeText={setAmount} testID="dc-amount" />
      <Field label="Why" value={reason} onChangeText={setReason} testID="dc-reason" />
      {hold?.card && newHold > 0 ? <Check label={`Place a new hold of ${$(newHold)} on ${hold.card}, then release the old hold of ${$(hold.cents)}. If the card refuses, nothing changes.`} on={sure === newHold} onChange={(v) => setSure(v ? newHold : null)} testID="dc-sure" /> : null}
      {hold && !hold.card ? <Notice tone="bad">No saved card for a new hold. Release this hold, change the amount, then send a deposit link.</Notice> : null}
      <Said m={msg} />
      <Row>{!hold || hold.card ? <Button label={pending ? (hold ? 'Asking the bank' : 'Saving') : hold ? 'Change the deposit and the hold' : 'Save the change'} size="sm" disabled={pending} onPress={save} testID="dc-save" /> : null}<Button label="Cancel" variant="ghost" size="sm" onPress={() => setOpen(false)} /></Row>
    </View>
  );
};

// ---------------------------------------------------------------- TiresForm (web features/vehicles/TiresForm.tsx)
const SEASONS: Array<[string, string]> = [['', 'Not recorded'], ['summer', 'Summer'], ['winter', 'Winter'], ['all_season', 'All-season'], ['all_weather', 'All-weather (snowflake)']];
export const TiresForm: ClientComp<{ vehicleId: string; size: string | null; season: string | null }> = ({ p }) => {
  const { fn } = useCall();
  const [pending, run] = useRun();
  const [s, setS] = useState(p.size ?? '');
  const [t, setT] = useState(p.season ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const save = () => run(async () => {
    const r = (await fn('cars.setTires', { vehicle_id: p.vehicleId, tire_size: s, tire_season: t })) as { ok: boolean; message?: string };
    setMsg(r.ok ? { ok: true, text: 'Saved.' } : { ok: false, text: r.message ?? 'Not saved.' });
  });
  return (
    <View style={{ gap: space.sm }} testID="vehicle-tires-form">
      <Field label="Tire size" value={s} onChangeText={setS} placeholder="225/45R17" autoCapitalize="characters" testID="tire-size" />
      <Select label="On the car now" value={t} onChange={setT} options={SEASONS} testID="tire-season" />
      <Said m={msg} />
      <Button label={pending ? 'Saving' : 'Save the tires'} disabled={pending} onPress={save} testID="tire-save" />
    </View>
  );
};
