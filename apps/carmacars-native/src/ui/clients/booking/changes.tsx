import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Pressable, Share, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { color, font, radius, space, type } from '@/theme';
import { Appear, Button, Card, Field, Notice, StepBar } from '@/ui/kit';
import { WhenField } from '@/ui/inputs';
import { when } from '@/logic/format';
import type { ClientComp } from '../types';
import { B, Head, Hint, Said, Select, Small, Toggle, at, cents$, instantOf, localParts, openOut, useCall, useRun, type Msg } from './parts';
import { balanceWords, claimFree, claimView, versionLabel, type BookingVersion, type BookingVersions as Data, type ClaimState, type RestorePreview } from './rules';
import { CarPick } from '../common/car-pick';

// The native counterparts of the booking page's change parts: ProposeChange and DriverLinks (web: features/admin/
// BookingChanges.tsx), BookingVersions (features/request-history/BookingVersions.tsx), RequestClaim, ClaimBanner and
// ClaimGate (features/offers/RequestClaim.tsx) and Milestones (components/portal-ui/Milestones.tsx).

// ---------------------------------------------------------------- ProposeChange
type Row = { label: string; before: string; after: string };
type Preview = { ok: boolean; problems: Array<{ code: string; message: string }>; rows?: Row[]; total_difference_cents?: number; available?: boolean;
  per_day_cents?: number; booked_days?: number; pricing?: 'rates' | 'all_in_day' | 'typed_total' | 'typed_rental';
  before?: { total_cents: number; billable_days: number }; after?: { total_cents: number; billable_days: number; rental_charge_cents: number } };
type Car = { id: string; name: string; plate: string | null; owner: string };

