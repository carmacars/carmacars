import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Appear, Badge, Button, Check, Field, Notice, Row } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import type { ClientComp, ClientCtx } from '../types';
import { CarList } from '../common/car-filter';
import { Line, Section, Seg, Select, moneyCents, useCall, useRun, type R } from './parts';

// Owner terms per car (REQ-842): the native counterpart of web/src/features/owner-billing/CarTerms.tsx#CarTermsTable.
// Money: the amounts and the share are turned into cents and basis points exactly as the website does (owner-billing/shared.ts
// toCents, pctOf; terms-shared.ts words, copied: they import nothing but the format helpers).

type Money = { insurance_fee_cents: number | null; tracker_fee_cents: number | null; revenue_share_bps: number | null; install_fee_cents?: number | null };
interface Period extends Money { from: string | null; to: string | null; source: string; label: string; current: boolean; future: boolean }
interface Change { id: string; kind: string; status: string; notice_on: string; effective_from: string; before: Money; after: Money; reason: string | null;
  cancelled_reason: string | null; signed_method: string | null; owner_signed_at: string | null; notice: boolean; label: string; can_cancel?: boolean;
  mode_before?: string | null; mode_after?: string | null; method_after?: string | null }
type Opts = Record<string, Array<{ method: string; label: string; recommended: boolean }>>;
interface CarPay { arrangement: 'revenue_share' | 'flat_monthly'; monthly_cents: number | null; since: string | null; until: string | null;
  next: { arrangement: 'revenue_share' | 'flat_monthly'; monthly_cents?: number; from: string; until?: string | null } | null;
  periods: Array<{ id: string; monthly_cents: number; from: string; to: string | null; current: boolean; future: boolean; reason?: string | null; ended_reason?: string | null; by?: string | null }>;
  may_set: boolean; earliest?: string | null }
interface Row_ { vehicle_id: string; name: string; plate: string | null; shareholder: boolean; state: 'not_set' | 'pending' | 'signed' | 'fixed'; enrolled: boolean; schedule_number: string | null;
  signed_at: string | null; mode: string; method: string | null; current: Required<Money>; since: string | null; scheduled: Period[]; periods: Period[]; changes: Change[];
  awaiting: { change_id: string; effective_from: string } | null; mode_next?: { mode: string; from: string; status: string } | null;
  mode_change?: { may: boolean; options: Opts | null; notice_days: number } | null; pay?: CarPay | null;
  editable?: { fees: boolean; install: boolean; mode: boolean } | null; options?: Opts | null }
interface Data { today: string; notice_days: number; earliest_raise: string; cars: Row_[] }
type TermsPlan = { fields: Array<{ field: string; label: string; before_text: string; after_text: string; direction: 'lower' | 'higher' | 'changed' }>; steps: string[]; blocked?: string | null };
type ModePlan = { lines: Array<{ label: string; before: string; after: string }>; steps: string[]; needs_signature: boolean; earliest?: string | null };
type PayPlan = { steps: string[] };

