import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Field } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { feeForDays, INSURER_FEES, insurerFeesPayload, money, rateCents, rateProblem, typedFrom } from './pure';
import { B, Btn, DateBox, Msg, Panel, Pick, refusal, Small, useMoneyAct, useRun, type MsgState } from './parts';

// REQ-842: web/src/features/insurers/InsurerFeesCard.tsx#InsurerFeesCard (with InsurerFeesFields.tsx) and
// InsurerClaimEdit.tsx#InsurerClaimEdit.
export interface InsurerFeeRow { code: string; label: string; rate_cents: number | null; days: number; amount_cents: number | null; hst_cents: number | null }
const fmt = (c: number) => money(c, { cents: true });

interface FeesProps { booking: string; fees: InsurerFeeRow[]; editable: boolean }
export const InsurerFeesCard: ClientComp<FeesProps> = ({ p, ctx }) => <InsurerFees {...p} ctx={ctx} />;

function InsurerFees({ booking, fees, editable, ctx }: FeesProps & { ctx: ClientCtx }) {
  const { offers } = useMoneyAct();
  const before = Object.fromEntries(fees.filter((f) => f.rate_cents).map((f) => [f.code, f.rate_cents!]));
  const [edit, setEdit] = useState(false);
  const [typed, setTyped] = useState<Record<string, string>>(() => typedFrom(before));
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState<MsgState>(null);
  const [pending, run] = useRun();
  const days = fees[0]?.days ?? 0;
  const on = fees.filter((f) => f.rate_cents);
  const save = () => run(async () => {
    setMsg(null);
    if (INSURER_FEES.some((f) => rateProblem(typed[f.code]))) { setMsg({ ok: false, text: 'Type each rate a day in dollars and cents, or leave it empty.' }); return; }
    const p = insurerFeesPayload(typed, before);
    if (!Object.keys(p).length) { setMsg({ ok: false, text: 'Nothing changed yet.' }); return; }
    const r = await offers<{ total_cents: number; total_before_cents: number }>('insurer_fees_set', { booking, fees: p, reason: reason.trim() || undefined });
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: `Saved. Total ${fmt(r.data.total_before_cents)} to ${fmt(r.data.total_cents)}.` });
    setEdit(false); setReason(''); ctx.reload();
  });
  return (
    <View testID="booking-insurer-fees">
      <Text accessibilityRole="header" style={[type.small, { marginBottom: space.xs }]}><B>Charges to the insurer</B></Text>
      {on.length === 0 ? <Small muted>None on this booking (VLF, LDW, T&amp;LDW, PAP/PEC, Waiver Saver).</Small> : on.map((f) => (
        <View key={f.code} testID={`booking-insurer-fee-${f.code}`} style={{ paddingVertical: space.xs, borderBottomWidth: 0.5, borderBottomColor: color.line }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
            <Text style={[type.body, { color: color.ink, flexShrink: 1 }]}>{f.label}</Text>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink, fontVariant: ['tabular-nums'] }]}>{fmt(f.amount_cents ?? 0)}</Text>
          </View>
          <Text style={type.small}>{fmt(f.rate_cents!)} a day x {f.days} days</Text>
        </View>))}
      {editable && !edit ? <Btn kind="ghost" label={on.length ? 'Change the charges' : 'Add a charge'} onPress={() => { setTyped(typedFrom(before)); setEdit(true); }} testID="booking-insurer-fees-edit" /> : null}
      {edit ? <View>
        <View testID="bi-insurer-fees">
          <Text style={[type.label, { marginTop: space.sm }]}>Charges to the insurer (rate a day, before HST)</Text>
          <Small>Only what the insurer authorized. Each is the rate times the rental days, plus HST, and prints in its box on Blind Spot&apos;s agreement. Leave empty for none.</Small>
          {INSURER_FEES.map((f) => {
            const v = typed[f.code] ?? '';
            const bad = rateProblem(v);
            return <Field key={f.code} label={`${f.label} ($ a day)`} keyboardType="decimal-pad" value={v} editable={!pending} placeholder="0.00" testID={`bi-fee-${f.code}`}
              onChangeText={(x) => setTyped((t) => ({ ...t, [f.code]: x }))} error={bad} help={feeForDays(rateCents(v), days, fmt) || undefined} />;
          })}
        </View>
        <Field label="Reason (optional)" value={reason} onChangeText={setReason} />
        <Btn label={pending ? 'Saving' : 'Save the charges'} disabled={pending} busy={pending} onPress={save} testID="booking-insurer-fees-save" />
        <Btn kind="quiet" label="Cancel" onPress={() => { setEdit(false); setMsg(null); }} />
      </View> : null}
      <Msg msg={msg} />
    </View>
  );
}