export const ProposeChange: ClientComp<{ booking: string; number: string; pickupAt: string; returnAt: string; vehicleId: string; rentalCents: number }> = ({ p, ctx }) => {
  const { act } = useCall();
  const [pd0, pt0] = localParts(p.pickupAt); const [rd0, rt0] = localParts(p.returnAt);
  const [pd, setPd] = useState(pd0); const [pt, setPt] = useState(pt0);
  const [rd, setRd] = useState(rd0); const [rt, setRt] = useState(rt0);
  const [car, setCar] = useState(p.vehicleId);
  const [price, setPrice] = useState('');
  const [total, setTotal] = useState('');
  const [note, setNote] = useState('');
  const [cars, setCars] = useState<Car[]>([]);
  const [prev, setPrev] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  useEffect(() => { void act<Car[]>('preview', 'change_vehicles', { booking: p.booking }).then((r) => { if (r.ok) setCars(r.data); }); }, [p.booking]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = () => {
    const out: Record<string, unknown> = { booking: p.booking };
    const pi = instantOf(pd, pt), ri = instantOf(rd, rt);
    if (pi && pi !== new Date(p.pickupAt).toISOString()) out.pickup_at = pi;
    if (ri && ri !== new Date(p.returnAt).toISOString()) out.return_at = ri;
    if (car && car !== p.vehicleId) out.vehicle_id = car;
    const n = Number(price.replace(/[$,\s]/g, '')); const t = Number(total.replace(/[$,\s]/g, ''));
    if (total.trim() && Number.isFinite(t)) out.total_cents = Math.round(t * 100);
    else if (price.trim() && Number.isFinite(n)) out.rental_charge_cents = Math.round(n * 100);
    return out;
  };
  const proposal = () => { const x = body(); if ('total_cents' in x) { delete x.total_cents; if (prev?.after) x.rental_charge_cents = prev.after.rental_charge_cents; } return x; };
  const clear = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPrev(null); };
  const preview = () => run(async () => { setMsg(null); const r = await act<Preview>('preview', 'change_preview', body()); if (r.ok) setPrev(r.data); else setMsg({ ok: false, text: r.message }); });
  const send = () => run(async () => {
    setMsg(null);
    const r = await act('admin', 'change_propose', { ...proposal(), note });
    if (r.ok) { setMsg({ ok: true, text: 'Sent to the renter. The booking moves when they accept.' }); setPrev(null); setNote(''); ctx.reload(); } else setMsg({ ok: false, text: r.message });
  });
  const days = prev?.after && prev.before ? prev.after.billable_days - prev.before.billable_days : 0;
  const why = !prev ? 'Press Preview the price first.' : !prev.ok ? 'Fix what the preview says first.' : note.trim().length < 3 ? 'Write the reason for the renter first.' : null;
  return (
    <View testID="propose-change" accessibilityLabel={`Propose a change to booking ${p.number}`}>
      <View style={{ flexDirection: 'row', gap: space.sm }}><WhenField label="New pickup" mode="date" value={pd} onChange={clear(setPd)} /><WhenField label="Time" mode="time" value={pt} onChange={clear(setPt)} /></View>
      <View style={{ flexDirection: 'row', gap: space.sm }}><WhenField label="New return" mode="date" value={rd} onChange={clear(setRd)} /><WhenField label="Time" mode="time" value={rt} onChange={clear(setRt)} /></View>
      <CarPick label="Car" value={car} onChange={clear(setCar)} options={[...(!cars.some((c) => c.id === p.vehicleId) ? [[p.vehicleId, 'The booking\'s car'] as [string, string]] : []),
        ...cars.map((c) => [c.id, `${c.name}${c.plate ? ` (${c.plate})` : ''}${c.id === p.vehicleId ? ', current' : ''}`] as [string, string])]} />
      <Field label="New rental charge ($, before tax)" keyboardType="decimal-pad" placeholder={(p.rentalCents / 100).toFixed(2)} value={price} onChangeText={clear(setPrice)}
        help="Leave empty: a later return costs the booking's own price a day, fees and coverage included; other changes are priced at its rates." />
      <Field label="Or the new total ($, HST included)" keyboardType="decimal-pad" value={total} onChangeText={clear(setTotal)} testID="propose-total"
        help="Optional: what the renter pays in all after the change. The rental charge is worked out to land on it." />
      <Field label="Reason, for the renter" multiline value={note} onChangeText={setNote} placeholder="The car you booked needs a short service. We can keep you in it one more day." />
      {prev ? (
        <Appear><View testID="propose-preview" style={{ marginBottom: space.md }}>
          {prev.rows?.length ? <View style={{ marginBottom: space.sm }}>{prev.rows.map((r) => <View key={r.label} style={{ paddingVertical: 4 }}><B>{r.label}</B><Small>Now: {r.before}</Small><Small>After: {r.after}</Small></View>)}</View> : null}
          {prev.ok && prev.per_day_cents ? <Small testID="propose-per-day" style={{ marginBottom: space.sm }}>A day of this booking: <B>{cents$(prev.per_day_cents)}</B> in all (rental, fees and coverage, HST included).
            {prev.pricing === 'all_in_day' && prev.before && prev.after ? ` ${days > 0 ? `${days} more day${days === 1 ? '' : 's'} at that price` : 'The added time at that price'}: ${cents$(prev.after.total_cents)} in all.`
              : prev.pricing === 'typed_total' && prev.after ? ` The total you typed: ${cents$(prev.after.total_cents)} in all.` : ''}</Small> : null}
          {prev.ok ? <Small>Difference for the renter: <B>{cents$(prev.total_difference_cents ?? 0)}</B> (HST included). {(prev.total_difference_cents ?? 0) > 0 ? 'Charged to their card on file when they accept.' : (prev.total_difference_cents ?? 0) < 0 ? 'Refunded after they accept, with an Admin\'s approval.' : ''}</Small>
            : <Notice tone="bad">{prev.problems.map((x) => x.message).join('\n')}</Notice>}
        </View></Appear>) : null}
      <Said m={msg} />
      <Button label={pending ? 'Working' : 'Preview the price'} variant="outline" busy={pending} onPress={preview} testID="propose-preview-btn" />
      <Button label="Send to the renter" disabled={pending || !!why} onPress={send} hint={why ?? undefined} testID="propose-send" />
      {!pending && why ? <Hint>{why}</Hint> : null}
    </View>
  );
};

