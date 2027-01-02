import { stop } from '@/logic/stop';
import { useState, type ReactNode } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { color, font, space, textSize, type } from '@/theme';
import { Appear, Field, Notice } from '@/ui/kit';
import { useWindow } from '@/ui/layout';
import { RAISED } from '@/ui/look';
import { RowPlace } from '@/ui/screen/place';
import type { ClientComp, ClientCtx } from '../types';
import { Act } from '../common/act';
import { CHARGE_REASONS, cardOn, depositAutoText, depositDue, depositNext, depositStateLine, depositWord, fmt, isDeposit, paidTotals, reasonText, rentalDue, today, when,
  type CardPayments, type ChargeReasons, type DepositAuto, type DepositState, type OwnerUse, type TipRow, cents } from './pure';
import { B, Btn, DateBox, Kv, Panel, Pick, Radios, refusal, slot, Small, Tone, useMoneyAct, useRun } from './parts';
import { CardPausedNote } from './balance';
import { linkChannel } from '@/shared';
import { depositOnInvoice } from '../../../../../../web/src/features/money/deposit-state.ts';
import { PayLinks, type PayLinkRow } from './PayLinks';
import { BookingTips, CardTools, OwnerUseCharges, type CardRule } from './money-tools';

// REQ-842: web/src/features/money/BookingMoney.tsx#BookingMoney, the money of a booking in two panels (Rental charges and
// Security deposit) with the strip of Rental due, Deposit and Total paid. Every step calls the website's own action with the
// same values; the database decides and its answer is shown as written.
export interface Money {
  booking_id: string; booking_number: string; status: string; rental_pay_method: string; deposit_pay_method: string; agreement_on_paper: boolean;
  parts: Array<{ covers: 'rental' | 'fees' | 'later'; open_cents: number }>; due_cents: number; deposit_cents: number;
  deposit: { method: string; paid_method: string | null; status: string; amount_cents: number; captured_cents: number; released_cents: number; hold_expires_at: string | null; hold_days_left: number | null; held_as_charge?: boolean } | null;
  card: { brand: string; last4: string; exp_month: number; exp_year: number } | null;
  payments: Array<{ id: string; created_at: string; processed_at: string | null; purpose: string; kind: string; method: string; amount_cents: number; status: string; card_last4: string | null; card_brand: string | null;
    covers: string | null; reference: string | null; note: string | null; manual_id: string | null; voided: boolean; by: string | null; parts?: { rental?: number; fees?: number } | null }>;
  requests: PayLinkRow[];
  renter_has_mobile?: boolean;
  renter_has_email?: boolean;
  deposit_link?: { id: string; status: string; texted_at: string | null; emailed_at?: string | null; opened_at: string | null; error: string | null; auto: boolean; channel: string } | null;
  deposit_auto?: DepositAuto | null;
  debit_deposit?: { cents: number; multiplier: number; set_by_staff: boolean; takes: boolean } | null;
  cards?: Array<{ brand: string | null; last4: string | null; funding: 'credit' | 'debit' | 'prepaid' | 'unknown'; payments: number; last_at: string }>;
  debit?: { allowed_at: string | null; reason: string | null; by: string | null; takes: boolean; coverage: boolean; site: 'credit' | 'any' };
  e_transfer_email: string | null;
  may: { record: boolean; collect: boolean; charge: boolean; hold: boolean; confirm: boolean; return_deposit: boolean };
  can_confirm: boolean;
  deposit_state?: DepositState | null;
  deposit_on_draft_cents?: number; deposit_on_invoice_cents?: number;
  tips?: TipRow[]; tips_on?: boolean;
  tip_pledged?: { id: string; amount_cents: number; method: 'e_transfer' | 'cash'; created_at: string } | null;
  owner_use?: OwnerUse | null;
  card_rule?: CardRule | null; is_admin?: boolean;
  card_payments?: CardPayments | null;
}
export interface PanelLine { id: string; description: string | null; charge_type: string; stage?: string | null; amount_cents: number; statement_id?: string | null; payment_id?: string | null }
type Pay = Money['payments'][number];

