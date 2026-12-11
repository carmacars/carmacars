// Mirrors web/src/features/owner-billing/ApproveStep.tsx (ApproveStep, InvoiceChoice).
import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Check, Field, H3, Notice, Pair, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { space, type } from '@/theme';
import type { ClientComp } from '../types';
import { ask, dollars, dollarsText, hstOf, Pick, Problem, Sheet, pctOf, toCents, useAct } from './lib';

// Approve, step "Terms and first invoice": for each car the terms pre-filled from the negotiated defaults (or the grid),
// edited to the cent; then which invoices to make, each sent now, kept as a draft or recorded as already paid. Nothing is
// sent before Approve.
const SOURCE_LABEL: Record<string, string> = { car: 'set for this car', owner: "the owner's terms", other_car: 'from their other car', standard: 'standard grid', mode: 'set by the management mode', two_months: '2 x the Insurance Fee' };
type Terms = { insurance_fee_cents: number; tracker_fee_cents: number; revenue_share_bps: number; install_fee_cents: number; first_last_cents: number;
  sources: Record<string, string>; standard: Record<string, number>; one_off_fees: Array<{ description: string; amount_cents: number; hst: boolean }> };
interface PlanCar { vehicle_id: string; name: string; onboarding_status: string; mode: string; method: string | null; shareholder: boolean; options: Array<{ method: string; label: string; recommended: boolean }>;
  terms: Terms; pending_terms: Record<string, unknown> | null; invoices: Array<{ invoice_number: string; status: string; total_cents: number; kind: string }>; lease_tier?: 'regular' | 'troubled' | null; lease_cents?: number | null }
interface Plan { id: string; application_number: string; status: string; trackers_available: boolean; today: string; entered_by_name: string | null; signing_method: string | null;
  plan: Record<string, { terms?: Record<string, number>; invoices?: Array<Record<string, unknown>> }> | null; cars: PlanCar[]; fleet_supplier?: boolean;
  /** 6442: a salesperson brought the owner in; request is their pending commission request, if any */
  recruit?: { staff_name: string; request: { asked: string } | null } }

export type Action = 'send' | 'draft' | 'paid' | 'none' | 'deduct';
export interface Inv { on: boolean; amount: string; hst: boolean; action: Action; method: string; on_date: string; reference: string; paid: string; title: string }
interface CarState { mode: string; method: string; ins: string; trk: string; share: string; inst: string; fl: string; special: string; first_last: Inv; registration: Inv; tracker: Inv; custom: Inv & { desc: string } }
export const METHODS: Array<[string, string]> = [['e_transfer', 'e-Transfer'], ['cash', 'Cash'], ['cheque', 'Cheque'], ['bank_transfer', 'Bank transfer'], ['other', 'Other']];
export const inv = (today: string, on: boolean, amount: string, action: Action = 'send'): Inv => ({ on, amount, hst: true, action, method: 'e_transfer', on_date: today, reference: '', paid: '', title: '' });

function initial(c: PlanCar, today: string, proposed?: { terms?: Record<string, number>; invoices?: Array<Record<string, unknown>> }): CarState {
  const t = { ...c.terms, ...(proposed?.terms ?? {}) } as Terms;
  const fl = proposed?.terms?.first_last_cents ?? (proposed?.terms?.insurance_fee_cents ? proposed.terms.insurance_fee_cents * 2 : t.first_last_cents);
  const has = (type: string) => (proposed?.invoices ?? []).find((x) => x.type === type);
  const reg = c.terms.one_off_fees.find((f) => /registration/i.test(f.description));
  return {
    mode: c.mode, method: c.method ?? c.options.find((o) => o.recommended)?.method ?? c.options.find((o) => o.method === 'transfer')?.method ?? c.options[0]?.method ?? '',
    ins: dollars(t.insurance_fee_cents), trk: dollars(t.tracker_fee_cents), share: pctOf(t.revenue_share_bps), inst: dollars(t.install_fee_cents), fl: dollars(fl), special: '',
    first_last: inv(today, !c.invoices.some((x) => x.kind === 'upfront'), dollars(fl), ((has('first_last')?.action as Action) ?? 'draft')),
    registration: { ...inv(today, !!(has('registration') || reg), dollars(Number(has('registration')?.amount_cents ?? reg?.amount_cents ?? 0) || null), (has('registration')?.action as Action) ?? 'send'), title: 'Registration fee' },
    tracker: inv(today, false, dollars(t.install_fee_cents)),
    custom: { ...inv(today, false, '', 'draft'), desc: '' }
  };
}