// ---------------------------------------------------------------- DriverLinks
interface DriverLinkRow { signer_id: string; name: string; email: string | null; signed_at: string | null; expires_at: string | null; expired: boolean; sent_at: string | null; sent_count: number }
export const DriverLinks: ClientComp<{ rows: DriverLinkRow[] }> = ({ p, ctx }) => {
  const { fn } = useCall();
  const [out, setOut] = useState<Record<string, { url: string; text: string }>>({});
  const [pending, run] = useRun();
  if (!p.rows.length) return <Hint>No additional driver on this booking.</Hint>;
  return (
    <View testID="driver-links">
      {p.rows.map((r) => (
        <View key={r.signer_id} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: color.line, gap: space.xs }}>
          <Text style={type.body}><B>{r.name}</B> <Text style={type.small}>{r.email ?? 'no email on file'}</Text></Text>
          <Small>{r.signed_at ? `Accepted ${at(r.signed_at)}` : r.expired ? 'Link expired' : `Link valid until ${at(r.expires_at)}`}{r.sent_at ? `. Emailed ${r.sent_count} time${r.sent_count === 1 ? '' : 's'}, last ${at(r.sent_at)}` : ''}</Small>
          {!r.signed_at ? <>
            <Button label="Send a new link" variant="outline" disabled={pending} testID={`staff-driver-resend-${r.signer_id}`}
              onPress={() => run(async () => { const x = await fn<{ url: string; emailed: string | null }>('booking.resendDriverLink', { signer: r.signer_id }); setOut((o) => ({ ...o, [r.signer_id]: x.ok ? { url: x.data.url, text: x.data.emailed ? `Emailed to ${x.data.emailed}.` : 'New link made: copy it and send it.' } : { url: '', text: x.message } })); if (x.ok) ctx.reload(); })} />
            {out[r.signer_id]?.url ? <Button label="Copy the new link" variant="outline" onPress={() => void Share.share({ message: out[r.signer_id]!.url })} /> : null}
          </> : null}
          {out[r.signer_id] ? <Small>{out[r.signer_id]!.text}</Small> : null}
        </View>))}
    </View>
  );
};

