import 'server-only';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { postGridApi, type PostGridApi } from '@/integrations/payments/postgrid';
import { errorText, refusalIsFinal } from '@/server/payout-steps';
import { chequeBank, chequeBody, chequeFrom, outcomeOfCheque, type CityClaim, type Sender } from '@/server/city-pay-steps';
import type { CityPayView } from '@/features/money-auto/model';

// REQ-1552 (8033): a city ticket paid by a cheque that PostGrid prints and mails. The database decides everything (the
// switch, the limits, which cities and addresses, one cheque per ticket ever); this asks PostGrid and writes the answer
// back. A cheque that is refused goes to a person and is never sent again by itself.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;
const result = (send: string, p: Record<string, unknown>) => call('server_city_pay_result', { p_send: send, p });
const api = (): PostGridApi | null => { const k = env().POSTGRID_API_KEY; return k ? postGridApi(k) : null; };
type Due = { send: string | null; from: Sender; open: Array<{ send_id: string; cheque_id: string | null; stale: boolean }> };

export const cityPayView = (userId: string) => call('server_city_pay_view', { p_by: userId }) as Promise<CityPayView>;

/** On or off. The bank account comes from PostGrid, never from the page. */
export async function cityPaySet(userId: string, aal: string, p: Record<string, unknown>, mail: PostGridApi | null = api()): Promise<void> {
  const set: Record<string, unknown> = { act: p.act };
  if (p.act === 'on') {
    if (!mail) throw new Error('Still off. The PostGrid key is not on the site yet.');
    if (!chequeFrom(((await call('server_city_pay_due', {})) as Due).from)) throw new Error('Still off. Program settings need our legal name and a full mailing address (street, city, ON and the postal code).');
    const bank = chequeBank(await mail.banks().catch((e) => { throw new Error(`Still off. PostGrid did not answer: ${errorText(e)}`); }));
    if (typeof bank === 'string') throw new Error(`Still off. ${bank}.`);
    const last4 = (bank.accountNumberLast4 ?? bank.accountNumber ?? '').replace(/\D/g, '').slice(-4);
    Object.assign(set, { item_cap_cents: p.item_cap_cents, week_cap_cents: p.week_cap_cents, bank_id: bank.id, bank_last4: last4.length === 4 ? last4 : null });
  }
  await call('server_city_pay_set', { p_by: userId, p_aal: aal, p: set });
}

export async function runCityPay(mail: PostGridApi | null = api()): Promise<{ sent: number; held?: string; followed: number }> {
  await call('server_city_pay_watch', {});
  const out: { sent: number; held?: string; followed: number } = { sent: 0, followed: 0 };
  let due = (await call('server_city_pay_due', {})) as Due;
  if (!mail) return { ...out, held: 'No PostGrid key' };
  for (const o of due.open) {
    try {
      const c = o.cheque_id ? await mail.cheque(o.cheque_id) : await mail.chequeBySend(o.send_id);
      // only a clear "no such cheque" a day later ends it: a person was told after 6 hours
      if (!c) { if (o.stale) await result(o.send_id, { status: 'failed', error: 'PostGrid has no cheque for it' }); continue; }
      await result(o.send_id, { ...outcomeOfCheque(c), cheque_id: c.id, cheque_number: c.number == null ? null : String(c.number) });
      out.followed += 1;
    } catch { /* asked again next run */ }
  }
  const from = chequeFrom(due.from);
  if (due.send && !from) return { ...out, held: 'Our mailing address in Program settings is not complete' };
  // at most ten a run: each claim is checked against the limits again
  for (let n = 0; n < 10 && due.send && from; n++) {
    const c = (await call('server_city_pay_claim', { p_ticket: due.send })) as CityClaim | { ok: false; reason: string };
    if (!c.ok) return { ...out, held: c.reason };
    try {
      const made = await mail.createCheque(chequeBody(c, from), c.send_id);
      await result(c.send_id, { ...outcomeOfCheque(made), cheque_id: made.id, cheque_number: made.number == null ? null : String(made.number) });
      out.sent += 1;
    } catch (e) {
      // asked and not answered: it may exist, so it stays claimed and is looked up by its own id next run
      if (refusalIsFinal(e)) await result(c.send_id, { status: 'failed', error: errorText(e) });
      return { ...out, held: errorText(e) };
    }
    due = (await call('server_city_pay_due', {})) as Due;
  }
  return out;
}