/** One invoice to make: on or off, the amount, and send now, deduct from payouts, save as draft, already paid or no invoice. */
export function InvoiceChoice({ label, v, set, hstBps, children, testId, allowNone = false, noHst = false }: { label: string; v: Inv; set: (x: Inv) => void; hstBps: number; children?: ReactNode; testId: string; allowNone?: boolean; noHst?: boolean }) {
  const net = toCents(v.amount);
  const taxed = v.hst && !noHst;
  const total = Number.isFinite(net) ? net + (taxed ? hstOf(net, hstBps) : 0) : 0;
  const actions: Array<[string, string]> = [['send', 'Send now'], ['deduct', 'Deduct from payouts'], ['draft', 'Save as draft'], ['paid', 'Already paid'], ...(allowNone ? [['none', 'No invoice'] as [string, string]] : [])];
  return (
    <View testID={testId} style={{ gap: space.sm }}>
      <Check label={label} on={v.on} onChange={(on) => set({ ...v, on })} testID={`${testId}-on`} />
      {v.on ? <Appear><View style={{ gap: space.sm }}>
        {children}
        {v.action !== 'none' ? <>
          <Field label={noHst ? 'Amount ($)' : 'Amount before HST ($)'} value={v.amount} onChangeText={(x) => set({ ...v, amount: x })} keyboardType="decimal-pad" testID={`${testId}-amount`} />
          <Text style={type.small}>{taxed ? 'With HST' : 'Total, no HST'}: <Text testID={`${testId}-total`} style={{ fontWeight: '700' }}>{dollarsText(total)}</Text></Text>
        </> : null}
        <Pick label={`${label}: what to do`} value={v.action} onChange={(k) => set({ ...v, action: k as Action })} options={actions} testID={testId} />
        {v.action === 'paid' ? <Sheet>
          <Pick label="Paid by" value={v.method} onChange={(m) => set({ ...v, method: m })} options={METHODS} testID={`${testId}-method`} />
          <WhenField label="Date received" mode="date" value={v.on_date} onChange={(d) => set({ ...v, on_date: d })} testID={`${testId}-date`} />
          <Field label={`${v.method === 'cheque' ? 'Cheque number' : 'Reference'}${['cash', 'other'].includes(v.method) ? ' (optional)' : ''}`} value={v.reference} onChangeText={(x) => set({ ...v, reference: x })} testID={`${testId}-reference`} />
          <Field label="Amount received ($)" value={v.paid} onChangeText={(x) => set({ ...v, paid: x })} keyboardType="decimal-pad" placeholder={dollars(total)} help={`Empty: the full ${dollarsText(total)}. Less is a partial payment.`} />
        </Sheet> : null}
      </View></Appear> : null}
    </View>
  );
}

export const ApproveStep: ClientComp<{ plan: Plan; owner: string; isTest: boolean; hstBps: number; insuranceHst?: boolean }> = (props) =>
  props.p.plan.fleet_supplier ? <FleetApprove plan={props.p.plan} owner={props.p.owner} ctx={props.ctx} /> : <StandardApprove {...props} />;