// ---------------------------------------------------------------- BookingVersions
function VersionRow({ v, booking, may, reload }: { v: BookingVersion; booking: string; may: boolean; reload: () => void }) {
  const { fn } = useCall();
  const [pv, setPv] = useState<RestorePreview | null>(null);
  const [reason, setReason] = useState('');
  const [tell, setTell] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, run] = useRun();
  const preview = () => run(async () => { setMsg(null); const r = await fn<RestorePreview>('booking.offersDo', { action: 'booking_version_restore', p: { booking, version: v.no, preview: true } }); if (!r.ok) { setMsg({ ok: false, text: r.message }); return; } setPv(r.data); });
  const restore = () => run(async () => {
    setMsg(null);
    const r = await fn<RestorePreview>('booking.offersDo', { action: 'booking_version_restore', p: { booking, version: v.no, reason: reason.trim(), tell_renter: tell } });
    if (!r.ok) { setMsg({ ok: false, text: r.message }); return; }
    setPv(null); setReason('');
    setMsg({ ok: true, text: r.data.changed ? `Version ${v.no} restored. ${balanceWords(r.data.open_before_cents, r.data.open_after_cents, cents$)}` : (r.data.message ?? 'Nothing to change.') });
    reload();
  });
  return (
    <Card testID={`booking-version-${v.no}`}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}><Text style={[type.body, { fontFamily: font.semi, color: color.ink, flexShrink: 1 }]}>{versionLabel(v)}</Text><Small>{cents$(v.total_cents)}</Small></View>
      <Small>{when(v.pickup_at)} to {when(v.return_at)} · {v.billable_days} day{v.billable_days === 1 ? '' : 's'} · {v.vehicle ?? 'the car'} · rental {cents$(v.rental_charge_cents)}</Small>
      {v.kind !== 'start' ? <Small style={{ color: color.muted }}>{when(v.at)}{v.by ? `, ${v.by}` : ''}{v.reason ? `: ${v.reason}` : ''}</Small> : null}
      {may && !v.current && !pv ? <Button label={pending ? 'Working it out' : 'Restore this version'} variant="outline" busy={pending} onPress={preview} testID={`version-restore-${v.no}`} style={{ marginTop: space.sm }} /> : null}
      {pv ? (pv.ok && pv.changed ? (
        <Appear><View testID={`version-preview-${v.no}`} style={{ marginTop: space.sm }}>
          <Small><B>What changes:</B> {pv.before && pv.after ? `${when(pv.before.pickup_at)} to ${when(pv.before.return_at)} becomes ${when(pv.after.pickup_at)} to ${when(pv.after.return_at)}${pv.before.vehicle !== pv.after.vehicle ? `; ${pv.before.vehicle} becomes ${pv.after.vehicle}` : ''}; rental ${cents$(pv.before.rental_charge_cents)} becomes ${cents$(pv.after.rental_charge_cents)}.` : ''}{' '}
            Total {cents$(pv.total_before_cents)} becomes {cents$(pv.total_after_cents)}. {balanceWords(pv.open_before_cents, pv.open_after_cents, cents$)}</Small>
          {pv.fees_kept ? <Hint>This version was kept before its fees were: the dates, the car and the rental charge go back, the fees stay as they are now.</Hint> : null}
          {pv.unmatched?.length ? <Hint>These fees cannot be set back exactly: {pv.unmatched.join(', ')}. Change them with Edit.</Hint> : null}
          <Field label="Why (kept with the change)" value={reason} onChangeText={setReason} testID={`version-reason-${v.no}`} />
          <Toggle label="Tell the renter what changed" on={tell} onChange={setTell} />
          <Button label={pending ? 'Restoring' : `Restore version ${v.no}`} busy={pending} disabled={reason.trim().length < 3} onPress={restore} testID={`version-confirm-${v.no}`} hint={reason.trim().length < 3 ? 'Write the reason first (3 characters or more)' : undefined} />
          <Button label="Cancel" variant="ghost" onPress={() => setPv(null)} />
        </View></Appear>
      ) : <View style={{ marginTop: space.sm }}><Small style={pv.ok ? undefined : { color: color.red }}>{pv.ok ? pv.message ?? 'The booking is already as in this version.' : pv.problem}</Small><Button label="Close" variant="ghost" onPress={() => setPv(null)} /></View>) : null}
      {msg ? <Small style={msg.ok ? undefined : { color: color.red }}>{msg.text}</Small> : null}
    </Card>
  );
}
export const BookingVersions: ClientComp<{ x: Data }> = ({ p, ctx }) => {
  const x = p.x;
  if (x.versions.length < 2) return null;
  return (
    <Card testID="booking-versions">
      <Head title="Versions of this booking" aside={<Small>{x.versions.length} versions</Small>} />
      {!x.may_restore && x.refusal ? <Hint>{x.refusal}</Hint> : null}
      {[...x.versions].reverse().map((v) => <VersionRow key={v.no} v={v} booking={x.booking_number} may={x.may_restore} reload={ctx.reload} />)}
      {x.may_restore ? <Hint>Restore puts the dates, the car, the rental charge and the fees back as they were in that version, after a preview.</Hint> : null}
    </Card>
  );
};

