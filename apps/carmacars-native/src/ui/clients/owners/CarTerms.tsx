// Mirrors web/src/features/owner-billing/CarTerms.tsx (CarTermsTable) with the words of owner-billing/terms-shared.ts.
import { newestFirst } from '@/ui/clients/common/rules';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Appear, Button, Card, Check, Field, H2, H3, Notice, Row, Small } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { color, space, type } from '@/theme';
import type { ClientComp } from '../types';
import { CarList } from '../common/car-filter';
import { dollars, dollarsText, fmtDay, Pick, Problem, Sheet, pctOf, toCents, useAct } from './lib';

// Owner terms per car: one card per car with its Insurance Fee and Tracker Fee a month, management fee (Revenue Share),
// Install Fee and Management Mode, and since when they apply. Edit turns the card into fields; Review asks the database what
// would happen (nothing saved); Confirm applies it. History lists every period and every change.
const MODE_LABEL: Record<string, string> = { managed: 'Managed', self_managed: 'Self-Managed', turo_only: 'Turo-Only' };
const STATUS_TEXT: Record<string, string> = { applied: 'Done', noticed: 'Notice given', awaiting_signature: 'Waiting for the owner', cancelled: 'Cancelled' };
type Money = { insurance_fee_cents: number | null; tracker_fee_cents: number | null; revenue_share_bps: number | null; install_fee_cents?: number | null };
interface Period extends Money { from: string | null; to: string | null; source: string; label: string; current: boolean; future: boolean }
interface Change { id: string; kind: string; status: string; created_at: string; notice_on: string; effective_from: string; before: Money; after: Money; reason: string | null; cancelled_reason: string | null;
  signed_method: string | null; owner_signed_at: string | null; notice: boolean; label: string; can_cancel?: boolean; mode_before?: string | null; mode_after?: string | null; method_after?: string | null }
type Opts = Record<string, Array<{ method: string; label: string; recommended: boolean }>>;
interface CarPay { arrangement: 'revenue_share' | 'flat_monthly'; monthly_cents: number | null; since: string | null; until: string | null;
  next: { arrangement: 'revenue_share' | 'flat_monthly'; monthly_cents?: number; from: string; until?: string | null } | null;
  periods: Array<{ id: string; monthly_cents: number; from: string; to: string | null; current: boolean; future: boolean; reason?: string | null; ended_reason?: string | null; by?: string | null; at: string }>; may_set: boolean; earliest?: string | null }
interface CarTermsRow { vehicle_id: string; name: string; plate: string | null; shareholder: boolean; state: 'not_set' | 'pending' | 'signed' | 'fixed'; enrolled: boolean; schedule_number: string | null; signed_at: string | null; mode: string; method: string | null;
  current: Required<Money>; since: string | null; scheduled: Period[]; periods: Period[]; changes: Change[]; awaiting: { change_id: string; effective_from: string; created_at: string } | null;
  mode_next?: { mode: string; from: string; status: string } | null; mode_change?: { may: boolean; options: Opts | null; notice_days: number } | null; pay?: CarPay | null;
  editable?: { fees: boolean; install: boolean; mode: boolean } | null; options?: Opts | null }
interface CarTermsData { today: string; notice_days: number; earliest_raise: string; owner_id?: string | null; cars: CarTermsRow[] }
interface TermsPlan { done: boolean; blocked?: string | null; fields: Array<{ field: string; label: string; before_text: string; after_text: string; direction: 'lower' | 'higher' | 'other' }>; steps: string[] }
interface ModePlan { lines: Array<{ label: string; before: string; after: string }>; steps: string[]; needs_signature: boolean; earliest?: string; effective_from: string; done: boolean }
interface PayPlan { done: boolean; steps: string[]; earliest?: string | null }