// A fleet supplier's application: no terms or invoices. Each car goes on the lease at the tier he chose, from the delivery date.
function FleetApprove({ plan, owner, ctx }: { plan: Plan; owner: string; ctx: { reload: () => void } }) {
  const a = useAct<{ note: string | null }>();
  const cars = plan.cars.filter((c) => c.onboarding_status === 'intake');
  const [on, setOn] = useState(plan.today);
  if (!cars.length) return <Small>No car is waiting for approval.</Small>;
  const missing = cars.some((c) => !c.lease_tier);
  const submit = async () => {
    if (!(await ask(`Approve ${owner}? ${cars.map((c) => `${c.name}: ${c.lease_tier === 'troubled' ? 'Troubled' : 'Regular'}, ${dollarsText(c.lease_cents ?? 0).replace(/\.00$/, '')} a month`).join('; ')}. No invoice is made; the supplier signs in the owner portal.`, '', 'Approve'))) return;
    void a.fn('approveWithTerms', { applicationId: plan.id, cars: cars.map((c) => ({ vehicle_id: c.vehicle_id, terms: {}, invoices: [], delivered_on: on })) }, (r) => { if (r.ok) ctx.reload(); });
  };
  return (
    <View testID="approve-fleet" style={{ gap: space.sm }}>
      <Small>Fleet supplier: each car goes on the lease at the tier the supplier chose. No fees and no invoice: he is paid the lease a month on the 10th, for the month before. He signs his agreements in the owner portal only.</Small>
      <View testID="approve-fleet-cars">{cars.map((c) => <Pair key={c.vehicle_id} k={c.name} v={c.lease_tier ? `${c.lease_tier === 'troubled' ? 'Troubled' : 'Regular'}, ${dollarsText(c.lease_cents ?? 0).replace(/\.00$/, '')} a month` : 'No tier yet'} />)}</View>
      <WhenField label="Delivered on (the lease starts)" mode="date" value={on} onChange={setOn} testID="approve-fleet-delivered" />
      <Small>A tier chosen by mistake: correct it on the owner's Terms tab (Fleet lease) before you approve.</Small>
      <Problem res={a.res} />
      {a.res?.ok ? <Notice tone="ok">{`Approved: the cars are on the lease.${a.res.data.note ? ` ${a.res.data.note}` : ''}`}</Notice> : null}
      <Button label={a.pending ? 'Approving' : 'Approve'} busy={a.pending} disabled={missing} onPress={() => void submit()} testID="approve-fleet-submit" hint={missing ? 'Choose the lease tier of every car first' : undefined} />
      {missing ? <Small>Choose the lease tier of every car first</Small> : null}
    </View>
  );
}

