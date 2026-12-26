import { useState } from 'react';
import { Text, View } from 'react-native';
import { color, font, space, type } from '@/theme';
import { Field, Notice } from '@/ui/kit';
import type { ClientComp, ClientCtx } from '../types';
import { cents, depositMethod, depositStatus } from './pure';
import { B, Btn, DateBox, Kv, Lines, Msg, Pick, refusal, Sheet, Small, Toggle, useMoneyAct, useRun } from './parts';

// REQ-842: web/src/features/admin/DepositSettle.tsx#DepositSettle: the guided deposit settlement. The preview is the
// database's (opsRead deposit_preview); the form shows the arithmetic before anything moves, then calls the same actions.
interface Guard {
  available_cents: number; due_cents: number; remaining_cents: number; toll_window_days: number; toll_window_ends_on: string | null; within_window: boolean;
  blockers: Array<{ kind: string; label: string }>; blocked: boolean; suggested_hold_back_cents: number; suggested_hold_back_until: string | null;
  hold_expires_at: string | null; card_on_file: boolean; deposit_to_charge: boolean; deposit_cents: number; balance_open_cents: number; is_admin: boolean;
}
interface Preview {
  booking_number: string; status: string; has_statement: boolean; available_cents: number; due_cents: number; apply_cents: number; shortfall_cents: number;
  hold_back_max_cents: number; hold_back_until_max: string | null; holdback_days: number; may_release_without_approval: boolean; deductible_cents: number;
  deposit: { status: string; method: string; amount_cents: number; applied_cents: number; held_back_cents: number; held_back_reason: string | null; held_back_until: string | null; released_cents: number } | null;
  guard: Guard;
}
interface SettleResult { status: string; applied_cents: number; released_cents: number; held_back_cents: number; charged_to_card_cents: number; money: Array<{ ok: boolean }>; balance?: { open_cents: number; action: string } | null }
const $ = (c: number) => `$${(c / 100).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-CA', { month: 'long', day: 'numeric' }) : '');
const REASONS: Array<[string, string]> = [['pending_toll', 'Tolls or tickets may still come in'], ['pending_claim', 'A damage claim is pending'], ['pending_ticket', 'A ticket or fine is expected'], ['other', 'Something else']];
export const KEEP_REASONS: Array<[string, string]> = [['damage', 'Damage to the car'], ['cleaning', 'Cleaning needed'], ['smoking', 'Smoking or odour'], ['missing_item', 'Missing key or item'],
  ['mileage_overage', 'Mileage overage'], ['fuel', 'Fuel or charge short'], ['tolls_tickets', 'Tolls or tickets'], ['other', 'Other']];
// An unreadable amount is refused, never read as 0 (0 held back releases the whole deposit).
const BAD_AMOUNT = 'Type the amount as a number, like 120.50.';

interface Props { bookingId: string; bookingNumber?: string; refresh?: string[] }
export const DepositSettle: ClientComp<Props> = ({ p, ctx }) => <Settle {...p} ctx={ctx} />;

function Settle({ bookingId, bookingNumber, refresh = [], ctx }: Props & { ctx: ClientCtx }) {
  const { fn, opsread, admin } = useMoneyAct();
  const [show, setShow] = useState(false);
  const [pv, setPv] = useState<Preview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [hold, setHold] = useState('0.00');
  const [why, setWhy] = useState('pending_toll');
  const [detail, setDetail] = useState('');
  const [until, setUntil] = useState('');
  const [releaseNow, setReleaseNow] = useState(false);
  const [override, setOverride] = useState('');
  const [panel, setPanel] = useState<'' | 'keep' | 'damage'>('');
  const [dmg, setDmg] = useState({ amount: '', reason: '', photos: '' });
  const [keepCode, setKeepCode] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const [pending, start] = useRun();

  const load = async () => {
    const r = await opsread<Preview>('deposit_preview', { booking: bookingId });
    if (!r.ok) { setErr(refusal(r)); return null; }
    const g = r.data.guard;
    setPv(r.data);
    const held = r.data.deposit?.held_back_cents ?? 0;
    const pre = g.blocked || g.within_window ? Math.max(g.suggested_hold_back_cents, held) : held;
    setHold((Math.min(pre, r.data.hold_back_max_cents) / 100).toFixed(2));
    setWhy(g.blocked ? (g.blockers.some((b) => b.kind === 'toll') ? 'pending_toll' : 'pending_claim') : 'pending_toll');
    setDetail(r.data.deposit?.held_back_reason ?? (g.blocked ? g.blockers.map((b) => b.label).join('; ') : g.within_window ? `Tolls and tickets until ${day(g.toll_window_ends_on)}` : ''));
    setUntil(r.data.deposit?.held_back_until ?? (g.blocked ? g.suggested_hold_back_until : g.toll_window_ends_on) ?? r.data.hold_back_until_max ?? '');
    setReleaseNow(false); setOverride('');
    return r.data;
  };
  const open = () => start(async () => { setErr(null); setDone(null); setPanel(''); await load(); setShow(true); });

  const g = pv?.guard;
  const holdBad = !!hold.trim() && cents(hold) === null;
  const holdCents = cents(hold) ?? 0;
  const tooMuch = pv ? holdCents > pv.hold_back_max_cents : false;
  const release = pv ? Math.max(0, pv.available_cents - pv.apply_cents - holdCents) : 0;
  const needsOverride = !!g && g.blocked && release > 0;
  const needsNow = !!g && !g.blocked && g.within_window && release > 0;

  const words = (r: SettleResult) => {
    if (r.status === 'awaiting_approval') return 'Sent to an Admin to approve the release.';
    const parts = [`${$(r.released_cents)} back to the renter`];
    if (r.applied_cents > 0) parts.unshift(`${$(r.applied_cents)} taken from the deposit for the charges`);
    if (r.held_back_cents > 0) parts.push(`${$(r.held_back_cents)} held back${until ? ` until ${day(until)}` : ''}`);
    if (r.charged_to_card_cents > 0) parts.push(`${$(r.charged_to_card_cents)} charged to the card on file`);
    const failed = r.money.filter((m) => !m.ok);
    const bal = r.balance && r.balance.open_cents > 0 ? ` ${$(r.balance.open_cents)} is still owed: ${r.balance.action === 'pay_link' ? 'a pay link went to the renter by email and text' : r.balance.action === 'charge_card' ? 'the card on file is being charged' : 'Finance has a task to collect it'}.` : '';
    return `Settled: ${parts.join(', ')}.${bal}${failed.length ? ' The card processor did not take one step yet: it is tried again by itself, and Finance gets a task if it keeps failing.' : ''}`;
  };

  const submit = () => start(async () => {
    setErr(null);
    if (!pv || !g) return;
    if (holdBad) { setErr(BAD_AMOUNT); return; }
    if (tooMuch) { setErr(`At most ${$(pv.hold_back_max_cents)} can be held back.`); return; }
    if (holdCents > 0 && !detail.trim()) { setErr('Say what the hold-back is for (the toll, ticket or claim).'); return; }
    if (needsOverride && (!g.is_admin || override.trim().length < 10)) { setErr(g.is_admin ? 'Give the reason for releasing part of the deposit (10 characters or more).' : 'The whole deposit stays held while something is still open. An Admin can release part of it with the reason.'); return; }
    if (needsNow && !releaseNow) { setErr(`Tolls and tickets can take up to ${g.toll_window_days} days to come in. Hold back an amount until ${day(g.toll_window_ends_on)}, or choose Release now anyway.`); return; }
    const reason = holdCents > 0 ? `${REASONS.find((x) => x[0] === why)?.[1] ?? why}: ${detail.trim()}` : null;
    const r = await fn<SettleResult>('money.settleDeposit', { p: { booking: bookingId, hold_back_cents: holdCents, hold_back_reason: reason, hold_back_until: holdCents > 0 ? until || null : null,
      release_now: needsNow ? releaseNow : undefined, override_reason: needsOverride ? override.trim() : undefined }, refresh });
    if (!r.ok) { setErr(refusal(r)); return; }
    setDone(words(r.data));
    ctx.reload();
  });

  const keepWhole = () => start(async () => {
    setErr(null);
    if (panel === 'keep' && !keepCode) { setErr('Choose why the deposit is kept.'); return; }
    if (panel === 'keep' && keepCode === 'other' && dmg.reason.trim().length < 3) { setErr('Say what the other reason is: the renter sees it.'); return; }
    if (panel === 'damage' && dmg.reason.trim().length < 10) { setErr('Say what was damaged (10 characters or more): the renter sees it.'); return; }
    if (panel === 'keep' && keepCode === 'damage' && dmg.reason.trim().length < 10) { setErr('Say what was damaged (10 characters or more): the renter sees it.'); return; }
    const dmgCents = cents(dmg.amount);
    if (panel === 'damage' && (dmgCents === null || dmgCents <= 0)) { setErr(BAD_AMOUNT); return; }
    const photos = dmg.photos.split(/\n|,/).map((x) => x.trim()).filter(Boolean);
    if (!photos.length) { setErr('Name the photos that show it (the condition report photos or the files).'); return; }
    const r = panel === 'keep'
      ? await fn<{ kept_cents?: number }>('money.keepWholeDeposit', { p: { booking: bookingId, reason_code: keepCode, reason_detail: dmg.reason.trim(), photos }, refresh })
      : await fn<{ kept_cents?: number }>('money.addDamageCharge', { p: { booking: bookingId, amount_cents: dmgCents, reason: dmg.reason.trim(), photos }, refresh });
    if (!r.ok) { setErr(refusal(r)); return; }
    setDone(panel === 'keep' ? `The whole deposit${r.data.kept_cents ? ` (${$(r.data.kept_cents)})` : ''} is kept for the damage. The renter is told.` : 'The damage charge is on the booking. The renter is told.');
    setPanel(''); setKeepCode('');
    await load();
    ctx.reload();
  });

  // the statement comes before the settlement, so it is issued here instead of on another part of the booking
  const issueStatement = () => start(async () => {
    setErr(null);
    const r = await admin('issue_booking_statement', { booking: bookingId });
    if (!r.ok) { setErr(refusal(r)); return; }
    await load();
    ctx.reload();
  });

  const chargeDeposit = () => start(async () => {
    setErr(null);
    if (!g) return;
    const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: bookingNumber ?? bookingId, reason: 'The deposit, charged at the return', covers: 'deposit' });
    if (!r.ok) { setErr(refusal(r)); return; }
    if (!r.data.ok) { setErr(r.data.message ?? 'The card was declined.'); return; }
    await load();
    ctx.reload();
  });
  const settleWhy = !pv?.has_statement || done ? (done ? 'Already settled' : 'The statement comes first: issue it, then settle') : null;

  return (
    <>
      <Btn kind="ghost" label="Settle the deposit" onPress={open} disabled={pending} busy={pending && !show} testID="deposit-settle" />
      <Sheet open={show} onClose={() => setShow(false)} title="Settle the deposit">
        {pv && g ? <View testID="deposit-form">
          <Kv k="Deposit" v={pv.deposit ? `${$(pv.deposit.amount_cents)}, ${depositMethod(pv.deposit.method).toLowerCase()}, ${depositStatus(pv.deposit.status).toLowerCase()}` : 'None taken'} />
          <Kv k="Still available" v={$(pv.available_cents)} />
          <Kv k="Charges owed from the statement" v={$(pv.due_cents)} />
          <Kv k="Taken from the deposit for them" v={$(pv.apply_cents)} />
          {pv.shortfall_cents > 0 ? <Kv k={g.card_on_file ? 'Charged to the card on file' : 'Still owed (a pay link goes to the renter)'} v={$(pv.shortfall_cents)} /> : null}
          <View style={{ height: space.md }} />
          {!pv.has_statement ? <View testID="deposit-statement-first"><Notice tone="info">
            <Text style={[type.body, { marginBottom: space.sm }]}>First issue the Check-out statement: it adds up the late, fuel, km and other charges of this rental. Damage waits for an Admin.</Text>
            <Btn label="Issue the statement" disabled={pending} busy={pending} onPress={issueStatement} testID="deposit-statement-go" />
            {err ? <Text accessibilityRole="alert" style={[type.small, { color: color.red, marginTop: space.sm }]}>{err}</Text> : null}
          </Notice></View> : null}
          {g.deposit_to_charge && g.card_on_file && pv.has_statement ? <View testID="deposit-charge-first"><Notice tone="info">
            <Text style={[type.body, { marginBottom: space.sm }]}>No deposit was taken (a long rental saves the card instead). Charge the deposit of {$(g.deposit_cents)} to the saved card first, so it covers what comes in later.</Text>
            <Btn kind="ghost" label="Charge the deposit to the saved card" disabled={pending} onPress={chargeDeposit} testID="deposit-charge-go" />
          </Notice></View> : null}
          {g.blocked ? <View testID="deposit-blockers"><Notice tone="warn">
            <Text style={[type.body, { color: color.warn }]}><B>Keep the whole deposit: something can still be owed.</B></Text>
            <Lines items={g.blockers.map((b) => b.label)} />
          </Notice></View> : null}
          {!g.blocked && g.within_window ? <View testID="deposit-window"><Notice tone="info">{`The car came back less than ${g.toll_window_days} days ago. Tolls and tickets can take up to ${g.toll_window_days} days to come in, so the deposit is held back until ${day(g.toll_window_ends_on)}.`}</Notice></View> : null}
          <Field label="Hold back ($)" keyboardType="decimal-pad" value={hold} onChangeText={setHold} error={tooMuch ? `Up to ${$(pv.hold_back_max_cents)}, for at most ${pv.holdback_days} days after the return.` : undefined}
            help={`Up to ${$(pv.hold_back_max_cents)}, for at most ${pv.holdback_days} days after the return.`} testID="deposit-hold" />
          {holdCents > 0 ? <>
            <Pick label="Why" value={why} onChange={setWhy} options={REASONS} />
            <Field label="What it is (claim, toll or ticket)" value={detail} onChangeText={setDetail} placeholder="Rear bumper scuff, estimate requested" />
            <DateBox label="Hold until" value={until} onChange={(d) => setUntil(pv.hold_back_until_max && d > pv.hold_back_until_max ? pv.hold_back_until_max : d)} />
          </> : null}
          {needsNow ? <View testID="deposit-release-now"><Toggle label="Release now anyway (a toll or ticket that comes in later is charged to the card on file)" on={releaseNow} onChange={setReleaseNow} /></View> : null}
          {needsOverride && g.is_admin ? <Field label="Release part of it anyway: the reason (Admin, recorded)" value={override} onChangeText={setOverride} testID="deposit-override" /> : null}
          <View testID="deposit-release" accessibilityLiveRegion="polite"><Text style={[type.body, { fontFamily: font.semi, color: color.ink, marginBottom: space.md }]}>Back to the renter: {$(release)}<Text style={{ fontFamily: font.text }}>{!pv.may_release_without_approval && release > 0 ? ' (above your limit, an Admin approves it first)' : ''}</Text></Text></View>
          {err && pv.has_statement ? <View testID="deposit-error"><Msg msg={{ ok: false, text: err }} /></View> : null}
          {done ? <View testID="deposit-done"><Msg msg={{ ok: true, text: done }} /></View> : null}
          <Btn label={pending ? 'Working' : 'Settle'} disabled={pending || !pv.has_statement || !!done} why={settleWhy} busy={pending} onPress={submit} testID="deposit-submit" />
          {g.is_admin && pv.has_statement && g.remaining_cents > 0 ? <Btn kind="ghost" label="Keep the whole deposit (damage)" onPress={() => setPanel(panel === 'keep' ? '' : 'keep')} testID="deposit-keep" /> : null}
          {g.is_admin ? <Btn kind="ghost" label="Bill damage" onPress={() => setPanel(panel === 'damage' ? '' : 'damage')} testID="deposit-damage" /> : null}
          <Btn kind="ghost" label="Close" onPress={() => setShow(false)} />
          {panel ? <View testID="deposit-damage-form" style={{ marginTop: space.md }}>
            <Small strong>{panel === 'keep' ? `Keep the whole deposit: ${$(g.remaining_cents)} becomes a damage charge` : `A damage charge (up to ${$(pv.deductible_cents)}; more goes through a claim)`}</Small>
            {panel === 'keep' ? <Pick label="Why is the deposit kept" value={keepCode} onChange={setKeepCode} placeholder="Choose a reason" options={KEEP_REASONS} testID="keep-reason" /> : null}
            {panel === 'damage' ? <Field label="Amount ($)" keyboardType="decimal-pad" value={dmg.amount} onChangeText={(v) => setDmg({ ...dmg, amount: v })} testID="damage-amount" /> : null}
            <Field label={panel === 'keep' && keepCode && keepCode !== 'damage' ? (keepCode === 'other' ? 'What is the other reason (the renter sees it)' : 'Details (the renter sees them, optional)') : 'What was damaged (the renter sees it)'} value={dmg.reason} onChangeText={(v) => setDmg({ ...dmg, reason: v })} testID="damage-reason" />
            <Field label="Photos (the condition report photo numbers or file names, one per line)" multiline value={dmg.photos} onChangeText={(v) => setDmg({ ...dmg, photos: v })} testID="damage-photos" />
            <Btn label={panel === 'keep' ? 'Keep the whole deposit' : 'Bill the damage'} disabled={pending} busy={pending} onPress={keepWhole} testID="damage-go" />
          </View> : null}
        </View> : null}
        {!pv && err ? <><Msg msg={{ ok: false, text: err }} /><Btn kind="ghost" label="Close" onPress={() => setShow(false)} /></> : null}
      </Sheet>
    </>
  );
}