// ---------------------------------------------------------------- InsurerClaimEdit.tsx
export interface InsurerClaimData {
  booking: string; bill_to: string; insurer_id: string | null; claim_number: string | null; adjuster_name: string | null; adjuster_email: string | null;
  adjuster_phone: string | null; policy_number: string | null; policy_province: string | null; authorized_days: number | null; authorized_until: string | null;
  authorized_daily_rate_cents: number | null; adjuster_id?: string | null; days?: number;
}
export type AdjusterOpt = { id: string; insurer_id: string; name: string | null; email: string | null; phone: string | null };
type K = 'bill_to' | 'insurer_id' | 'claim_number' | 'adjuster_name' | 'adjuster_email' | 'adjuster_phone' | 'policy_number' | 'policy_province' | 'authorized_days' | 'authorized_until' | 'authorized_daily_rate';
const BILL: Array<[string, string]> = [['renter', 'Renter'], ['insurer', 'Insurer pays rental and fees'], ['split', 'Insurer pays the rental only']];

interface ClaimProps { x: InsurerClaimData; insurers: Array<{ id: string; name: string }>; adjusters?: AdjusterOpt[]; compact?: boolean }
export const InsurerClaimEdit: ClientComp<ClaimProps> = ({ p, ctx }) => <Claim {...p} compact={p.compact ?? p.x.bill_to === 'renter'} ctx={ctx} />;