const MODE_LABEL: Record<string, string> = { managed: 'Managed', self_managed: 'Self-Managed', turo_only: 'Turo-Only' };
const toCents = (v: string): number => { const x = String(v ?? '').replace(/[$,\s]/g, ''); return /^-?\d+(\.\d{0,2})?$/.test(x) ? Math.round(Number(x) * 100) : Number.NaN; };
const dollars = (c: number | null | undefined) => (c === null || c === undefined || Number.isNaN(c) ? '' : (c / 100).toFixed(2));
const pctOf = (bps: number | null | undefined) => (bps === null || bps === undefined ? '' : String(+(bps / 100).toFixed(2)));
const fmtDay = (iso?: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString('en-CA', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }) : '');
const pc = (bps: number | null | undefined) => (bps === null || bps === undefined ? '' : `${pctOf(bps)}%`);
const m = (c: number | null | undefined) => (c === null || c === undefined ? '' : moneyCents(c));
const STATUS_TEXT: Record<string, string> = { applied: 'Done', noticed: 'Notice given', awaiting_signature: 'Waiting for the owner', cancelled: 'Cancelled' };
function stateLine(c: Row_) {
  if (c.state === 'signed') return `Signed ${c.schedule_number ?? ''}${c.signed_at ? `, ${fmtDay(c.signed_at)}` : ''}`;
  if (c.state === 'pending') return `${c.schedule_number ?? 'Vehicle Schedule'} not signed yet`;
  if (c.state === 'fixed') return c.shareholder ? 'Shareholder: 90/10, no fees' : 'Fixed terms';
  return 'Not approved yet';
}
function sinceLine(c: Row_) {
  if (c.state === 'signed') return c.since ? fmtDay(c.since) : 'From the Enrollment Date';
  if (c.state === 'pending') return 'Once signed';
  if (c.state === 'not_set') return 'Once approved and signed';
  return c.since ? fmtDay(c.since) : '';
}
function payLine(c: Row_) {
  const p = c.pay;
  if (!p) return '';
  if (p.arrangement === 'flat_monthly') return `Flat monthly payment ${m(p.monthly_cents)} a month since ${fmtDay(p.since)}${p.until ? `, to ${fmtDay(p.until)}` : ''}`;
  if (p.next?.arrangement === 'flat_monthly') return `Flat monthly payment ${m(p.next.monthly_cents)} a month from ${fmtDay(p.next.from)}`;
  return '';
}
/** The web's useAct: run a server action, keep its answer. */
function useAct<T>() {
  const { pending, run } = useRun();
  const [res, setRes] = useState<R<T> | null>(null);
  return { pending, res, setRes, run: (f: () => Promise<R<T>>, after?: (r: R<T>) => void) => run(async () => { const r = await f(); setRes(r); after?.(r); }) };
}
const Err = ({ r }: { r: R<unknown> | null }) => (r && !r.ok ? <Notice tone="bad">{r.message}</Notice> : null);
/** A date at or after `min` (the website's date input with min). */
const DateMin = ({ label, value, min, onChange }: { label: string; value: string; min?: string; onChange: (v: string) => void }) =>
  <WhenField label={label} mode="date" value={value} min={min} onChange={(v) => onChange(min && v < min ? min : v)} />;

