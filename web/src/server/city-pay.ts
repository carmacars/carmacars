import 'server-only';
import { rpc } from '@/lib/db/repo';
import { env } from '@/lib/env';
import { postGridApi, type PostGridApi } from '@/integrations/payments/postgrid';
import { errorText } from '@/server/payout-steps';
import { chequeBank, chequeFrom, runCheques, type ChequeRun, type Due } from '@/server/city-pay-steps';
import type { CityPayView } from '@/features/money-auto/model';

// REQ-1552 (8033): a city ticket paid by a cheque that PostGrid prints and mails. The database decides everything (the
// switch, the limits, which cities and addresses, one cheque per ticket ever); this asks PostGrid and writes the answer
// back. A cheque that is refused goes to a person and is never sent again by itself.
const SR = { role: 'service_role' as const };
const call = (fn: string, args: Record<string, unknown>) => rpc(fn as never, args as never, SR) as Promise<unknown>;
const api = (): PostGridApi | null => { const k = env().POSTGRID_API_KEY; return k ? postGridApi(k) : null; };

export const cityPayView = (userId: string) => call('server_city_pay_view', { p_by: userId }) as Promise<CityPayView>;

/** On, off, or "PostGrid has no cheque for this ticket". The bank account comes from PostGrid, never from the page. */
export async function cityPaySet(userId: string, aal: string, p: Record<string, unknown>, mail: PostGridApi | null = api()): Promise<void> {
  const set: Record<string, unknown> = { act: p.act };
  if (p.act === 'no_cheque') set.ticket = p.ticket;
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

export const runCityPay = (mail: PostGridApi | null = api()): Promise<ChequeRun> => runCheques(call, mail);
