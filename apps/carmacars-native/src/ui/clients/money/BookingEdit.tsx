import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { View } from 'react-native';
import { Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { cents, feeEditPayload, fmt, instantOfTorontoInput, lineHelp, mayWaiveHere, torontoInputOf, when } from './pure';
import { Btn, DateTimeBox, Info, Lines, More, Msg, Panel, Pick, refusal, Small, Toggle, useMoneyAct, useRun, type MsgState } from './parts';
import { BalanceActions } from './balance';
import type { Fees } from './BookingFees';
import { CarPick } from '../common/car-pick';

// REQ-842: web/src/features/money/BookingEdit.tsx#BookingEdit: edit a confirmed, on trip, returned or (an Admin) closed booking
// in one form, repriced by the database, with the edits list.
export interface EditForm {
  booking_number: string; status: string; refusal: string | null; admin: boolean;
  now: { pickup_at: string; return_at: string; vehicle_id: string; vehicle: string; billable_days: number; rental_charge_cents: number; km_allowance_per_day: number; deposit_cents: number; notes: string | null; total_cents: number; custom_price: boolean; pickup_place?: string | null; return_place?: string | null };
  cars: Array<{ id: string; name: string; plate: string | null; car_code: string | null }>;
  edits: Array<{ at: string; by: string | null; status: string; reason: string | null; told_renter: boolean; changes: Array<{ label: string; field: string }>; total_before_cents: number; total_after_cents: number }>;
}
const local = (iso: string) => torontoInputOf(iso);
const at = (v: string) => new Date(instantOfTorontoInput(v) ?? v);

/** What the edit would do, from the rolled-back run (booking_edit_preview) */
interface Shape { pickup_at: string; return_at: string; billable_days: number; rental_charge_cents: number; deposit_cents: number; total_cents: number }
interface Preview { before: Shape; after: Shape; result: { changed?: boolean; note?: string; open_cents?: number } }
type Start = 'edit' | 'extend' | null;

/** REQ-1456: the extension already open on this booking, so nobody makes a second one here. */
interface OpenExtension { seq: number; status: string; new_return_at: string; section?: { key: string; label: string } | null }
const openExtensionWords = (e: OpenExtension): string => `${e.status === 'requested' ? `The renter already asked to extend to ${when(e.new_return_at)} and waits for an answer.`
  : `An extension to ${when(e.new_return_at)} is already waiting for the renter's payment.`} ${e.section ? `Finish it under ${e.section.label}` : 'Finish that one'} instead of extending here as well.`;

export const BookingEdit: ClientComp<{ x: EditForm; fees: Fees | null; start?: Start; openExtension?: OpenExtension | null }> = ({ p, ctx }) =>
  <Edit key={p.start ?? 'closed'} x={p.x} fees={p.fees} start={p.start ?? null} openExtension={p.openExtension ?? null} ctx={ctx} />;

/** Before and after, in words. */
function effect({ before: b, after: a, result: r }: Preview): string {
  const up = a.total_cents - b.total_cents;
  return ['Before and after, not saved yet.',
    b.return_at !== a.return_at || b.pickup_at !== a.pickup_at ? `Dates: ${when(b.pickup_at)} to ${when(b.return_at)} becomes ${when(a.pickup_at)} to ${when(a.return_at)} (${b.billable_days} to ${a.billable_days} days).` : '',
    `Rental ${fmt(b.rental_charge_cents)} to ${fmt(a.rental_charge_cents)}. Total with fees and tax ${fmt(b.total_cents)} to ${fmt(a.total_cents)} (${up >= 0 ? '+' : '-'}${fmt(Math.abs(up))}).`,
    b.deposit_cents !== a.deposit_cents ? `Deposit ${fmt(b.deposit_cents)} to ${fmt(a.deposit_cents)}.` : `Deposit stays ${fmt(a.deposit_cents)}.`,
    (r.open_cents ?? 0) > 0 ? `${fmt(r.open_cents!)} would be left to collect: after saving, send the payment link here.` : '',
    r.changed === false && r.note ? r.note : ''].filter(Boolean).join(' ');
}

function Edit({ x, fees, start, openExtension, ctx }: { x: EditForm; fees: Fees | null; start: Start; openExtension: OpenExtension | null; ctx: ClientCtx }) {
  const { offers, fn } = useMoneyAct();
  const [open, setOpen] = useState(!!start && !x.refusal);
  // Extend shows only the new return; Show every field opens the whole form
  const [extendOnly, setExtendOnly] = useState(start === 'extend');
  const [pv, setPv] = useState<{ key: string; p: Preview } | null>(null);
  const [f, setF] = useState({ pickup_at: local(x.now.pickup_at), return_at: local(x.now.return_at), vehicle_id: x.now.vehicle_id, daily: '', rental: '', km: String(x.now.km_allowance_per_day), deposit: '', notes: x.now.notes ?? '', reason: '', pickup_place: x.now.pickup_place ?? '', return_place: x.now.return_place ?? '' });
  const [lines, setLines] = useState<Record<string, string>>({});
  const [tell, setTell] = useState(false);
  const [waive, setWaive] = useState(false);
  const [waiveReason, setWaiveReason] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  if (x.refusal && !x.edits.length) return null;
  const newDays = Math.max(1, Math.ceil((at(f.return_at).getTime() - at(f.pickup_at).getTime()) / 86_400_000));
  const sameRate = Number.isFinite(newDays) && newDays !== x.now.billable_days && x.now.billable_days > 0 && cents(f.rental) === null
    ? { days: newDays, cents: Math.round(x.now.rental_charge_cents * newDays / x.now.billable_days) } : null;
  const shortNotice = fees?.lines.find((l) => l.key === 'lead_time' && l.amount_cents > 0) ?? null;
  const extending = at(f.return_at).getTime() > new Date(x.now.return_at).getTime();
  const waiveHere = mayWaiveHere(!!shortNotice, extending, x.admin);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const build = () => {
    if (Number.isNaN(at(f.pickup_at).getTime()) || Number.isNaN(at(f.return_at).getTime())) return { error: 'Enter the pickup and the return as a date and a time.' };
    const changes: Record<string, unknown> = {};
    if (f.pickup_at !== local(x.now.pickup_at)) changes.pickup_at = at(f.pickup_at).toISOString();
    if (f.return_at !== local(x.now.return_at)) changes.return_at = at(f.return_at).toISOString();
    if (f.vehicle_id !== x.now.vehicle_id) changes.vehicle_id = f.vehicle_id;
    // the daily rate or the charge for the whole trip, not both
    if (cents(f.daily) !== null && cents(f.rental) !== null) return { error: 'Type the daily rate or the rental charge for the whole trip, not both.' };
    if (cents(f.daily) !== null) changes.daily_rate_cents = cents(f.daily);
    if (cents(f.rental) !== null) changes.rental_charge_cents = cents(f.rental);
    if (f.km !== String(x.now.km_allowance_per_day) && f.km.trim()) changes.km_allowance_per_day = Number(f.km);
    if (x.admin && cents(f.deposit) !== null) changes.deposit_cents = cents(f.deposit);
    if (f.notes !== (x.now.notes ?? '')) changes.notes = f.notes;
    if (f.pickup_place !== (x.now.pickup_place ?? '')) changes.pickup_place = f.pickup_place;
    if (f.return_place !== (x.now.return_place ?? '')) changes.return_place = f.return_place;
    const typed = Object.fromEntries(Object.entries(lines).filter(([, v]) => cents(v) !== null).map(([k, v]) => [k, cents(v) as number]));
    // REQ-1146: 0 removes a fee (with the reason); an Admin's waiver takes the short-notice line off on any edit
    const w = feeEditPayload({ lines: typed, reason: f.reason, admin: x.admin, extending, shortNotice: !!shortNotice, waive, waiveReason });
    if ('error' in w) return { error: w.error };
    const { lines: fl, reason, ...waiver } = w;
    if (!Object.keys(changes).length && !Object.keys(fl).length) return { error: 'Nothing changed yet: change a date, the car, a price or a fee.' };
    const p = { booking: x.booking_number, changes, lines: fl, reason: reason || undefined, ...waiver };
    return { p, key: JSON.stringify(p) };
  };
  const built = open ? build() : null;
  const fresh = !!(pv && built && 'key' in built && pv.key === built.key);
  // first press: the effect before and after (nothing saved); second press, on the same values: saved
  const check = () => run(async () => {
    setMsg(null);
    const c = build();
    if ('error' in c) { setMsg({ ok: false, text: c.error! }); return; }
    const r = await fn<Preview>('money.offersRead', { what: 'booking_edit_preview', p: c.p });
    if (!r.ok) { setPv(null); setMsg({ ok: false, text: refusal(r) }); return; }
    setPv({ key: c.key!, p: r.data });
  });
  const save = () => run(async () => {
    setMsg(null);
    const c = build();
    if ('error' in c) { setMsg({ ok: false, text: c.error! }); return; }
    const r = await offers<{ total_before_cents: number; total_cents: number; open_cents: number }>('booking_staff_edit', { ...c.p, tell_renter: tell });
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: `Saved. Total ${fmt(r.data.total_before_cents)} to ${fmt(r.data.total_cents)}.${r.data.open_cents > 0 ? ` ${fmt(r.data.open_cents)} to collect (Money tab).` : ''}${tell ? ' The renter has an email with what changed.' : ''}` });
    setPv(null); setOpen(false); setLines({}); setF((s) => ({ ...s, daily: '', rental: '', deposit: '', reason: '' })); ctx.reload();
  });
  return (
    <Panel title={extendOnly ? 'Extend the booking' : 'Edit the booking'} aside={!x.refusal && !open ? <Btn label="Edit" onPress={() => setOpen(true)} testID="be-open" /> : undefined} testID="booking-edit">
      {x.refusal ? <Small muted>{x.refusal}.</Small> : !open ? <Small muted>Dates (extend or shorten), car, rental charge, fees, kilometres{x.admin ? ', deposit' : ''} and the note, even on trip{x.admin ? ' or closed' : ''}. Each edit is recorded.</Small> : null}
      {open ? <View>
        {openExtension ? <Notice tone="warn">{openExtensionWords(openExtension)}</Notice> : null}
        {extendOnly ? null : <DateTimeBox label="Pickup" value={f.pickup_at} onChange={set('pickup_at')} testID="be-pickup_at" />}
        <DateTimeBox label="Return" value={f.return_at} onChange={set('return_at')} testID="be-return_at" />
        <Small>Now {x.now.billable_days} days. A new length keeps the rate of the booked period, and each per-trip fee (like the Protection Plan) scales with it.</Small>
        {shortNotice && waiveHere ? <View testID="be-waive-sn">
          <Toggle label={`Waive short-notice upcharge${!waive && shortNotice.amount_cents > 0 ? ` (${shortNotice.label ?? 'short notice'}: ${fmt(shortNotice.amount_cents)} before tax)` : ''}`} on={waive} onChange={setWaive} testID="be-waive-sn-switch" />
          {waive ? <Field label="Why it is waived (required, kept in the history)" value={waiveReason} maxLength={500} onChangeText={setWaiveReason} placeholder="For example: regular renter, agreed on the phone" testID="be-waive-sn-reason"
            help={waiveReason.trim().length < 3 ? 'Type the reason: the waiver is not applied without it.' : undefined} /> : null}
        </View> : null}
        {sameRate ? <View testID="be-same-rate"><Notice tone="info">{`Same rate as the booked period: about ${sameRate.days} days, rental about ${fmt(sameRate.cents)} (${fmt(Math.round(x.now.rental_charge_cents / Math.max(1, x.now.billable_days)))} a day). Per-trip fees scale the same way. Type a rental charge to set another price.`}</Notice></View> : null}
        {extendOnly ? null : <>
        <CarPick label="Car" value={f.vehicle_id} onChange={set('vehicle_id')} testID="be-vehicle_id" options={x.cars.map((c) => [c.id, `${c.name}${c.car_code ? `, ${c.car_code}` : ''}${c.plate ? `, ${c.plate}` : ''}`] as [string, string])} />
        {f.vehicle_id !== x.now.vehicle_id && x.status === 'on_rent' ? <Small>A swap during the trip: the car it leaves goes to Out of service until Fleet checks it.</Small> : null}
        <Field label="Pickup place or address" value={f.pickup_place} onChangeText={set('pickup_place')} testID="be-pickup_place" />
        <Field label="Return place or address" value={f.return_place} onChangeText={set('return_place')} testID="be-return_place" />
        <Field label={`Daily rate ($ a day, before fees and tax; now about ${fmt(Math.round(x.now.rental_charge_cents / Math.max(1, x.now.billable_days)))}; the rental charge follows)`} keyboardType="decimal-pad" value={f.daily} onChangeText={set('daily')} testID="be-daily" />
        <Field label={`Rental charge for the whole trip, before fees and tax ($, now ${fmt(x.now.rental_charge_cents)}; empty: keep, or reprice for new dates)`} keyboardType="decimal-pad" value={f.rental} onChangeText={set('rental')} testID="be-rental" />
        <Field label="Kilometres a day" keyboardType="number-pad" value={f.km} onChangeText={set('km')} testID="be-km" />
        {x.admin ? <Field label={`Deposit ($, now ${fmt(x.now.deposit_cents)})`} keyboardType="decimal-pad" value={f.deposit} onChangeText={set('deposit')} testID="be-deposit" /> : null}
        {(fees?.lines ?? []).map((l) => (
          <Info key={l.key} text={lineHelp(l.key.startsWith('addon:') ? 'addon' : l.key)} label={`What is ${l.label}?`}>
            <Field label={`${l.label} ($ for the trip, now ${fmt(l.amount_cents)})`} keyboardType="decimal-pad" value={lines[l.key] ?? ''} onChangeText={(v) => setLines((s) => ({ ...s, [l.key]: v }))} testID={`be-fee-${l.key}`} />
          </Info>))}
        <Field label="Note on the booking" multiline value={f.notes} onChangeText={set('notes')} testID="be-notes" />
        </>}
        <Field label="Why (kept with the edit; needed to remove a fee: type 0)" value={f.reason} onChangeText={set('reason')} testID="be-reason" />
        <Toggle label="Email the renter what changed (leave it off for a silent correction)" on={tell} onChange={setTell} testID="be-tell" />
        <Small muted>To have the renter accept and sign before the change applies, use Propose a change on the Changes tab instead.</Small>
        {fresh ? <View testID="be-preview"><Notice tone="info">{effect(pv!.p)}</Notice></View> : null}
        {fresh ? <Btn key="save" label={pending ? 'Saving' : 'Save the changes'} disabled={pending} busy={pending} onPress={save} testID="be-save" />
          : <Btn key="check" label={pending ? 'Working it out' : 'Show the effect'} disabled={pending} busy={pending} onPress={check} testID="be-check" />}
        {extendOnly ? <Btn kind="ghost" label="Show every field" onPress={() => setExtendOnly(false)} testID="be-all-fields" /> : null}
        <Btn kind="quiet" label="Cancel" onPress={() => { setOpen(false); setPv(null); }} />
      </View> : null}
      <View testID="be-msg"><Msg msg={msg} /></View>
      {msg?.ok && fees?.parts ? <BalanceActions ctx={ctx} booking={x.booking_number} open={fees.parts.balance} rental={fees.parts.rental} fees={fees.parts.fees} card={fees.card} reach={fees.renter_reach} why={f.reason || 'the changes to your booking'} /> : null}
      {x.edits.length > 0 ? <More label={`Edits (${x.edits.length})`} testID="be-edits">
        <Lines items={newestFirst(x.edits, 'at').map((e) => `${when(e.at)}${e.by ? `, ${e.by}` : ''}: ${e.changes.map((c) => c.label).join(', ')}; total ${fmt(e.total_before_cents)} to ${fmt(e.total_after_cents)}${e.reason ? ` (${e.reason})` : ''}${e.told_renter ? ', renter told' : ', not sent to the renter'}`)} />
      </More> : null}
    </Panel>
  );
}