function History({ c, paths, ctx }: { c: Row_; paths: string[]; ctx: ClientCtx }) {
  const { fn } = useCall();
  const a = useAct<unknown>();
  const [cancel, setCancel] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  return (
    <Appear style={s.panel}>
      <Text style={type.h3}>Terms over time</Text>
      {c.periods.length ? c.periods.map((p, i) => (
        <View key={i} style={s.item}>
          <Text style={[type.small, { color: color.ink, fontFamily: p.current ? font.semi : font.text }]}>{p.from ? `From ${fmtDay(p.from)}` : 'From the Enrollment Date'}{p.to ? ` to ${fmtDay(p.to)}` : ''}{p.current ? ' (in force)' : p.future ? ' (coming)' : ''}</Text>
          <Text style={type.small}>{m(p.insurance_fee_cents)} insurance, {m(p.tracker_fee_cents)} tracker, {pc(p.revenue_share_bps)} management fee{p.install_fee_cents !== undefined && p.install_fee_cents !== null ? `, ${m(p.install_fee_cents)} install` : ''}</Text>
          <Line muted>{p.label}</Line>
        </View>)) : <Line muted>No terms agreed for this car yet: the owner&apos;s terms or the standard grid apply.</Line>}
      <Text style={[type.h3, { marginTop: space.md }]}>Changes and notices</Text>
      {c.changes.length ? c.changes.map((x) => (
        <View key={x.id} style={s.item} testID="car-terms-change">
          <Text style={type.small}><Text style={{ fontFamily: font.semi, color: color.ink }}>{x.label}</Text> · {STATUS_TEXT[x.status] ?? x.status}</Text>
          <Text style={type.small}>Notice {fmtDay(x.notice_on)}, from {fmtDay(x.effective_from)}: {x.kind === 'mode_change' ? `Management Mode ${MODE_LABEL[x.mode_before ?? ''] ?? x.mode_before} to ${MODE_LABEL[x.mode_after ?? ''] ?? x.mode_after}${x.method_after && x.method_after !== 'none' ? ` (${x.method_after.replace(/_/g, ' ')})` : ''}; ` : ''}{[
            x.before.insurance_fee_cents !== x.after.insurance_fee_cents && `insurance ${m(x.before.insurance_fee_cents)} to ${m(x.after.insurance_fee_cents)}`,
            x.before.tracker_fee_cents !== x.after.tracker_fee_cents && `tracker ${m(x.before.tracker_fee_cents)} to ${m(x.after.tracker_fee_cents)}`,
            x.before.revenue_share_bps !== x.after.revenue_share_bps && `management fee ${pc(x.before.revenue_share_bps)} to ${pc(x.after.revenue_share_bps)}`].filter(Boolean).join(', ') || 'same amounts'}.
            {x.reason ? ` Why: ${x.reason}.` : ''}{x.cancelled_reason ? ` Cancelled: ${x.cancelled_reason}.` : ''}{x.owner_signed_at ? ` Signed ${x.signed_method === 'paper' ? 'on paper' : 'in the portal'} ${fmtDay(x.owner_signed_at)}.` : ''}</Text>
          {x.notice ? <Button label="Notice (PDF)" variant="outline" onPress={() => ctx.open(`/files/terms_notice/${x.id}`)} testID="car-terms-notice" /> : null}
          {x.status === 'awaiting_signature' ? <Line muted>The owner signs it in the owner portal (a signature on paper is not recorded).</Line> : null}
          {x.can_cancel && cancel !== x.id ? <Button label={x.status === 'awaiting_signature' ? 'Withdraw it' : 'Cancel'} variant="ghost" onPress={() => { setCancel(x.id); setReason(''); }} testID="car-terms-cancel" /> : null}
          {cancel === x.id ? <Appear>
            <Field label="Reason" value={reason} onChangeText={setReason} testID="car-terms-cancel-reason" />
            <Button label={x.status === 'awaiting_signature' ? 'Withdraw' : 'Cancel the change'} disabled={a.pending} testID="car-terms-cancel-confirm"
              onPress={() => a.run(() => fn('carTermsCancel', { t: { change_id: x.id, reason }, refresh: paths }), (r) => { if (r.ok) { setCancel(null); ctx.reload(); } })} />
            <Button label="Keep it" variant="ghost" onPress={() => setCancel(null)} />
          </Appear> : null}
        </View>)) : <Line muted>No change since the terms were agreed.</Line>}
      <Err r={a.res} />
    </Appear>
  );
}