const splitWords = (x?: { rental?: number; fees?: number } | null) => (x && (x.rental || x.fees) ? ` (${[x.rental ? `rental ${fmt(x.rental)}` : '', x.fees ? `fees ${fmt(x.fees)}` : ''].filter(Boolean).join(', ')})` : '');
const PART: Record<string, string> = { rental: 'Rental', fees: 'Fees', later: 'Later charges', deposit: 'Security deposit', card: 'Card on file', balance: 'Rental and fees' };
const PURPOSE: Record<string, string> = { tip: 'Tip', booking_total: 'Rental and fees', deposit: 'Security deposit', extension: 'Extension', change: 'Booking change', later_charge: 'Later charge', damage: 'Damage', addon: 'Add-on', balance: 'Balance' };
const STATUS: Record<string, string> = { succeeded: 'Received', pending: 'Pending', failed: 'Failed', refunded: 'Refunded', partially_refunded: 'Partly refunded', cancelled: 'Cancelled', requires_action: 'Waiting for the renter', processing: 'Processing', disputed: 'Disputed' };
const KIND: Record<string, string> = { refund: 'given back', hold: 'hold', capture: 'captured from the hold', release: 'hold released' };
const words = (m: Record<string, string>, v: unknown) => m[String(v ?? '')] ?? String(v ?? '').replace(/_/g, ' ');
const METHOD: Record<string, string> = { card: 'Card', e_transfer: 'e-Transfer', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer', platform_payout: 'Platform payout', insurer: 'Insurer', other: 'Another way', none: 'None' };
// A typo must never become null (null means the whole open amount to the charge steps): cents() from pure.ts refuses it.
const BAD_AMOUNT = 'Type the amount as a number, like 120.50.';
const WORD_TONE: Record<string, 'amber' | 'light'> = { 'Hold expired': 'amber', 'Not collected': 'amber', 'Partly kept': 'amber' };
const methods = (xs: string[]): Array<[string, string]> => xs.map((x) => [x, METHOD[x]!]);

/** The reason of a charge after the trip: the list, and Other with its note (required). */
function ReasonFields({ id, code, note, set }: { id: string; code: string; note: string; set: (code: string, note: string) => void }) {
  return <>
    <Pick label="Reason (on the renter's receipt)" value={code} onChange={(v) => set(v, note)} placeholder="Choose a reason" options={CHARGE_REASONS.map(([c, l]) => [c, l] as [string, string])} testID={`${id}-code`} />
    <Field label={code === 'other' ? 'What it is for (required)' : 'Note (optional)'} value={note} onChangeText={(v) => set(code, v)} placeholder={code === 'other' ? 'Lost key fob' : 'A quarter tank, 407 ETR'} testID={`${id}-note`} />
  </>;
}
const Form = ({ children, testID }: { children: ReactNode; testID?: string }) => <Appear><View style={s.form} testID={testID}>{children}</View></Appear>;

interface Props {
  m: Money; lines?: PanelLine[]; totalCents?: number | null; waived?: boolean; reasons?: ChargeReasons | null; lineAdmin?: boolean; expiredSettle?: boolean;
  rentalExtras?: ReactNode; depositExtras?: ReactNode; depositSettle?: ReactNode;
}

export const BookingMoney: ClientComp<Props> = ({ p, ctx }) => <RowPlace.Provider value="row"><Money_ {...p} ctx={ctx} /></RowPlace.Provider>;

function Money_({ m, lines = [], totalCents, waived = false, rentalExtras, depositExtras, depositSettle, reasons = null, lineAdmin = false, expiredSettle = false, ctx }: Props & { ctx: ClientCtx }) {
  const { fn, offers } = useMoneyAct();
  const { fontScale } = useWindow();
  const cardsOff = !cardOn(m.card_payments);
  const may = cardsOff ? { ...m.may, collect: false, charge: false } : m.may;
  type Open = '' | 'rcollect' | 'later' | 'dcollect' | 'capture' | 'release' | 'charge';
  const [open, setOpen] = useState<Open>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; at: 'rental' | 'deposit' } | null>(null);
  const [pending, run] = useRun();
  const { due_cents: due, later_cents: later } = rentalDue(m.parts);
  const paid = paidTotals(m.payments);
  const dep = m.deposit;
  const [lapsedNow, setLapsedNow] = useState(false);
  const word = lapsedNow && dep?.status === 'held' ? 'Hold expired' : depositWord(dep, m.deposit_cents, waived, undefined, paid.deposit_cents);
  const next = depositNext(word, m.status);
  const depAmount = dep && !['pending', 'failed'].includes(dep.status) ? dep.amount_cents
    : m.deposit_state && ['cash', 'e_transfer'].includes(m.deposit_pay_method) ? m.deposit_state.offline_cents
    : (m.debit_deposit?.takes && m.debit_deposit.cents ? m.debit_deposit.cents : m.deposit_cents);
  const depOwed = m.deposit_state?.owed_cents ?? 0;
  const dueDeposit = depositDue(m.deposit_state ?? null, m.deposit_cents);
  const openPart = (c: string) => (c === 'balance' ? due : m.parts.find((x) => x.covers === c)?.open_cents ?? 0);
  const [rc, setRc] = useState({ how: (m.card && may.charge ? 'saved' : !may.collect ? 'record' : linkChannel(m) ?? 'device') as 'saved' | 'text' | 'email' | 'device' | 'record',
    covers: 'balance' as 'balance' | 'rental' | 'fees', method: m.rental_pay_method !== 'card' ? m.rental_pay_method : 'e_transfer', amount: '', reference: '', received_on: today(), note: '' });
  const [lt, setLt] = useState({ how: (m.card && may.charge ? 'saved' : 'record') as 'saved' | 'record' | 'link' | 'device', amount: '', code: '', note: '', method: 'e_transfer', reference: '' });
  const [dc, setDc] = useState({ how: (m.card && may.hold && !cardsOff ? 'hold_saved' : !may.collect ? 'record' : `hold_${linkChannel(m) ?? 'device'}`) as 'hold_saved' | 'hold_text' | 'hold_email' | 'hold_device' | 'charge_saved' | 'record',
    method: m.deposit_pay_method === 'e_transfer' ? 'e_transfer' : 'cash', reference: '', received_on: today(), amount: '' });
  const [cap, setCap] = useState({ amount: '', code: '', note: '' });
  const [ch, setCh] = useState({ amount: '', code: '', note: '' });
  const [rel, setRel] = useState('');
  const [ret, setRet] = useState<Record<string, string>>({});
  const done = (at: 'rental' | 'deposit', ok: boolean, text: string) => { setMsg({ ok, text, at }); if (ok) { setOpen(''); setTakenBy(''); ctx.reload(); } };
  // REQ-1476: cash says who took it. Empty: the person who records it
  const [takenBy, setTakenBy] = useState('');
  const who = (method: string) => (method === 'cash' && takenBy.trim() ? { taken_by: takenBy.trim() } : {});
  const whoField = (id: string, method: string) => (method === 'cash' ? <Field label="Who took the cash (empty: you)" value={takenBy} onChangeText={setTakenBy} placeholder="Name" autoComplete="off" testID={id} /> : null);
  const offlineReturns = m.payments.filter((x) => x.purpose === 'deposit' && x.kind === 'refund' && x.status === 'pending' && ['cash', 'e_transfer'].includes(x.method));
  const toggle = (o: Open) => setOpen(open === o ? '' : o);
  const rentalRows = m.payments.filter((x) => !isDeposit(x) && x.purpose !== 'tip');
  const depositRows = m.payments.filter((x) => isDeposit(x));
  const depMethod = !dep || ['pending', 'failed'].includes(dep.status)
    ? (m.deposit_pay_method === 'card' ? (m.debit_deposit?.takes ? `Card hold (a debit or prepaid card: ${Number(m.debit_deposit.multiplier)}x, ${fmt(m.debit_deposit.cents)})` : 'Credit card hold') : (METHOD[m.deposit_pay_method] ?? m.deposit_pay_method))
    : dep.method === 'card_hold' && dep.held_as_charge ? 'Charged to the card, refunded at release' : dep.method === 'card_hold' ? 'Held on the card' : dep.method === 'charged' ? 'Charged to the card' : dep.method === 'offline' ? (METHOD[dep.paid_method ?? ''] ?? 'Cash or e-Transfer') : dep.method.replace(/_/g, ' ');
  const reasonOf = (id: string) => { const x = reasons?.reasons.find((r) => r.payment_id === id); return x ? `${x.label}${x.note ? `: ${x.note}` : ''}` : null; };
  const feeOf = (id: string) => reasons?.fees.find((f) => f.payment_id === id)?.fee_cents ?? 0;
  // the web prints a receipt in a new window; the phone shares the same receipt text (print, mail or save from the share sheet)
  const print = (x: Pay) => {
    const what = isDeposit(x) ? 'Security deposit' : PART[x.covers ?? ''] ?? words(PURPOSE, x.purpose);
    const lines_ = [`CarmaCars receipt: ${what}`, `Booking ${m.booking_number}`, new Date(x.processed_at ?? x.created_at).toLocaleString('en-CA', { timeZone: 'America/Toronto' }), '',
      `${x.kind === 'refund' ? 'Given back' : 'Received'}: ${fmt(x.amount_cents)}`, `For: ${what}${isDeposit(x) ? ' (not a payment for the rental)' : ''}`, `By: ${METHOD[x.method] ?? x.method}`,
      ...(x.reference ? [`Reference: ${x.reference}`] : []), ...(x.by ? [`Recorded by: ${x.by}`] : []), '', `Receipt R-${x.id.slice(0, 8).toUpperCase()}`, '', 'Signature: ____________________'];
    void Share.share({ title: `Receipt ${m.booking_number}`, message: lines_.join('\n') }).catch(() => undefined);
  };
  const history = (rows: Pay[], id: string, caption: string, empty: string) => (
    <View testID={id} style={{ marginTop: space.sm }}>
      <Text accessibilityRole="header" style={[type.label, { marginBottom: space.xs }]}>{caption}</Text>
      {rows.length === 0 ? <Small muted>{empty}</Small> : rows.map((r) => (
        <View key={r.id} style={s.row}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.sm }}>
            <Text style={[type.small, { flexShrink: 1 }]}>{when(String(r.processed_at ?? r.created_at))}</Text>
            <Text style={[type.body, { fontFamily: font.semi, color: color.ink, fontVariant: ['tabular-nums'] }]}>{fmt(Number(r.amount_cents))}</Text>
          </View>
          <Text style={[type.body, { color: color.ink }]}>{`${PART[String(r.covers ?? '')] ?? words(PURPOSE, r.purpose)}${splitWords(r.parts)}${r.kind !== 'charge' ? ` (${words(KIND, r.kind)})` : ''}${reasonOf(r.id) ? `: ${reasonOf(r.id)}` : ''}${feeOf(r.id) ? ` (includes a non-refundable card processing fee for a debit deposit of ${fmt(feeOf(r.id))})` : ''}`}</Text>
          <Text style={type.small}>{`${METHOD[r.method] ?? r.method}${r.card_last4 ? ` ${r.card_last4}` : ''} · ${r.voided ? 'Voided' : words(STATUS, r.status)}${r.reference ? ` · ${r.reference}` : ''}`}</Text>
          {r.method !== 'card' && r.status === 'succeeded' ? <Btn kind="quiet" label="Print" onPress={() => print(r)} /> : null}
        </View>))}
    </View>);
  const note = (at: 'rental' | 'deposit') => (msg && msg.at === at ? <Appear><View testID={`bm-message-${at}`}><Notice tone={msg.ok ? 'ok' : 'bad'}>{msg.text}</Notice></View></Appear> : null);

  const collectRental = () => run(async () => {
    const amount = cents(rc.amount);
    if (rc.amount.trim() && amount === null) { done('rental', false, BAD_AMOUNT); return; }
    if (rc.how === 'record') {
      const r = await offers<{ confirmed?: boolean; confirm?: { reason?: string; awaiting_signature?: boolean } }>('record_booking_payment', { booking: m.booking_number, covers: rc.covers === 'balance' ? 'both' : rc.covers, method: rc.method, amount_cents: amount, reference: rc.reference, received_on: rc.received_on, note: rc.note, ...who(rc.method) });
      done('rental', r.ok, r.ok ? `Rental payment recorded.${r.data.confirmed ? (r.data.confirm?.awaiting_signature ? ' The booking is confirmed. CarmaCars countersigns the rental agreement when the renter signs.' : ' The booking is confirmed.') : r.data.confirm?.reason ? ` Not confirmed yet: ${r.data.confirm.reason}.` : ''}` : refusal(r));
      return;
    }
    if (rc.how === 'saved') {
      if (openPart(rc.covers) <= 0) { done('rental', false, 'Nothing is open for the rental.'); return; }
      const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: m.booking_number, covers: rc.covers, amount_cents: amount, reason: rc.covers === 'rental' ? 'Rental' : rc.covers === 'fees' ? 'Fees' : 'Rental and fees' });
      if (!r.ok || !r.data.ok) { done('rental', false, r.ok ? `Declined: ${r.data.message}` : refusal(r)); return; }
      done('rental', true, 'Rental charged to the card on file. The renter has the receipt by email.');
      return;
    }
    const r = await fn<{ url: string; sent?: { ok: boolean; to?: string; reason?: string } | null }>('money.startCardRequest', { booking: m.booking_number, kind: 'charge', covers: rc.covers, amount_cents: amount, reason: 'Rental', channel: rc.how });
    if (!r.ok) { done('rental', false, refusal(r)); return; }
    if (rc.how === 'device') { ctx.open(r.data.url); return; }
    done('rental', !!r.data.sent?.ok, r.data.sent?.ok ? `Rental payment link sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}. It works for 3 days.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`);
  });
  const chargeLater = () => run(async () => {
    const amount = cents(lt.amount);
    if (lt.amount.trim() && amount === null) { done('rental', false, BAD_AMOUNT); return; }
    const reason = reasonText(lt.code, lt.note);
    if (!reason) { done('rental', false, lt.code === 'other' ? 'Other: say what the charge is for.' : 'Choose the reason.'); return; }
    const code = { reason_code: lt.code, reason_note: lt.note.trim() };
    if (lt.how === 'saved') { const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: m.booking_number, amount_cents: amount, reason, covers: 'later', ...code }); done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Charged. The renter has the receipt by email.' : r.data.message ?? 'Not charged.') : refusal(r)); return; }
    if (lt.how === 'link' || lt.how === 'device') {
      const r = await fn<{ url: string; sent?: { ok: boolean; reason?: string } | null }>('money.startCardRequest', { booking: m.booking_number, kind: 'charge', covers: 'later', amount_cents: amount, reason, channel: lt.how === 'device' ? 'device' : linkChannel(m) ?? 'email' });
      if (r.ok && lt.how === 'device') { ctx.open(r.data.url); return; }
      done('rental', r.ok && !!r.data.sent?.ok, r.ok ? (r.data.sent?.ok ? 'Payment link sent.' : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`) : refusal(r)); return;
    }
    const r = await offers('record_booking_payment', { booking: m.booking_number, covers: 'later', method: lt.method, amount_cents: amount, reference: lt.reference, received_on: today(), note: reason, ...who(lt.method), ...code });
    done('rental', r.ok, r.ok ? 'Recorded.' : refusal(r));
  });
  const chargeInstead = (amount: string, code: string, n: string) => { setLt({ ...lt, how: m.card && may.charge ? 'saved' : may.collect ? 'link' : 'record', amount, code, note: n }); setOpen('later'); };
  const holdLeft = dep && dep.method === 'card_hold' && dep.status === 'held' && word !== 'Hold expired' ? dep.amount_cents : 0;
  const chAmount = cents(ch.amount) ?? 0;
  const source: 'hold' | 'card' | 'link' | 'record' | null = chAmount <= 0 ? null
    : holdLeft >= chAmount && may.hold ? 'hold' : m.card && may.charge ? 'card' : may.collect ? 'link' : may.record ? 'record' : null;
  const sourceLine = !source ? (chAmount > 0 ? 'You cannot charge this booking: ask Finance or an Admin.' : 'Enter the amount: the line below says where it comes from.')
    : source === 'hold' ? `It is kept from the deposit hold (${fmt(holdLeft)} held). ${chAmount < holdLeft ? `The rest of the hold (${fmt(holdLeft - chAmount)}) is released at the same time.` : 'That uses the whole hold.'}`
    : source === 'card' ? `It is charged to the card on file (${m.card!.brand} ending ${m.card!.last4})${holdLeft > 0 ? ': more than the deposit hold covers, so the hold stays as it is' : word === 'Hold expired' ? ': the deposit hold has expired' : ''}. The renter gets the receipt by email.`
    : source === 'link' ? `No card on file: a pay link goes to the renter by ${linkChannel(m) ?? 'email'}.`
    : 'No card and no pay link: record it once the renter pays another way.';
  const chargeRenter = () => run(async () => {
    const reason = reasonText(ch.code, ch.note);
    if (!reason) { done('rental', false, ch.code === 'other' ? 'Other: say what the charge is for.' : 'Choose the reason.'); return; }
    if (!source || chAmount <= 0) { done('rental', false, sourceLine); return; }
    const code = { reason_code: ch.code, reason_note: ch.note.trim() };
    if (source === 'hold') {
      const r = await fn<{ ok: boolean; message?: string; lapsed?: boolean }>('money.holdAction', { booking: m.booking_number, action: 'capture', amount_cents: chAmount, reason, ...code });
      if (r.ok && !r.data.ok && r.data.lapsed && m.card && may.charge) {
        setLapsedNow(true);
        const c = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: m.booking_number, amount_cents: chAmount, reason, covers: 'later', ...code });
        done('rental', c.ok && c.data.ok, c.ok ? (c.data.ok ? `The deposit hold had expired, so ${fmt(chAmount)} was charged to the card on file instead. The renter has the receipt by email.` : c.data.message ?? 'Not charged.') : refusal(c));
        return;
      }
      if (r.ok && r.data.lapsed) setLapsedNow(true);
      done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? `${fmt(chAmount)} kept from the deposit hold${chAmount < holdLeft ? '; the rest is released' : ''}. The renter has the receipt.` : r.data.message ?? 'Not kept.') : refusal(r));
      return;
    }
    if (source === 'card') { const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: m.booking_number, amount_cents: chAmount, reason, covers: 'later', ...code }); done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Charged to the card on file. The renter has the receipt by email.' : r.data.message ?? 'Not charged.') : refusal(r)); return; }
    if (source === 'link') {
      const r = await fn<{ sent?: { ok: boolean; to?: string; reason?: string } | null }>('money.startCardRequest', { booking: m.booking_number, kind: 'charge', covers: 'later', amount_cents: chAmount, reason, channel: linkChannel(m) ?? 'email' });
      done('rental', r.ok && !!r.data.sent?.ok, r.ok ? (r.data.sent?.ok ? `Pay link for ${fmt(chAmount)} sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`) : refusal(r)); return;
    }
    setLt({ ...lt, how: 'record', amount: ch.amount, code: ch.code, note: ch.note }); setOpen('later');
  });
  const afterReturn = ['returned', 'closed'].includes(m.status);
  const collectDeposit = () => run(async () => {
    if (dc.how === 'hold_saved') { const r = await fn<{ ok: boolean; message?: string; amount_cents?: number }>('money.holdSavedCard', { booking: m.booking_number }); done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? `Deposit of ${fmt(r.data.amount_cents)} held on the card on file.` : r.data.message ?? 'Not held.') : refusal(r)); return; }
    if (dc.how === 'charge_saved') { const r = await fn<{ ok: boolean; message?: string }>('money.chargeSavedCard', { booking: m.booking_number, covers: 'deposit', reason: 'Security deposit (refunded after the return, less what is owed)' }); done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Deposit charged to the card on file.' : `Declined: ${r.data.message}`) : refusal(r)); return; }
    if (dc.how === 'record') {
      if (dc.amount.trim() && cents(dc.amount) === null) { done('deposit', false, BAD_AMOUNT); return; }
      const r = await offers<{ owed_cents?: number; over_cents?: number }>('record_booking_payment', { booking: m.booking_number, covers: 'deposit', method: dc.method, amount_cents: cents(dc.amount), reference: dc.reference, received_on: dc.received_on, note: '', ...who(dc.method) });
      done('deposit', r.ok, r.ok ? `Deposit recorded.${r.data.owed_cents ? ` ${fmt(r.data.owed_cents)} is still owed.` : ''}${r.data.over_cents ? ` ${fmt(r.data.over_cents)} over the deposit: it is given back with the deposit.` : ''}` : refusal(r));
      return;
    }
    const channel = dc.how === 'hold_text' ? 'text' : dc.how === 'hold_email' ? 'email' : 'device';
    const r = await fn<{ url: string; sent?: { ok: boolean; to?: string; reason?: string } | null }>('money.startCardRequest', { booking: m.booking_number, kind: 'hold', reason: 'Security deposit', channel });
    if (!r.ok) { done('deposit', false, refusal(r)); return; }
    if (channel === 'device') { ctx.open(r.data.url); return; }
    done('deposit', !!r.data.sent?.ok, r.data.sent?.ok ? `Deposit link sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}: it holds ${fmt(depAmount)} and charges nothing for the rental.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`);
  });
  const cancelRequest = (id: string, at: 'rental' | 'deposit') => run(async () => { const r = await offers('payreq_cancel', { id }); done(at, r.ok, r.ok ? 'Cancelled.' : refusal(r)); });
  const capture = () => run(async () => {
    if (!dep) return;
    const reason = reasonText(cap.code, cap.note);
    if (!reason) { done('deposit', false, cap.code === 'other' ? 'Other: say what is kept for.' : 'Choose the reason.'); return; }
    if (cap.amount.trim() && cents(cap.amount) === null) { done('deposit', false, BAD_AMOUNT); return; }
    const r = await fn<{ ok: boolean; message?: string; lapsed?: boolean }>('money.holdAction', { booking: m.booking_number, action: 'capture', amount_cents: cents(cap.amount), reason, reason_code: cap.code, reason_note: cap.note.trim() });
    if (r.ok && r.data.lapsed) { setLapsedNow(true); setOpen(''); setMsg({ ok: false, text: r.data.message ?? 'The card hold has expired.', at: 'deposit' }); return; }
    done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? (cents(cap.amount) !== null && cents(cap.amount)! < dep.amount_cents ? 'Kept; the rest of the hold is released.' : 'Kept.') : r.data.message ?? 'Not kept.') : refusal(r));
  });
  const release = () => run(async () => {
    const r = await fn<{ ok: boolean; message?: string }>('money.holdAction', { booking: m.booking_number, action: 'release', reason: rel });
    done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Hold released.' : r.data.message ?? 'Not released.') : refusal(r));
  });
  const goLabel = (busy: string, x: string) => (pending ? busy : x);
  const stateLine = depositStateLine(m.deposit_state ?? null, fmt);
  const onInvoice = depositOnInvoice(m.deposit_on_draft_cents, m.deposit_on_invoice_cents, fmt);
  const autoLine = depositAutoText(m.deposit_auto, (iso) => when(iso), fmt);

  return (
    <View testID="booking-money" accessibilityLabel="Money">
      {/* bm-strip */}
      <View style={s.strip} testID="bm-strip">
        <View style={[s.stripCell, { flexBasis: Math.round(100 * fontScale) }]}><Text style={s.stripK}>Rental due</Text><Text style={[s.stripV, fmt(due).length > 8 && { fontSize: textSize.sub, lineHeight: 22 }]} testID="bm-strip-rental">{fmt(due)}</Text>{later > 0 ? <Text style={type.small}>+ {fmt(later)} later charges</Text> : null}</View>
        <View style={[s.stripCell, { flexBasis: Math.round(100 * fontScale) }]}><Text style={s.stripK}>Deposit</Text><Text style={s.stripV} testID="bm-strip-deposit">{word}</Text>{word !== 'No deposit' ? <Text style={type.small}>{fmt(depAmount)}</Text> : null}</View>
        <View style={[s.stripCell, { flexBasis: Math.round(100 * fontScale) }]}><Text style={s.stripK}>Total paid</Text><Text style={[s.stripV, fmt(paid.total_cents).length > 8 && { fontSize: textSize.sub, lineHeight: 22 }]} testID="bm-strip-paid">{fmt(paid.total_cents)}</Text></View>
      </View>
      {m.can_confirm && may.confirm ? <Notice tone="warn">
        <Text style={[type.body, { color: color.warn, marginBottom: space.sm }]}>{m.rental_pay_method === 'card' && m.due_cents <= 0 ? 'Signed by the renter, nothing to pay at booking.' : `Approved by the renter, paid by ${(METHOD[m.rental_pay_method] ?? '').toLowerCase()}. Record the payment, then confirm.`}</Text>
        <Btn label="Confirm the booking" disabled={pending} testID="bm-confirm" onPress={() => run(async () => { const r = await offers('confirm_offline_booking', { booking: m.booking_number }); done('rental', r.ok, r.ok ? 'Confirmed and on the calendar.' : refusal(r)); })} />
      </Notice> : null}
      {cardsOff && ['offered', 'pending_payment', 'confirmed', 'on_rent', 'returned'].includes(m.status) ? <CardPausedNote card={m.card_payments} bookingNumber={m.booking_number} rentalCents={due}
        depositCents={next === 'collect' ? dueDeposit(m.deposit_pay_method === 'cash' ? 'cash' : 'e_transfer') : depOwed} /> : null}
      {m.rental_pay_method === 'e_transfer' && m.e_transfer_email && ['offered', 'pending_payment'].includes(m.status) ? <Small>The renter sends the e-Transfer to <B>{m.e_transfer_email}</B> with the booking number as the message.</Small> : null}

      {/* ================================================================ Rental charges */}
      <Panel title="Rental charges" aside={`by ${(METHOD[m.rental_pay_method] ?? m.rental_pay_method).toLowerCase()}`} testID="bm-rental">
        <View testID="bm-lines">
          {lines.map((l) => (
            <View key={l.id}>
              <Kv k={`${l.description || l.charge_type.replace(/_/g, ' ')}${l.stage ? ` ${l.stage}` : ''}`} v={fmt(l.amount_cents)} />
              {lineAdmin && !l.statement_id && !l.payment_id && l.amount_cents > 0 ? <View testID={`bm-line-${l.id}`} style={s.acts}>
                <Act ctx={ctx} ops action="line_adjust" payload={{ line: l.id }} label="Change amount" refresh={[]} done="Changed. It is in the booking history." fields={[{ name: 'amount_cents', label: 'New amount (lower)', type: 'money', required: true }, { name: 'reason', label: 'Why', type: 'text', required: true }]} />
                <Act ctx={ctx} ops action="line_adjust" payload={{ line: l.id, waive: true }} label="Waive" refresh={[]} done="Waived. It is in the booking history." fields={[{ name: 'reason', label: 'Why it is waived', type: 'text', required: true }]} />
              </View> : null}
            </View>))}
          {totalCents != null ? <>
            <Kv k="Total" v={fmt(totalCents)} strong testID="bm-total" />
            {lineAdmin ? <View style={s.acts}><Act ctx={ctx} ops action="booking_total_set" payload={{ booking: m.booking_number }} label="Change the total" testId="bm-total-set" refresh={[]} done="Total changed. It is in the booking history."
              fields={[{ name: 'total_cents', label: 'New total, HST included', type: 'money', required: true, value: totalCents }, { name: 'reason', label: 'Why', type: 'text', required: true }]} /></View> : null}
          </> : null}
          <Kv k="Paid" v={fmt(paid.rental_cents)} testID="bm-rental-paid" />
          <Kv k="Balance due" v={fmt(due)} strong testID="bm-rental-due" />
          {later > 0 ? <Kv k="Later charges open" v={fmt(later)} /> : null}
        </View>
        <View style={s.acts}>
          {due > 0 && (may.record || may.collect || may.charge) ? <Btn label={`Collect ${fmt(due)} rental`} onPress={() => toggle('rcollect')} testID="bm-rental-collect" /> : null}
          {afterReturn && (may.charge || may.record || may.collect || may.hold) ? <Btn label="Charge the renter" onPress={() => toggle('charge')} testID="bm-charge-open" /> : null}
          {!afterReturn && (may.charge || may.record) ? <Btn kind="ghost" label="A later charge" onPress={() => toggle('later')} testID="bm-later-open" /> : null}
        </View>
        <Small muted>Card on file: {m.card ? `${m.card.brand} ending ${m.card.last4}` : 'none'}.</Small>

        {open === 'rcollect' ? <Form testID="bm-rcollect">
          <Radios label="How" value={rc.how} onChange={(v) => setRc({ ...rc, how: v as typeof rc.how })} testID="bm-rhow" options={[
            ...(m.card && may.charge ? [['saved', `The card on file (${m.card.brand} ending ${m.card.last4})`] as [string, string]] : []),
            ...(may.collect ? [['text', 'A payment link by text'], ['email', 'A payment link by email'], ['device', 'On this device: hand it to the renter']] as Array<[string, string]> : []),
            ...(may.record ? [['record', 'Cash, e-Transfer or another way (record it)'] as [string, string]] : [])]} />
          <Pick label="For" value={rc.covers} onChange={(v) => setRc({ ...rc, covers: v as typeof rc.covers })} testID="bm-rcovers" options={[
            ['balance', `The rental and fees (${fmt(due)})`], ...(openPart('rental') > 0 ? [['rental', `The rental only (${fmt(openPart('rental'))})`] as [string, string]] : []), ...(openPart('fees') > 0 ? [['fees', `Fees only (${fmt(openPart('fees'))})`] as [string, string]] : [])]} />
          <Field label="Amount ($)" keyboardType="decimal-pad" value={rc.amount} onChangeText={(v) => setRc({ ...rc, amount: v })} placeholder={(openPart(rc.covers) / 100).toFixed(2)} testID="bm-ramount" />
          {rc.how === 'record' ? <>
            <Pick label="Paid by" value={rc.method} onChange={(v) => setRc({ ...rc, method: v })} options={methods(['e_transfer', 'cash', 'cheque', 'bank_transfer', 'platform_payout', 'insurer', 'other'])} testID="bm-rmethod" />
            <Field label={`Reference${['e_transfer', 'cheque', 'bank_transfer'].includes(rc.method) ? '' : ' (optional)'}`} value={rc.reference} onChangeText={(v) => setRc({ ...rc, reference: v })} testID="bm-rref" />
            <DateBox label="Received on" value={rc.received_on} onChange={(v) => setRc({ ...rc, received_on: v > today() ? today() : v })} />
            <Field label={`Note${rc.method === 'other' ? '' : ' (optional)'}`} value={rc.note} onChangeText={(v) => setRc({ ...rc, note: v })} />
            {whoField('bm-rtaken', rc.method)}
          </> : null}
          {rc.how === 'text' && m.renter_has_mobile === false ? <Small>No mobile number for this renter: send the link by email or open it on this device.</Small> : null}
          {rc.how === 'email' && m.renter_has_email === false ? <Small>No email for this renter: send the link by text or open it on this device.</Small> : null}
          <Small muted>{'Staff never type a card number: the renter types it in the processor\'s secure form.'} The deposit is not touched.</Small>
          <Btn label={goLabel('Working', rc.how === 'saved' ? 'Charge the rental' : rc.how === 'record' ? 'Record the rental payment' : rc.how === 'device' ? 'Open the card form' : 'Send the rental link')} disabled={pending} busy={pending} onPress={collectRental} testID="bm-rcollect-go" />
        </Form> : null}
        {open === 'charge' ? <Form testID="bm-charge">
          <ReasonFields id="bm-ch" code={ch.code} note={ch.note} set={(code, n) => setCh({ ...ch, code, note: n })} />
          <Field label="Amount ($)" keyboardType="decimal-pad" value={ch.amount} onChangeText={(v) => setCh({ ...ch, amount: v })} testID="bm-ch-amount" />
          <View testID="bm-ch-source" accessibilityLiveRegion="polite"><Text style={[type.body, { fontFamily: font.semi, color: color.ink, marginBottom: space.sm }]}>{sourceLine}</Text></View>
          <Btn label={goLabel('Working', chAmount > 0 ? `Charge ${fmt(chAmount)}` : 'Charge')} disabled={pending || !source} why={!source ? 'Choose the source first' : null} busy={pending} onPress={chargeRenter} testID="bm-ch-go" />
        </Form> : null}
        {open === 'later' ? <Form testID="bm-later">
          <Radios label="How" value={lt.how} onChange={(v) => setLt({ ...lt, how: v as typeof lt.how })} testID="bm-lhow" options={[
            ...(m.card && may.charge ? [['saved', 'Charge the card on file'] as [string, string]] : []), ...(may.collect ? [['link', 'Send a payment link'], ['device', 'On this device: hand it to the renter']] as Array<[string, string]> : []), ...(may.record ? [['record', 'Received another way (record it)'] as [string, string]] : [])]} />
          <Field label="Amount ($)" keyboardType="decimal-pad" value={lt.amount} onChangeText={(v) => setLt({ ...lt, amount: v })} placeholder={(later / 100).toFixed(2)} testID="bm-lamount" />
          <ReasonFields id="bm-lreason" code={lt.code} note={lt.note} set={(code, n) => setLt({ ...lt, code, note: n })} />
          {lt.how === 'record' ? <>
            <Pick label="Paid by" value={lt.method} onChange={(v) => setLt({ ...lt, method: v })} options={methods(['e_transfer', 'cash', 'cheque', 'bank_transfer', 'insurer', 'other'])} />
            <Field label="Reference" value={lt.reference} onChangeText={(v) => setLt({ ...lt, reference: v })} />
            {whoField('bm-ltaken', lt.method)}
          </> : null}
          <Btn label={goLabel('Working', 'Save the later charge')} disabled={pending} busy={pending} onPress={chargeLater} testID="bm-later-go" />
        </Form> : null}
        <CardTools ctx={ctx} x={{ only: 'rental', booking: m.booking_number, parts: m.parts, deposit_cents: m.deposit_cents, depositTaken: !!dep && !['pending', 'failed'].includes(dep.status),
          rule: m.card_rule ?? null, isAdmin: !!m.is_admin, mayRecord: may.record, mayCollect: may.collect }} />
        {note('rental')}
        {m.requests.filter((q) => q.status === 'open' && q.covers !== 'deposit' && q.kind !== 'hold').map((q) => (
          <View key={q.id} testID="bm-request">
            <Small>Card {q.kind === 'setup' ? 'save' : 'payment'} of {fmt(q.amount_cents)} waiting ({q.channel === 'device' ? 'on a device' : `sent by ${q.channel}`}, until {when(q.expires_at)}).</Small>
            <Btn kind="quiet" label="Cancel" disabled={pending} onPress={() => cancelRequest(q.id, 'rental')} />
          </View>))}
        {m.is_admin ? <Btn kind="quiet" label="Record a payment split across bookings, with its receipt" onPress={() => ctx.open(`/admin/finance?tab=record&booking=${encodeURIComponent(m.booking_number)}`)} testID="bm-record-anywhere" /> : null}
        <PayLinks booking={m.booking_number} requests={m.requests} mayCollect={may.collect} hasMobile={!!m.renter_has_mobile} ctx={ctx} />
        {slot(rentalExtras)}
        {history(rentalRows, 'bm-rental-history', 'Rental payment history', 'No rental payment yet.')}
        {m.cards?.length ? <Small>Cards used: {m.cards.map((c) => `${(c.brand ?? 'card').toUpperCase()} ending ${c.last4 ?? ''} (${c.funding === 'credit' ? 'credit' : c.funding === 'debit' ? 'debit' : c.funding === 'prepaid' ? 'prepaid' : 'type unknown'})`).join(', ')}.</Small> : null}
      </Panel>

      {/* ================================================================ Security deposit */}
      <Panel id="bm-deposit-h" title="Security deposit" aside={<Tone label={word} tone={WORD_TONE[word] ?? 'light'} testID="bm-deposit-word" />} testID="bm-deposit-panel">
        <Kv k="Amount" v={fmt(depAmount)} testID="bm-deposit" />
        <Kv k="Method" v={depMethod} />
        {stateLine ? <Kv k="By method" v={stateLine} testID="bm-deposit-state" /> : null}
        {onInvoice ? <Kv k="On an invoice" v={onInvoice} testID="bm-deposit-invoice" /> : null}
        {m.deposit_state?.over_cents ? <Kv k="Over" v={`over, to return ${fmt(m.deposit_state.over_cents)}`} testID="bm-deposit-over" /> : null}
        {m.deposit_state?.owed_cents ? <Kv k="Under" v={`under, still owed ${fmt(m.deposit_state.owed_cents)}`} testID="bm-deposit-under" /> : null}
        {dep?.held_as_charge ? <Kv k="Why charged" v="The card processor's hold lasts 7 days, shorter than this rental, so the deposit was charged. Release refunds it; Capture keeps what is owed and refunds the rest." testID="bm-held-as-charge" /> : null}
        {dep?.method === 'card_hold' && dep.status === 'held' && dep.hold_expires_at && word !== 'Hold expired' ? <Kv k="Hold expires" v={`${when(dep.hold_expires_at)}${dep.hold_days_left !== null ? ` (${dep.hold_days_left} day${dep.hold_days_left === 1 ? '' : 's'} left)` : ''}`} /> : null}
        {dep?.method === 'card_hold' && dep.captured_cents ? <Kv k="Kept" v={fmt(dep.captured_cents)} /> : null}
        {dep?.released_cents ? <Kv k="Released" v={fmt(dep.released_cents)} /> : null}
        <View style={s.acts}>
          {next === 'collect' && (may.collect || (may.hold && !cardsOff) || may.record) ? <Btn kind={due > 0 ? 'ghost' : 'primary'} label={`Collect ${fmt(depAmount)} deposit`} onPress={() => toggle('dcollect')} testID="bm-deposit-collect" /> : null}
          {next !== 'collect' && depOwed > 0 && may.record ? <Btn label={`Collect the ${fmt(depOwed)} still owed`} onPress={() => { setDc({ ...dc, how: 'record' }); toggle('dcollect'); }} testID="bm-deposit-topup" /> : null}
          {next === 'expired' ? <>
            <Small>The card hold expired{dep?.hold_expires_at ? ` ${when(dep.hold_expires_at)}` : ''}: nothing is held on the card any more, so nothing can be kept from it.</Small>
            {may.charge || may.collect || may.record ? <Btn label="Charge the card on file instead" onPress={() => chargeInstead(cap.amount, cap.code, cap.note)} testID="bm-charge-instead" /> : null}
            {afterReturn && expiredSettle ? <Act ctx={ctx} ops action="deposit_expired_settle" payload={{ booking: m.booking_number }} label="Mark settled (released by expiry)" variant="primary" testId="bm-expired-settle" refresh={[]} done="Marked settled: released by expiry. No money moved." /> : null}
          </> : null}
          {(next === 'held' || (afterReturn && word === 'Held')) && may.hold ? <>
            <Btn kind={afterReturn ? 'ghost' : 'primary'} label="Release" onPress={() => toggle('release')} testID="bm-release" />
            {!afterReturn ? <Btn kind="ghost" label="Keep part (damage/fees)" onPress={() => toggle('capture')} testID="bm-capture-open" /> : null}
            {m.card && !cardsOff ? <Btn kind="quiet" label="Re-authorize the hold" disabled={pending} testID="bm-reauth" onPress={() => run(async () => {
              const r = await fn<{ ok: boolean; message?: string; hold_expires_at?: string; release_waiting?: boolean }>('money.reauthorizeHold', { booking: m.booking_number });
              done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? `Re-authorized on the saved card${r.data.hold_expires_at ? `: held until ${stop(when(r.data.hold_expires_at))}` : '.'} ${r.data.release_waiting ? 'The bank has not confirmed the release of the old hold yet: it is asked again automatically.' : 'The old hold is released.'}` : r.data.message ?? 'Not re-authorized.') : refusal(r));
            })} /> : null}
          </> : null}
          {next === 'settle' || (['returned', 'closed'].includes(m.status) && !['Released', 'Partly kept', 'Waived', 'No deposit', 'Hold expired'].includes(word)) ? slot(depositSettle) : null}
        </View>
        {open === 'dcollect' ? <Form testID="bm-dcollect">
          <Radios label="How" value={dc.how} onChange={(v) => setDc({ ...dc, how: v as typeof dc.how })} testID="bm-dhow" options={[
            ...(m.card && may.hold && !cardsOff ? [['hold_saved', `Hold on the card on file (${m.card.brand} ending ${m.card.last4})`] as [string, string]] : []),
            ...(may.collect ? [['hold_text', 'A deposit hold link by text'], ['hold_email', 'A deposit hold link by email'], ['hold_device', 'A hold on this device: hand it to the renter']] as Array<[string, string]> : []),
            ...(m.card && may.charge ? [['charge_saved', 'Charge the card on file as the deposit (only when no hold can be placed)'] as [string, string]] : []),
            ...(may.record ? [['record', 'Cash or e-Transfer (record it)'] as [string, string]] : [])]} />
          {dc.how === 'record' ? <>
            <Pick label="Paid by" value={dc.method} onChange={(v) => setDc({ ...dc, method: v })} options={[['cash', 'Cash'], ['e_transfer', 'e-Transfer']]} testID="bm-dmethod" />
            <Field label="Amount ($)" keyboardType="decimal-pad" value={dc.amount} onChangeText={(v) => setDc({ ...dc, amount: v })} placeholder={(dueDeposit(dc.method) / 100).toFixed(2)} testID="bm-damount" />
            <View testID="bm-dcollect-due"><Small>{dueDeposit(dc.method) > 0 ? `By ${dc.method === 'e_transfer' ? 'e-Transfer' : 'cash'} the deposit is ${fmt(dueDeposit(dc.method))}${m.deposit_state && m.deposit_state.offline_on && !m.deposit_state.set_by_staff ? ` (${Number(m.deposit_state.multiplier)}x the ${fmt(m.deposit_state.card_cents)} deposit)` : ''}. Less is recorded as a part (the rest stays owed); more is held and given back with the deposit.` : 'The deposit is taken in full: an amount here is held and given back with it.'}</Small></View>
            <Field label={`Reference${dc.method === 'e_transfer' ? '' : ' (optional)'}`} value={dc.reference} onChangeText={(v) => setDc({ ...dc, reference: v })} />
            <DateBox label="Received on" value={dc.received_on} onChange={(v) => setDc({ ...dc, received_on: v > today() ? today() : v })} />
            {whoField('bm-dtaken', dc.method)}
          </> : null}
          <Small muted>The deposit only: the rental balance is not touched.</Small>
          <Btn label={goLabel('Working', dc.how === 'record' ? 'Record the deposit' : dc.how === 'hold_saved' ? 'Hold the deposit' : dc.how === 'charge_saved' ? 'Charge the deposit' : dc.how === 'hold_device' ? 'Open the card form' : 'Send the deposit link')} disabled={pending} busy={pending} onPress={collectDeposit} testID="bm-dcollect-go" />
        </Form> : null}
        {open === 'capture' && dep ? <Form testID="bm-capture">
          <Field label={`Amount to keep ($, up to ${fmt(dep.amount_cents)})`} keyboardType="decimal-pad" value={cap.amount} onChangeText={(v) => setCap({ ...cap, amount: v })} placeholder={(dep.amount_cents / 100).toFixed(2)} />
          <ReasonFields id="bm-kreason" code={cap.code} note={cap.note} set={(code, n) => setCap({ ...cap, code, note: n })} />
          <Btn label="Keep it" disabled={pending} busy={pending} onPress={capture} />
        </Form> : null}
        {open === 'release' && dep ? <Form testID="bm-release-form">
          <Small muted>The deposit stays held while the car is out, until tolls and tickets have had time to come in, and while anything is still open.</Small>
          <Field label="Reason (an Admin, 10 characters or more)" value={rel} onChangeText={setRel} />
          <Btn label="Release" disabled={pending} busy={pending} onPress={release} testID="bm-release-go" />
        </Form> : null}
        <CardTools ctx={ctx} x={{ only: 'deposit', booking: m.booking_number, parts: m.parts, deposit_cents: m.deposit_cents, depositTaken: !!dep && !['pending', 'failed'].includes(dep.status),
          rule: m.card_rule ?? null, isAdmin: !!m.is_admin, mayRecord: may.record, mayCollect: may.collect }} />
        {offlineReturns.length > 0 && may.return_deposit ? <View testID="bm-returns">
          {offlineReturns.map((x) => (
            <View key={x.id} style={s.form}>
              <Text style={[type.body, { fontFamily: font.semi, color: color.ink, marginBottom: space.sm }]}>Give back {fmt(x.amount_cents)} by {(METHOD[x.method] ?? '').toLowerCase()}</Text>
              <Field label="Reference" placeholder={x.method === 'e_transfer' ? 'e-Transfer reference' : 'Receipt number (optional)'} value={ret[x.id] ?? ''} onChangeText={(v) => setRet({ ...ret, [x.id]: v })} />
              <Btn label="Returned" disabled={pending} testID="bm-returned" onPress={() => run(async () => { const r = await offers('deposit_return_offline', { payment: x.id, reference: ret[x.id] ?? '' }); done('deposit', r.ok, r.ok ? 'Recorded as given back.' : refusal(r)); })} />
            </View>))}
        </View> : null}
        {note('deposit')}
        {m.requests.filter((q) => q.status === 'open' && (q.covers === 'deposit' || q.kind === 'hold')).map((q) => (
          <View key={q.id} testID="bm-deposit-request">
            <Small>Deposit hold of {fmt(q.amount_cents)} waiting ({q.channel === 'device' ? 'on a device' : `sent by ${q.channel}`}, until {when(q.expires_at)}).</Small>
            <Btn kind="quiet" label="Cancel" disabled={pending} onPress={() => cancelRequest(q.id, 'deposit')} />
          </View>))}
        {autoLine ? (m.deposit_auto?.status === 'failed' ? <Notice tone="warn">{autoLine}</Notice> : <Small>{autoLine}</Small>) : null}
        {m.deposit_link && (m.deposit_link.texted_at || m.deposit_link.emailed_at || m.deposit_link.error) ? (() => {
          const dl = m.deposit_link; const sentAt = dl.emailed_at ?? dl.texted_at;
          return <Small>{sentAt ? `Deposit link ${dl.emailed_at ? 'emailed' : 'texted'} ${when(sentAt)}` : `Deposit link not sent: ${dl.error}`}{dl.opened_at ? `, opened ${when(dl.opened_at)}` : sentAt ? ', not opened yet' : ''}{dl.status === 'paid' ? ': the hold is placed.' : '.'}</Small>;
        })() : null}
        {m.debit && !dep ? <Small>{m.debit.coverage ? 'Card coverage: paid on the credit card that carries the coverage (no debit or prepaid card).'
          : m.debit.allowed_at ? `Debit and prepaid cards allowed for this booking${m.debit.by ? ` by ${m.debit.by}` : ''} on ${when(m.debit.allowed_at)}: ${m.debit.reason ?? ''}`
          : m.debit.takes ? 'This booking takes a debit or prepaid card (the car or the site-wide setting).' : 'A credit card is required (no debit or prepaid card).'}</Small> : null}
        {m.debit_deposit && m.debit_deposit.takes ? <Small>Debit deposit: {m.debit_deposit.set_by_staff ? `${fmt(m.debit_deposit.cents)} (set for this booking)` : `${Number(m.debit_deposit.multiplier)}x (${fmt(m.debit_deposit.cents)})`}.</Small> : null}
        {slot(depositExtras)}
        {history(depositRows, 'bm-deposit-history', 'Deposit history', 'No deposit taken yet.')}
        <Small muted>The deposit is never released by itself: Finance or an Admin settles it after the return.</Small>
      </Panel>
      {m.owner_use?.owner_use ? <OwnerUseCharges data={m.owner_use} isAdmin={!!m.is_admin} ctx={ctx} /> : null}
      {m.tips_on || (m.tips?.length ?? 0) > 0 ? <BookingTips ctx={ctx} booking={m.booking_number} tips={m.tips ?? []} mayRecord={may.record} isAdmin={!!m.is_admin} status={m.status} pledged={m.tip_pledged ?? null} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: space.md },
  stripCell: { ...RAISED, flexGrow: 1, flexShrink: 1, flexBasis: 100, paddingVertical: 12, paddingHorizontal: 10 },
  stripK: { ...type.small, color: color.muted },
  stripV: { fontFamily: font.displayHeavy, fontSize: 18, color: color.ink, fontVariant: ['tabular-nums'] },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  form: { borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, padding: space.md, marginVertical: space.sm, backgroundColor: color.white },
  row: { paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line, gap: 2 }
});
