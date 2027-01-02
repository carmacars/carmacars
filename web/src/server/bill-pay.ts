import 'server-only';
import { rpc } from '@/lib/db/repo';
import { payoutsApi } from '@/server/airwallex-payouts';
import type { AirwallexPayoutsApi } from '@/integrations/payments/airwallex-payouts';
import { cadWallet, errorText, refusalIsFinal } from '@/server/payout-steps';
import { billBeneficiary, billTransfer, outcomeOfTransfer, type BillClaim } from '@/server/money-auto-steps';
import type { BillPayView } from '@/features/money-auto/model';

// REQ-1554 (8004): our 407 ETR statement paid from the Airwallex wallet. The database decides everything (the switch, the
// limits, our own account only, one payment per statement ever); this asks Airwallex and writes the answer back. A payment
// that is refused goes to a person and is never tried again by itself.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;
const result = (send: string, p: Record<string, unknown>) => call('server_bill_pay_result', { p_send: send, p });

export const billPayView = (userId: string) => call('server_bill_pay_view', { p_by: userId }) as Promise<BillPayView>;

/** On, off, or one older statement let go. Switching on makes 407 ETR a payee at once: if Airwallex refuses, it is off again and the Admin reads why. */
export async function billPaySet(userId: string, aal: string, p: Record<string, unknown>, bank: AirwallexPayoutsApi | null = payoutsApi()): Promise<void> {
  await call('server_bill_pay_set', { p_by: userId, p_aal: aal, p });
  if (p.act !== 'on') return;
  const account = (await call('server_bill_pay_payee', {})) as string | null;
  if (!account) return;
  try {
    if (!bank) throw new Error('no Airwallex key is set');
    const made = await bank.createBeneficiary(billBeneficiary(account)).catch((e) => {
      if (!refusalIsFinal(e) || !/bank_name/.test(errorText(e))) throw e;
      return bank.createBeneficiary(billBeneficiary(account, true));
    });
    if (!made?.id) throw new Error('no payee id came back');
    await call('server_bill_pay_payee', { p_beneficiary: made.id, p_account: account });
  } catch (e) {
    await call('server_bill_pay_set', { p_by: userId, p_aal: aal, p: { act: 'off' } });
    throw new Error(`Still off. Airwallex did not accept 407 ETR as a payee: ${errorText(e)}`);
  }
}

export async function runBillPay(bank: AirwallexPayoutsApi | null = payoutsApi()): Promise<{ sent?: string; held?: string; followed: number }> {
  await call('server_bill_pay_watch', {});
  const due = (await call('server_bill_pay_due', {})) as { send: { read_id: string; amount_cents: number } | null; open: Array<{ send_id: string; request_id: string; transfer_id: string | null; stale: boolean }> };
  const out: { sent?: string; held?: string; followed: number } = { followed: 0 };
  if (!bank) return { ...out, held: 'No Airwallex key' };
  for (const o of due.open) {
    try {
      const t = o.transfer_id ? await bank.transfer(o.transfer_id) : await bank.transferByRequest(o.request_id);
      // only a clear "no such payment" a week later ends it: a person was told after 6 hours
      if (!t) { if (o.stale) await result(o.send_id, { status: 'failed', error: 'Airwallex has no payment for this request' }); continue; }
      const status = outcomeOfTransfer(t.status);
      await result(o.send_id, { status, transfer_id: t.id, error: status === 'failed' ? t.failure?.message ?? t.status : null });
      out.followed += 1;
    } catch { /* asked again next run */ }
  }
  if (!due.send) return out;
  const have = Math.round(Number(cadWallet(await bank.balances())?.available_amount ?? 0) * 100);
  if (have < due.send.amount_cents) return { ...out, held: 'The Airwallex wallet does not cover it' };
  const c = (await call('server_bill_pay_claim', { p_read: due.send.read_id })) as BillClaim | { ok: false; reason: string };
  if (!c.ok) return { ...out, held: c.reason };
  try {
    const t = await bank.createTransfer(billTransfer(c));
    await result(c.send_id, { status: 'sent', transfer_id: t.id });
    out.sent = c.send_id;
  } catch (e) {
    // asked and not answered: it may exist, so it stays claimed and is looked up by its request id next run
    if (refusalIsFinal(e)) await result(c.send_id, { status: 'failed', error: errorText(e) });
    out.held = errorText(e);
  }
  return out;
}