function ModeChange({ c, data, paths, onClose, ctx }: { c: Row_; data: Data; paths: string[]; onClose: () => void; ctx: ClientCtx }) {
  const { fn } = useCall();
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
  const review = (over?: Record<string, unknown>) => a.run(() => fn<ModePlan>('carModeChange', { t: body({ ...over, preview: true }), refresh: paths }), (r) => { if (r.ok) setPlan(r.data); });
  const confirm = () => a.run(() => fn<ModePlan>('carModeChange', { t: body(), refresh: paths }), (r) => { if (r.ok) { setDone(r.data); setPlan(null); ctx.reload(); } });
  if (done) return <Notice tone="ok" title={done.needs_signature ? 'Waiting for the owner' : 'Done'}>{done.steps.map((x, i) => <Text key={i} style={type.body}>{x}</Text>)}<Button label="Close" variant="ghost" onPress={onClose} /></Notice>;
  return (
    <Appear style={s.panel}>
      <Line>Change {c.name} from {MODE_LABEL[c.mode] ?? c.mode}. At the owner&apos;s request the change applies from the date you choose with no signature (unless a fee goes up). Otherwise the owner signs an updated Vehicle Schedule and the notice is {c.mode_change?.notice_days ?? data.notice_days} days at least.</Line>
      <Select label="New Management Mode" value={mode} options={modes.map((k) => [k, MODE_LABEL[k]!] as const)} onChange={(v) => { setMode(v); setMethod(''); setPlan(null); }} testID="car-mode-select" />
      {list.length > 0 ? <Select label="Onboarding Method" value={chosen} options={list.map((o) => [o.method, `${o.label}${o.recommended ? ' (recommended)' : ''}`] as const)} onChange={(v) => { setMethod(v); setPlan(null); }} testID="car-mode-method" /> : null}
      {mode === 'managed' ? <Field label="Management fee (Revenue Share, %)" keyboardType="decimal-pad" value={share} placeholder="the standard share" onChangeText={(v) => { setShare(v); setPlan(null); }} testID="car-mode-share" /> : null}
      <DateMin label="From" value={from} min={data.today} onChange={(v) => { setFrom(v); setPlan(null); }} />
      <Check sw label="The owner asked for this" on={asked} onChange={(v) => { setAsked(v); setPlan(null); }} testID="car-mode-asked" />
      <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-mode-reason" />
      {plan ? <View accessibilityLiveRegion="polite" testID="car-mode-plan">
        {plan.lines.map((l) => <Text key={l.label} style={type.small}>{l.label}: <Text style={{ textDecorationLine: 'line-through' }}>{l.before}</Text> to <Text style={{ fontFamily: font.semi, color: color.ink }}>{l.after}</Text></Text>)}
        {plan.steps.map((x, i) => <Line key={i}>{'•'} {x}</Line>)}
        {plan.needs_signature && plan.earliest && from < plan.earliest ? <Notice tone="bad">{`The earliest date is ${fmtDay(plan.earliest)}.`}</Notice> : null}
        {plan.needs_signature && plan.earliest && from < plan.earliest ? <Button label="Use it" variant="outline" onPress={() => { setFrom(plan.earliest!); review({ effective_from: plan.earliest }); }} /> : null}
      </View> : null}
      <Err r={a.res} />
      {!plan ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} onPress={() => review()} testID="car-mode-review" />
        : <Button label={a.pending ? 'Saving' : plan.needs_signature ? 'Confirm and ask the owner to sign' : 'Confirm'} busy={a.pending} disabled={!reason.trim()} hint={!reason.trim() ? 'Write the reason first' : undefined} onPress={confirm} testID="car-mode-confirm" />}
      <Button label="Cancel" variant="ghost" onPress={onClose} />
    </Appear>
  );
}

