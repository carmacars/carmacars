// Mirrors web/src/features/owner-billing/TermsPanel.tsx (TermsPanel).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Badge, Button, Check, Field, H3, Notice, P, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { dollars, dollarsText, fmtDay, moneyText, Pick, Problem, Sheet, pctOf, toCents, useAct } from './lib';
import { METHODS } from './ApproveStep';

// Negotiated terms: the owner's default for their cars with the date they apply from; each car's first and last month
// invoice and its Vehicle Schedule versions. A car whose Vehicle Schedule is signed gets an updated schedule for the owner
// to sign (one click after the warning).
type T = { insurance_fee_cents: number | null; tracker_fee_cents: number | null; revenue_share_bps: number | null; install_fee_cents: number | null; first_last_cents: number | null;
  one_off_fees?: Array<{ description: string; amount_cents: number; hst: boolean }>; effective_from?: string; effective_to?: string | null; note?: string | null; id?: string };
type FirstLastAction = 'send' | 'deduct' | 'draft' | 'paid' | 'none';
interface FirstLast { choice: FirstLastAction | null; amount_cents: number | null; at: string | null; by: string | null; default_cents: number | null; needed: boolean; first_fees_from?: 'request' | 'payout'; default_action?: 'send' | 'deduct';
  invoice: { invoice_number: string; status: string; total_cents: number } | null }
interface CarTerms { vehicle_id: string; name: string; mode: string; billing_case: string; resolved: T & { sources: Record<string, string>; standard: T }; rows: T[];
  schedule: (T & { schedule_number: string; signed_at: string | null; first_last_set: boolean }) | null;
  versions: Array<{ schedule_number: string; signed_at: string | null; insurance_fee_cents: number; revenue_share_bps: number; superseded_at: string | null }>; first_last?: FirstLast }
interface TermsData { owner: { rows: T[]; current: T | null }; standard: T | null; cars: CarTerms[] }

const CHOICES: Array<[FirstLastAction, string]> = [['send', 'Send invoice now (bank debit on the 15th)'], ['deduct', 'Deduct from payouts'], ['draft', 'Draft only'], ['paid', 'Already paid'], ['none', 'No invoice']];

function FirstLastChoice({ c, paths, today, reload }: { c: CarTerms; paths: string[]; today: string; reload: () => void }) {
  const a = useAct<{ choice: string; invoice: { invoice_number: string; status: string } | null }>();
  const st = c.first_last!;
  const [action, setAction] = useState<FirstLastAction | ''>(st.default_action ?? '');
  const choices = CHOICES.filter(([k]) => k !== 'deduct' || st.first_fees_from === 'payout');
  const [amount, setAmount] = useState(dollars(st.amount_cents ?? st.default_cents));
  const [method, setMethod] = useState('e_transfer');
  const [on, setOn] = useState(today);
  const [ref, setRef] = useState('');
  const label = CHOICES.find(([k]) => k === st.choice)?.[1];
  const submit = () => {
    if (!action) return;
    void a.fn('chooseFirstLast', { c: { vehicle_id: c.vehicle_id, action, amount_cents: action === 'none' ? undefined : toCents(amount),
      payment: action === 'paid' ? { method, received_on: on, reference: ref || undefined, note: method === 'other' ? ref : undefined } : undefined }, paths }, (r) => { if (r.ok) reload(); });
  };
  return (
    <View testID="first-last-choice" style={{ gap: space.sm }}>
      <Text style={type.small}><Text style={{ fontWeight: '700' }}>First and last month invoice:</Text>{' '}
        {st.invoice ? `invoice ${st.invoice.invoice_number} (${st.invoice.status}, ${dollarsText(st.invoice.total_cents)}). Change it on the invoice screen.`
          : label ? `${label}${st.choice !== 'none' && st.amount_cents ? `, ${dollarsText(st.amount_cents)}` : ''}${st.by ? ` (${st.by})` : ''}.`
          : 'not decided. Nothing is invoiced until you choose.'}</Text>
      {!st.invoice && st.choice !== 'none' ? <View style={{ gap: space.sm }}>
        <Pick label="What to do" value={action} onChange={(v) => setAction(v as FirstLastAction)} options={choices} testID="first-last" />
        {action && action !== 'none' ? <Field label="Amount before HST ($)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" help="Default 2 x the Insurance Fee; any exact amount." testID="first-last-amount" /> : null}
        {action === 'paid' ? <>
          <Pick label="Paid by" value={method} onChange={setMethod} options={METHODS} />
          <WhenField label="Date received" mode="date" value={on} onChange={setOn} />
          <Field label={`${method === 'cheque' ? 'Cheque number' : 'Reference'}${['cash', 'other'].includes(method) ? ' (optional)' : ''}`} value={ref} onChangeText={setRef} testID="first-last-reference" />
        </> : null}
        <Problem res={a.res} />
        <Button label={a.pending ? 'Saving' : action === 'send' ? 'Send the invoice' : 'Save the choice'} busy={a.pending} disabled={!action} onPress={submit} testID="first-last-save" hint={!action ? 'Choose what to do first' : undefined} />
        {!action ? <Small>Choose what to do first</Small> : null}
      </View> : null}
    </View>
  );
}