function StandardApprove({ p, ctx }: { p: { plan: Plan; owner: string; isTest: boolean; hstBps: number; insuranceHst?: boolean }; ctx: { reload: () => void } }) {
  const { plan, owner, isTest, hstBps } = p;
  const insuranceHst = p.insuranceHst ?? false;
  const a = useAct<{ invoices: Array<Record<string, unknown>>; note: string | null }>();
  const cars = plan.cars.filter((c) => c.onboarding_status === 'intake');
  const [st, setSt] = useState<Record<string, CarState>>(() => Object.fromEntries(cars.map((c) => [c.vehicle_id, initial(c, plan.today, plan.plan?.[c.vehicle_id])])));
  const [problem, setProblem] = useState<string | null>(null);
  // 6442 (REQ-924): the salesperson's pending commission request is decided in the same approval
  const [cm, setCm] = useState({ pick: '', kind: 'flat', amount: '', rate: '', base: 'company_share', months: '12', whole: false });
  const pending = plan.recruit?.request ?? null;
  const commission = (): Record<string, unknown> | string | undefined => {
    if (!pending) return undefined;
    if (cm.pick === 'asked') return { decision: 'approve' };
    if (cm.pick === 'decline') return { decision: 'decline' };
    if (cm.pick !== 'change') return `Decide ${plan.recruit?.staff_name ?? 'the salesperson'}'s commission: approve it as asked, change it or decline it.`;
    if (cm.kind === 'flat') { const c = toCents(cm.amount); return Number.isFinite(c) && c >= 100 ? { decision: 'approve', kind: 'flat', amount_cents: c } : 'Enter the flat commission in dollars.'; }
    const bps = Math.round(Number(cm.rate) * 100);
    if (!Number.isFinite(bps) || bps < 1 || bps > 10000) return 'Enter the commission percent, for example 5.';
    const months = Math.round(Number(cm.months));
    if (!cm.whole && !(months >= 1 && months <= 120)) return 'Say for how many months the commission runs, or choose as long as the car is with us.';
    return { decision: 'approve', kind: 'percent', rate_bps: bps, base: cm.base, ...(cm.whole ? { while_enrolled: true } : { months }) };
  };
  const upd = (id: string, patch: Partial<CarState>) => setSt({ ...st, [id]: { ...st[id]!, ...patch } });
  const payment = (v: Inv) => ({ method: v.method, received_on: v.on_date, reference: v.reference || undefined, amount_cents: v.paid ? toCents(v.paid) : undefined, note: v.method === 'other' ? v.reference : undefined });
  const build = (): Array<Record<string, unknown>> | string => {
    const out: Array<Record<string, unknown>> = [];
    for (const c of cars) {
      const s = st[c.vehicle_id]!;
      const n = { ins: toCents(s.ins), trk: toCents(s.trk), inst: toCents(s.inst), fl: toCents(s.fl), share: Math.round(Number(s.share) * 100) };
      if (!c.shareholder && [n.ins, n.trk, n.inst, n.fl, n.share].some((x) => !Number.isFinite(x) || x < 0)) return `${c.name}: enter every amount in dollars and cents.`;
      const invoices: Array<Record<string, unknown>> = [];
      const add = (type: string, v: Inv, extra: Record<string, unknown> = {}) => {
        if (!v.on) return null;
        const amt = toCents(v.amount);
        if (!Number.isFinite(amt) || amt <= 0) return `${c.name}: enter the amount of each invoice.`;
        if (v.action === 'paid' && ['e_transfer', 'cheque', 'bank_transfer'].includes(v.method) && v.reference.trim().length < 3) return `${c.name}: enter the reference of the payment.`;
        invoices.push({ type, amount_cents: amt, hst: v.hst, action: v.action, ...(v.action === 'paid' ? { payment: payment(v) } : {}), ...extra });
        return null;
      };
      // the first and last month: the Admin's choice for this car; left unticked, nothing is invoiced and Today asks for it
      const firstLast = s.first_last.on && s.first_last.action === 'none' ? { action: 'none' } : undefined;
      const e1 = (firstLast ? null : add('first_last', s.first_last)) ?? add('registration', s.registration, { title: s.registration.title || 'Registration fee' })
        ?? (plan.trackers_available ? add('tracker_install', s.tracker) : null)
        ?? (s.custom.on ? (s.custom.desc.trim() ? add('custom', s.custom, { title: s.custom.title || undefined, lines: [{ description: s.custom.desc, quantity: 1, unit_amount_cents: toCents(s.custom.amount), hst: s.custom.hst }] }) : `${c.name}: describe the other invoice.`) : null);
      if (e1) return e1;
      if (s.first_last.on && !firstLast && toCents(s.first_last.amount) !== n.fl) return `${c.name}: the first and last invoice is ${dollarsText(toCents(s.first_last.amount))} but the terms say ${dollarsText(n.fl)}. Make them the same.`;
      out.push({ vehicle_id: c.vehicle_id, terms: c.shareholder ? { management_mode: s.mode, onboarding_method: s.method } : {
        management_mode: s.mode, onboarding_method: s.method || undefined, insurance_fee_cents: n.ins, tracker_fee_cents: n.trk, revenue_share_bps: n.share, install_fee_cents: n.inst,
        first_last_cents: n.fl, special_terms: s.special || undefined }, invoices, ...(firstLast ? { first_last: firstLast } : {}) });
    }
    return out;
  };
  const summary = cars.map((c) => { const s = st[c.vehicle_id]!; const parts = (['first_last', 'registration', 'tracker', 'custom'] as const).filter((k) => s[k].on).map((k) => `${k === 'first_last' ? 'first and last' : k === 'tracker' ? 'tracker install' : k === 'registration' ? 'registration fee' : 'other'} (${s[k].action === 'paid' ? 'paid' : s[k].action === 'draft' ? 'draft' : s[k].action === 'none' ? 'no invoice' : s[k].action === 'deduct' ? 'deduct from payouts' : 'send'})`); return `${c.name}: ${parts.length ? parts.join(', ') : 'no invoice'}${s.first_last.on ? '' : ' (first and last month: decide later, on the Terms tab)'}`; }).join('; ');
  const submit = async () => {
    setProblem(null);
    const cs = build();
    if (typeof cs === 'string') { setProblem(cs); return; }
    const cmm = commission();
    if (typeof cmm === 'string') { setProblem(cmm); return; }
    if (!(await ask(`Approve ${owner}? ${summary}. Invoices marked "Send now" are emailed${plan.entered_by_name ? '; the owner gets the set-up email' : '; the owner gets the approval email'}.`, '', 'Approve'))) return;
    void a.fn('approveWithTerms', { applicationId: plan.id, cars: cs, ...(cmm ? { commission: cmm } : {}) }, (r) => { if (r.ok) ctx.reload(); });
  };
  if (!cars.length) return <Small>No car is waiting for its terms.</Small>;
  const shared = cars.filter((c) => !c.shareholder);
  return (
    <View testID="approve-step" style={{ gap: space.sm }}>
      <Small>{`Check each car's terms and choose the invoices. Nothing is set or sent until you press Approve${isTest ? ' (a test owner: staff emails stay with the test accounts)' : ''}.`}</Small>
      {shared.length > 1 ? <View style={{ gap: space.xs }}>
        <Button variant="outline" label="Use these terms for every car" testID="approve-same-terms" onPress={() => {
          const first = shared[0]!; const f = st[first.vehicle_id]!;
          setSt(Object.fromEntries(cars.map((c) => { const s = st[c.vehicle_id]!; return [c.vehicle_id, c.shareholder || c.vehicle_id === first.vehicle_id ? s
            : { ...s, mode: f.mode, ins: f.ins, trk: f.trk, share: f.share, inst: f.inst, fl: f.fl, first_last: { ...s.first_last, amount: f.fl } }]; })));
        }} />
        <Small>{`Copies ${first(shared).name}'s numbers to the other cars.`}</Small>
      </View> : null}
      {cars.map((c) => {
        const s = st[c.vehicle_id]!;
        const src = (k: string) => SOURCE_LABEL[c.terms.sources[k] ?? ''] ?? '';
        return (
          <Appear key={c.vehicle_id}><Sheet testID="approve-car">
            <H3>{c.name}</H3>
            {c.pending_terms ? <Notice tone="warn">An assistant proposed terms for this car. They are filled in below.</Notice> : null}
            {plan.plan?.[c.vehicle_id] ? <Small>{`Filled in from what ${plan.entered_by_name ?? 'staff'} entered.`}</Small> : null}
            {!c.shareholder ? <>
              <Pick label="Management Mode" value={s.mode} onChange={(m) => upd(c.vehicle_id, { mode: m, share: m === 'self_managed' ? '0' : s.share })} options={[['managed', 'Managed'], ['self_managed', 'Self-Managed'], ['turo_only', 'Turo-Only']]} />
              {c.options.length > 0 && s.mode !== 'turo_only' ? <Pick label="Onboarding Method" value={s.method} onChange={(m) => upd(c.vehicle_id, { method: m })} options={c.options.map((o) => [o.method, `${o.label}${o.recommended ? ' (recommended)' : ''}`] as [string, string])} /> : null}
              <Field label="Insurance Fee a month ($)" value={s.ins} keyboardType="decimal-pad" help={src('insurance_fee_cents')} testID="approve-insurance"
                onChangeText={(v) => { const two = dollars(toCents(v) * 2); const keep = s.fl !== dollars(toCents(s.ins) * 2); upd(c.vehicle_id, { ins: v, ...(keep ? {} : { fl: two, first_last: { ...s.first_last, amount: two } }) }); }} />
              <Field label="Tracker Fee a month ($)" value={s.trk} onChangeText={(v) => upd(c.vehicle_id, { trk: v })} keyboardType="decimal-pad" help={src('tracker_fee_cents')} testID="approve-tracker" />
              <Field label="Management fee (Revenue Share, %)" value={s.share} onChangeText={(v) => upd(c.vehicle_id, { share: v })} keyboardType="decimal-pad" help={src('revenue_share_bps')} testID="approve-share" />
              <Field label="Install Fee ($)" value={s.inst} onChangeText={(v) => upd(c.vehicle_id, { inst: v })} keyboardType="decimal-pad" help={src('install_fee_cents')} />
              <Field label="First and last month amount ($)" value={s.fl} keyboardType="decimal-pad" help="Default 2 x the Insurance Fee; any exact amount" testID="approve-first-last"
                onChangeText={(v) => upd(c.vehicle_id, { fl: v, first_last: { ...s.first_last, amount: v } })} />
              <Field label="Special terms (optional)" value={s.special} onChangeText={(v) => upd(c.vehicle_id, { special: v })} />
              {c.invoices.length > 0 ? <Small>{`Already made for this car: ${c.invoices.map((x) => `${x.invoice_number} (${dollarsText(x.total_cents)}, ${x.status})`).join(', ')}.`}</Small> : null}
              {s.mode !== 'turo_only' ? <>
                <Text style={type.label}>First invoices</Text>
                <InvoiceChoice label="First and last month" v={s.first_last} hstBps={hstBps} testId="approve-inv-first-last" allowNone noHst={!insuranceHst} set={(x) => upd(c.vehicle_id, { first_last: x, fl: x.action === 'none' ? s.fl : x.amount })} />
                {!s.first_last.on ? <View testID="approve-first-last-later"><Small>First and last month: nothing is invoiced until you decide (Admin &gt; Today asks for it).</Small></View> : null}
                <InvoiceChoice label="Registration fee" v={s.registration} hstBps={hstBps} testId="approve-inv-registration" noHst={!insuranceHst} set={(x) => upd(c.vehicle_id, { registration: x })}>
                  {insuranceHst ? <Check label="Add HST" on={s.registration.hst} onChange={(v) => upd(c.vehicle_id, { registration: { ...s.registration, hst: v } })} /> : null}
                </InvoiceChoice>
                {plan.trackers_available
                  ? <InvoiceChoice label="Tracker install (its own invoice)" v={s.tracker} hstBps={hstBps} testId="approve-inv-tracker" set={(x) => upd(c.vehicle_id, { tracker: x })} />
                  : <Small>Tracker install: invoiced separately when trackers are available.</Small>}
                <InvoiceChoice label="Another invoice" v={s.custom} hstBps={hstBps} testId="approve-inv-custom" set={(x) => upd(c.vehicle_id, { custom: { ...s.custom, ...x } })}>
                  <Field label="Title" value={s.custom.title} onChangeText={(v) => upd(c.vehicle_id, { custom: { ...s.custom, title: v } })} />
                  <Field label="What it is for" value={s.custom.desc} onChangeText={(v) => upd(c.vehicle_id, { custom: { ...s.custom, desc: v } })} testID="approve-inv-custom-desc" />
                </InvoiceChoice>
              </> : null}
            </> : null}
          </Sheet></Appear>
        );
      })}
      {pending ? <Sheet testID="approve-commission">
        <H3>{`Commission for ${plan.recruit?.staff_name}`}</H3>
        <Small>{`Asked for: ${pending.asked}. Decide it here with the terms.`}</Small>
        <Pick label="Decision" value={cm.pick} onChange={(v) => setCm({ ...cm, pick: v })} options={[['', 'Choose'], ['asked', 'Approve as asked'], ['change', 'Approve with other terms'], ['decline', 'Decline the commission']]} />
        {cm.pick === 'change' ? <>
          <Pick label="Kind" value={cm.kind} onChange={(v) => setCm({ ...cm, kind: v })} options={[['flat', 'A flat amount'], ['percent', 'A percent']]} />
          {cm.kind === 'flat'
            ? <Field label="Amount ($)" value={cm.amount} keyboardType="decimal-pad" onChangeText={(v) => setCm({ ...cm, amount: v })} />
            : <>
              <Field label="Percent (%)" value={cm.rate} keyboardType="decimal-pad" onChangeText={(v) => setCm({ ...cm, rate: v })} />
              <Pick label="Of" value={cm.base} onChange={(v) => setCm({ ...cm, base: v })} options={[['company_share', "CarmaCars' share"], ['car_revenue', "The car's revenue"]]} />
              <Field label="Months" value={cm.months} keyboardType="number-pad" onChangeText={(v) => setCm({ ...cm, months: v })} />
              <Check label="As long as the car is with us" on={cm.whole} onChange={(v) => setCm({ ...cm, whole: v })} />
            </>}
        </> : null}
      </Sheet> : null}
      {problem ? <View testID="approve-problem"><Notice tone="bad">{problem}</Notice></View> : null}
      <Problem res={a.res} />
      {a.res?.ok && a.res.data.note ? <Notice tone="ok">{a.res.data.note}</Notice> : null}
      <Row><Button label={a.pending ? 'Approving' : 'Approve'} busy={a.pending} onPress={() => void submit()} testID="approve-confirm" /></Row>
    </View>
  );
}
const first = <T,>(l: T[]) => l[0]!;