// ---------------------------------------------------------------- RequestClaim, ClaimBanner, ClaimGate
const POLL_MS = 30_000;
interface ClaimCtx { state: ClaimState | null; takeOver: () => void; claimNow: () => void; release: () => void; pending: boolean; problem: string | null }
const C = createContext<ClaimCtx | null>(null);

export const RequestClaim: ClientComp<{ booking: string; status: string; answering: boolean; va?: string | null }> = ({ p, kids, ctx }) => {
  const { act } = useCall();
  const { booking, status, answering, va } = p;
  const [state, setState] = useState<ClaimState | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, run] = useRun();
  const active = useRef(false); const mine = useRef(false); const latest = useRef<ClaimState | null>(null); const taking = useRef(false);
  const extra = va ? { _va: va } : {};
  const call = useCallback(async (name: 'request_claim' | 'request_state', x: Record<string, unknown> = {}) => {
    const r = await act<ClaimState>('ops', name, { booking, ...extra, ...x });
    if (!r.ok) { setProblem(r.message); return null; }
    setProblem(null);
    setState((was) => { if (was && was.status === 'requested' && r.data.status !== 'requested') ctx.reload(); return r.data; });
    mine.current = Boolean(r.data.claim?.mine); latest.current = r.data;
    return r.data;
  }, [booking, va]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = useCallback(() => { if (!mine.current) return; mine.current = false; void act('ops', 'request_release', { booking, ...extra }); }, [booking, va]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (status !== 'requested') return;
    void call(answering ? 'request_claim' : 'request_state', answering ? { mode: 'claim' } : {});
    const t = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const renew = mine.current && active.current;
      const take = answering && !mine.current && active.current && claimFree(latest.current);
      active.current = false;
      void call(renew || take ? 'request_claim' : 'request_state', renew ? { mode: 'renew' } : take ? { mode: 'claim' } : {});
    }, POLL_MS);
    // the app sent to the background lets the claim go, as leaving the page does on the web
    const sub = AppState.addEventListener('change', (s) => { if (s === 'background') leave(); });
    return () => { clearInterval(t); sub.remove(); leave(); };
  }, [booking, status, answering, va, call, leave]);
  const opensAt = claimView(state).opensAt;
  useEffect(() => {
    if (status !== 'requested' || !opensAt) return;
    const ms = new Date(opensAt).getTime() - Date.now() + 1_500;
    if (!(ms > 0 && ms < 86_400_000)) return;
    const t = setTimeout(() => { void call('request_state'); }, ms);
    return () => clearTimeout(t);
  }, [opensAt, status, call]);
  // working on the page: renews one's own claim at the next look, and takes a request nobody holds at once
  const mark = () => {
    active.current = true;
    if (answering && !mine.current && !taking.current && claimFree(latest.current)) { taking.current = true; void call('request_claim', { mode: 'claim' }).finally(() => { taking.current = false; }); }
    return false;
  };
  const takeOver = () => run(async () => { await call('request_claim', { mode: 'takeover' }); ctx.reload(); });
  const claimNow = () => run(async () => { await call('request_claim', { mode: 'claim' }); ctx.reload(); });
  const release = () => run(async () => { const r = await act('ops', 'request_release', { booking, ...extra }); if (!r.ok) setProblem(r.message); await call('request_state'); ctx.reload(); });
  return <C.Provider value={{ state, takeOver, claimNow, release, pending, problem }}><View onStartShouldSetResponderCapture={mark}>{kids}</View></C.Provider>;
};