const FIELDS: Array<[keyof T, string, 'money' | 'pct']> = [['insurance_fee_cents', 'Insurance Fee a month ($)', 'money'], ['tracker_fee_cents', 'Tracker Fee a month ($)', 'money'],
  ['revenue_share_bps', 'Management fee (Revenue Share, %)', 'pct'], ['install_fee_cents', 'Install Fee ($)', 'money'], ['first_last_cents', 'First and last month amount ($)', 'money']];

function TermsForm({ base, ownerId, today, paths, testId, reload }: { base: T; ownerId: string; today: string; paths: string[]; testId: string; reload: () => void }) {
  const a = useAct<{ saved: string | null; needs_resign: boolean; message?: string; note?: string }>();
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([k, , kind]) => [k, kind === 'pct' ? pctOf(base[k] as number | null) : dollars(base[k] as number | null)])));
  const [from, setFrom] = useState(today);
  const [note, setNote] = useState('');
  const [fees, setFees] = useState<Array<{ description: string; amount: string; hst: boolean }>>((base.one_off_fees ?? []).map((f) => ({ description: f.description, amount: dollars(f.amount_cents), hst: f.hst })));
  const [warn, setWarn] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const payload = (confirm: boolean) => {
    const t: Record<string, unknown> = { owner_id: ownerId, effective_from: from, note, confirm_resign: confirm,
      one_off_fees: fees.filter((f) => f.description.trim()).map((f) => ({ description: f.description.trim(), amount_cents: toCents(f.amount), hst: f.hst })) };
    for (const [k, , kind] of FIELDS) {
      const raw = (v[k] ?? '').trim();
      t[k] = raw === '' ? null : kind === 'pct' ? Math.round(Number(raw) * 100) : toCents(raw);
    }
    return t;
  };
  const submit = (confirm: boolean) => { setDone(null); void a.fn('saveTerms', { t: payload(confirm), paths }, (r) => {
    if (!r.ok) return;
    if (r.data.needs_resign && !r.data.saved) { setWarn(r.data.message ?? 'The Vehicle Schedule is signed: the owner must sign an updated one.'); return; }
    setWarn(null); setDone(r.data.note ?? 'Saved.'); reload();
  }); };
  return (
    <View testID={testId} style={{ gap: space.sm }}>
      {FIELDS.map(([k, l]) => (
        <Field key={k} label={l} value={v[k] ?? ''} onChangeText={(x) => setV({ ...v, [k]: x })} keyboardType="decimal-pad" testID={`terms-${k}`} placeholder={k === 'first_last_cents' ? '2 x the Insurance Fee' : 'Not negotiated'} />))}
      <WhenField label="Applies from" mode="date" value={from} onChange={setFrom} testID="terms-from" />
      <Small>Leave a field empty to keep the standard grid for it. These apply to the owner's cars whose terms are set from that date.</Small>
      <Text style={type.label}>One-off fees agreed (optional)</Text>
      {fees.map((f, i) => (
        <Sheet key={i}>
          <Field label="Description" value={f.description} placeholder="For example: registration fee" onChangeText={(x) => setFees(fees.map((y, j) => (j === i ? { ...y, description: x } : y)))} />
          <Field label="Amount ($)" value={f.amount} placeholder="0.00" keyboardType="decimal-pad" onChangeText={(x) => setFees(fees.map((y, j) => (j === i ? { ...y, amount: x } : y)))} />
          <Check label="HST" on={f.hst} onChange={(x) => setFees(fees.map((y, j) => (j === i ? { ...y, hst: x } : y)))} />
          <Button variant="outline" label="Remove" onPress={() => setFees(fees.filter((_, j) => j !== i))} />
        </Sheet>))}
      <Button variant="outline" label="Add a one-off fee" onPress={() => setFees([...fees, { description: '', amount: '', hst: true }])} />
      <Field label="Note (staff only, optional)" value={note} onChangeText={setNote} />
      {warn ? <Appear><View testID="terms-resign-warning" style={{ gap: space.sm }}>
        <Notice tone="warn" title="The owner must sign an updated Vehicle Schedule">{warn}</Notice>
        <Row><Button label="Create the updated schedule and email the owner to sign" disabled={a.pending} onPress={() => submit(true)} testID="terms-resign" /><Button variant="ghost" label="Cancel" onPress={() => setWarn(null)} /></Row>
      </View></Appear> : null}
      <Problem res={a.res} />
      {done ? <View testID="terms-saved"><Notice tone="ok">{done}</Notice></View> : null}
      <Button label={a.pending ? 'Saving' : 'Save the terms'} busy={a.pending} onPress={() => submit(false)} testID="terms-save" />
    </View>
  );
}

