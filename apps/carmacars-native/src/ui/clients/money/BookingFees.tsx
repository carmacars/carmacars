import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Field } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { cents, isInsurerFee, lineHelp, money, when } from './pure';
import { B, Btn, Info, Lines, More, Msg, Panel, Pick, refusal, Small, Toggle, useMoneyAct, useRun, type MsgState } from './parts';
import { BalanceActions } from './balance';

// REQ-842: web/src/features/money/BookingFees.tsx#BookingFees: the fees of a booking, each changeable on its own, a charge
// of its own, back to the computed amount, and the history of the changes.
export interface Fees {
  booking_number: string; status: string; may_edit: boolean; total_cents: number; open_cents: number;
  lines: Array<{ key: string; label: string; amount_cents: number; hst_cents: number; set_by_hand: boolean; reason: string | null; paid: boolean }>;
  addable: Array<{ key: string; label: string; suggested_cents?: number | null }>; days?: number | null;
  parts?: { rental: number; fees: number; balance: number }; card?: { brand: string; last4: string } | null; renter_reach?: { email: boolean; mobile: boolean } | null;
  history: Array<{ label: string; before_cents: number | null; after_cents: number | null; reason: string | null; status: string; by: string | null; at: string }>;
}
const fmt = (c: number | null | undefined) => (c === null || c === undefined ? 'none' : money(Number(c), { cents: true }));
const PER_DAY = ['young_driver_18_20', 'young_driver_21_25', 'additional_driver'];
export function suggestText(key: string, c: number, days: number | null | undefined): string {
  if (!PER_DAY.includes(key) || !days || days < 2 || c % days !== 0) return `${fmt(c)} for these dates`;
  return `${fmt(c / days)} a day x ${days} days = ${fmt(c)} for these dates`;
}

export const BookingFees: ClientComp<{ x: Fees; withBalance?: boolean }> = ({ p, ctx }) => <FeesCard x={p.x} withBalance={p.withBalance ?? true} ctx={ctx} />;

