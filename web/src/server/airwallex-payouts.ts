import 'server-only';
import { env } from '@/lib/env';
import { rpc } from '@/lib/db/repo';
import { decryptField } from '@/server/crypto';
import { portalAddress } from '@/server/referral/portal';
import { airwallexPayoutsApi, fakePayoutsApi, type AirwallexPayoutsApi } from '@/integrations/payments/airwallex-payouts';
import { beneficiaryBody, errorText, refusesRouting, refusalIsFinal, transferBody, type ClaimAnswer } from '@/server/payout-steps';

// REQ-793 (6060): the payouts job, every 5 minutes when the database says one is due. The database decides everything:
// a payout goes only when an Admin approved it in the Sunday Admin call, the switch is on, the payee has a verified
// Canadian bank account and what it pays for is still unpaid at the same amount (public.server_payout_claim, under a row
// lock). This only talks to Airwallex and records the answers. Never sends a payout the claim refused; a retry uses the
// same request id, so Airwallex never makes a second transfer.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;

let cached: AirwallexPayoutsApi | null | undefined;
/** Airwallex with the account's key; the fake for local work and tests; null when no key is set in production. */
export function payoutsApi(): AirwallexPayoutsApi | null {
  if (cached !== undefined) return cached;
  const e = env();
  if (e.AIRWALLEX_CLIENT_ID && e.AIRWALLEX_API_KEY) cached = airwallexPayoutsApi({ clientId: e.AIRWALLEX_CLIENT_ID, apiKey: e.AIRWALLEX_API_KEY, env: e.AIRWALLEX_ENV });
  else cached = e.APP_ENV === 'production' ? null : fakePayoutsApi();
  return cached;
}
/** Tests: start again with this Airwallex. */
export function setPayoutsApi(a: AirwallexPayoutsApi | null | undefined): void { cached = a; }

const result = (id: string, p: Record<string, unknown>) => call('server_payout_result', { p_id: id, p });

/** One approved payout: claim, beneficiary (once per bank account), transfer, record. */
export async function sendPayout(api: AirwallexPayoutsApi, id: string): Promise<string> {
  const c = (await call('server_payout_claim', { p_id: id })) as ClaimAnswer;
  if (!c.ok) return `skipped: ${c.reason}`;
  // a try before this one may have made the transfer and lost the answer: ask Airwallex first
  // (a failed lookup stops here: never a second create while Airwallex may hold the first)
  if (c.recover) {
    let t;
    try { t = await api.transferByRequest(c.request_id); } catch (e) {
      await result(id, { error: `lookup by request id failed: ${errorText(e)}`, final: false });
      return `lookup failed: ${errorText(e)}`;
    }
    if (t) { await result(id, { transfer_id: t.id, status: t.status }); return `recovered ${t.status}`; }
  }
  let ben = c.bank.beneficiary_id;
  try {
    if (!ben) {
      const account = await decryptField(c.bank.account_no);
      // the bank's two numbers as documented; when Airwallex wants them as one routing number, the same two in that form
      ben = (await api.createBeneficiary(beneficiaryBody(c, account)).catch((e) => {
        if (!refusesRouting(e)) throw e;
        return api.createBeneficiary(beneficiaryBody(c, account, true));
      })).id;
      if (!ben) throw new Error('Airwallex made the payee but gave no id');
      await call('server_payout_beneficiary', { p_id: id, p_beneficiary: ben });
    }
    const t = await api.createTransfer(transferBody(c, ben));
    await result(id, { transfer_id: t.id, status: t.status });
    return `sent ${t.status}`;
  } catch (e) {
    if ((e as { code?: string }).code === 'request_id_duplicate') {
      const t = await api.transferByRequest(c.request_id).catch(() => null);
      if (t) { await result(id, { transfer_id: t.id, status: t.status }); return `recovered ${t.status}`; }
      await result(id, { error: errorText(e), final: false });
      return `duplicate, not found yet: ${errorText(e)}`;
    }
    // final only on the first try: the database also refuses a final answer after it (a transfer may exist)
    await result(id, { error: errorText(e), final: refusalIsFinal(e) && !c.recover });
    return `refused: ${errorText(e)}`;
  }
}

export async function runPayouts(api: AirwallexPayoutsApi | null = payoutsApi()): Promise<{ sent: string[]; checked: number; notices: number; off?: string }> {
  const out = { sent: [] as string[], checked: 0, notices: 0 };
  // the partner emails first: they need only the signed page link
  for (const n of ((await call('server_payout_partner_notices', {})) as Array<{ payout_id: string; partner_id: string; portal_version: number }>) ?? []) {
    try { await call('server_payout_partner_notice', { p_id: n.payout_id, p_portal_url: await portalAddress(n.partner_id, n.portal_version) }); out.notices += 1; } catch { /* next tick */ }
  }
  if (!api) return { ...out, off: 'No Airwallex key' };
  const due = (await call('server_payouts_due', {})) as { on: boolean; send: string[]; check: Array<{ id: string; transfer_id: string }> };
  for (const c of due.check ?? []) {
    try { const t = await api.transfer(c.transfer_id); await result(c.id, { status: t.status, error: t.failure?.message ?? t.failure?.code ?? null }); out.checked += 1; } catch { /* next tick */ }
  }
  // REQ-1125 (6731): never send into an empty wallet: when the CAD wallet is short of what is about to go, the Admins get one
  // To do and alert and the payouts that do not fit wait (still approved) for the next run. A wallet that cannot be read does not stop a send.
  if ((due.send ?? []).length) {
    const cad = await api.balances().then((b) => b.find((x) => String(x.currency).toUpperCase() === 'CAD')).catch(() => undefined);
    if (cad) {
      const w = (await call('server_payout_wallet_check', { p_ids: due.send, p_available_cents: Math.round(Number(cad.available_amount ?? 0) * 100) })) as { short?: boolean; send?: string[] };
      // REQ-1225 (7306): the guard names the payouts that fit (staff first, then the oldest); the rest wait for a top-up
      if (w?.short) {
        if (!Array.isArray(w.send) || !w.send.length) return { ...out, off: 'Airwallex wallet is short: nothing sent, Admins told' };
        due.send = w.send;
      }
    }
  }
  for (const id of due.send ?? []) {
    try { out.sent.push(`${id}: ${await sendPayout(api, id)}`); } catch (e) { out.sent.push(`${id}: ${errorText(e)}`); }
  }
  return out;
}