const pc = (bps: number | null | undefined) => (bps === null || bps === undefined ? '' : `${pctOf(bps)}%`);
const m = (c: number | null | undefined) => (c === null || c === undefined ? '' : dollarsText(c));
function stateLine(c: CarTermsRow) {
  if (c.state === 'signed') return `Signed ${c.schedule_number ?? ''}${c.signed_at ? `, ${fmtDay(c.signed_at)}` : ''}`;
  if (c.state === 'pending') return `${c.schedule_number ?? 'Vehicle Schedule'} not signed yet`;
  if (c.state === 'fixed') return c.shareholder ? 'Shareholder: 90/10, no fees' : 'Fixed terms';
  return 'Not approved yet';
}
function sinceLine(c: CarTermsRow) {
  if (c.state === 'signed') return c.since ? fmtDay(c.since) : 'From the Enrollment Date';
  if (c.state === 'pending') return 'Once signed';
  if (c.state === 'not_set') return 'Once approved and signed';
  return c.since ? fmtDay(c.since) : '';
}
function payLine(c: CarTermsRow) {
  const p = c.pay;
  if (!p) return '';
  if (p.arrangement === 'flat_monthly') return `Flat monthly payment ${m(p.monthly_cents)} a month since ${fmtDay(p.since)}${p.until ? `, to ${fmtDay(p.until)}` : ''}`;
  if (p.next?.arrangement === 'flat_monthly') return `Flat monthly payment ${m(p.next.monthly_cents)} a month from ${fmtDay(p.next.from)}`;
  return '';
}
type Vals = { ins: string; trk: string; share: string; inst: string; mode: string; method: string };
const valsOf = (c: CarTermsRow): Vals => ({ ins: dollars(c.current.insurance_fee_cents), trk: dollars(c.current.tracker_fee_cents), share: pctOf(c.current.revenue_share_bps), inst: dollars(c.current.install_fee_cents), mode: c.mode, method: c.method ?? '' });
const Line = ({ children, bold }: { children: string; bold?: boolean }) => <Text style={[type.small, bold && { fontWeight: '700' }]}>{children}</Text>;
const Err = ({ id, text }: { id: string; text: string }) => <View testID={id}><Notice tone="bad">{text}</Notice></View>;