function FeesCard({ x, withBalance, ctx }: { x: Fees; withBalance: boolean; ctx: ClientCtx }) {
  const { offers } = useMoneyAct();
  const [edit, setEdit] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [add, setAdd] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const [own, setOwn] = useState({ label: '', amount: '', hst: true });
  const [why, setWhy] = useState<string | undefined>(undefined);
  const addOwn = () => run(async () => {
    setMsg(null);
    const r = await offers<{ total_cents: number; open_cents: number }>('booking_custom_fee', { booking: x.booking_number, label: own.label, amount_cents: cents(own.amount), hst: own.hst, reason: reason.trim() || undefined });
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setWhy(`${own.label} added`); setMsg({ ok: true, text: `Added. Total ${fmt(r.data.total_cents)}.` }); setOwn({ label: '', amount: '', hst: true }); ctx.reload();
  });
  const rows = [...x.lines, ...(add ? [{ key: add, label: x.addable.find((a) => a.key === add)?.label ?? add, amount_cents: 0, hst_cents: 0, set_by_hand: false, reason: null, paid: false }] : [])];
  const changed = Object.entries(typed).filter(([, v]) => v.trim() !== '' && cents(v) !== null);
  const save = () => run(async () => {
    setMsg(null);
    if (!changed.length) { setMsg({ ok: false, text: 'Type the new amount of at least one fee.' }); return; }
    if (changed.some(([, v]) => cents(v) === 0) && reason.trim().length < 3) { setMsg({ ok: false, text: 'Type why the fee is removed (kept with the booking).' }); return; }
    const lines = Object.fromEntries(changed.map(([k, v]) => [k, cents(v)]));
    const r = await offers<{ total_cents: number; total_before_cents: number; open_cents: number; offer_version?: number }>('booking_fees_change', { booking: x.booking_number, lines, reason: reason.trim() || undefined });
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: r.data.offer_version ? `Saved. Total ${fmt(r.data.total_before_cents)} to ${fmt(r.data.total_cents)}; the renter has the updated offer (version ${r.data.offer_version}).`
      : `Saved. Total ${fmt(r.data.total_before_cents)} to ${fmt(r.data.total_cents)}; ${r.data.open_cents > 0 ? `${fmt(r.data.open_cents)} to collect.` : 'nothing more to collect.'}` });
    setWhy(changed.map(([k, v]) => `${rows.find((l) => l.key === k)?.label ?? k} ${fmt(cents(v))}`).join(', '));
    setTyped({}); setReason(''); setEdit(false); setAdd(''); ctx.reload();
  });
  const reset = (k: string) => run(async () => {
    const r = await offers('booking_fees_change', { booking: x.booking_number, lines: { [k]: null }, reason: 'Back to the computed amount' });
    setMsg(r.ok ? { ok: true, text: 'Back to the computed amount.' } : { ok: false, text: refusal(r) });
    if (r.ok) ctx.reload();
  });
  const ownWhy = !own.label.trim() || !cents(own.amount) ? 'Enter the fee name and the amount first' : null;
  return (
    <Panel title="Fees" aside={x.may_edit && !edit ? <Btn kind="ghost" label="Change or add a fee" onPress={() => setEdit(true)} testID="bf-edit" /> : undefined} testID="booking-fees">
      {rows.length === 0 ? <Small muted>No fees on this booking.</Small> : <View testID="bf-lines">
        {rows.map((l) => (
          <View key={l.key} testID={`bf-line-${l.key}`} style={{ paddingVertical: space.xs, borderBottomWidth: 0.5, borderBottomColor: color.line }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.sm }}>
              <View style={{ flexShrink: 1 }}>
                <Info text={lineHelp(l.key.startsWith('addon:') ? 'addon' : l.key)} label={`What is ${l.label}?`}><Text style={[type.body, { color: color.ink }]}>{l.label}</Text></Info>
              </View>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink, fontVariant: ['tabular-nums'] }]}>{fmt(l.amount_cents)}</Text>
            </View>
            {l.set_by_hand || l.paid ? <Text style={type.small}>{l.set_by_hand ? `(set by hand${l.reason ? `: ${l.reason}` : ''})` : ''}{l.paid ? ' · paid' : ''}</Text> : null}
            {edit && l.set_by_hand ? <Btn kind="quiet" label="Back to computed" disabled={pending} onPress={() => reset(l.key)} /> : null}
            {edit ? (isInsurerFee(l.key) ? <Small muted>A rate a day: change it on the Insurance replacement card</Small>
              : <Field label={`${l.label}: new amount ($)`} keyboardType="decimal-pad" placeholder={(l.amount_cents / 100).toFixed(2)} value={typed[l.key] ?? ''} onChangeText={(v) => setTyped((t) => ({ ...t, [l.key]: v }))} testID={`bf-fee-${l.key}`} />) : null}
          </View>))}
      </View>}
      {edit ? <View>
        {x.addable.length > 0 && !add ? <Pick label="Add a fee not on the booking" value={add} testID="bf-add"
          onChange={(k) => { setAdd(k); const sug = x.addable.find((a) => a.key === k)?.suggested_cents; if (k && sug) setTyped((t) => ({ ...t, [k]: (sug / 100).toFixed(2) })); }}
          options={x.addable.map((a) => [a.key, `${a.label}${a.suggested_cents ? ` (${suggestText(a.key, a.suggested_cents, x.days)})` : ''}`] as [string, string])} /> : null}
        <View testID="bf-own" style={{ marginBottom: space.md }}>
          <Small><B>Or a charge of its own</B> (the renter sees what you type)</Small>
          <Field label="What it is for" value={own.label} onChangeText={(v) => setOwn((o) => ({ ...o, label: v }))} testID="bf-own-label" />
          <Field label="Amount before HST ($)" keyboardType="decimal-pad" value={own.amount} onChangeText={(v) => setOwn((o) => ({ ...o, amount: v }))} testID="bf-own-amount" />
          <Toggle label="Plus HST" on={own.hst} onChange={(v) => setOwn((o) => ({ ...o, hst: v }))} />
          <Btn kind="ghost" label="Add the charge" disabled={pending || !!ownWhy} why={ownWhy} onPress={addOwn} testID="bf-own-add" />
        </View>
        <Field label="Reason (optional)" value={reason} onChangeText={setReason} testID="bf-reason" />
        <Small muted>Amounts before HST; 0 removes a fee (with the reason). {['confirmed', 'on_rent', 'returned'].includes(x.status) ? 'The booking is confirmed: a higher fee is more to collect on the Money tab; a lower one leaves a credit to refund.' : ['offered', 'pending_payment'].includes(x.status) ? 'The offer is changed in place and the renter gets the updated offer: no need to withdraw it.' : 'The offer and the price follow.'}</Small>
        <Btn label={pending ? 'Saving' : 'Save the fees'} disabled={pending} busy={pending} onPress={save} testID="bf-save" />
        <Btn kind="quiet" label="Cancel" onPress={() => { setEdit(false); setTyped({}); setAdd(''); }} />
      </View> : null}
      <View testID="bf-msg"><Msg msg={msg} /></View>
      {withBalance && x.parts ? <BalanceActions ctx={ctx} booking={x.booking_number} open={x.parts.balance} rental={x.parts.rental} fees={x.parts.fees} card={x.card} reach={x.renter_reach} why={why} /> : null}
      {x.history.length > 0 ? <More label={`Changes to the fees (${x.history.length})`} testID="bf-history">
        <Lines items={newestFirst(x.history, 'at').map((h) => `${when(h.at)}: ${h.label} ${fmt(h.before_cents)} to ${fmt(h.after_cents)}${h.by ? `, by ${h.by}` : ''}${h.reason ? ` (${h.reason})` : ''}, booking ${h.status.replace(/_/g, ' ')}`)} />
      </More> : null}
    </Panel>
  );
}