export const ClaimBanner: ClientComp = () => {
  const c = useContext(C);
  if (!c) return null;
  const v = claimView(c.state);
  const open = c.state?.status === 'requested' && !c.state.sales_waits && !v.locked;
  if (!v.note && !v.call && !c.problem && !open) return null;
  return (
    <Appear><View testID="request-claim"><Notice tone={v.locked ? 'warn' : 'ok'}>{[v.note ?? c.problem, v.call].filter(Boolean).join(' ')}</Notice>
      {v.canTakeOver ? <Button label={c.pending ? 'Taking over' : 'Take over'} variant="outline" busy={c.pending} onPress={c.takeOver} testID="request-takeover" /> : null}
      {open ? (v.mine ? <Button label="Release" variant="outline" busy={c.pending} onPress={c.release} testID="request-release" /> : <Button label="Claim" busy={c.pending} onPress={c.claimNow} testID="request-claim-go" />) : null}</View></Appear>
  );
};

export const ClaimGate: ClientComp<{ testId?: string; explain?: boolean }> = ({ p, kids }) => {
  const c = useContext(C);
  const v = claimView(c?.state ?? null);
  return (
    <>
      {p.explain && v.locked && v.why ? (
        <View testID={p.testId ? `${p.testId}-why` : 'claim-gate-why'}><Notice tone="warn" title="The answer buttons are off for now">{v.why}</Notice>
          {v.canTakeOver && c ? <Button label={c.pending ? 'Taking over' : 'Take over'} variant="outline" busy={c.pending} onPress={c.takeOver} /> : null}</View>) : null}
      <View testID={p.testId} pointerEvents={v.locked ? 'none' : 'auto'} accessibilityState={{ disabled: v.locked }} importantForAccessibility={v.locked ? 'no-hide-descendants' : 'auto'} style={v.locked ? { opacity: 0.45 } : undefined}>{kids}</View>
    </>
  );
};

/** REQ-1307 (BR-478): the short reason beside a send button that a ClaimGate has off. */
export const ClaimOff = () => {
  const off = claimView(useContext(C)?.state ?? null).off;
  return off ? <View testID="claim-off"><Notice tone="warn">{off}</Notice></View> : null;
};

/** 6400 (REQ-869; REQ-1131 on the phone): the renter's email address opens the booking's email form (REQ-1299), off until the person has tried to call. */
const CALL_FIRST_TEXT = 'Call them first. An attempt counts, even if they do not answer. Then you can text or email.';
export const RequestMail: ClientComp<{ email: string; href: string; testId?: string }> = ({ p, ctx }) => {
  const c = useContext(C);
  return c?.state?.text_blocked
    ? <Text testID={p.testId} style={[type.small, { color: color.muted }]} accessibilityHint={CALL_FIRST_TEXT}>{`${p.email} (call first)`}</Text>
    : <Button label={p.email} variant="text" onPress={() => ctx.open(p.href)} testID={p.testId} />;
};

// ---------------------------------------------------------------- Milestones
type MilestoneState = 'done' | 'now' | 'later';
interface Milestone { key: string; label: string; state: MilestoneState; hint?: string | null; when?: string | null; href?: string | null; cta?: string | null; yours?: boolean; skipped?: boolean; turn?: string }
const WORD: Record<MilestoneState, string> = { done: 'done', now: 'now', later: 'later' };
// the steps this device has seen done, for this run of the app (the web keeps them in the browser)
const SEEN = new Map<string, string[]>();