function History({ c, paths, reload, open }: { c: CarTermsRow; paths: string[]; reload: () => void; open: (href: string) => void }) {
  const a = useAct<Record<string, unknown>>();
  const [cancel, setCancel] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  return (
    <View testID="car-terms-history" style={{ gap: space.sm }}>
      <H3>Terms over time</H3>
      {c.periods.length ? c.periods.map((p, i) => (
        <View key={i} testID="car-terms-period" style={{ gap: 2 }}>
          <Line bold={p.current}>{`${p.from ? `From ${fmtDay(p.from)}` : 'From the Enrollment Date'}${p.to ? ` to ${fmtDay(p.to)}` : ''}${p.current ? ' (in force)' : p.future ? ' (coming)' : ''}`}</Line>
          <Line>{`${m(p.insurance_fee_cents)} insurance, ${m(p.tracker_fee_cents)} tracker, ${pc(p.revenue_share_bps)} management fee${p.install_fee_cents !== undefined && p.install_fee_cents !== null ? `, ${m(p.install_fee_cents)} install` : ''}`}</Line>
          <Small>{p.label}</Small>
        </View>)) : <Small>No terms agreed for this car yet: the owner's terms or the standard grid apply.</Small>}
      <H3>Changes and notices</H3>
      {c.changes.length ? newestFirst(c.changes, 'created_at').map((x) => (
        <View key={x.id} testID="car-terms-change" style={{ gap: space.xs }}>
          <Line bold>{`${x.label} · ${STATUS_TEXT[x.status] ?? x.status}`}</Line>
          <Line>{`Notice ${fmtDay(x.notice_on)}, from ${fmtDay(x.effective_from)}: ${x.kind === 'mode_change' ? `Management Mode ${MODE_LABEL[x.mode_before ?? ''] ?? x.mode_before} to ${MODE_LABEL[x.mode_after ?? ''] ?? x.mode_after}${x.method_after && x.method_after !== 'none' ? ` (${x.method_after.replace(/_/g, ' ')})` : ''}; ` : ''}${[
            x.before.insurance_fee_cents !== x.after.insurance_fee_cents && `insurance ${m(x.before.insurance_fee_cents)} to ${m(x.after.insurance_fee_cents)}`,
            x.before.tracker_fee_cents !== x.after.tracker_fee_cents && `tracker ${m(x.before.tracker_fee_cents)} to ${m(x.after.tracker_fee_cents)}`,
            x.before.revenue_share_bps !== x.after.revenue_share_bps && `management fee ${pc(x.before.revenue_share_bps)} to ${pc(x.after.revenue_share_bps)}`].filter(Boolean).join(', ') || 'same amounts'}.${x.reason ? ` Why: ${x.reason}.` : ''}${x.cancelled_reason ? ` Cancelled: ${x.cancelled_reason}.` : ''}${x.owner_signed_at ? ` Signed ${x.signed_method === 'paper' ? 'on paper' : 'in the portal'} ${fmtDay(x.owner_signed_at)}.` : ''}`}</Line>
          <Row style={{ flexWrap: 'wrap' }}>
            {x.notice ? <Button variant="outline" label="Notice (PDF)" onPress={() => open(`/files/terms_notice/${x.id}`)} testID="car-terms-notice" /> : null}
            {x.status === 'awaiting_signature' ? <View testID="car-terms-portal"><Small>The owner signs it in the owner portal (a signature on paper is not recorded).</Small></View> : null}
            {x.can_cancel && cancel !== x.id ? <Button variant="ghost" label={x.status === 'awaiting_signature' ? 'Withdraw it' : 'Cancel'} onPress={() => { setCancel(x.id); setReason(''); }} testID="car-terms-cancel" /> : null}
          </Row>
          {cancel === x.id ? <View style={{ gap: space.sm }}>
            <Field label="Reason" value={reason} onChangeText={setReason} testID="car-terms-cancel-reason" />
            <Row><Button label={x.status === 'awaiting_signature' ? 'Withdraw' : 'Cancel the change'} busy={a.pending} testID="car-terms-cancel-confirm" onPress={() => void a.fn('carTermsCancel', { t: { change_id: x.id, reason }, paths }, (r) => { if (r.ok) { setCancel(null); reload(); } })} />
              <Button variant="ghost" label="Keep it" onPress={() => setCancel(null)} /></Row>
          </View> : null}
        </View>)) : <Small>No change since the terms were agreed.</Small>}
      <Problem res={a.res} />
    </View>
  );
}

// A signed car's Management Mode: Admin only. Review shows what will happen (nothing saved); Confirm does it.
function ModeChange({ c, data, paths, onClose, reload }: { c: CarTermsRow; data: CarTermsData; paths: string[]; onClose: () => void; reload: () => void }) {
  const a = useAct<ModePlan>();
  const opts = c.mode_change?.options ?? {};
  const modes = Object.keys(MODE_LABEL).filter((k) => k !== c.mode);
  const [mode, setMode] = useState(modes[0] ?? '');
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState(data.today);
  const [reason, setReason] = useState('');
  const [asked, setAsked] = useState(false);
  const [share, setShare] = useState('');
  const [plan, setPlan] = useState<ModePlan | null>(null);
  const [done, setDone] = useState<ModePlan | null>(null);
  const list = opts[mode] ?? [];
  const chosen = method && list.some((o) => o.method === method) ? method : mode === 'turo_only' ? 'none' : list.find((o) => o.recommended)?.method ?? list[0]?.method ?? '';
  const body = (over: Record<string, unknown> = {}) => ({ vehicle_id: c.vehicle_id, management_mode: mode, onboarding_method: chosen || undefined, effective_from: from || undefined,
    reason: reason.trim() || undefined, owner_requested: asked, ...(mode === 'managed' && /^\d+(\.\d{0,2})?$/.test(share.trim()) ? { revenue_share_bps: Math.round(Number(share) * 100) } : {}), ...over });
  const review = (over?: Record<string, unknown>) => void a.fn('carModeChange', { t: body({ ...over, preview: true }), paths }, (r) => { if (r.ok) setPlan(r.data); });
  const confirm = () => void a.fn('carModeChange', { t: body(), paths }, (r) => { if (r.ok) { setDone(r.data); setPlan(null); reload(); } });
  if (done) return <View testID="car-mode-done" style={{ gap: space.sm }}><Notice tone="ok" title={done.needs_signature ? 'Waiting for the owner' : 'Done'}>{done.steps.join(' ')}</Notice><Button variant="ghost" label="Close" onPress={onClose} /></View>;
  return (
    <Sheet testID="car-mode-panel">
      <Small>{`Change ${c.name} from ${MODE_LABEL[c.mode] ?? c.mode}. At the owner's request the change applies from the date you choose with no signature (unless a fee goes up). Otherwise the owner signs an updated Vehicle Schedule and the notice is ${c.mode_change?.notice_days ?? data.notice_days} days at least.`}</Small>
      <Pick label="New Management Mode" value={mode} onChange={(v) => { setMode(v); setMethod(''); setPlan(null); }} options={modes.map((k) => [k, MODE_LABEL[k]!] as [string, string])} testID="car-mode-select" />
      {list.length > 0 ? <Pick label="Onboarding Method" value={chosen} onChange={(v) => { setMethod(v); setPlan(null); }} options={list.map((o) => [o.method, `${o.label}${o.recommended ? ' (recommended)' : ''}`] as [string, string])} testID="car-mode-method" /> : null}
      {mode === 'managed' ? <Field label="Management fee (Revenue Share, %)" value={share} placeholder="the standard share" keyboardType="decimal-pad" onChangeText={(v) => { setShare(v); setPlan(null); }} testID="car-mode-share" /> : null}
      <WhenField label="From" mode="date" value={from} min={data.today} onChange={(v) => { setFrom(v); setPlan(null); }} testID="car-mode-from" />
      <Check label="The owner asked for this" on={asked} onChange={(v) => { setAsked(v); setPlan(null); }} testID="car-mode-asked" />
      <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-mode-reason" />
      {plan ? <View testID="car-mode-plan" accessibilityLiveRegion="polite" style={{ gap: space.xs }}>
        {plan.lines.map((l) => <Line key={l.label}>{`${l.label}: ${l.before} to ${l.after}`}</Line>)}
        {plan.steps.map((s, i) => <Line key={i}>{s}</Line>)}
        {plan.needs_signature && plan.earliest && from < plan.earliest ? <Notice tone="bad">{`The earliest date is ${fmtDay(plan.earliest)}.`}</Notice> : null}
        {plan.needs_signature && plan.earliest && from < plan.earliest ? <Button variant="outline" label="Use it" onPress={() => { setFrom(plan.earliest!); review({ effective_from: plan.earliest }); }} /> : null}
      </View> : null}
      {a.res && !a.res.ok ? <Err id="car-mode-error" text={a.res.message} /> : null}
      <Row>
        {!plan ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} onPress={() => review()} testID="car-mode-review" />
          : <Button label={a.pending ? 'Saving' : plan.needs_signature ? 'Confirm and ask the owner to sign' : 'Confirm'} busy={a.pending} disabled={!reason.trim()} onPress={confirm} testID="car-mode-confirm" hint={!reason.trim() ? 'Write the reason first' : undefined} />}
        <Button variant="ghost" label="Cancel" onPress={onClose} />
      </Row>
      {plan && !reason.trim() ? <Small>Write the reason first</Small> : null}
    </Sheet>
  );
}

