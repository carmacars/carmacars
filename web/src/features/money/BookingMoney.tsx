'use client';
import { stop } from '@/lib/clock';
import { newestFirst } from '@/lib/sort';
import { GuideMeLink } from '@/features/guide-me/GuideMeLink';
import { useState, useTransition } from 'react';
import Link from '@/components/Link';
import { useRouter } from 'next/navigation';
import { money } from '@/lib/format';
import { when } from '@/features/agreement/model';
import type { ReactNode } from 'react';
import { chargeSavedCard, holdAction, holdSavedCard, offersDo, reauthorizeHold, startCardRequest } from '@/server/actions/offers';
import { Table } from '@/features/admin/ui';
import { Act } from '@/features/admin/Act';
import { CardTools, type CardRule } from './CardTools';
import { linkChannel } from './link-channel';
import { depositAutoText, type DepositAuto } from './deposit-auto-text';
import { DateInput } from '@/components/DateInput';
import { depositNext, depositWord, isDeposit, paidTotals, rentalDue } from './money-panels';
import { CHARGE_REASONS, reasonText, type ChargeReasons } from './charge-reasons';
import { depositDue, depositOnInvoice, depositStateLine, type DepositState } from './deposit-state';
import { BookingTips, type TipRow } from './BookingTips';
import { OwnerUseCharges, type OwnerUse } from './OwnerUseCharges';
import { CardPausedNote } from './CardPausedNote';
import { PayLinks, type PayLinkRow } from './PayLinks';
import { cardOn, type CardPayments } from './card-pay';

import { WhyDisabled } from '@/components/WhyDisabled';
// The money of a booking (migration 0129; r29 C0: two panels, Rental charges and Security deposit, side by side on a
// wide screen and stacked on a phone, with a strip of Rental due, Deposit status and Total paid; collecting one never
// touches the other): what is open for the rental, the fees and later charges; the deposit and how it was taken; the
// card on file. Record a payment received another way (e-Transfer, cash, cheque, bank
// transfer, platform payout, the insurer) against the part it covers; collect a card through Stripe (on this device
// handed to the renter, or by a link texted or emailed); place or settle a deposit hold; charge the saved card; give
// back a deposit taken in cash or by e-Transfer; confirm a booking paid another way. The database decides who may do each.
export interface Money {
  booking_id: string; booking_number: string; status: string; rental_pay_method: string; deposit_pay_method: string; agreement_on_paper: boolean;
  parts: Array<{ covers: 'rental' | 'fees' | 'later'; open_cents: number }>; due_cents: number; deposit_cents: number;
  deposit: { method: string; paid_method: string | null; status: string; amount_cents: number; captured_cents: number; released_cents: number; hold_expires_at: string | null; hold_days_left: number | null; /** r50 (3710) */ held_as_charge?: boolean } | null;
  card: { brand: string; last4: string; exp_month: number; exp_year: number } | null;
  /** 7592 (REQ-946): the saved card a new deposit hold goes on */
  hold_card?: { brand: string | null; last4: string | null; debit: boolean } | null;
  payments: Array<{ id: string; created_at: string; processed_at: string | null; purpose: string; kind: string; method: string; amount_cents: number; status: string; card_last4: string | null; card_brand: string | null;
    covers: string | null; reference: string | null; note: string | null; manual_id: string | null; voided: boolean; by: string | null;
    /** 0680: one card charge for the rental and the fees, split (the rental first) */ parts?: { rental?: number; fees?: number } | null }>;
  requests: PayLinkRow[];
  /** 0213: the latest deposit hold link sent to the renter (texted by the job before pickup, or by staff) */
  /** REQ-390 (7100): a link goes by email when the renter has an email, by text only without one */
  renter_has_mobile?: boolean;
  renter_has_email?: boolean;
  deposit_link?: { id: string; status: string; texted_at: string | null; emailed_at?: string | null; opened_at: string | null; error: string | null; auto: boolean; channel: string } | null;
  /** 0261: the deposit hold placed automatically on the pickup day */
  deposit_auto?: DepositAuto | null;
  /** 0262: the deposit with a debit or prepaid card (the multiplier, or the amount staff set) */
  debit_deposit?: { cents: number; multiplier: number; set_by_staff: boolean; takes: boolean } | null;
  /** 0230: the cards used on the booking and their type (debit and prepaid are accepted; card coverage needs the credit card) */
  cards?: Array<{ brand: string | null; last4: string | null; funding: 'credit' | 'debit' | 'prepaid' | 'unknown'; payments: number; last_at: string }>;
  debit?: { allowed_at: string | null; reason: string | null; by: string | null; takes: boolean; coverage: boolean; site: 'credit' | 'any' };
  e_transfer_email: string | null;
  may: { record: boolean; collect: boolean; charge: boolean; hold: boolean; confirm: boolean; return_deposit: boolean };
  can_confirm: boolean;
  /** r48 part 2 (3052): the deposit for each way of paying it (e-Transfer and cash doubled), and what is owed or over */
  deposit_state?: DepositState | null;
  /** 7980 (REQ-1528): what a draft invoice will take of the deposit, and what sent ones took */
  deposit_on_draft_cents?: number; deposit_on_invoice_cents?: number;
  /** r48 part 2 (3053): the booking's tips and who gets them */
  tips?: TipRow[]; tips_on?: boolean;
  /** 5255 (REQ-163): the tip the renter chose while card payments are off, to record when it is received */
  tip_pledged?: { id: string; amount_cents: number; method: 'e_transfer' | 'cash'; created_at: string } | null;
  /** r48 RW (3272): an Owner Booking's charges, billed to the owner (3270) */
  owner_use?: OwnerUse | null;
  /** Release 21 (0203): the same-card rule of a card-coverage rental, an Admin. */
  card_rule?: CardRule | null; is_admin?: boolean;
  /** hotfix 3650: card payments on or off (the setting and the processor): off hides every card tool */
  card_payments?: CardPayments | null;
}
const fmt = (c: number | null | undefined) => money(Number(c ?? 0), { cents: true });
// 0680: the split of one charge of the rental and the fees, in words
const splitWords = (x?: { rental?: number; fees?: number } | null) => (x && (x.rental || x.fees) ? ` (${[x.rental ? `rental ${fmt(x.rental)}` : '', x.fees ? `fees ${fmt(x.fees)}` : ''].filter(Boolean).join(', ')})` : '');
const PART: Record<string, string> = { rental: 'Rental', fees: 'Fees', later: 'Later charges', deposit: 'Security deposit', card: 'Card on file', balance: 'Rental and fees' };
// what each payment was for and where it stands, in words (sim item 7: no raw codes)
const PURPOSE: Record<string, string> = { tip: 'Tip', booking_total: 'Rental and fees', deposit: 'Security deposit', extension: 'Extension', change: 'Booking change', later_charge: 'Later charge', damage: 'Damage', addon: 'Add-on', balance: 'Balance' };
const STATUS: Record<string, string> = { succeeded: 'Received', pending: 'Pending', failed: 'Failed', refunded: 'Refunded', partially_refunded: 'Partly refunded', cancelled: 'Cancelled', requires_action: 'Waiting for the renter', processing: 'Processing', disputed: 'Disputed' };
const KIND: Record<string, string> = { refund: 'given back', hold: 'hold', capture: 'captured from the hold', release: 'hold released' };
const words = (m: Record<string, string>, v: unknown) => m[String(v ?? '')] ?? String(v ?? '').replace(/_/g, ' ');
const METHOD: Record<string, string> = { card: 'Card', e_transfer: 'e-Transfer', cash: 'Cash', cheque: 'Cheque', bank_transfer: 'Bank transfer', platform_payout: 'Platform payout', insurer: 'Insurer', other: 'Another way', none: 'None' };
const cents = (s: string) => { const t = s.replace(/[$,\s]/g, ''); return t ? Math.round(Number(t) * 100) : null; };
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export interface PanelLine { id: string; description: string | null; charge_type: string; stage?: string | null; amount_cents: number; statement_id?: string | null; payment_id?: string | null }
const WORD_CLASS: Record<string, string> = { 'Hold expired': 'adm-b--amber', 'Not collected': 'adm-b--amber', Held: 'adm-b--light', Charged: 'adm-b--light', Released: 'adm-b--light', 'Partly kept': 'adm-b--amber', Waived: 'adm-b--light', 'No deposit': 'adm-b--light' };