function PayPanel({ c, data, paths, onClose, ctx }: { c: Row_; data: Data; paths: string[]; onClose: () => void; ctx: ClientCtx }) {
  const { fn } = useCall();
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
  if (done) return <Notice tone="ok" title="Saved">{done.steps.map((x, i) => <Text key={i} style={type.body}>{x}</Text>)}<Button label="Close" variant="ghost" onPress={onClose} /></Notice>;
  return (
    <Appear style={s.panel}>
      <Line>How {c.name}&apos;s owner is paid. A flat monthly payment is the same amount every month, rented or not (part months by the day): no revenue share, no Insurance Fee or Tracker Fee, and CarmaCars keeps the rentals. A booking expense reaches the owner only when you mark it Charge to the owner on the booking.</Line>
      <Seg label="Pay" value={kind} onChange={(v) => change(() => setKind(v))} options={[['flat_monthly', 'Flat monthly payment'], ['revenue_share', 'Revenue share (the car\'s terms)']]} />
      {kind === 'flat_monthly' ? <Field label="Amount a month ($)" keyboardType="decimal-pad" value={amount} placeholder="900.00" onChangeText={(v) => change(() => setAmount(v))} testID="car-pay-amount" /> : null}
      <DateMin label="From" value={from} min={earliest} onChange={(v) => change(() => setFrom(v))} />
      {kind === 'flat_monthly' ? <Row style={{ alignItems: 'flex-end' }}><DateMin label="Last day (optional)" value={until} min={from} onChange={(v) => change(() => setUntil(v))} />{until ? <Button label="Clear" variant="ghost" onPress={() => change(() => setUntil(''))} /> : null}</Row> : null}
      {earliest ? <Line muted>The owner statement before {fmtDay(earliest)} is approved: a change starts on {fmtDay(earliest)} at the earliest.</Line> : null}
      <Field label="Reason (kept in the history)" value={reason} onChangeText={setReason} testID="car-pay-reason" />
      {plan ? <View testID="car-pay-plan" accessibilityLiveRegion="polite">{plan.steps.map((x, i) => <Line key={i}>{'•'} {x}</Line>)}</View> : null}
      <Err r={a.res} />
      {!plan ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} onPress={() => a.run(() => fn<PayPlan>('carPaySet', { t: body(true), refresh: paths }), (r) => { if (r.ok) setPlan(r.data); })} testID="car-pay-review" />
        : <Button label={a.pending ? 'Saving' : 'Confirm'} busy={a.pending} disabled={!reason.trim()} hint={!reason.trim() ? 'Write the reason first' : undefined} testID="car-pay-confirm"
          onPress={() => a.run(() => fn<PayPlan>('carPaySet', { t: body(false), refresh: paths }), (r) => { if (r.ok) { setDone(r.data); setPlan(null); ctx.reload(); } })} />}
      <Button label="Cancel" variant="ghost" onPress={onClose} />
      {p.periods.length > 0 ? <View testID="car-pay-periods">{p.periods.map((x) => (
        <View key={x.id} style={s.item}>
          <Text style={[type.small, { color: color.ink, fontFamily: x.current ? font.semi : font.text }]}>From {fmtDay(x.from)}{x.to ? ` to ${fmtDay(x.to)}` : ''}{x.current ? ' (in force)' : x.future ? ' (coming)' : ''}</Text>
          <Text style={type.small}>{m(x.monthly_cents)} a month</Text>
          <Line muted>{[x.reason, x.ended_reason && `Ended: ${x.ended_reason}`, x.by].filter(Boolean).join(' · ')}</Line>
        </View>))}</View> : null}
    </Appear>
  );
}

type Vals = { ins: string; trk: string; share: string; inst: string; mode: string; method: string };
const valsOf = (c: Row_): Vals => ({ ins: dollars(c.current.insurance_fee_cents), trk: dollars(c.current.tracker_fee_cents), share: pctOf(c.current.revenue_share_bps), inst: dollars(c.current.install_fee_cents), mode: c.mode, method: c.method ?? '' });