// How the owner is paid for the car: revenue share (the terms in the card) or a flat monthly payment from a date. Admin only.
function PayPanel({ c, data, paths, onClose, reload }: { c: CarTermsRow; data: CarTermsData; paths: string[]; onClose: () => void; reload: () => void }) {
  const a = useAct<PayPlan>();
  const p = c.pay!;
  const earliest = p.earliest ?? undefined;
  const [kind, setKind] = useState<'flat_monthly' | 'revenue_share'>(p.arrangement === 'flat_monthly' ? 'revenue_share' : 'flat_monthly');
  const [amount, setAmount] = useState(p.monthly_cents ? dollars(p.monthly_cents) : '');
  const [from, setFrom] = useState(earliest && earliest > data.today ? earliest : data.today);
  const [until, setUntil] = useState('');
  const [reason, setReason] = useState('');
  const [plan, setPlan] = useState<PayPlan | null>(null);
  const [done, setDone] = useState<PayPlan | null>(null);
  const body = (preview: boolean) => ({ vehicle_id: c.vehicle_id, arrangement: kind, from, reason: reason.trim(), preview, ...(kind === 'flat_monthly' ? { monthly_cents: toCents(amount), ...(until ? { until } : {}) } : {}) });
  const change = (f: () => void) => { f(); setPlan(null); };
  if (done) return <View testID="car-pay-done" style={{ gap: space.sm }}><Notice tone="ok" title="Saved">{done.steps.join(' ')}</Notice><Button variant="ghost" label="Close" onPress={onClose} /></View>;
  return (
    <Sheet testID="car-pay-panel">
      <Small>{`How ${c.name}'s owner is paid. A flat monthly payment is the same amount every month, rented or not (part months by the day): no revenue share, no Insurance Fee or Tracker Fee, and CarmaCars keeps the rentals. A booking expense reaches the owner only when you mark it Charge to the owner on the booking.`}</Small>
      <Pick label="Pay" value={kind} onChange={(v) => change(() => setKind(v as 'flat_monthly' | 'revenue_share'))} options={[['flat_monthly', 'Flat monthly payment'], ['revenue_share', "Revenue share (the car's terms)"]]} testID="car-pay" />
      {kind === 'flat_monthly' ? <Field label="Amount a month ($)" value={amount} placeholder="900.00" keyboardType="decimal-pad" onChangeText={(v) => change(() => setAmount(v))} testID="car-pay-amount" /> : null}
      <WhenField label="From" mode="date" value={from} min={earliest} onChange={(v) => change(() => setFrom(v))} testID="car-pay-from" />
      {kind === 'flat_monthly' ? <WhenField label="Last day (optional)" mode="date" value={until} min={from} onChange={(v) => change(() => setUntil(v))} testID="car-pay-until" /> : null}
      {earliest ? <Small>{`The owner statement before ${fmtDay(earliest)} is approved: a change starts on ${fmtDay(earliest)} at the earliest.`}</Small> : null}
      <Field label="Reason (kept in the history)" value={reason} onChangeText={setReason} testID="car-pay-reason" />
      {plan ? <View testID="car-pay-plan" accessibilityLiveRegion="polite" style={{ gap: space.xs }}>{plan.steps.map((x, i) => <Line key={i}>{x}</Line>)}</View> : null}
      {a.res && !a.res.ok ? <Err id="car-pay-error" text={a.res.message} /> : null}
      <Row>
        {!plan ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} testID="car-pay-review" onPress={() => void a.fn('carPaySet', { t: body(true), paths }, (r) => { if (r.ok) setPlan(r.data); })} />
          : <Button label={a.pending ? 'Saving' : 'Confirm'} busy={a.pending} disabled={!reason.trim()} testID="car-pay-confirm" hint={!reason.trim() ? 'Write the reason first' : undefined}
            onPress={() => void a.fn('carPaySet', { t: body(false), paths }, (r) => { if (r.ok) { setDone(r.data); setPlan(null); reload(); } })} />}
        <Button variant="ghost" label="Cancel" onPress={onClose} />
      </Row>
      {plan && !reason.trim() ? <Small>Write the reason first</Small> : null}
      {p.periods.length > 0 ? <View testID="car-pay-periods" style={{ gap: space.xs }}>{p.periods.map((x) => (
        <Line key={x.id} bold={x.current}>{`From ${fmtDay(x.from)}${x.to ? ` to ${fmtDay(x.to)}` : ''}${x.current ? ' (in force)' : x.future ? ' (coming)' : ''}: ${m(x.monthly_cents)} a month. ${[x.reason, x.ended_reason && `Ended: ${x.ended_reason}`, x.by].filter(Boolean).join(' · ')}`}</Line>))}</View> : null}
    </Sheet>
  );
}