export const Milestones: ClientComp<{ steps: Milestone[]; storageKey: string; testId?: string; label: string; finish?: string; finishNote?: string | null }> = ({ p, kids, ctx }) => {
  const { steps, storageKey, testId = 'milestones', label, finish = 'All done', finishNote } = p;
  const done = steps.filter((s) => s.state === 'done').length;
  const cur = steps.find((s) => s.state === 'now');
  const complete = steps.length > 0 && done === steps.length;
  const [open, setOpen] = useState<string | null>(cur?.key ?? null);
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    const seen = SEEN.get(storageKey) ?? null;
    SEEN.set(storageKey, steps.filter((s) => s.state === 'done').map((s) => s.key));
    if (seen) setFresh(steps.filter((s) => s.state === 'done' && !seen.includes(s.key)).map((s) => s.key));
  }, [storageKey, done]); // eslint-disable-line react-hooks/exhaustive-deps
  const node = (s: Milestone, i: number) => (
    <View style={[{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
      s.state === 'done' ? { backgroundColor: color.black, borderColor: color.black, borderStyle: s.skipped ? 'dashed' : 'solid' } : s.state === 'now' ? { borderColor: color.red, backgroundColor: color.white } : { borderColor: color.line, backgroundColor: color.white }]}>
      {s.skipped ? <Text style={{ color: color.white }}>-</Text> : s.state === 'done'
        ? <Svg viewBox="0 0 16 16" width={16} height={16}><Path d="M3.5 8.5l3 3 6-7" fill="none" stroke={color.white} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
        : <Text style={{ fontFamily: font.semi, color: s.state === 'now' ? color.red : color.muted }}>{i + 1}</Text>}
    </View>
  );
  return (
    <View testID={testId}>
      <StepBar done={done} total={steps.length} finish={finish} />
      <View accessibilityRole="list" accessibilityLabel={label}>
        {steps.map((s, i) => {
          const isOpen = open === s.key;
          const detail = s.hint || s.when || (s.href && s.cta && s.state !== 'done');
          const body = (
            <View style={{ flex: 1, paddingBottom: space.md }}>
              <Text style={[type.body, { color: s.state === 'later' ? color.muted : color.ink, fontFamily: s.state === 'now' ? font.semi : font.text }]}>{s.label}</Text>
              {s.state === 'now' ? <Small style={{ color: s.yours ? color.red : color.muted }}>{s.turn ?? (s.yours ? 'Your turn' : 'Our turn: nothing to do for now')}</Small> : null}
              {s.state === 'done' && s.when && !isOpen ? <Small>{s.when}</Small> : null}
              {isOpen && detail ? <Appear><View testID={`${testId}-${s.key}-detail`} style={{ marginTop: space.xs }}>
                {s.hint ? <Small>{s.hint}</Small> : null}{s.when ? <Small>{s.when}</Small> : null}
                {s.href && s.cta && s.state !== 'done' ? <Button label={s.cta} variant={s.state === 'now' && s.yours ? 'primary' : 'outline'} onPress={() => ctx.open(s.href!)} style={{ marginTop: space.sm }} /> : null}
              </View></Appear> : null}
            </View>);
          const row = (
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ alignItems: 'center' }}>{fresh.includes(s.key) ? <Appear>{node(s, i)}</Appear> : node(s, i)}<View style={{ flex: 1, width: 2, backgroundColor: s.state === 'done' ? color.black : color.line }} /></View>
              {body}
            </View>);
          return detail
            ? <Pressable key={s.key} accessibilityRole="button" accessibilityState={{ expanded: isOpen }} accessibilityLabel={`${s.label}, ${s.skipped ? 'not needed' : WORD[s.state]}`} onPress={() => setOpen(isOpen ? null : s.key)} testID={`${testId}-${s.key}-toggle`} style={{ minHeight: 48 }}>{row}</Pressable>
            : <View key={s.key} accessible accessibilityLabel={`${s.label}, ${WORD[s.state]}`} testID={`${testId}-${s.key}`}>{row}</View>;
        })}
        <View testID={`${testId}-finish`} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <View style={{ width: 32, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: complete ? color.red : color.track }}>
            <Svg viewBox="0 0 24 24" width={18} height={18}><Path d="M5 3v18M5 4h11l-2 4 2 4H5" fill="none" stroke={complete ? color.white : color.muted} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /></Svg>
          </View>
          <View style={{ flex: 1 }}><Text style={[type.body, { color: color.ink, fontFamily: font.semi }]}>{finish}</Text>{complete && finishNote ? <Small>{finishNote}</Small> : null}</View>
        </View>
      </View>
      {kids as ReactNode}
    </View>
  );
};
