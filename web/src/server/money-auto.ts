import 'server-only';
import { rpc } from '@/lib/db/repo';
import { payments } from '@/integrations/payments';
import type { PaymentsAdapter } from '@/integrations/payments/types';
import { payoutsApi } from '@/server/airwallex-payouts';
import type { AirwallexPayoutsApi } from '@/integrations/payments/airwallex-payouts';
import { cadWallet, errorText, refusalIsFinal } from '@/server/payout-steps';
import { interacBeneficiary, interacTransfer, outcomeOfTransfer, type AutoClaim, type AutoItem } from '@/server/money-auto-steps';

// REQ-1446 (7846): money that goes by itself. The database runs every checklist and decides (public.server_money_auto_plan,
// then server_money_auto_claim under one lock, which checks everything again); this only asks Airwallex whether the money is
// really there, sends what was claimed, and writes the answer back. In "report" it reads and never writes money. A send that
// is refused goes to a person and is never tried again by itself. Payouts are sent by the payouts job, as before.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;
type Card = Pick<PaymentsAdapter, 'retrieveIntent' | 'refund'>;
export interface MoneyAutoIo { card?: () => Promise<Card>; bank?: AirwallexPayoutsApi | null; settle?: (bookingId: string, actions: AutoClaim['server_actions']) => Promise<{ results: Array<{ ok: boolean; error?: string }> }> }
export interface MoneyAutoRun { mode: string; checked: number; sent: string[]; held: string[]; timedOut?: string }

const result = (send: string, p: Record<string, unknown>) => call('server_money_auto_result', { p_send: send, p });

/** Whether the money is really there: true or false (a fact, written down), or a thrown error (unknown: asked again). */
async function outside(item: AutoItem, io: Required<Pick<MoneyAutoIo, 'card' | 'bank'>>): Promise<{ ok: boolean; detail: string | null }> {
  if (item.rail === 'payout') return { ok: true, detail: 'Sent by the payouts job, which checks the wallet and the account again' };
  if (item.rail === 'interac') {
    if (!io.bank) return { ok: false, detail: 'No Airwallex key to send an e-Transfer with' };
    const cad = cadWallet(await io.bank.balances());
    const have = Math.round(Number(cad?.available_amount ?? 0) * 100);
    return { ok: have >= item.amount_cents, detail: have >= item.amount_cents ? 'The Airwallex wallet covers it' : 'The Airwallex wallet does not cover it' };
  }
  if (!item.intent_id) return { ok: false, detail: 'No Airwallex payment is on record' };
  const i = await (await io.card()).retrieveIntent(item.intent_id);
  const want = item.rail === 'card_hold' ? 'requires_capture' : 'succeeded';
  if (i.status !== want) return { ok: false, detail: `Airwallex says the payment is ${i.status.replace(/_/g, ' ')}` };
  // a refund made at Airwallex by hand and never recorded must not be made a second time
  if (item.rail === 'card_refund' && (i.refundedCents ?? 0) > (item.refunded_cents ?? 0)) return { ok: false, detail: 'Airwallex shows a refund on this payment that the site does not have' };
  return { ok: true, detail: 'Confirmed with Airwallex' };
}

async function sendInterac(bank: AirwallexPayoutsApi, c: AutoClaim): Promise<void> {
  let asked = false;
  try {
    const ben = await bank.createBeneficiary(interacBeneficiary(c));
    asked = true;
    const t = await bank.createTransfer(interacTransfer(c, ben.id));
    await result(c.send_id, { status: 'sent', transfer_id: t.id });
  } catch (e) {
    // a transfer asked for and not answered may exist: it stays claimed and is looked up by its request id
    if (asked && !refusalIsFinal(e)) return;
    await result(c.send_id, { status: 'failed', error: errorText(e) });
  }
}

/** Transfers on their way, or asked for and never answered. */
async function followUp(bank: AirwallexPayoutsApi | null): Promise<void> {
  const open = (await call('server_money_auto_open', {})) as Array<{ send_id: string; rail: string; request_id: string; transfer_id: string | null; stale: boolean }>;
  for (const o of open ?? []) {
    try {
      if (o.rail !== 'interac') { await result(o.send_id, { status: 'failed', error: 'The card step never answered. Check it at Airwallex' }); continue; }
      if (!bank) continue;
      const t = o.transfer_id ? await bank.transfer(o.transfer_id) : await bank.transferByRequest(o.request_id);
      if (!t) { if (o.stale) await result(o.send_id, { status: 'failed', error: 'Airwallex has no transfer for this request' }); continue; }
      const status = outcomeOfTransfer(t.status);
      await result(o.send_id, { status, transfer_id: t.id, error: status === 'failed' ? t.failure?.message ?? t.status : null });
    } catch { /* asked again next run */ }
  }
}