function Claim({ x, insurers, adjusters = [], compact, ctx }: ClaimProps & { ctx: ClientCtx }) {
  const { admin } = useMoneyAct();
  const init: Record<K, string> = {
    bill_to: x.bill_to, insurer_id: x.insurer_id ?? '', claim_number: x.claim_number ?? '', adjuster_name: x.adjuster_name ?? '', adjuster_email: x.adjuster_email ?? '',
    adjuster_phone: x.adjuster_phone ?? '', policy_number: x.policy_number ?? '', policy_province: x.policy_province ?? '', authorized_days: x.authorized_days?.toString() ?? '',
    authorized_until: x.authorized_until ?? '', authorized_daily_rate: x.authorized_daily_rate_cents == null ? '' : (x.authorized_daily_rate_cents / 100).toFixed(2)
  };
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(init);
  const [reason, setReason] = useState('');
  const [insName, setInsName] = useState('');
  const initAdj = x.adjuster_id ?? (x.adjuster_name || x.adjuster_email ? 'new' : '');
  const [adj, setAdj] = useState<string>(initAdj);
  const mine = adjusters.filter((a) => a.insurer_id === f.insurer_id);
  const [msg, setMsg] = useState<MsgState>(null);
  const days = Number(f.authorized_days) > 0 ? Number(f.authorized_days) : (x.days ?? 0);
  const [total, setTotal] = useState(() => (x.authorized_daily_rate_cents != null && days ? ((x.authorized_daily_rate_cents * days) / 100).toFixed(2) : ''));
  const typedTotal = Math.round(Number(total) * 100);
  const billed = f.authorized_daily_rate.trim() && days ? Math.round(Number(f.authorized_daily_rate) * 100) * days : null;
  const [pending, run] = useRun();
  const set = (k: K) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const save = () => run(async () => {
    setMsg(null);
    const changed = (Object.keys(init) as K[]).filter((k) => f[k].trim() !== init[k].trim());
    if (!changed.length && adj === initAdj && f.insurer_id !== 'new') { setMsg({ ok: false, text: 'Nothing changed yet.' }); return; }
    const p: Record<string, unknown> = { booking: x.booking };
    for (const k of changed) {
      if (k === 'authorized_daily_rate') p.authorized_daily_rate_cents = f[k].trim() ? Math.round(Number(f[k]) * 100) : '';
      else p[k] = f[k].trim();
    }
    if (changed.includes('bill_to') || changed.includes('insurer_id')) p.insurer_id = f.insurer_id;
    if (f.insurer_id === 'new') { if (!insName.trim()) { setMsg({ ok: false, text: 'Type the insurer\'s name.' }); return; } p.insurer_id = 'new'; p.insurer_name = insName.trim(); }
    if (adj && adj !== 'new') { p.adjuster_id = adj; delete p.adjuster_name; delete p.adjuster_email; delete p.adjuster_phone; }
    else if (adj === '' && initAdj !== '') { p.adjuster_id = ''; }
    if (reason.trim()) p.reason = reason.trim();
    const r = await admin('booking_insurer_save', p);
    if (!r.ok) { setMsg({ ok: false, text: refusal(r) }); return; }
    setMsg({ ok: true, text: 'Saved.' }); setOpen(false); ctx.reload();
  });
  const input = (k: K, l: string, kb: 'default' | 'phone-pad' | 'email-address' | 'number-pad' = 'default') =>
    <Field key={k} label={l} value={f[k]} onChangeText={set(k)} keyboardType={kb} autoCapitalize={kb === 'email-address' ? 'none' : undefined} testID={`ic-${k}`} />;
  const insurerName = insurers.find((i) => i.id === x.insurer_id)?.name;
  if (compact && !open) {
    return <Btn kind="ghost" label="Bill an insurer instead" onPress={() => { setOpen(true); setF((s) => ({ ...s, bill_to: 'insurer' })); }} testID="ic-bill-insurer" />;
  }
  return (
    <Panel title="Insurance claim and adjuster" aside={!open ? <Btn kind="ghost" label="Edit" onPress={() => setOpen(true)} testID="ic-open" /> : undefined} testID="insurer-claim-edit">
      {!open ? <Small>
        {x.bill_to === 'renter' ? 'Billed to the renter.' : `Billed to ${insurerName ?? 'the insurer'}${x.bill_to === 'split' ? ' (the rental only)' : ''}.`}
        {x.claim_number ? ` Claim ${x.claim_number}.` : ''}{x.adjuster_name ? ` Adjuster ${x.adjuster_name}` : ''}{x.adjuster_phone ? `, ${x.adjuster_phone}` : ''}{x.adjuster_email ? `, ${x.adjuster_email}` : ''}
        {!x.claim_number && !x.adjuster_name && x.bill_to === 'renter' ? ' No claim recorded.' : ''}</Small> : null}
      {open ? <View>
        <Pick label="Bill to" value={f.bill_to} onChange={set('bill_to')} options={BILL} testID="ic-bill_to" />
        <Pick label="Insurer" value={f.insurer_id} onChange={set('insurer_id')} testID="ic-insurer_id" options={[['', 'Choose'], ...insurers.map((i) => [i.id, i.name] as [string, string]), ['new', 'Not listed: add it']]} />
        {f.insurer_id === 'new' ? <Field label="Insurer's name" value={insName} onChangeText={setInsName} testID="ic-insurer_name" /> : null}
        {input('claim_number', 'Claim number')}
        <Pick label="Adjuster" value={adj} onChange={setAdj} testID="ic-adjuster" options={[['', 'None yet'], ...mine.map((a) => [a.id, `${a.name ?? a.email}${a.name && a.email ? ` (${a.email})` : ''}`] as [string, string]),
          ['new', mine.length ? 'Another adjuster: add them' : 'Add the adjuster']]} />
        {adj === 'new' ? <>{input('adjuster_name', 'Adjuster\'s name')}{input('adjuster_phone', 'Adjuster\'s phone', 'phone-pad')}{input('adjuster_email', 'Adjuster\'s email', 'email-address')}</> : null}
        {input('policy_number', 'Policy number')}
        {input('policy_province', 'Policy province')}
        <Field label="Authorized daily rate ($, empty: the rate sheet)" keyboardType="decimal-pad" value={f.authorized_daily_rate} testID="ic-authorized_daily_rate"
          onChangeText={(v) => { setF((s) => ({ ...s, authorized_daily_rate: v })); setTotal(v.trim() && days ? ((Math.round(Number(v) * 100) * days) / 100).toFixed(2) : ''); }} />
        <Field label={`Or the total authorized ($, ${days ? `${days} day${days === 1 ? '' : 's'}` : 'set the days first'})`} keyboardType="decimal-pad" value={total} editable={!!days} testID="ic-total"
          onChangeText={(v) => { setTotal(v); setF((s) => ({ ...s, authorized_daily_rate: v.trim() && days ? (Math.round((Number(v) * 100) / days) / 100).toFixed(2) : '' })); }} />
        {total.trim() && billed != null && Number.isFinite(typedTotal) && billed !== typedTotal ? <View testID="ic-total-note"><Small>
          That is ${(Math.round(typedTotal / days) / 100).toFixed(2)} a day, which bills ${(billed / 100).toFixed(2)}. To bill exactly ${(typedTotal / 100).toFixed(2)}, type that amount on the invoice line.</Small></View> : null}
        {input('authorized_days', 'Authorized days', 'number-pad')}
        <DateBox label="Authorized until" value={f.authorized_until} onChange={set('authorized_until')} testID="ic-authorized_until" />
        <Field label="Reason (needed when the rate differs from the rate sheet)" value={reason} onChangeText={setReason} testID="ic-reason" />
        {f.bill_to !== init.bill_to ? <Small>Changing who pays prices the booking again: the insurer&apos;s share and the renter&apos;s share are recalculated.</Small> : null}
        <Btn label="Save" disabled={pending} busy={pending} onPress={save} testID="ic-save" />
        <Btn kind="ghost" label="Cancel" onPress={() => { setF(init); setOpen(false); setMsg(null); }} />
      </View> : null}
      {msg ? <View testID="ic-msg"><Msg msg={msg} /></View> : null}
    </Panel>
  );
}
