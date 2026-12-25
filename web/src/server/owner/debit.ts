import 'server-only';
import { rpc } from '@/lib/db/repo';
import { payments, type Intent } from '@/integrations/payments';
import { AirwallexError } from '@/integrations/payments/airwallex-api';
import type { DebitTerms } from '@/features/owner/types';
import { bankProblem, debitErrorCode, type DebitBank } from '@/features/owner/debit-rules';
import { env } from '@/lib/env';
import { sha256Hex } from '@/server/links';

// REQ-792: the owner's pre-authorized debit of their fees, on Airwallex (an EFT direct debit payment consent). Banking sends the bank
// account once; Airwallex verifies it with two small deposits and emails the owner a copy of the agreement. The consent id is both
// the saved method and its mandate in the database (public.server_owner_record_debit_setup). The account numbers are never stored
// or logged here. The database decides every debit (app.owner_debit_*, the job in server/owner-debit-run.ts); this file only talks
// to Airwallex and records what it says.
const SERVICE = { role: 'service_role' as const };

interface SetupFacts { owner_id: string; owner_type: 'individual' | 'corporation'; name: string; email: string | null; customer_id: string | null; terms: DebitTerms }
export type DebitSetupResult = { ok: true; active: boolean; message: string } | { ok: false; message: string };

/** Banking > Set up pre-authorized debit: the customer (made once), the consent, its verification, then the saved method. */
export async function startDebitSetup(userId: string, bank: DebitBank): Promise<DebitSetupResult> {
  const f = (await rpc('server_owner_debit_setup_facts', { p_by: userId }, SERVICE)) as unknown as SetupFacts | null;
  if (!f) throw new Error('This account is not an owner account.');
  const problem = bankProblem(bank);
  if (problem) return { ok: false, message: problem };
  const p = await payments();
  // never f.customer_id: it may be a customer of the closed processor. createCustomer finds the owner's Airwallex customer or makes it.
  const customerId = (await p.createCustomer({ email: f.email ?? '', name: f.name, ownerId: f.owner_id, idempotencyKey: `owner-customer:${f.owner_id}` })
    // not a refusal of bank debit: it was not asked for yet, so it never hides the option (debitNotOffered)
    .catch((e: unknown) => { throw new Error(`customer step: ${String((e as Error)?.message ?? e)}`); })).id;
  const consent = await p.createDebitConsent({
    ownerId: f.owner_id, customerId, accountHolder: bank.holder.trim(), ownerEmail: f.email ?? '', business: f.owner_type === 'corporation',
    institution: bank.institution, transit: bank.transit, account: bank.account, returnUrl: `${env().NEXT_PUBLIC_APP_URL.replace(/\/$/, '')}/owner/banking`,
    // one consent per owner, account and ten minutes: a double click is one set-up, a corrected number a new one (a one-way hash, never the numbers)
    idempotencyKey: `owner-debit-setup:${f.owner_id}:${(await sha256Hex(new TextEncoder().encode(`${bank.institution}-${bank.transit}-${bank.account}`))).slice(0, 16)}:${Math.floor(Date.now() / 600_000)}`
  });
  // a refusal inside an accepted answer is a refusal like any other: logged with the numbers masked, its reason to the owner (REQ-1152)
  if (consent.status === 'failed' || consent.status === 'disabled' || !consent.bank) {
    throw new AirwallexError(422, 'verification_failed', consent.lastError ?? 'The bank account could not be verified.');
  }
  const r = (await rpc('server_owner_record_debit_setup', { p_by: userId, p: { status: consent.status === 'verified' ? 'succeeded' : 'processing',
    customer_id: consent.customerId ?? customerId, method_id: consent.id, mandate_id: consent.id, bank: consent.bank } as never }, SERVICE)) as unknown as { active: boolean };
  return { ok: true, active: r.active, message: r.active
    ? 'Your pre-authorized debit is set up. We debit your fees on the debit day, with notice first.'
    : `Saved. ${consent.next ?? 'Airwallex is confirming your bank account. Follow its email to finish.'}` };
}

/** A consent event (payment_consent.verified, verification_failed, disabled): the consent is read again, never the event body. */
export async function settleDebitConsent(consentId: string): Promise<unknown> {
  const c = await (await payments()).retrieveDebitConsent(consentId);
  if (c.status === 'verified') return rpc('server_owner_debit_setup_verified', { p_method: c.id, p_mandate: c.id }, SERVICE);
  if (c.status === 'disabled') return rpc('server_owner_mandate_inactive', { p_mandate: c.id }, SERVICE);
  if (c.status === 'failed') return rpc('server_owner_debit_setup_failed' as never, { p_method: c.id } as never, SERVICE);
  return { ignored: c.status };
}

/** What the database records about a debit's PaymentIntent (app.owner_debit_submitted and app.owner_debit_result). */
export function debitFacts(i: Intent, fallbackMandate: string | null = null): Record<string, unknown> {
  return {
    intent_id: i.id, attempt_id: i.metadata.debit_attempt_id ?? null, status: i.status, charge_id: i.chargeId, mandate_id: i.mandateId ?? i.paymentMethodId ?? fallbackMandate,
    bank: i.bank ? { name: i.bank.name, last4: i.bank.last4 } : null, error_code: debitErrorCode(i.lastErrorCode, i.lastError), error_message: i.lastError
  };
}

/** payment_intent events of a debit: the intent is read again from Airwallex and the database settles the attempt. */
export async function settleDebitIntent(intentId: string): Promise<unknown> {
  const i = await (await payments()).retrieveIntent(intentId);
  const r = (await rpc('server_owner_debit_result', { p_intent: intentId, p: debitFacts(i) as never }, SERVICE)) as unknown as { ok?: boolean; reason?: string };
  // the job has not recorded the intent yet (the event beat it): fail so Airwallex sends the event again
  if (r?.ok === false && r.reason === 'not_a_debit') throw new Error(`The debit ${intentId} is not recorded yet`);
  return r;
}