function CarCard({ c, data, paths, reload, open }: { c: CarTermsRow; data: CarTermsData; paths: string[]; reload: () => void; open: (href: string) => void }) {
  const a = useAct<TermsPlan>();
  const [edit, setEdit] = useState(false);
  const [hist, setHist] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [v, setV] = useState<Vals>(() => valsOf(c));
  const [plan, setPlan] = useState<TermsPlan | null>(null);
  const [lower, setLower] = useState(data.today);
  const [raise, setRaise] = useState(data.earliest_raise);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState<string[] | null>(null);
  const [bad, setBad] = useState(false);
  const ed = c.editable ?? { fees: false, install: false, mode: false };
  const input = (): Record<string, unknown> | null => {
    const t: Record<string, unknown> = { vehicle_id: c.vehicle_id };
    t.insurance_fee_cents = toCents(v.ins); t.tracker_fee_cents = toCents(v.trk); t.install_fee_cents = toCents(v.inst);
    t.revenue_share_bps = /^\d+(\.\d{0,2})?$/.test(v.share.trim()) ? Math.round(Number(v.share) * 100) : Number.NaN;
    if ([t.insurance_fee_cents, t.tracker_fee_cents, t.install_fee_cents, t.revenue_share_bps].some((x) => !Number.isFinite(x as number))) return null;
    if (ed.mode) { t.management_mode = v.mode; t.onboarding_method = v.method || undefined; }
    if (c.state === 'signed') { t.lower_from = lower; t.raise_from = raise; t.reason = reason.trim() || undefined; }
    else if (reason.trim()) t.reason = reason.trim();
    return t;
  };
  const review = (over?: Record<string, unknown>) => {
    const t = input(); setBad(!t); if (!t) return;
    void a.fn('carTermsChange', { t: { ...t, ...over, preview: true }, paths }, (r) => { if (r.ok) setPlan(r.data); });
  };
  const confirm = () => {
    const t = input(); if (!t) return;
    void a.fn('carTermsChange', { t, paths }, (r) => { if (r.ok) { setDone(r.data.steps); setEdit(false); setPlan(null); reload(); } });
  };
  const setMode = (mode: string) => {
    const opts = c.options?.[mode] ?? [];
    const method = mode === 'turo_only' ? 'none' : opts.some((o) => o.method === v.method) ? v.method : opts.find((o) => o.recommended)?.method ?? opts[0]?.method ?? '';
    setV({ ...v, mode, method, share: mode === 'self_managed' ? '0' : v.share, ...(mode === 'turo_only' ? { ins: '0.00', trk: '0.00', inst: '0.00' } : {}) });
    setPlan(null);
  };
  const higher = plan?.fields.some((f) => f.direction === 'higher' && f.field !== 'install_fee_cents');
  const lowerAny = plan?.fields.some((f) => f.direction === 'lower' && f.field !== 'install_fee_cents');
  const cell = (k: keyof Vals, lbl: string, on: boolean, show: string, testId: string) => edit && on
    ? <Field label={lbl} value={v[k]} keyboardType="decimal-pad" onChangeText={(x) => { setV({ ...v, [k]: x }); setPlan(null); }} testID={`car-terms-${testId}`} />
    : <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}><Text style={type.small}>{lbl}</Text><Text testID={`car-terms-${testId}-value`} style={[type.body, { color: color.ink }]}>{show}</Text></View>;
  return (
    <Appear><Card testID="car-terms-row">
      <View style={{ gap: space.sm }}>
        <Text style={[type.h3]}>{c.name}{c.plate ? <Text style={type.small}>{` ${c.plate}`}</Text> : null}</Text>
        <View testID="car-terms-state"><Small>{`${stateLine(c)}${c.awaiting ? ' · updated schedule waiting for the owner' : ''}${c.scheduled.length ? ` · change from ${fmtDay(c.scheduled[0]!.from)}` : ''}${c.mode_next ? ` · ${MODE_LABEL[c.mode_next.mode] ?? c.mode_next.mode} from ${fmtDay(c.mode_next.from)}${c.mode_next.status === 'awaiting_signature' ? ' (waiting for the owner)' : ''}` : ''}`}</Small></View>
        {payLine(c) ? <View testID="car-terms-pay"><Small>{`${payLine(c)}${c.pay?.arrangement === 'flat_monthly' && c.pay.next?.arrangement === 'revenue_share' ? ` · revenue share from ${fmtDay(c.pay.next.from)}` : ''}`}</Small></View> : null}
        {cell('ins', 'Insurance Fee a month ($)', ed.fees, m(c.current.insurance_fee_cents), 'insurance')}
        {cell('trk', 'Tracker Fee a month ($)', ed.fees, m(c.current.tracker_fee_cents), 'tracker')}
        {cell('share', 'Management fee (Revenue Share, %)', ed.fees, pc(c.current.revenue_share_bps), 'share')}
        {cell('inst', 'Install Fee ($)', ed.install, m(c.current.install_fee_cents), 'install')}
        {edit && ed.mode ? <>
          <Pick label="Management Mode" value={v.mode} onChange={setMode} options={Object.entries(MODE_LABEL)} testID="car-terms-mode" />
          {(c.options?.[v.mode] ?? []).length > 0 ? <Pick label="Onboarding Method" value={v.method} onChange={(x) => { setV({ ...v, method: x }); setPlan(null); }}
            options={(c.options?.[v.mode] ?? []).map((o) => [o.method, `${o.label}${o.recommended ? ' (recommended)' : ''}`] as [string, string])} testID="car-terms-method" /> : null}
        </> : <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={type.small}>Mode</Text><Text testID="car-terms-mode-value" style={[type.body, { color: color.ink }]}>{MODE_LABEL[c.mode] ?? c.mode}</Text></View>}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={type.small}>Since</Text><Text style={[type.body, { color: color.ink }]}>{sinceLine(c)}</Text></View>
        <Row style={{ flexWrap: 'wrap' }}>
          {ed.fees && !edit ? <Button variant="outline" label="Edit" onPress={() => { setV(valsOf(c)); setEdit(true); setDone(null); setPlan(null); }} testID="car-terms-edit" hint={`Edit the terms of ${c.name}`} /> : null}
          {c.mode_change?.may && !modeOpen ? <Button variant="outline" label="Change mode" onPress={() => setModeOpen(true)} testID="car-mode-open" hint={`Change the Management Mode of ${c.name}`} /> : null}
          {c.pay?.may_set && !payOpen ? <Button variant="outline" label="Pay" onPress={() => setPayOpen(true)} testID="car-pay-open" hint={`How the owner of ${c.name} is paid`} /> : null}
          <Button variant="outline" label="History" onPress={() => setHist(!hist)} testID="car-terms-history-toggle" hint={`History of ${c.name}`} />
        </Row>
        {done && !edit ? <View testID="car-terms-done"><Notice tone="ok" title="Saved">{done.join(' ')}</Notice></View> : null}
        {edit ? <Sheet testID="car-terms-panel">
          <Small>{c.state === 'signed'
            ? `Signed: lower amounts apply from today or the date you choose; higher amounts need ${data.notice_days} days' written notice, and a higher management fee the owner's signature. The Install Fee and the mode are on the signed schedule.`
            : c.state === 'pending' ? 'Not signed yet: the numbers apply at once and the documents are made again, so the owner signs these numbers.'
            : 'Not approved yet: kept for this car; the Approve step starts from them.'}</Small>
          {plan && c.state === 'signed' && (lowerAny || higher) ? <>
            {lowerAny && c.enrolled ? <WhenField label="Lower amounts from" mode="date" value={lower} min={data.today} onChange={(x) => { setLower(x); review({ lower_from: x }); }} testID="car-terms-lower-from" /> : null}
            {higher && c.enrolled ? <WhenField label="Higher amounts from" mode="date" value={raise} min={data.earliest_raise} onChange={(x) => { setRaise(x); review({ raise_from: x }); }} testID="car-terms-raise-from" /> : null}
            {higher && c.enrolled ? <Small>{`${data.notice_days} days' notice: ${fmtDay(data.earliest_raise)} at the earliest.`}</Small> : null}
            {higher ? <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-terms-reason" /> : null}
          </> : null}
          {plan && c.state !== 'signed' && higher ? <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-terms-reason" /> : null}
          {plan ? <View testID="car-terms-plan" accessibilityLiveRegion="polite" style={{ gap: space.xs }}>
            {plan.fields.map((f) => <Line key={f.field}>{`${f.label}: ${f.before_text} to ${f.after_text} (${f.direction === 'lower' ? 'Lower' : f.direction === 'higher' ? 'Higher' : 'Changed'})`}</Line>)}
            {plan.steps.map((s, i) => <Line key={i}>{s}</Line>)}
            {plan.blocked ? <Err id="car-terms-blocked" text={plan.blocked} /> : null}
          </View> : null}
          {bad ? <Notice tone="bad">Check the amounts: dollars and cents (for example 450.00) and the management fee in % (for example 30).</Notice> : null}
          {a.res && !a.res.ok ? <Err id="car-terms-error" text={a.res.message} /> : null}
          <Row>
            {!plan || plan.blocked ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} onPress={() => review()} testID="car-terms-review" />
              : <Button label={a.pending ? 'Saving' : c.state === 'signed' ? 'Confirm and notify the owner' : 'Save'} busy={a.pending} disabled={!!higher && !reason.trim()} onPress={confirm} testID="car-terms-confirm" hint={higher && !reason.trim() ? 'Write the reason for the higher amount first' : undefined} />}
            <Button variant="ghost" label="Cancel" onPress={() => { setEdit(false); setPlan(null); a.setRes(null); }} />
          </Row>
          {plan && !plan.blocked && higher && !reason.trim() ? <Small>Write the reason for the higher amount first</Small> : null}
        </Sheet> : null}
        {payOpen ? <PayPanel c={c} data={data} paths={paths} onClose={() => setPayOpen(false)} reload={reload} /> : null}
        {modeOpen ? <ModeChange c={c} data={data} paths={paths} onClose={() => setModeOpen(false)} reload={reload} /> : null}
        {hist ? <History c={c} paths={paths} reload={reload} open={open} /> : null}
      </View>
    </Card></Appear>
  );
}

export const CarTermsTable: ClientComp<{ data: CarTermsData; paths: string[]; title?: string; testId?: string }> = ({ p, ctx }) => {
  const title = p.title ?? 'Cars and terms';
  return (
    <View testID={p.testId ?? 'car-terms'} style={{ gap: space.sm }}>
      <H2>{title}</H2>
      <Small>Each car's own terms. Press Edit to change a car; Review shows what happens before anything is saved. History has every period and notice.</Small>
      {p.data.cars.length ? <CarList rows={p.data.cars}>{(c) => <CarCard key={c.vehicle_id} c={c} data={p.data} paths={p.paths} reload={ctx.reload} open={ctx.open} />}</CarList> : <Small>No cars yet.</Small>}
    </View>
  );
};
