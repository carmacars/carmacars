import 'server-only';
import { rpc } from '@/lib/db/repo';
import { payments } from '@/integrations/payments';
import { debitErrorCode, permanentRefusal } from '@/features/owner/debit-rules';
import { debitFacts } from '@/server/owner/debit';

// REQ-792: the owner debit job, from the five-minute tick when the database says one is due (public.server_jobs_due, "owner_debit").
// The database decides everything: what is due and for how much (app.owner_debit_claim), what a result means (app.owner_debit_submitted,
// app.owner_debit_result, app.owner_debit_submit_error). This only talks to Airwallex: one payment intent per attempt, confirmed against the
// owner's verified consent, under the attempt's own request id, so a request sent twice is one debit. A request that cannot be sent
// (a method of the closed processor) is collected from the payout, never a failed debit.
const SR = { role: 'service_role' as const };
const call = <T>(fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<T>;

interface DebitRequest {
  attempt_id: string; attempt_no: number; idempotency_key: string; amount_cents: number; currency: string; customer_id: string;
  payment_method_id: string; mandate_id: string; description: string; metadata: Record<string, string>; method_kind?: 'card' | 'pre_authorized_debit';
}
export interface DebitRunSummary { claimed: number; submitted: number; refused: number; retry: number; moved: number; polled: number; settled: number; errors: string[]; off?: string }

export async function runOwnerDebits(limit = 25): Promise<DebitRunSummary> {
  const out: DebitRunSummary = { claimed: 0, submitted: 0, refused: 0, retry: 0, moved: 0, polled: 0, settled: 0, errors: [] };
  const p = await payments();
  if (p.name === 'off') return { ...out, off: 'Airwallex is not connected' };
  // 1. the debits due now, in batches until none is left
  for (let batch = 0; batch < 20; batch++) {
    const claim = (await call<DebitRequest[] | null>('server_owner_debit_claim', { p_limit: limit })) ?? [];
    if (!claim.length) break;
    out.claimed += claim.length;
    let progressed = 0;
    for (const d of claim) {
      try {
        if (d.method_kind === 'card') {
          await call('server_owner_debit_submit_error', { p_attempt: d.attempt_id, p_code: 'no_saved_card', p_message: 'No card is saved: the owner is sent the link to pay.', p_permanent: true });
          out.refused++; progressed++; continue;
        }
        if (!String(d.payment_method_id ?? '').startsWith('cst_')) {
          await call('server_owner_debit_to_payout', { p_attempt: d.attempt_id, p_code: 'processor_unavailable', p_message: 'The saved bank account is not an Airwallex one: the amount comes off the next payout.' });
          out.moved++; progressed++; continue;
        }
        const i = await p.chargeDebit({ customerId: d.customer_id, consentId: d.payment_method_id, amountCents: d.amount_cents, description: d.description, metadata: d.metadata, idempotencyKey: d.idempotency_key });
        await call('server_owner_debit_submitted', { p_attempt: d.attempt_id, p: debitFacts(i, d.mandate_id) });
        out.submitted++; progressed++;
      } catch (e) {
        const permanent = permanentRefusal(e);
        const msg = e instanceof Error ? e.message : String(e);
        await call('server_owner_debit_submit_error', { p_attempt: d.attempt_id, p_code: debitErrorCode((e as { code?: string }).code, msg) ?? 'error', p_message: msg.slice(0, 500), p_permanent: permanent });
        if (permanent) { out.refused++; progressed++; } else out.retry++;
        out.errors.push(`${d.attempt_id}: ${msg.slice(0, 200)}`);
      }
    }
    if (!progressed) break; // Airwallex unreachable: the next run sends them again with the same request ids
  }
  // 2. debits still processing past the poll hours (a missed webhook)
  for (const x of (await call<Array<{ attempt_id: string; intent_id: string }> | null>('server_owner_debit_poll', { p_limit: limit })) ?? []) {
    // a debit of the closed processor (the earlier card processor) is not Airwallex's to read: it waits for an Admin (Debits tab)
    if (!x.intent_id.startsWith('int_')) continue;
    try {
      const i = await p.retrieveIntent(x.intent_id);
      const r = await call<{ status?: string }>('server_owner_debit_result', { p_intent: x.intent_id, p: debitFacts(i) });
      out.polled++;
      if (r?.status && r.status !== 'processing') out.settled++;
    } catch (e) { out.errors.push(`poll ${x.intent_id}: ${e instanceof Error ? e.message.slice(0, 200) : 'failed'}`); }
  }
  // 3. the day's run closes; the Admins get one summary
  await call('server_owner_debit_run_close', {});
  return out;
}