function CarRow({ c, data, paths, ctx }: { c: Row_; data: Data; paths: string[]; ctx: ClientCtx }) {
  const { fn } = useCall();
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
    a.run(() => fn<TermsPlan>('carTermsChange', { t: { ...t, ...over, preview: true }, refresh: paths }), (r) => { if (r.ok) setPlan(r.data); });
  };
  const confirm = () => {
    const t = input(); if (!t) return;
    a.run(() => fn<TermsPlan>('carTermsChange', { t, refresh: paths }), (r) => { if (r.ok) { setDone(r.data.steps); setEdit(false); setPlan(null); ctx.reload(); } });
  };
  const setMode = (mode: string) => {
    const opts = c.options?.[mode] ?? [];
    const method = mode === 'turo_only' ? 'none' : opts.some((o) => o.method === v.method) ? v.method : opts.find((o) => o.recommended)?.method ?? opts[0]?.method ?? '';
    setV({ ...v, mode, method, share: mode === 'self_managed' ? '0' : v.share, ...(mode === 'turo_only' ? { ins: '0.00', trk: '0.00', inst: '0.00' } : {}) });
    setPlan(null);
  };
  const cell = (k: keyof Vals, lbl: string, on: boolean, show: string, testId: string) => (edit && on
    ? <Field key={k} label={lbl} keyboardType="decimal-pad" value={v[k]} onChangeText={(x) => { setV({ ...v, [k]: x }); setPlan(null); }} testID={`car-terms-${testId}`} />
    : <View key={k} style={s.kv}><Text style={[type.small, { flexShrink: 1 }]}>{lbl}</Text><Text style={[type.body, { color: color.ink, fontFamily: font.medium }]} testID={`car-terms-${testId}-value`}>{show}</Text></View>);
  const higher = plan?.fields.some((f) => f.direction === 'higher' && f.field !== 'install_fee_cents');
  const lowerAny = plan?.fields.some((f) => f.direction === 'lower' && f.field !== 'install_fee_cents');
  return (
    <View style={s.car} testID="car-terms-row">
      <Text style={[type.label, { fontSize: 16 }]}>{c.name}{c.plate ? <Text style={{ color: color.muted, fontFamily: font.text }}> {c.plate}</Text> : null}</Text>
      <Line>{stateLine(c)}{c.awaiting ? ' · updated schedule waiting for the owner' : ''}{c.scheduled.length ? ` · change from ${fmtDay(c.scheduled[0]!.from)}` : ''}{c.mode_next ? ` · ${MODE_LABEL[c.mode_next.mode] ?? c.mode_next.mode} from ${fmtDay(c.mode_next.from)}${c.mode_next.status === 'awaiting_signature' ? ' (waiting for the owner)' : ''}` : ''}</Line>
      {payLine(c) ? <Line>{payLine(c)}{c.pay?.arrangement === 'flat_monthly' && c.pay.next?.arrangement === 'revenue_share' ? ` · revenue share from ${fmtDay(c.pay.next.from)}` : ''}</Line> : null}
      {cell('ins', 'Insurance Fee a month ($)', ed.fees, m(c.current.insurance_fee_cents), 'insurance')}
      {cell('trk', 'Tracker Fee a month ($)', ed.fees, m(c.current.tracker_fee_cents), 'tracker')}
      {cell('share', 'Management fee (Revenue Share, %)', ed.fees, pc(c.current.revenue_share_bps), 'share')}
      {cell('inst', 'Install Fee ($)', ed.install, m(c.current.install_fee_cents), 'install')}
      {edit && ed.mode ? <>
        <Select label="Management Mode" value={v.mode} options={Object.entries(MODE_LABEL)} onChange={setMode} testID="car-terms-mode" />
        {(c.options?.[v.mode] ?? []).length > 0 ? <Select label="Onboarding Method" value={v.method} options={(c.options?.[v.mode] ?? []).map((o) => [o.method, `${o.label}${o.recommended ? ' (recommended)' : ''}`] as const)} onChange={(x) => { setV({ ...v, method: x }); setPlan(null); }} testID="car-terms-method" /> : null}
      </> : <View style={s.kv}><Text style={type.small}>Management Mode</Text><Text style={[type.body, { color: color.ink }]} testID="car-terms-mode-value">{MODE_LABEL[c.mode] ?? c.mode}</Text></View>}
      <View style={s.kv}><Text style={type.small}>Since</Text><Text style={[type.body, { color: color.ink }]}>{sinceLine(c)}</Text></View>
      <Row style={{ flexWrap: 'wrap' }}>
        {ed.fees && !edit ? <Button label="Edit" variant="outline" hint={`Edit the terms of ${c.name}`} onPress={() => { setV(valsOf(c)); setEdit(true); setDone(null); setPlan(null); }} testID="car-terms-edit" /> : null}
        {c.mode_change?.may && !modeOpen ? <Button label="Change mode" variant="outline" hint={`Change the Management Mode of ${c.name}`} onPress={() => setModeOpen(true)} testID="car-mode-open" /> : null}
        {c.pay?.may_set && !payOpen ? <Button label="Pay" variant="outline" hint={`How the owner of ${c.name} is paid`} onPress={() => setPayOpen(true)} testID="car-pay-open" /> : null}
        <Button label="History" variant="outline" hint={`History of ${c.name}`} onPress={() => setHist(!hist)} testID="car-terms-history-toggle" />
      </Row>
      {done && !edit ? <Notice tone="ok" title="Saved">{done.map((x, i) => <Text key={i} style={type.body}>{x}</Text>)}</Notice> : null}
      {edit ? <Appear style={s.panel}>
        <Line>{c.state === 'signed'
          ? `Signed: lower amounts apply from today or the date you choose; higher amounts need ${data.notice_days} days' written notice, and a higher management fee the owner's signature. The Install Fee and the mode are on the signed schedule.`
          : c.state === 'pending' ? 'Not signed yet: the numbers apply at once and the documents are made again, so the owner signs these numbers.'
          : 'Not approved yet: kept for this car; the Approve step starts from them.'}</Line>
        {plan && c.state === 'signed' && (lowerAny || higher) ? <>
          {lowerAny && c.enrolled ? <DateMin label="Lower amounts from" value={lower} min={data.today} onChange={(x) => { setLower(x); review({ lower_from: x }); }} /> : null}
          {higher && c.enrolled ? <><DateMin label="Higher amounts from" value={raise} min={data.earliest_raise} onChange={(x) => { setRaise(x); review({ raise_from: x }); }} />
            <Line muted>{data.notice_days} days&apos; notice: {fmtDay(data.earliest_raise)} at the earliest.</Line></> : null}
          {higher ? <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-terms-reason" /> : null}
        </> : null}
        {plan && c.state !== 'signed' && higher ? <Field label="Reason (the owner reads it)" value={reason} onChangeText={setReason} testID="car-terms-reason" /> : null}
        {plan ? <View accessibilityLiveRegion="polite" testID="car-terms-plan">
          {plan.fields.map((f) => (
            <View key={f.field} style={s.item}>
              <Text style={type.small}>{f.label}: <Text style={{ textDecorationLine: 'line-through' }}>{f.before_text}</Text> to <Text style={{ fontFamily: font.semi, color: color.ink }}>{f.after_text}</Text></Text>
              <Badge tone={f.direction === 'higher' ? 'dark' : 'muted'} label={f.direction === 'lower' ? 'Lower' : f.direction === 'higher' ? 'Higher' : 'Changed'} />
            </View>))}
          {plan.steps.map((x, i) => <Line key={i}>{'•'} {x}</Line>)}
          {plan.blocked ? <Notice tone="bad">{plan.blocked}</Notice> : null}
        </View> : null}
        {bad ? <Notice tone="bad">Check the amounts: dollars and cents (for example 450.00) and the management fee in % (for example 30).</Notice> : null}
        <Err r={a.res} />
        {!plan || plan.blocked ? <Button label={a.pending ? 'Checking' : 'Review'} busy={a.pending} onPress={() => review()} testID="car-terms-review" />
          : <Button label={a.pending ? 'Saving' : c.state === 'signed' ? 'Confirm and notify the owner' : 'Save'} busy={a.pending} disabled={!!higher && !reason.trim()}
            hint={higher && !reason.trim() ? 'Write the reason for the higher amount first' : undefined} onPress={confirm} testID="car-terms-confirm" />}
        <Button label="Cancel" variant="ghost" onPress={() => { setEdit(false); setPlan(null); a.setRes(null); }} />
      </Appear> : null}
      {payOpen ? <PayPanel c={c} data={data} paths={paths} onClose={() => setPayOpen(false)} ctx={ctx} /> : null}
      {modeOpen ? <ModeChange c={c} data={data} paths={paths} onClose={() => setModeOpen(false)} ctx={ctx} /> : null}
      {hist ? <History c={c} paths={paths} ctx={ctx} /> : null}
    </View>
  );
}

export const CarTermsTable: ClientComp<{ data: Data; paths: string[]; title?: string; testId?: string }> = ({ p: { data, paths, title = 'Cars and terms', testId = 'car-terms' }, ctx }) => (
  <Section title={title} testID={testId}>
    <Line muted>Each car&apos;s own terms. Press Edit to change a car; Review shows what happens before anything is saved. History has every period and notice.</Line>
    {data.cars.length ? <CarList rows={data.cars}>{(c) => <CarRow key={c.vehicle_id} c={c} data={data} paths={paths} ctx={ctx} />}</CarList> : <Line muted>No cars yet.</Line>}
  </Section>
);

const s = StyleSheet.create({
  car: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingTop: space.md, marginTop: space.sm },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md, paddingVertical: 4 },
  panel: { backgroundColor: color.field, borderRadius: 12, padding: space.md, marginVertical: space.sm },
  item: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, paddingVertical: space.xs }
});