async function sendCard(c: AutoClaim, card: () => Promise<Card>, settle: NonNullable<MoneyAutoIo['settle']>): Promise<void> {
  if (c.kind === 'deposit') {
    const r = await settle(c.booking_id, c.server_actions);
    // a refused step stays pending and the deposits job tries it again: the send stays open until the payment is final
    if (r.results.every((x) => x.ok)) await result(c.send_id, { status: 'done' });
    return;
  }
  const step = (s: 'begin' | 'finish', p: Record<string, unknown> = {}) => call('server_money_auto_refund_step', { p_send: c.send_id, p_step: s, p });
  try {
    const b = (await step('begin')) as { already?: boolean; payment_intent?: string; charge?: string; amount_cents: number; idempotency_key: string; refund_id: string; booking_id: string };
    if (!b.already) {
      const r = await (await card()).refund({ paymentIntentId: b.payment_intent ?? null, chargeId: b.charge ?? null, amountCents: b.amount_cents, idempotencyKey: b.idempotency_key,
        metadata: { refund_id: b.refund_id, booking_id: b.booking_id } });
      const taken = r.status === 'succeeded' || r.status === 'pending' || r.status === 'requires_action';
      await step('finish', { status: taken ? (r.status === 'succeeded' ? 'succeeded' : 'pending') : 'failed', processor_refund_id: r.id, error: r.failureReason,
        raw: { id: r.id, status: r.status, amount: r.amountCents } });
      if (!taken) { await result(c.send_id, { status: 'failed', error: r.failureReason ?? 'Airwallex refused the refund' }); return; }
    }
    await result(c.send_id, { status: 'done' });
  } catch (e) {
    await step('finish', { status: 'failed', error: errorText(e) }).catch(() => undefined);
    await result(c.send_id, { status: 'failed', error: errorText(e) });
  }
}

/** One run of the job, with how it ended kept: two failures in a row raise an Admin To do (7887). */
export async function recordedMoneyAuto(): Promise<MoneyAutoRun> {
  const from = Date.now();
  const note = (p_error?: string) => call('server_money_auto_run', { p_ms: Date.now() - from, ...(p_error ? { p_error } : {}) })
    .catch((e) => console.error('money-auto: the run could not be noted', errorText(e)));
  try {
    const out = await runMoneyAuto();
    await note(out.timedOut);
    return out;
  } catch (e) {
    await note(errorText(e));
    throw e;
  }
}

export async function runMoneyAuto(io: MoneyAutoIo = {}, limit = 25): Promise<MoneyAutoRun> {
  const bank = io.bank !== undefined ? io.bank : payoutsApi();
  const card = io.card ?? (() => payments() as Promise<Card>);
  const settle = io.settle ?? (async (id: string, a: AutoClaim['server_actions']) => (await import('@/server/deposit-guard')).runSettlement(id, a));
  await followUp(bank);
  // each call of the plan stops after a few seconds so the database's time limit never undoes it; asked until the round is done
  const until = Date.now() + 30_000;
  const plan: { mode: string; items: AutoItem[] } = { mode: 'off', items: [] };
  for (let more = true; more && Date.now() < until; ) {
    const part = (await call('server_money_auto_plan', {})) as { mode: string; items: AutoItem[]; more?: boolean };
    plan.mode = part.mode;
    plan.items.push(...part.items);
    more = part.more === true;
  }
  const out: MoneyAutoRun = { mode: plan.mode, checked: 0, sent: [], held: [] };
  for (const item of plan.items) {
    // the cap is on sends: a held item never takes a passing one's turn
    if (out.sent.length >= limit) break;
    const name = `${item.kind} ${item.id}`;
    try {
      const o = await outside(item, { card, bank });
      out.checked += 1;
      if (plan.mode !== 'on' || !o.ok) {
        await call('server_money_auto_report', { p_kind: item.kind, p_item: item.id, p_ok: o.ok, p_detail: o.detail });
        if (!o.ok) out.held.push(`${name}: ${o.detail}`);
        continue;
      }
      const c = (await call('server_money_auto_claim', { p_kind: item.kind, p_item: item.id })) as AutoClaim | { ok: false; reason: string };
      if (!c.ok) { out.held.push(`${name}: ${c.reason}`); continue; }
      if (c.rail === 'interac') await sendInterac(bank!, c);
      else if (c.rail !== 'payout') await sendCard(c, card, settle);
      out.sent.push(name);
    } catch (e) {
      out.held.push(`${name}: ${errorText(e)}`);
      // a database time-out on one item is still a failed run
      if (/statement timeout|gave up/.test(errorText(e))) out.timedOut = errorText(e);
      await call('server_money_auto_report', { p_kind: item.kind, p_item: item.id, p_ok: false, p_detail: 'Airwallex could not be asked' }).catch(() => undefined);
    }
  }
  return out;
}