/** The reason dropdown of a charge after the trip (r33, 0750): the list, and Other with its note (required). */
function ReasonFields({ id, code, note, set }: { id: string; code: string; note: string; set: (code: string, note: string) => void }) {
  return <>
    <div className="field adm-field"><label className="label" htmlFor={`${id}-code`}>Reason (on the renter&apos;s receipt)</label>
      <select className="select" id={`${id}-code`} value={code} onChange={(e) => set(e.target.value, note)} data-testid={`${id}-code`} required>
        <option value="">Choose a reason</option>{CHARGE_REASONS.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></div>
    <div className="field adm-field adm-field--wide"><label className="label" htmlFor={`${id}-note`}>{code === 'other' ? 'What it is for (required)' : 'Note (optional)'}</label>
      <input className="input" id={`${id}-note`} value={note} required={code === 'other'} onChange={(e) => set(code, e.target.value)} placeholder={code === 'other' ? 'Lost key fob' : 'A quarter tank, 407 ETR'} data-testid={`${id}-note`} /></div>
  </>;
}

export function BookingMoney({ m, lines = [], totalCents, waived = false, rentalExtras, depositExtras, depositSettle, reasons = null, lineAdmin = false, expiredSettle = false, returnAt = null }: {
  /** the co-owner doc 2 edit 5: the booking's return, to warn when it is after the hold expires */ returnAt?: string | null;
  /** 1063: an Admin's Change amount and Waive on a line not issued yet; Mark settled (released by expiry) */ lineAdmin?: boolean; expiredSettle?: boolean;
  m: Money; lines?: PanelLine[]; totalCents?: number | null; waived?: boolean;
  /** r33 (0750): the reason of each charge, and the card fee of a debit deposit */ reasons?: ChargeReasons | null;
  /** server-rendered pieces of each panel (fees, refunds, payments received another way; waive, debit cards, the settlement) */
  rentalExtras?: ReactNode; depositExtras?: ReactNode; depositSettle?: ReactNode;
}) {
  const router = useRouter();
  // hotfix 3650: card payments paused: no card on file charge, no card link, no new hold (releasing a hold stays)
  const cardsOff = !cardOn(m.card_payments);
  const may = cardsOff ? { ...m.may, collect: false, charge: false } : m.may;
  type Open = '' | 'rcollect' | 'later' | 'dcollect' | 'capture' | 'release' | 'charge';
  const [open, setOpen] = useState<Open>('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string; at: 'rental' | 'deposit' } | null>(null);
  const [pending, run] = useTransition();
  const { due_cents: due, later_cents: later } = rentalDue(m.parts);
  const paid = paidTotals(m.payments);
  const dep = m.deposit;
  // r33: a capture Stripe refused because the hold lapsed marks it expired at once (the page then reloads it so)
  const [lapsedNow, setLapsedNow] = useState(false);
  const word = lapsedNow && dep?.status === 'held' ? 'Hold expired' : depositWord(dep, m.deposit_cents, waived, undefined, paid.deposit_cents);
  const next = depositNext(word, m.status);
  const depAmount = dep && !['pending', 'failed'].includes(dep.status) ? dep.amount_cents
    : m.deposit_state && ['cash', 'e_transfer'].includes(m.deposit_pay_method) ? m.deposit_state.offline_cents
    : (m.debit_deposit?.takes && m.debit_deposit.cents ? m.debit_deposit.cents : m.deposit_cents);
  // 3052: a deposit taken in part by e-Transfer or cash: the rest is still owed (a top-up)
  const depOwed = m.deposit_state?.owed_cents ?? 0;
  const onInvoice = depositOnInvoice(m.deposit_on_draft_cents, m.deposit_on_invoice_cents, fmt);
  const dueDeposit = depositDue(m.deposit_state ?? null, m.deposit_cents);
  const openPart = (c: string) => (c === 'balance' ? due : m.parts.find((p) => p.covers === c)?.open_cents ?? 0);
  // Collect $X rental: how, and for what part (rental and fees by default)
  const [rc, setRc] = useState({ how: (m.card && may.charge ? 'saved' : !may.collect ? 'record' : linkChannel(m) ?? 'device') as 'saved' | 'text' | 'email' | 'device' | 'record',
    covers: 'balance' as 'balance' | 'rental' | 'fees', method: m.rental_pay_method !== 'card' ? m.rental_pay_method : 'e_transfer', amount: '', reference: '', received_on: today(), note: '' });
  // a later charge (fuel, km, late return): the saved card or a payment received another way
  const [lt, setLt] = useState({ how: (m.card && may.charge ? 'saved' : 'record') as 'saved' | 'record' | 'link' | 'device', amount: '', code: '', note: '', method: 'e_transfer', reference: '' });
  // Collect $X deposit: a hold on the card on file, a hold link, a charge, or cash or e-Transfer
  const [dc, setDc] = useState({ how: (m.card && may.hold && !cardsOff ? 'hold_saved' : !may.collect ? 'record' : `hold_${linkChannel(m) ?? 'device'}`) as 'hold_saved' | 'hold_text' | 'hold_email' | 'hold_device' | 'charge_saved' | 'record',
    method: m.deposit_pay_method === 'e_transfer' ? 'e_transfer' : 'cash', reference: '', received_on: today(), amount: '' });
  const [cap, setCap] = useState({ amount: '', code: '', note: '' });
  // r33 (owner, November 7): one "Charge the renter" after the return; the platform picks where the money comes from
  const [ch, setCh] = useState({ amount: '', code: '', note: '' });
  const [rel, setRel] = useState('');
  const [ret, setRet] = useState<Record<string, string>>({});
  const done = (at: 'rental' | 'deposit', ok: boolean, text: string) => { setMsg({ ok, text, at }); if (ok) { setOpen(''); setTakenBy(''); router.refresh(); } };
  const offlineReturns = m.payments.filter((p) => p.purpose === 'deposit' && p.kind === 'refund' && p.status === 'pending' && ['cash', 'e_transfer'].includes(p.method));
  const toggle = (o: Open) => setOpen(open === o ? '' : o);
  const rentalRows = m.payments.filter((p) => !isDeposit(p) && p.purpose !== 'tip');
  const depositRows = m.payments.filter((p) => isDeposit(p));
  const depMethod = !dep || ['pending', 'failed'].includes(dep.status)
    ? (m.deposit_pay_method === 'card' ? (m.debit_deposit?.takes ? `Card hold (a debit or prepaid card: ${Number(m.debit_deposit.multiplier)}x, ${fmt(m.debit_deposit.cents)})` : 'Credit card hold') : (METHOD[m.deposit_pay_method] ?? m.deposit_pay_method))
    : dep.method === 'card_hold' && dep.held_as_charge ? 'Charged to the card, refunded at release' : dep.method === 'card_hold' ? 'Held on the card' : dep.method === 'charged' ? 'Charged to the card' : dep.method === 'offline' ? (METHOD[dep.paid_method ?? ''] ?? 'Cash or e-Transfer') : dep.method.replace(/_/g, ' ');

  const print = (p: Money['payments'][number]) => {
    const w = window.open('', '_blank', 'width=480,height=640');
    if (!w) return;
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const what = isDeposit(p) ? 'Security deposit' : PART[p.covers ?? ''] ?? words(PURPOSE, p.purpose);
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Receipt ${esc(m.booking_number)}</title><body style="font:14px/1.5 system-ui;padding:24px"><h1 style="font-size:18px">CarmaCars receipt: ${esc(what)}</h1>
      <p>Booking ${esc(m.booking_number)}<br>${esc(new Date(p.processed_at ?? p.created_at).toLocaleString('en-CA', { timeZone: 'America/Toronto' }))}</p>
      <p><b>${p.kind === 'refund' ? 'Given back' : 'Received'}: ${esc(fmt(p.amount_cents))}</b><br>For: ${esc(what)}${isDeposit(p) ? ' (not a payment for the rental)' : ''}<br>By: ${esc(METHOD[p.method] ?? p.method)}${p.reference ? `<br>Reference: ${esc(p.reference)}` : ''}${p.by ? `<br>Recorded by: ${esc(p.by)}` : ''}</p>
      <p>Receipt R-${esc(p.id.slice(0, 8).toUpperCase())}</p><p style="margin-top:48px">Signature: ____________________</p><script>print()</script></body>`);
    w.document.close();
  };
  const history = (rows: Money['payments'], id: string, caption: string, empty: string) => (
    <Table list="booking-money" testId={id} caption={caption} empty={empty} rows={rows as unknown as Array<Record<string, unknown>>} cols={[
      { key: 'when', label: 'When', render: (r) => when(String(r.processed_at ?? r.created_at)) },
      { key: 'covers', label: 'For', render: (r) => `${PART[String(r.covers ?? '')] ?? words(PURPOSE, r.purpose)}${splitWords(r.parts as Money['payments'][number]['parts'])}${r.kind !== 'charge' ? ` (${words(KIND, r.kind)})` : ''}${reasonOf(String(r.id)) ? `: ${reasonOf(String(r.id))}` : ''}${feeOf(String(r.id)) ? ` (includes a non-refundable card processing fee for a debit deposit of ${fmt(feeOf(String(r.id)))})` : ''}` },
      { key: 'method', label: 'By', render: (r) => `${METHOD[String(r.method)] ?? String(r.method)}${r.card_last4 ? ` ${String(r.card_last4)}` : ''}` },
      { key: 'amount_cents', label: 'Amount', num: true, render: (r) => fmt(Number(r.amount_cents)) },
      { key: 'status', label: 'Status', render: (r) => (r.voided ? 'Voided' : words(STATUS, r.status)) },
      { key: 'reference', label: 'Reference', render: (r) => String(r.reference ?? '') },
      { key: 'receipt', label: 'Receipt', render: (r) => (r.method !== 'card' && r.status === 'succeeded' ? <button className="btn btn--quiet btn--sm" type="button" onClick={() => print(r as unknown as Money['payments'][number])}>Print</button> : null) }]} />);
  const note = (at: 'rental' | 'deposit') => msg && msg.at === at ? <p className={`alert ${msg.ok ? 'alert--ok' : 'alert--error'}`} role={msg.ok ? 'status' : 'alert'} data-testid={`bm-message-${at}`} data-guide={msg.ok ? 'pay-done' : undefined}><span>{msg.text}</span></p> : null;
  const channelFields = (name: string, value: string, set: (v: string) => void, opts: Array<[string, string]>) => (
    <div className="field adm-field adm-field--wide"><span className="label">How</span>
      {opts.map(([v, x]) => <label key={v} className="check" htmlFor={`${name}-${v}`}><input type="radio" id={`${name}-${v}`} name={name} checked={value === v} onChange={() => set(v)} data-testid={`${name}-${v}`} data-guide={`${name}-${v}`} /> <span>{x}</span></label>)}</div>);

  // the rental: the card on file, a link, this device, or a payment received another way (never the deposit)
  // REQ-1476: cash says who took it. Empty: the person who records it
  const [takenBy, setTakenBy] = useState('');
  const who = (method: string) => (method === 'cash' && takenBy.trim() ? { taken_by: takenBy.trim() } : {});
  const whoField = (id: string, method: string) => method === 'cash' && (
    <div className="field adm-field"><label className="label" htmlFor={id}>Who took the cash (empty: you)</label><input className="input" id={id} value={takenBy} onChange={(e) => setTakenBy(e.target.value)} placeholder="Name" autoComplete="off" data-testid={id} /></div>);
  const collectRental = () => run(async () => {
    const amount = cents(rc.amount);
    if (rc.how === 'record') {
      const r = await offersDo<{ confirmed?: boolean; confirm?: { reason?: string; awaiting_signature?: boolean } }>('record_booking_payment', { booking: m.booking_number, covers: rc.covers === 'balance' ? 'both' : rc.covers, method: rc.method, amount_cents: amount, reference: rc.reference, received_on: rc.received_on, note: rc.note, ...who(rc.method) });
      done('rental', r.ok, r.ok ? `Rental payment recorded.${r.data.confirmed ? (r.data.confirm?.awaiting_signature ? ' The booking is confirmed. CarmaCars countersigns the rental agreement when the renter signs.' : ' The booking is confirmed.') : r.data.confirm?.reason ? ` Not confirmed yet: ${r.data.confirm.reason}.` : ''}` : r.message);
      return;
    }
    if (rc.how === 'saved') {
      // r32 (0680): the card on file is charged once for what is open (the rental and fees: one Stripe charge, one
      // receipt listing both); the database splits it across the rental and the fees, the rental first
      if (openPart(rc.covers) <= 0) { done('rental', false, 'Nothing is open for the rental.'); return; }
      const r = await chargeSavedCard({ booking: m.booking_number, covers: rc.covers, amount_cents: amount, reason: rc.covers === 'rental' ? 'Rental' : rc.covers === 'fees' ? 'Fees' : 'Rental and fees' });
      if (!r.ok || !r.data.ok) { done('rental', false, r.ok ? `Declined: ${r.data.message}` : r.message); return; }
      done('rental', true, 'Rental charged to the card on file. The renter has the receipt by email.');
      return;
    }
    const r = await startCardRequest({ booking: m.booking_number, kind: 'charge', covers: rc.covers, amount_cents: amount, reason: 'Rental', channel: rc.how });
    if (!r.ok) { done('rental', false, r.message); return; }
    if (rc.how === 'device') { router.push(r.data.url); return; }
    done('rental', !!r.data.sent?.ok, r.data.sent?.ok ? `Rental payment link sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}. It works for 3 days.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`);
  });
  const chargeLater = () => run(async () => {
    const amount = cents(lt.amount);
    const reason = reasonText(lt.code, lt.note);
    if (!reason) { done('rental', false, lt.code === 'other' ? 'Other: say what the charge is for.' : 'Choose the reason.'); return; }
    const code = { reason_code: lt.code, reason_note: lt.note.trim() };
    if (lt.how === 'saved') { const r = await chargeSavedCard({ booking: m.booking_number, amount_cents: amount, reason, covers: 'later', ...code }); done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Charged. The renter has the receipt by email.' : r.data.message ?? 'Not charged.') : r.message); return; }
    if (lt.how === 'link' || lt.how === 'device') {
      const r = await startCardRequest({ booking: m.booking_number, kind: 'charge', covers: 'later', amount_cents: amount, reason, channel: lt.how === 'device' ? 'device' : linkChannel(m) ?? 'email' });
      if (r.ok && lt.how === 'device') { router.push(r.data.url); return; }
      done('rental', r.ok && !!r.data.sent?.ok, r.ok ? (r.data.sent?.ok ? 'Payment link sent.' : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`) : r.message); return;
    }
    const r = await offersDo('record_booking_payment', { booking: m.booking_number, covers: 'later', method: lt.method, amount_cents: amount, reference: lt.reference, received_on: today(), note: reason, ...who(lt.method), ...code });
    done('rental', r.ok, r.ok ? 'Recorded.' : r.message);
  });
  // the hold expired: the card on file instead, the amount and the reason carried over
  const chargeInstead = (amount: string, code: string, note: string) => { setLt({ ...lt, how: m.card && may.charge ? 'saved' : may.collect ? 'link' : 'record', amount, code, note }); setOpen('later'); };
  // Charge the renter: keep from the hold while it is valid (and covers it), else the card on file, else a pay link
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
      const r = await holdAction({ booking: m.booking_number, action: 'capture', amount_cents: chAmount, reason, ...code });
      if (r.ok && !r.data.ok && r.data.lapsed && m.card && may.charge) {
        // the hold lapsed meanwhile: the card on file at once, the same amount and reason
        setLapsedNow(true);
        const c = await chargeSavedCard({ booking: m.booking_number, amount_cents: chAmount, reason, covers: 'later', ...code });
        done('rental', c.ok && c.data.ok, c.ok ? (c.data.ok ? `The deposit hold had expired, so ${fmt(chAmount)} was charged to the card on file instead. The renter has the receipt by email.` : c.data.message ?? 'Not charged.') : c.message);
        return;
      }
      if (r.ok && r.data.lapsed) setLapsedNow(true);
      done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? `${fmt(chAmount)} kept from the deposit hold${chAmount < holdLeft ? '; the rest is released' : ''}. The renter has the receipt.` : r.data.message ?? 'Not kept.') : r.message);
      return;
    }
    if (source === 'card') { const r = await chargeSavedCard({ booking: m.booking_number, amount_cents: chAmount, reason, covers: 'later', ...code }); done('rental', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Charged to the card on file. The renter has the receipt by email.' : r.data.message ?? 'Not charged.') : r.message); return; }
    if (source === 'link') {
      const r = await startCardRequest({ booking: m.booking_number, kind: 'charge', covers: 'later', amount_cents: chAmount, reason, channel: linkChannel(m) ?? 'email' });
      done('rental', r.ok && !!r.data.sent?.ok, r.ok ? (r.data.sent?.ok ? `Pay link for ${fmt(chAmount)} sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`) : r.message); return;
    }
    setLt({ ...lt, how: 'record', amount: ch.amount, code: ch.code, note: ch.note }); setOpen('later');
  });
  const afterReturn = ['returned', 'closed'].includes(m.status);
  const reasonOf = (id: string) => { const x = reasons?.reasons.find((r) => r.payment_id === id); return x ? `${x.label}${x.note ? `: ${x.note}` : ''}` : null; };
  const feeOf = (id: string) => reasons?.fees.find((f) => f.payment_id === id)?.fee_cents ?? 0;
  // the deposit: a hold on the card on file, a hold link, a charge as the deposit, or cash or e-Transfer (never the rental)
  const collectDeposit = () => run(async () => {
    if (dc.how === 'hold_saved') { const r = await holdSavedCard({ booking: m.booking_number }); done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? `Deposit of ${fmt(r.data.amount_cents)} held on the card on file.` : r.data.message ?? 'Not held.') : r.message); return; }
    if (dc.how === 'charge_saved') { const r = await chargeSavedCard({ booking: m.booking_number, covers: 'deposit', reason: 'Security deposit (refunded after the return, less what is owed)' }); done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Deposit charged to the card on file.' : `Declined: ${r.data.message}`) : r.message); return; }
    if (dc.how === 'record') {
      const r = await offersDo<{ owed_cents?: number; over_cents?: number }>('record_booking_payment', { booking: m.booking_number, covers: 'deposit', method: dc.method, amount_cents: cents(dc.amount), reference: dc.reference, received_on: dc.received_on, note: '', ...who(dc.method) });
      done('deposit', r.ok, r.ok ? `Deposit recorded.${r.data.owed_cents ? ` ${fmt(r.data.owed_cents)} is still owed.` : ''}${r.data.over_cents ? ` ${fmt(r.data.over_cents)} over the deposit: it is given back with the deposit.` : ''}` : r.message);
      return;
    }
    const channel = dc.how === 'hold_text' ? 'text' : dc.how === 'hold_email' ? 'email' : 'device';
    const r = await startCardRequest({ booking: m.booking_number, kind: 'hold', reason: 'Security deposit', channel });
    if (!r.ok) { done('deposit', false, r.message); return; }
    if (channel === 'device') { router.push(r.data.url); return; }
    done('deposit', !!r.data.sent?.ok, r.data.sent?.ok ? `Deposit link sent${r.data.sent.to ? ` to ${r.data.sent.to}` : ''}: it holds ${fmt(depAmount)} and charges nothing for the rental.` : `Not sent: ${r.data.sent?.reason ?? 'no answer'}`);
  });

  return (
    <section className="stack" aria-label="Money" data-testid="booking-money" data-guide="booking-money">
      {may.record && <p className="gm-links"><GuideMeLink flow="record-payment" label="Guide me: record a payment" /></p>}
      <div className="bm-strip" data-testid="bm-strip">
        <div><span className="bm-strip__k">Rental due</span><b className="bm-strip__v" data-testid="bm-strip-rental">{fmt(due)}</b>{later > 0 && <span className="small muted"> + {fmt(later)} later charges</span>}</div>
        <div><span className="bm-strip__k">Deposit</span><b className="bm-strip__v" data-testid="bm-strip-deposit">{word}</b>{word !== 'No deposit' && <span className="small muted"> {fmt(depAmount)}</span>}</div>
        <div><span className="bm-strip__k">Total paid</span><b className="bm-strip__v" data-testid="bm-strip-paid">{fmt(paid.total_cents)}</b></div>
      </div>
      {m.can_confirm && may.confirm && <p className="alert alert--warn" role="status"><span>{m.rental_pay_method === 'card' && m.due_cents <= 0 ? 'Signed by the renter, nothing to pay at booking. ' : `Approved by the renter, paid by ${(METHOD[m.rental_pay_method] ?? '').toLowerCase()}. Record the payment, then confirm. `}
        <button className="btn btn--primary btn--sm" type="button" disabled={pending} data-testid="bm-confirm" onClick={() => run(async () => { const r = await offersDo('confirm_offline_booking', { booking: m.booking_number }); done('rental', r.ok, r.ok ? 'Confirmed and on the calendar.' : r.message); })}>Confirm the booking</button></span></p>}
      {cardsOff && ['offered', 'pending_payment', 'confirmed', 'on_rent', 'returned'].includes(m.status) && (
        <CardPausedNote card={m.card_payments} bookingNumber={m.booking_number} rentalCents={due}
          depositCents={next === 'collect' ? dueDeposit(m.deposit_pay_method === 'cash' ? 'cash' : 'e_transfer') : depOwed} />)}
      {m.rental_pay_method === 'e_transfer' && m.e_transfer_email && ['offered', 'pending_payment'].includes(m.status) && <p className="small">The renter sends the e-Transfer to <b>{m.e_transfer_email}</b> with the booking number as the message.</p>}

      <div className="bm-panels">
        {/* ================================================================ Rental charges */}
        <section className="pt-card adm-card stack bm-panel" aria-labelledby="bm-rental-h" data-testid="bm-rental">
          <div className="pt-card__head"><h2 className="d4" id="bm-rental-h">Rental charges</h2><span className="small muted">by {(METHOD[m.rental_pay_method] ?? m.rental_pay_method).toLowerCase()}</span></div>
          <dl className="pt-dl pt-dl--money" data-testid="bm-lines">
            {lines.map((l) => <div key={l.id}><dt>{l.description || l.charge_type.replace(/_/g, ' ')}{l.stage ? <span className="muted small"> {l.stage}</span> : null}</dt><dd>{fmt(l.amount_cents)}{lineAdmin && !l.statement_id && !l.payment_id && l.amount_cents > 0 ? <span className="adm-actions" data-testid={`bm-line-${l.id}`}>
              <Act ops action="line_adjust" payload={{ line: l.id }} label="Change amount" refresh={[]} done="Changed. It is in the booking history." fields={[{ name: 'amount_cents', label: 'New amount (lower)', type: 'money', required: true }, { name: 'reason', label: 'Why', type: 'text', required: true }]} />
              <Act ops action="line_adjust" payload={{ line: l.id, waive: true }} label="Waive" refresh={[]} done="Waived. It is in the booking history." fields={[{ name: 'reason', label: 'Why it is waived', type: 'text', required: true }]} /></span> : null}</dd></div>)}
            {totalCents != null && <div><dt><b>Total at booking</b></dt><dd><b data-testid="bm-total">{fmt(totalCents)}</b>{lineAdmin && <span className="adm-actions">
              {/* r44 (2810): an Admin sets the total (HST included); the rental charge line takes the difference */}
              <Act ops action="booking_total_set" payload={{ booking: m.booking_number }} label="Change the total" testId="bm-total-set" refresh={[]} done="Total changed. It is in the booking history."
                fields={[{ name: 'total_cents', label: 'New total, HST included', type: 'money', required: true, value: totalCents }, { name: 'reason', label: 'Why', type: 'text', required: true }]} /></span>}</dd></div>}
            <div><dt>Paid</dt><dd data-testid="bm-rental-paid">{fmt(paid.rental_cents)}</dd></div>
            <div><dt><b>Balance due</b></dt><dd><b data-testid="bm-rental-due">{fmt(due)}</b></dd></div>
            {later > 0 && <div><dt>Later charges open</dt><dd>{fmt(later)}</dd></div>}
          </dl>
          <div className="adm-actions">
            {due > 0 && (may.record || may.collect || may.charge) && <button className="btn btn--primary btn--sm" type="button" aria-expanded={open === 'rcollect'} onClick={() => toggle('rcollect')} data-testid="bm-rental-collect" data-guide="pay-collect">Collect {fmt(due)} rental</button>}
            {afterReturn && (may.charge || may.record || may.collect || may.hold) && <button className="btn btn--primary btn--sm" type="button" aria-expanded={open === 'charge'} onClick={() => toggle('charge')} data-testid="bm-charge-open">Charge the renter</button>}
            {!afterReturn && (may.charge || may.record) && <button className="btn btn--ghost btn--sm" type="button" aria-expanded={open === 'later'} onClick={() => toggle('later')} data-testid="bm-later-open">A later charge</button>}
          </div>
          <p className="small muted">Card on file: {m.card ? `${m.card.brand} ending ${m.card.last4}` : 'none'}.</p>
          {open === 'rcollect' && (
            <form className="adm-form adm-form--narrow" aria-label="Collect the rental" data-testid="bm-rcollect" data-guide="pay-form" onSubmit={(e) => { e.preventDefault(); collectRental(); }}>
              <div className="adm-fields">
                {channelFields('bm-rhow', rc.how, (v) => setRc({ ...rc, how: v as typeof rc.how }), [
                  ...(m.card && may.charge ? [['saved', `The card on file (${m.card.brand} ending ${m.card.last4})`] as [string, string]] : []),
                  ...(may.collect ? [['text', 'A payment link by text'], ['email', 'A payment link by email'], ['device', 'On this device: hand it to the renter']] as Array<[string, string]> : []),
                  ...(may.record ? [['record', 'Cash, e-Transfer or another way (record it)'] as [string, string]] : [])])}
                <div className="field adm-field"><label className="label" htmlFor="bm-rcovers">For</label>
                  <select className="select" id="bm-rcovers" value={rc.covers} onChange={(e) => setRc({ ...rc, covers: e.target.value as typeof rc.covers })} data-testid="bm-rcovers">
                    <option value="balance">The rental and fees ({fmt(due)})</option>{openPart('rental') > 0 && <option value="rental">The rental only ({fmt(openPart('rental'))})</option>}{openPart('fees') > 0 && <option value="fees">Fees only ({fmt(openPart('fees'))})</option>}</select></div>
                <div className="field adm-field"><label className="label" htmlFor="bm-ramount">Amount ($)</label><input className="input" id="bm-ramount" inputMode="decimal" value={rc.amount} onChange={(e) => setRc({ ...rc, amount: e.target.value })} placeholder={(openPart(rc.covers) / 100).toFixed(2)} data-testid="bm-ramount" /></div>
                {rc.how === 'record' && <>
                  <div className="field adm-field"><label className="label" htmlFor="bm-rmethod">Paid by</label>
                    <select className="select" id="bm-rmethod" value={rc.method} onChange={(e) => setRc({ ...rc, method: e.target.value })} data-testid="bm-rmethod" data-guide="pay-method">
                      {['e_transfer', 'cash', 'cheque', 'bank_transfer', 'platform_payout', 'insurer', 'other'].map((x) => <option key={x} value={x}>{METHOD[x]}</option>)}</select></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-rref">Reference{['e_transfer', 'cheque', 'bank_transfer'].includes(rc.method) ? '' : ' (optional)'}</label><input className="input" id="bm-rref" value={rc.reference} onChange={(e) => setRc({ ...rc, reference: e.target.value })} data-testid="bm-rref" data-guide="pay-reference" /></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-ron">Received on</label><DateInput className="input" id="bm-ron" type="date" value={rc.received_on} max={today()} onChange={(e) => setRc({ ...rc, received_on: e.target.value })} /></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-rnote">Note{rc.method === 'other' ? '' : ' (optional)'}</label><input className="input" id="bm-rnote" value={rc.note} onChange={(e) => setRc({ ...rc, note: e.target.value })} /></div>
                  {whoField('bm-rtaken', rc.method)}</>}
              </div>
              {['text'].includes(rc.how) && m.renter_has_mobile === false && <p className="small adm-flag" role="note">No mobile number for this renter: send the link by email or open it on this device.</p>}
              {rc.how === 'email' && m.renter_has_email === false && <p className="small adm-flag" role="note">No email for this renter: send the link by text or open it on this device.</p>}
              <p className="hint">{'Staff never type a card number: the renter types it in the processor\'s secure form.'} The deposit is not touched.</p>
              <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="bm-rcollect-go" data-guide="pay-go">{pending ? 'Working' : rc.how === 'saved' ? 'Charge the rental' : rc.how === 'record' ? 'Record the rental payment' : rc.how === 'device' ? 'Open the card form' : 'Send the rental link'}</button>
            </form>)}
          {open === 'charge' && (
            <form className="adm-form adm-form--narrow" aria-label="Charge the renter" data-testid="bm-charge" onSubmit={(e) => { e.preventDefault(); chargeRenter(); }}>
              <div className="adm-fields">
                <ReasonFields id="bm-ch" code={ch.code} note={ch.note} set={(code, note) => setCh({ ...ch, code, note })} />
                <div className="field adm-field"><label className="label" htmlFor="bm-ch-amount">Amount ($)</label><input className="input" id="bm-ch-amount" inputMode="decimal" required value={ch.amount} onChange={(e) => setCh({ ...ch, amount: e.target.value })} data-testid="bm-ch-amount" /></div>
              </div>
              <p className="adm-tie" role="status" data-testid="bm-ch-source"><b>{sourceLine}</b></p>
              <><button className="btn btn--primary btn--sm" type="submit" disabled={pending || !source} data-testid="bm-ch-go" aria-describedby="why-bookingmoney-312">{pending ? 'Working' : chAmount > 0 ? `Charge ${fmt(chAmount)}` : 'Charge'}</button><WhyDisabled id="why-bookingmoney-312" why={((!source)) ? 'Choose the source first' : null} /></>
            </form>)}
          {open === 'later' && (
            <form className="adm-form adm-form--narrow" aria-label="A later charge" data-testid="bm-later" onSubmit={(e) => { e.preventDefault(); chargeLater(); }}>
              <div className="adm-fields">
                {channelFields('bm-lhow', lt.how, (v) => setLt({ ...lt, how: v as typeof lt.how }), [
                  ...(m.card && may.charge ? [['saved', 'Charge the card on file'] as [string, string]] : []), ...(may.collect ? [['link', 'Send a payment link'], ['device', 'On this device: hand it to the renter']] as Array<[string, string]> : []), ...(may.record ? [['record', 'Received another way (record it)'] as [string, string]] : [])])}
                <div className="field adm-field"><label className="label" htmlFor="bm-lamount">Amount ($)</label><input className="input" id="bm-lamount" inputMode="decimal" value={lt.amount} onChange={(e) => setLt({ ...lt, amount: e.target.value })} placeholder={(later / 100).toFixed(2)} data-testid="bm-lamount" /></div>
                <ReasonFields id="bm-lreason" code={lt.code} note={lt.note} set={(code, note) => setLt({ ...lt, code, note })} />
                {lt.how === 'record' && <><div className="field adm-field"><label className="label" htmlFor="bm-lmethod">Paid by</label><select className="select" id="bm-lmethod" value={lt.method} onChange={(e) => setLt({ ...lt, method: e.target.value })}>{['e_transfer', 'cash', 'cheque', 'bank_transfer', 'insurer', 'other'].map((x) => <option key={x} value={x}>{METHOD[x]}</option>)}</select></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-lref">Reference</label><input className="input" id="bm-lref" value={lt.reference} onChange={(e) => setLt({ ...lt, reference: e.target.value })} /></div>
                  {whoField('bm-ltaken', lt.method)}</>}
              </div>
              <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="bm-later-go">{pending ? 'Working' : 'Save the later charge'}</button>
            </form>)}
          <CardTools only="rental" booking={m.booking_number} parts={m.parts} deposit_cents={m.deposit_cents} depositTaken={!!dep && !['pending', 'failed'].includes(dep.status)}
            rule={m.card_rule ?? null} isAdmin={!!m.is_admin} mayRecord={may.record} mayCollect={may.collect} />
          {note('rental')}
          {newestFirst(m.requests.filter((q) => q.status === 'open' && q.covers !== 'deposit' && q.kind !== 'hold'), 'created_at').map((q) => (
            <p key={q.id} className="small" data-testid="bm-request">Card {q.kind === 'setup' ? 'save' : 'payment'} of {fmt(q.amount_cents)} waiting ({q.channel === 'device' ? 'on a device' : `sent by ${q.channel}`}, until {when(q.expires_at)}).{' '}
              <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => run(async () => { const r = await offersDo('payreq_cancel', { id: q.id }); done('rental', r.ok, r.ok ? 'Cancelled.' : r.message); })}>Cancel</button></p>))}
          {rentalExtras}
          {m.is_admin && <p className="small"><Link prefetch={false} className="link" href={`/admin/finance?tab=record&booking=${encodeURIComponent(m.booking_number)}`} data-testid="bm-record-anywhere">Record a payment split across bookings, with its receipt</Link></p>}
          <PayLinks booking={m.booking_number} requests={m.requests} mayCollect={may.collect} hasMobile={!!m.renter_has_mobile} />
          {history(rentalRows, 'bm-rental-history', 'Rental payment history', 'No rental payment yet.')}
          {!!m.cards?.length && <p className="small" data-testid="bm-cards">Cards used: {m.cards.map((c) => `${(c.brand ?? 'card').toUpperCase()} ending ${c.last4 ?? ''} (${c.funding === 'credit' ? 'credit' : c.funding === 'debit' ? 'debit' : c.funding === 'prepaid' ? 'prepaid' : 'type unknown'})`).join(', ')}.</p>}
        </section>

        {/* ================================================================ Security deposit */}
        <section className="pt-card adm-card stack bm-panel" aria-labelledby="bm-deposit-h" data-testid="bm-deposit-panel">
          <div className="pt-card__head"><h2 className="d4" id="bm-deposit-h">Security deposit</h2><span className={`adm-b ${WORD_CLASS[word] ?? ''}`} data-testid="bm-deposit-word">{word}</span></div>
          <dl className="pt-dl pt-dl--money">
            <div><dt>Amount</dt><dd data-testid="bm-deposit">{fmt(depAmount)}</dd></div>
            <div><dt>Method</dt><dd>{depMethod}</dd></div>
            {depositStateLine(m.deposit_state ?? null, fmt) && <div><dt>By method</dt><dd data-testid="bm-deposit-state">{depositStateLine(m.deposit_state ?? null, fmt)}</dd></div>}
            {onInvoice && <div><dt>On an invoice</dt><dd data-testid="bm-deposit-invoice">{onInvoice}</dd></div>}
            {!!m.deposit_state?.over_cents && <div><dt>Over</dt><dd data-testid="bm-deposit-over">over, to return {fmt(m.deposit_state.over_cents)}</dd></div>}
            {!!m.deposit_state?.owed_cents && <div><dt>Under</dt><dd data-testid="bm-deposit-under">under, still owed {fmt(m.deposit_state.owed_cents)}</dd></div>}
            {dep?.held_as_charge && <div data-testid="bm-held-as-charge"><dt>Why charged</dt><dd>The card processor&apos;s hold lasts 7 days, shorter than this rental, so the deposit was charged. Release refunds it; Capture keeps what is owed and refunds the rest.</dd></div>}
            {dep?.method === 'card_hold' && dep.status === 'held' && dep.hold_expires_at && word !== 'Hold expired' && <div><dt>Hold expires</dt><dd>{when(dep.hold_expires_at)}{dep.hold_days_left !== null ? ` (${dep.hold_days_left} day${dep.hold_days_left === 1 ? '' : 's'} left)` : ''}</dd></div>}
            {dep?.method === 'card_hold' && dep.status === 'held' && dep.hold_expires_at && word !== 'Hold expired' && ['confirmed', 'on_rent'].includes(m.status) && returnAt && new Date(returnAt).getTime() > new Date(dep.hold_expires_at).getTime() && <div data-testid="bm-hold-renews"><dt>Longer than the hold</dt><dd>{`The rental ends after this hold expires. About a day before ${when(dep.hold_expires_at)}, a fresh hold for what is still held goes on the saved card and then this one is released. With no saved card, or a refusal, Finance and an Admin are alerted to collect it another way.`}</dd></div>}
            {dep?.method === 'card_hold' && !!dep.captured_cents && <div><dt>Kept</dt><dd>{fmt(dep.captured_cents)}</dd></div>}
            {!!dep?.released_cents && <div><dt>Released</dt><dd>{fmt(dep.released_cents)}</dd></div>}
          </dl>
          <div className="adm-actions">
            {next === 'collect' && (may.collect || (may.hold && !cardsOff) || may.record) && <button className="btn btn--primary btn--sm" type="button" aria-expanded={open === 'dcollect'} onClick={() => toggle('dcollect')} data-testid="bm-deposit-collect">Collect {fmt(depAmount)} deposit</button>}
            {next !== 'collect' && depOwed > 0 && may.record && <button className="btn btn--primary btn--sm" type="button" aria-expanded={open === 'dcollect'} onClick={() => { setDc({ ...dc, how: 'record' }); toggle('dcollect'); }} data-testid="bm-deposit-topup">Collect the {fmt(depOwed)} still owed</button>}
            {next === 'expired' && <>
              <p className="small" data-testid="bm-hold-expired">The card hold expired{dep?.hold_expires_at ? ` ${when(dep.hold_expires_at)}` : ''}: nothing is held on the card any more, so nothing can be kept from it.</p>
              {(may.charge || may.collect || may.record) && <button className="btn btn--primary btn--sm" type="button" onClick={() => chargeInstead(cap.amount, cap.code, cap.note)} data-testid="bm-charge-instead">Charge the card on file instead</button>}
              {afterReturn && expiredSettle && <Act ops action="deposit_expired_settle" payload={{ booking: m.booking_number }} label="Mark settled (released by expiry)" variant="primary" testId="bm-expired-settle" refresh={[]} done="Marked settled: released by expiry. No money moved." />}</>}
            {(next === 'held' || (afterReturn && word === 'Held')) && may.hold && <>
              <button className={`btn ${afterReturn ? 'btn--ghost' : 'btn--primary'} btn--sm`} type="button" aria-expanded={open === 'release'} onClick={() => toggle('release')} data-testid="bm-release">Release</button>
              {!afterReturn && <button className="btn btn--ghost btn--sm" type="button" aria-expanded={open === 'capture'} onClick={() => toggle('capture')} data-testid="bm-capture-open">Keep part (damage/fees)</button>}
              {m.card && !cardsOff && <button className="btn btn--quiet btn--sm" type="button" disabled={pending} data-testid="bm-reauth" onClick={() => run(async () => {
                const r = await reauthorizeHold({ booking: m.booking_number });
                done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? `Re-authorized on the saved card${r.data.hold_expires_at ? `: held until ${stop(when(r.data.hold_expires_at))}` : '.'} ${r.data.release_waiting ? 'The bank has not confirmed the release of the old hold yet: it is asked again automatically.' : 'The old hold is released.'}` : r.data.message ?? 'Not re-authorized.') : r.message);
              })}>Re-authorize the hold</button>}</>}
            {(next === 'settle' || (['returned', 'closed'].includes(m.status) && !['Released', 'Partly kept', 'Waived', 'No deposit', 'Hold expired'].includes(word))) && depositSettle}
          </div>
          {open === 'dcollect' && (
            <form className="adm-form adm-form--narrow" aria-label="Collect the deposit" data-testid="bm-dcollect" onSubmit={(e) => { e.preventDefault(); collectDeposit(); }}>
              <div className="adm-fields">
                {channelFields('bm-dhow', dc.how, (v) => setDc({ ...dc, how: v as typeof dc.how }), [
                  ...(m.card && may.hold && !cardsOff ? [['hold_saved', `Hold on the card on file (${m.card.brand} ending ${m.card.last4})`] as [string, string]] : []),
                  ...(may.collect ? [['hold_text', 'A deposit hold link by text'], ['hold_email', 'A deposit hold link by email'], ['hold_device', 'A hold on this device: hand it to the renter']] as Array<[string, string]> : []),
                  ...(m.card && may.charge ? [['charge_saved', 'Charge the card on file as the deposit (only when no hold can be placed)'] as [string, string]] : []),
                  ...(may.record ? [['record', 'Cash or e-Transfer (record it)'] as [string, string]] : [])])}
                {dc.how === 'record' && <>
                  <div className="field adm-field"><label className="label" htmlFor="bm-dmethod">Paid by</label><select className="select" id="bm-dmethod" value={dc.method} onChange={(e) => setDc({ ...dc, method: e.target.value })} data-testid="bm-dmethod"><option value="cash">Cash</option><option value="e_transfer">e-Transfer</option></select></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-damount">Amount ($)</label><input className="input" id="bm-damount" inputMode="decimal" value={dc.amount} onChange={(e) => setDc({ ...dc, amount: e.target.value })} placeholder={(dueDeposit(dc.method) / 100).toFixed(2)} data-testid="bm-damount" /></div>
                  <p className="small adm-field--wide" data-testid="bm-dcollect-due">{dueDeposit(dc.method) > 0 ? `By ${dc.method === 'e_transfer' ? 'e-Transfer' : 'cash'} the deposit is ${fmt(dueDeposit(dc.method))}${m.deposit_state && m.deposit_state.offline_on && !m.deposit_state.set_by_staff ? ` (${Number(m.deposit_state.multiplier)}x the ${fmt(m.deposit_state.card_cents)} deposit)` : ''}. Less is recorded as a part (the rest stays owed); more is held and given back with the deposit.` : 'The deposit is taken in full: an amount here is held and given back with it.'}</p>
                  <div className="field adm-field"><label className="label" htmlFor="bm-dref">Reference{dc.method === 'e_transfer' ? '' : ' (optional)'}</label><input className="input" id="bm-dref" value={dc.reference} onChange={(e) => setDc({ ...dc, reference: e.target.value })} /></div>
                  <div className="field adm-field"><label className="label" htmlFor="bm-don">Received on</label><DateInput className="input" id="bm-don" type="date" value={dc.received_on} max={today()} onChange={(e) => setDc({ ...dc, received_on: e.target.value })} /></div>
                  {whoField('bm-dtaken', dc.method)}</>}
              </div>
              <p className="hint">The deposit only: the rental balance is not touched.</p>
              <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="bm-dcollect-go">{pending ? 'Working' : dc.how === 'record' ? 'Record the deposit' : dc.how === 'hold_saved' ? 'Hold the deposit' : dc.how === 'charge_saved' ? 'Charge the deposit' : dc.how === 'hold_device' ? 'Open the card form' : 'Send the deposit link'}</button>
            </form>)}
          {open === 'capture' && dep && (
            <form className="adm-form adm-form--narrow" aria-label="Keep part of the deposit" data-testid="bm-capture" onSubmit={(e) => { e.preventDefault(); run(async () => {
              const reason = reasonText(cap.code, cap.note);
              if (!reason) { done('deposit', false, cap.code === 'other' ? 'Other: say what is kept for.' : 'Choose the reason.'); return; }
              const r = await holdAction({ booking: m.booking_number, action: 'capture', amount_cents: cents(cap.amount), reason, reason_code: cap.code, reason_note: cap.note.trim() });
              // the hold expired: marked so, Keep and Release hidden, and the card on file offered with the amount and reason
              if (r.ok && r.data.lapsed) { setLapsedNow(true); setOpen(''); setMsg({ ok: false, text: r.data.message ?? 'The card hold has expired.', at: 'deposit' }); return; }
              done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? (cents(cap.amount) !== null && cents(cap.amount)! < dep.amount_cents ? 'Kept; the rest of the hold is released.' : 'Kept.') : r.data.message ?? 'Not kept.') : r.message);
            }); }}>
              <div className="adm-fields">
                <div className="field adm-field"><label className="label" htmlFor="bm-kamount">Amount to keep ($, up to {fmt(dep.amount_cents)})</label><input className="input" id="bm-kamount" inputMode="decimal" value={cap.amount} onChange={(e) => setCap({ ...cap, amount: e.target.value })} placeholder={(dep.amount_cents / 100).toFixed(2)} /></div>
                <ReasonFields id="bm-kreason" code={cap.code} note={cap.note} set={(code, note) => setCap({ ...cap, code, note })} />
              </div>
              <button className="btn btn--primary btn--sm" type="submit" disabled={pending}>Keep it</button>
            </form>)}
          {open === 'release' && dep && (
            <form className="adm-form adm-form--narrow" aria-label="Release the hold" data-testid="bm-release-form" onSubmit={(e) => { e.preventDefault(); run(async () => {
              const r = await holdAction({ booking: m.booking_number, action: 'release', reason: rel });
              done('deposit', r.ok && r.data.ok, r.ok ? (r.data.ok ? 'Hold released.' : r.data.message ?? 'Not released.') : r.message);
            }); }}>
              <p className="small muted">The deposit stays held while the car is out, until tolls and tickets have had time to come in, and while anything is still open.</p>
              <div className="field adm-field adm-field--wide"><label className="label" htmlFor="bm-rreason">Reason (an Admin, 10 characters or more)</label><input className="input" id="bm-rreason" value={rel} onChange={(e) => setRel(e.target.value)} /></div>
              <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="bm-release-go">Release</button>
            </form>)}
          <CardTools only="deposit" booking={m.booking_number} parts={m.parts} deposit_cents={m.deposit_cents} depositTaken={!!dep && !['pending', 'failed'].includes(dep.status)}
            rule={m.card_rule ?? null} isAdmin={!!m.is_admin} mayRecord={may.record} mayCollect={may.collect} />
          {offlineReturns.length > 0 && may.return_deposit && <div className="stack" data-testid="bm-returns">
            {offlineReturns.map((p) => (
              <form key={p.id} className="row" onSubmit={(e) => { e.preventDefault(); run(async () => { const r = await offersDo('deposit_return_offline', { payment: p.id, reference: ret[p.id] ?? '' }); done('deposit', r.ok, r.ok ? 'Recorded as given back.' : r.message); }); }}>
                <span className="small"><b>Give back {fmt(p.amount_cents)} by {(METHOD[p.method] ?? '').toLowerCase()}</b></span>
                <label className="vh" htmlFor={`bm-ret-${p.id}`}>Reference</label>
                <input className="input" id={`bm-ret-${p.id}`} placeholder={p.method === 'e_transfer' ? 'e-Transfer reference' : 'Receipt number (optional)'} value={ret[p.id] ?? ''} onChange={(e) => setRet({ ...ret, [p.id]: e.target.value })} />
                <button className="btn btn--primary btn--sm" type="submit" disabled={pending} data-testid="bm-returned">Returned</button>
              </form>))}
          </div>}
          {note('deposit')}
          {newestFirst(m.requests.filter((q) => q.status === 'open' && (q.covers === 'deposit' || q.kind === 'hold')), 'created_at').map((q) => (
            <p key={q.id} className="small" data-testid="bm-deposit-request">Deposit hold of {fmt(q.amount_cents)} waiting ({q.channel === 'device' ? 'on a device' : `sent by ${q.channel}`}, until {when(q.expires_at)}).{' '}
              <button className="btn btn--quiet btn--sm" type="button" disabled={pending} onClick={() => run(async () => { const r = await offersDo('payreq_cancel', { id: q.id }); done('deposit', r.ok, r.ok ? 'Cancelled.' : r.message); })}>Cancel</button></p>))}
          {depositAutoText(m.deposit_auto, when, fmt) && <p className={`small${m.deposit_auto?.status === 'failed' ? ' alert alert--warn' : ''}`} data-testid="bm-deposit-auto">{depositAutoText(m.deposit_auto, when, fmt)}</p>}
          {m.deposit_link && (m.deposit_link.texted_at || m.deposit_link.emailed_at || m.deposit_link.error) && (() => {
            // REQ-390 (5642): the link goes by email first, by text only when there is no email
            const dl = m.deposit_link; const sentAt = dl.emailed_at ?? dl.texted_at;
            return <p className="small" data-testid="bm-deposit-link">{sentAt ? `Deposit link ${dl.emailed_at ? 'emailed' : 'texted'} ${when(sentAt)}` : `Deposit link not sent: ${dl.error}`}
              {dl.opened_at ? `, opened ${when(dl.opened_at)}` : sentAt ? ', not opened yet' : ''}{dl.status === 'paid' ? ': the hold is placed.' : '.'}</p>;
          })()}
          {m.debit && !dep && <p className="small" data-testid="bm-debit">{m.debit.coverage ? 'Card coverage: paid on the credit card that carries the coverage (no debit or prepaid card).'
            : m.debit.allowed_at ? `Debit and prepaid cards allowed for this booking${m.debit.by ? ` by ${m.debit.by}` : ''} on ${when(m.debit.allowed_at)}: ${m.debit.reason ?? ''}`
            : m.debit.takes ? 'This booking takes a debit or prepaid card (the car or the site-wide setting).' : 'A credit card is required (no debit or prepaid card).'}</p>}
          {m.debit_deposit && m.debit_deposit.takes && <p className="small" data-testid="bm-debit-deposit">Debit deposit: {m.debit_deposit.set_by_staff ? `${fmt(m.debit_deposit.cents)} (set for this booking)` : `${Number(m.debit_deposit.multiplier)}x (${fmt(m.debit_deposit.cents)})`}.</p>}
          {depositExtras}
          {history(depositRows, 'bm-deposit-history', 'Deposit history', 'No deposit taken yet.')}
          <p className="small muted">The deposit is never released by itself: Finance or an Admin settles it after the return.</p>
        </section>
      </div>
      {m.owner_use?.owner_use && <OwnerUseCharges data={m.owner_use} isAdmin={!!m.is_admin} />}
      {(m.tips_on || (m.tips?.length ?? 0) > 0) && <BookingTips booking={m.booking_number} tips={m.tips ?? []} mayRecord={may.record} isAdmin={!!m.is_admin} status={m.status} pledged={m.tip_pledged ?? null} />}
    </section>
  );
}