export const TermsPanel: ClientComp<{ data: TermsData; ownerId: string; today: string }> = ({ p, ctx }) => {
  const { data, ownerId, today } = p;
  const paths = [`/admin/owners/${ownerId}`];
  const cur = data.owner.current;
  return (
    <View testID="terms-panel" style={{ gap: space.lg }}>
      <Sheet>
        <H3>The owner's terms (default for their cars)</H3>
        <Small>{cur ? `In force from ${fmtDay(cur.effective_from)}${cur.effective_to ? ` to ${fmtDay(cur.effective_to)}` : ''}.` : 'Nothing negotiated: the standard grid applies.'}{data.standard ? ` Standard grid: ${moneyText(data.standard.insurance_fee_cents)} insurance, ${moneyText(data.standard.tracker_fee_cents)} tracker, ${pctOf(data.standard.revenue_share_bps)}% share.` : ''}</Small>
        <TermsForm base={cur ?? { insurance_fee_cents: null, tracker_fee_cents: null, revenue_share_bps: null, install_fee_cents: null, first_last_cents: null }} ownerId={ownerId} today={today} paths={paths} testId="terms-owner-form" reload={ctx.reload} />
        {data.owner.rows.length > 0 ? data.owner.rows.map((r) => (
          <P key={r.id}><Text style={type.small}>From {fmtDay(r.effective_from)}{r.effective_to ? ` to ${fmtDay(r.effective_to)}` : ''}: {[r.insurance_fee_cents !== null && `${moneyText(r.insurance_fee_cents)} insurance`, r.tracker_fee_cents !== null && `${moneyText(r.tracker_fee_cents)} tracker`, r.revenue_share_bps !== null && `${pctOf(r.revenue_share_bps)}% share`,
            r.install_fee_cents !== null && `${moneyText(r.install_fee_cents)} install`, r.first_last_cents !== null && `${dollarsText(r.first_last_cents)} first and last`].filter(Boolean).join(', ') || 'grid'}{r.note ? ` · ${r.note}` : ''}</Text></P>)) : null}
      </Sheet>
      {data.cars.filter((c) => !['turo_only', 'shareholder'].includes(c.billing_case) && (c.first_last?.needed || c.versions.length > 1)).map((c) => (
        <Sheet key={c.vehicle_id} testID="terms-car">
          <H3>{c.name}</H3>
          <Row><Badge label={c.schedule ? (c.schedule.signed_at ? `${c.schedule.schedule_number} signed ${fmtDay(c.schedule.signed_at)}` : `${c.schedule.schedule_number}, not signed`) : 'Terms not set'} tone="muted" /></Row>
          {c.first_last?.needed ? <FirstLastChoice c={c} paths={paths} today={today} reload={ctx.reload} /> : null}
          {c.versions.length > 1 ? <Small>Vehicle Schedule versions: {c.versions.map((x) => `${x.schedule_number} (${moneyText(x.insurance_fee_cents)}, ${pctOf(x.revenue_share_bps)}%${x.signed_at ? `, signed ${fmtDay(x.signed_at)}` : ''})`).join(' · ')}</Small> : null}
        </Sheet>))}
    </View>
  );
};
